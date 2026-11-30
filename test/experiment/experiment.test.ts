import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expand, loadManifest, ManifestError, MAX_CELLS } from "../../src/experiment/manifest";
import { loadRoomLog } from "../../src/log/store";

// Bun.YAML arrived in 1.2.21 and CI runs the 1.2.15 floor, where a YAML manifest
// is refused with a message (asserted below) instead of parsed.
const hasYaml = (globalThis as { Bun: { YAML?: unknown } }).Bun.YAML !== undefined;
const yamlDescribe = hasYaml ? describe : describe.skip;

const CLI = join(import.meta.dir, "..", "..", "src", "cli.ts");

let dir: string;
afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

function manifest(text: string, name = "experiment.yaml"): string {
  dir = mkdtempSync(join(tmpdir(), "roomyx-experiment-"));
  const path = join(dir, name);
  writeFileSync(path, text);
  return path;
}

async function run(args: string[]) {
  const proc = Bun.spawn(["bun", CLI, ...args], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  await proc.exited;
  return { stdout, stderr, code: proc.exitCode };
}

const GRID = `
name: pricing
goal: "Pick a price for the {{tier}} tier at temperature {{temperature}}"
roster: [a:Ada, b]
model: sonnet
seed: 10
repeats: 2
variables:
  tier: [free, pro]
  temperature: [0, 0.7, 1]
  region: eu
`;

yamlDescribe("experiment manifest", () => {
  test("expands the product of every list, times repeats, last axis fastest", () => {
    const { manifest: m, digest } = loadManifest(manifest(GRID));
    const cells = expand(m, digest);
    expect(cells).toHaveLength(2 * 3 * 2);
    expect(cells[0]!.header.variables).toEqual({ region: "eu", tier: "free", temperature: 0 });
    expect(cells[1]!.header.variables).toEqual(cells[0]!.header.variables);
    expect(cells[2]!.header.variables.temperature).toBe(0.7);
    expect(cells.map((c) => c.id)[0]).toBe("pricing-00");
    expect(new Set(cells.map((c) => c.id)).size).toBe(cells.length);
  });

  test("a repeat gets its own seed, and a variable lands in the goal", () => {
    const { manifest: m, digest } = loadManifest(manifest(GRID));
    const [first, second] = expand(m, digest);
    expect([first!.header.seed, second!.header.seed]).toEqual([10, 11]);
    expect(first!.goal).toBe("Pick a price for the free tier at temperature 0");
  });

  test("a placeholder with no variable is refused rather than left empty", () => {
    const { manifest: m, digest } = loadManifest(manifest('name: x\ngoal: "go {{nope}}"\n'));
    expect(() => expand(m, digest)).toThrow(/no "nope"/);
  });

  test("an unknown key, a bad name and an oversized grid are refused", () => {
    expect(() => loadManifest(manifest("name: x\ngoal: g\nsedd: 1\n"))).toThrow(ManifestError);
    expect(() => loadManifest(manifest("name: ../x\ngoal: g\n"))).toThrow(/file name/);
    const big = Array.from({ length: MAX_CELLS + 1 }, (_, i) => i).join(", ");
    const { manifest: m, digest } = loadManifest(manifest(`name: x\ngoal: g\nvariables:\n  n: [${big}]\n`));
    expect(() => expand(m, digest)).toThrow(/over the limit/);
  });

  test("a .json manifest works without YAML", () => {
    const { manifest: m } = loadManifest(manifest(JSON.stringify({ name: "j", goal: "g" }), "e.json"));
    expect(m.name).toBe("j");
  });
});

yamlDescribe("roomyx experiment", () => {
  test("plan writes nothing and says how many rooms", async () => {
    const path = manifest(GRID);
    const result = await run(["experiment", "plan", path]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("12 rooms");
    expect(readdirSync(dir)).toEqual(["experiment.yaml"]);
  });

  test("new creates one room per cell, each header naming its cell, and the log still loads", async () => {
    const path = manifest(GRID);
    const out = join(dir, "rooms");
    const result = await run(["experiment", "new", path, "--out", out]);
    expect(result.code).toBe(0);
    const files = readdirSync(out).sort();
    expect(files).toHaveLength(12);

    const { state } = loadRoomLog(join(out, files[3]!));
    expect(state.experiment).toMatchObject({ name: "pricing", cell: 3, cells: 12, seed: 11, repeat: 1, model: "sonnet" });
    expect(state.experiment?.manifest_sha256).toHaveLength(64);
    expect(state.roster).toEqual([{ id: "a", name: "Ada" }, { id: "b", name: "b" }]);
    expect(state.goal_contract.goal_statement).toMatch(/^Pick a price for the (free|pro) tier at temperature/);
  });

  test("new refuses to overwrite, and writes nothing when any cell already exists", async () => {
    const path = manifest("name: x\ngoal: g\nvariables:\n  v: [1, 2]\n");
    const out = join(dir, "rooms");
    expect((await run(["experiment", "new", path, "--out", out])).code).toBe(0);
    const before = readFileSync(join(out, "x-0.jsonl"), "utf8");
    rmSync(join(out, "x-1.jsonl"));

    const again = await run(["experiment", "new", path, "--out", out]);
    expect(again.code).toBe(1);
    expect(again.stderr).toContain("nothing was written");
    expect(existsSync(join(out, "x-1.jsonl"))).toBe(false);
    expect(readFileSync(join(out, "x-0.jsonl"), "utf8")).toBe(before);
  });

  test("a bad manifest exits 1 with the reason", async () => {
    const result = await run(["experiment", "plan", manifest("name: x\n")]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("goal");
  });
});

describe("without YAML support", () => {
  test("a .json manifest still expands, and a .yaml one says what it needs", () => {
    const json = manifest(JSON.stringify({ name: "j", goal: "g", variables: { n: [1, 2] } }), "e.json");
    const { manifest: m, digest } = loadManifest(json);
    expect(expand(m, digest)).toHaveLength(2);
    if (!hasYaml) expect(() => loadManifest(manifest("name: x\ngoal: g\n"))).toThrow(/Bun 1\.2\.21/);
  });
});
