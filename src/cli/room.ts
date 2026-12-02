import { resolve } from "node:path";
import { callRoomTool } from "../installer/room-tool";
import { computeRoomStats, renderRoomStats } from "../log/stats";
import { loadRoomLog } from "../log/store";
import { renderTranscript } from "../log/transcript";
import { createRoomLog, parseRoster } from "../log/write";
import { ArgError } from "./args";
import { REGISTRY_FLAG, registryPathForLog, servingRoomFor } from "./shared";
import type { Command } from "./shared";

export const roomNew: Command = {
  usage: "roomyx room new <path> --goal <statement> [flags]",
  summary: "create a room log",
  notes: "Refuses to overwrite an existing log — a room log is append-only.",
  flags: {
    goal: { type: "string", describe: "Required. What the room is for, in one sentence" },
    criteria: { type: "string", describe: "Success criteria, stored in the goal contract" },
    roster: { type: "string", describe: "Participants, as id:Name,id2:Name2" },
    threshold: { type: "string", describe: "Score threshold as pass or pass/fail, e.g. 80 or 80/60 (default: none)" },
  },
  run: async ({ positionals, flags }) => {
    const path = positionals[0];
    if (!path) throw new ArgError("Missing <path>.");
    const goalStatement = flags.goal;
    if (typeof goalStatement !== "string") {
      throw new ArgError("Missing --goal. A room without a stated goal has nothing to converge on.");
    }
    const absolute = resolve(path);
    createRoomLog(absolute, {
      goalStatement,
      criteria: typeof flags.criteria === "string" ? flags.criteria : undefined,
      roster: typeof flags.roster === "string" ? parseRoster(flags.roster) : [],
      threshold: parseThreshold(flags.threshold),
    });
    console.log(`Created ${absolute}`);
    console.log(`serve it with \`roomyx serve ${path}\``);
  },
};

/**
 * No flag means no threshold, written as zeros — the form the client already
 * reads as "states none". A default of 60/80 used to be written silently, and a
 * report writer later quoted it as the room's bar though nobody had set it.
 */
function parseThreshold(value: unknown): { fail_below: number; pass_at_or_above: number } {
  if (value === undefined) return { fail_below: 0, pass_at_or_above: 0 };
  const match = typeof value === "string" ? /^\s*(\d+(?:\.\d+)?)\s*(?:\/\s*(\d+(?:\.\d+)?))?\s*$/.exec(value) : null;
  if (!match) throw new ArgError("--threshold takes pass or pass/fail, e.g. 80 or 80/60.");
  const pass = Number(match[1]);
  const fail = match[2] === undefined ? 0 : Number(match[2]);
  if (fail > pass) throw new ArgError("--threshold: the fail bound cannot be above the pass bound.");
  return { fail_below: fail, pass_at_or_above: pass };
}

export const roomDelta: Command = {
  usage: "roomyx room delta <logPath> --for <agentId> [flags]",
  summary: "what a participant has not seen yet",
  notes:
    "Reads the room's own server, so the room must be running. This is the\n  arithmetic a dispatcher used to redo in its own context every turn — the\n  server computes it, and reports which cursor it used so an empty delta is\n  distinguishable from a wrong one.",
  flags: {
    for: { type: "string", describe: "Required. Participant id" },
    since: { type: "number", describe: "Cursor to use instead of that participant's last message" },
    registry: REGISTRY_FLAG,
  },
  run: async ({ positionals, flags }) => {
    const path = positionals[0];
    if (!path) throw new ArgError("Missing <logPath>.");
    const agentId = flags.for;
    if (typeof agentId !== "string" || agentId === "") throw new ArgError("Missing --for <agentId>.");
    const absolute = resolve(path);
    const registryPath = resolve(typeof flags.registry === "string" ? flags.registry : registryPathForLog(absolute));
    const room = await servingRoomFor(absolute, registryPath);
    const args: Record<string, unknown> = { agent_id: agentId };
    if (typeof flags.since === "number") args.since_seq = flags.since;
    console.log(JSON.stringify(await callRoomTool(room, "room.get_delta_for", args), null, 2));
  },
};

export const roomStats: Command = {
  usage: "roomyx room stats <logPath> [flags]",
  summary: "statistics for a room log",
  notes:
    "Counts only, read straight from the log, so the room need not be running.\n  The log has no timestamps or rounds, so there is no span or per-round view.",
  flags: { json: { type: "boolean", describe: "Print JSON instead of text" } },
  run: async ({ positionals, flags }) => {
    const path = positionals[0];
    if (!path) throw new ArgError("Missing <logPath>.");
    const { state, messages } = loadRoomLog(resolve(path));
    const stats = computeRoomStats(messages, state.roster);
    console.log(flags.json === true ? JSON.stringify(stats, null, 2) : renderRoomStats(stats));
  },
};

export const roomTranscript: Command = {
  usage: "roomyx room transcript <logPath>",
  summary: "the whole dialogue of a room log, as markdown",
  notes:
    "Bodies are verbatim, so a report can embed the transcript instead of having a\n  model retype it. Headings carry the name and seq; messages have no timestamp.",
  flags: {},
  run: async ({ positionals }) => {
    const path = positionals[0];
    if (!path) throw new ArgError("Missing <logPath>.");
    const { state, messages } = loadRoomLog(resolve(path));
    console.log(renderTranscript(state, messages));
  },
};

export const roomCommands: Command = {
  usage: "roomyx room commands <logPath> [flags]",
  summary: "owner commands waiting for the dispatcher",
  notes:
    "The owner posts these from the TUI and nothing pushes them — a dispatcher\n  has to look. Poll between turns, then settle each one with `room ack`.",
  flags: { registry: REGISTRY_FLAG },
  run: async ({ positionals, flags }) => {
    const path = positionals[0];
    if (!path) throw new ArgError("Missing <logPath>.");
    const absolute = resolve(path);
    const registryPath = resolve(typeof flags.registry === "string" ? flags.registry : registryPathForLog(absolute));
    const room = await servingRoomFor(absolute, registryPath);
    console.log(JSON.stringify(await callRoomTool(room, "room.get_pending_owner_commands", {}), null, 2));
  },
};

export const roomAck: Command = {
  usage: "roomyx room ack <logPath> <commandId> [flags]",
  summary: "say an owner command has been dealt with",
  notes:
    "Without this, `pending` grows forever and stops meaning \"not yet handled\".",
  flags: { registry: REGISTRY_FLAG },
  run: async ({ positionals, flags }) => {
    const path = positionals[0];
    const id = positionals[1];
    if (!path) throw new ArgError("Missing <logPath>.");
    if (!id) throw new ArgError("Missing <commandId>. `roomyx room commands <logPath>` lists them.");
    const absolute = resolve(path);
    const registryPath = resolve(typeof flags.registry === "string" ? flags.registry : registryPathForLog(absolute));
    const room = await servingRoomFor(absolute, registryPath);
    console.log(JSON.stringify(await callRoomTool(room, "room.ack_owner_command", { id }), null, 2));
  },
};
