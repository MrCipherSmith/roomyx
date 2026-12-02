import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { computeRoomStats, renderRoomStats } from "../../src/log/stats";
import { loadRoomLog } from "../../src/log/store";
import { renderTranscript } from "../../src/log/transcript";
import { appendMessages, createRoomLog } from "../../src/log/write";

const CLI = join(import.meta.dir, "..", "..", "src", "cli.ts");
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs.length = 0;
});

function makeRoom(bodies: { from: string; body: string }[], goal = "Pick a database\nsecond line"): string {
  const dir = mkdtempSync(join(tmpdir(), "roomyx-stats-"));
  dirs.push(dir);
  const path = join(dir, "room.jsonl");
  createRoomLog(path, {
    goalStatement: goal,
    roster: [
      { id: "ana", name: "Ana" },
      { id: "bo", name: "Bo" },
      { id: "cy", name: "Cy" },
    ],
  });
  appendMessages(path, bodies);
  return path;
}

async function cli(args: string[]) {
  const proc = Bun.spawn(["bun", CLI, ...args], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  await proc.exited;
  return { stdout, stderr, code: proc.exitCode };
}

const BODIES = [
  {
    from: "ana",
    body: "Position: use Postgres [sourced: https://example.com] and [my estimate] two weeks.\n@Bo does it scale? [unknown: needs a load test]\nVote: back (high)",
  },
  { from: "bo", body: "pass" },
  { from: "bo", body: "Pass (agree, checked the docs)" },
  {
    from: "bo",
    body: "changed because: Ana showed the benchmark. [checked: README] @Ana @Cy\nVote: against",
  },
  { from: "ana", body: "Vote: ship with changes\nsee [a link](http://x.y) and [free, pro]" },
];

describe("computeRoomStats", () => {
  test("counts messages, passes (with and without a parenthetical), words, mentions and labels per participant", () => {
    const { state, messages } = loadRoomLog(makeRoom(BODIES));
    const stats = computeRoomStats(messages, state.roster);
    expect(stats.messages).toBe(5);

    const ana = stats.participants.find((p) => p.id === "ana")!;
    expect(ana.name).toBe("Ana");
    expect(ana.messages).toBe(2);
    expect(ana.passes).toBe(0);
    expect(ana.mentions).toBe(1);
    expect(ana.labels).toEqual({ sourced: 1, "my estimate": 1, unknown: 1 });
    expect(ana.votes).toEqual({ back: 1, against: 0, reserve: 0, other: 1 });
    expect(ana.wordsTotal).toBeGreaterThan(0);
    expect(ana.wordsMean).toBe(Math.round((ana.wordsTotal / 2) * 10) / 10);

    const bo = stats.participants.find((p) => p.id === "bo")!;
    expect(bo.messages).toBe(3);
    expect(bo.passes).toBe(2);
    expect(bo.changedBecause).toBe(1);
    expect(bo.mentions).toBe(2);
    expect(bo.labels).toEqual({ checked: 1 });
    expect(bo.votes.against).toBe(1);
  });

  test("a roster member who never spoke is reported with zeros, not left out", () => {
    const { state, messages } = loadRoomLog(makeRoom(BODIES));
    const cy = computeRoomStats(messages, state.roster).participants.find((p) => p.id === "cy")!;
    expect(cy.messages).toBe(0);
    expect(cy.wordsMean).toBe(0);
  });

  test("lists every [unknown: needs …] item and every changed-because sentence with author and seq", () => {
    const { messages } = loadRoomLog(makeRoom(BODIES));
    const stats = computeRoomStats(messages);
    expect(stats.unknownNeeds).toEqual([{ seq: 1, from: "ana", text: "a load test" }]);
    expect(stats.changedBecause).toEqual([
      { seq: 4, from: "bo", text: "changed because: Ana showed the benchmark. [checked: README] @Ana @Cy" },
    ]);
  });

  test("reports the longest and the shortest message", () => {
    const { messages } = loadRoomLog(makeRoom(BODIES));
    const stats = computeRoomStats(messages);
    expect(stats.longest?.seq).toBe(1);
    expect(stats.shortest).toEqual({ seq: 2, from: "bo", words: 1 });
  });

  test("a participant who is not on the roster still gets counted", () => {
    const stats = computeRoomStats([{ seq: 1, from: "guest", body: "hello there" }]);
    expect(stats.participants).toHaveLength(1);
    expect(stats.participants[0]).toMatchObject({ id: "guest", messages: 1, wordsTotal: 2 });
  });

  test("an empty or missing body is zero words and does not throw", () => {
    const stats = computeRoomStats([
      { seq: 1, from: "ana", body: "" },
      { seq: 2, from: "ana", body: undefined as unknown as string },
    ]);
    expect(stats.participants[0]).toMatchObject({ messages: 2, wordsTotal: 0, passes: 0 });
  });

  test("a header-only log has no messages and no extremes", () => {
    const path = makeRoom([]);
    const { state, messages } = loadRoomLog(path);
    const stats = computeRoomStats(messages, state.roster);
    expect(stats.messages).toBe(0);
    expect(stats.longest).toBeNull();
    expect(stats.shortest).toBeNull();
    expect(stats.participants.every((p) => p.messages === 0)).toBe(true);
    expect(renderRoomStats(stats)).toContain("messages: 0");
  });

  test("the text rendering carries the to-do list", () => {
    const { state, messages } = loadRoomLog(makeRoom(BODIES));
    const text = renderRoomStats(computeRoomStats(messages, state.roster));
    expect(text).toContain("seq 1 ana: a load test");
    expect(text).toContain("ana (Ana): 2 messages, 0 passes");
  });
});

describe("renderTranscript", () => {
  test("prints the goal's first line, the roster, and every body verbatim including line breaks", () => {
    const body = "line one\n\n  indented [x] line\nlast";
    const { state, messages } = loadRoomLog(makeRoom([{ from: "ana", body }, { from: "ghost", body: "hi" }]));
    const md = renderTranscript(state, messages);
    expect(md.startsWith("# Room: Pick a database\n")).toBe(true);
    expect(md).not.toContain("second line");
    expect(md).toContain("Roster: Ana (ana), Bo (bo), Cy (cy)");
    expect(md).toContain(`### Ana · #1\n\n${body}\n`);
    expect(md).toContain("### ghost · #2\n\nhi\n");
  });

  test("a header-only log is just the heading and the roster", () => {
    const { state, messages } = loadRoomLog(makeRoom([]));
    expect(renderTranscript(state, messages)).toBe(
      "# Room: Pick a database\n\nRoster: Ana (ana), Bo (bo), Cy (cy)\n",
    );
  });
});

describe("roomyx room stats / transcript", () => {
  test("stats --json prints parseable JSON, and text mode is the default", async () => {
    const path = makeRoom(BODIES);
    const json = await cli(["room", "stats", path, "--json"]);
    expect(json.code).toBe(0);
    expect(JSON.parse(json.stdout).messages).toBe(5);

    const text = await cli(["room", "stats", path]);
    expect(text.code).toBe(0);
    expect(text.stdout).toContain("participants:");
  });

  test("transcript prints the markdown", async () => {
    const path = makeRoom(BODIES);
    const { stdout, code } = await cli(["room", "transcript", path]);
    expect(code).toBe(0);
    expect(stdout).toContain("### Bo · #3\n\nPass (agree, checked the docs)\n");
  });

  test("both refuse a missing path with a sentence and exit 1", async () => {
    for (const command of ["stats", "transcript"]) {
      const { stderr, code } = await cli(["room", command]);
      expect(code).toBe(1);
      expect(stderr).toContain("Missing <logPath>");
    }
  });

  test("both are listed in the usage", async () => {
    const { stdout } = await cli(["--help"]);
    expect(stdout).toContain("room stats");
    expect(stdout).toContain("statistics for a room log");
    expect(stdout).toContain("room transcript");
  });
});

describe("computeRoomStats votes in markdown", () => {
  test("counts **Vote:**, *Vote:* and *Vote.* lines, and ignores a bare 'vote.' in prose", () => {
    const { state, messages } = loadRoomLog(
      makeRoom([
        { from: "ana", body: "**Vote:** back, confidence high" },
        { from: "ana", body: "*Vote:* reserve · *confidence:* medium" },
        { from: "bo", body: "*Vote.* Back, with medium confidence." },
        { from: "bo", body: "I will cast my vote. Back to the numbers: nothing changes." },
      ]),
    );
    const stats = computeRoomStats(messages, state.roster);
    expect(stats.participants.find((p) => p.id === "ana")!.votes).toEqual({ back: 1, against: 0, reserve: 1, other: 0 });
    expect(stats.participants.find((p) => p.id === "bo")!.votes).toEqual({ back: 1, against: 0, reserve: 0, other: 0 });
  });
});
