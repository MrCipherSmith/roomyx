import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { expand, loadManifest, ManifestError } from "../experiment/manifest";
import { createRoomLog } from "../log/write";
import { ArgError } from "./args";
import type { Command } from "./shared";

function plan(path: string) {
  try {
    const { manifest, digest } = loadManifest(resolve(path));
    return { manifest, cells: expand(manifest, digest) };
  } catch (error) {
    if (error instanceof ManifestError) throw new ArgError(error.message);
    throw error;
  }
}

const NOTES =
  "roomyx does not run agents. `new` makes the rooms; a dispatcher runs them, one per cell.\n  Every cell's header records its variables, seed and manifest digest.";

export const experimentPlan: Command = {
  usage: "roomyx experiment plan <manifest> [flags]",
  summary: "list the rooms an experiment manifest expands to, writing nothing",
  notes: NOTES,
  flags: { json: { type: "boolean", describe: "Print the cells as JSON" } },
  run: async ({ positionals, flags }) => {
    const path = positionals[0];
    if (!path) throw new ArgError("Missing <manifest> (.yaml, .yml or .json).");
    const { cells } = plan(path);
    if (flags.json === true) {
      console.log(JSON.stringify(cells.map((c) => ({ id: c.id, goal: c.goal, ...c.header })), null, 2));
      return;
    }
    for (const cell of cells) console.log(`${cell.id}  ${JSON.stringify(cell.header.variables)}${cell.header.seed === undefined ? "" : `  seed=${cell.header.seed}`}`);
    console.log(`${cells.length} room${cells.length === 1 ? "" : "s"}`);
  },
};

export const experimentNew: Command = {
  usage: "roomyx experiment new <manifest> --out <dir>",
  summary: "create one room log per cell of an experiment manifest",
  notes: `${NOTES}\n  Refuses to overwrite: if any cell's log exists, nothing is written.`,
  flags: { out: { type: "string", describe: "Required. Directory for the room logs" } },
  run: async ({ positionals, flags }) => {
    const path = positionals[0];
    if (!path) throw new ArgError("Missing <manifest> (.yaml, .yml or .json).");
    if (typeof flags.out !== "string" || flags.out === "") throw new ArgError("Missing --out <dir>.");
    const { manifest, cells } = plan(path);
    const out = resolve(flags.out);
    const targets = cells.map((cell) => ({ cell, file: join(out, `${cell.id}.jsonl`) }));

    const existing = targets.filter(({ file }) => existsSync(file));
    if (existing.length > 0) {
      throw new ArgError(`${existing[0]!.file} already exists${existing.length > 1 ? ` (and ${existing.length - 1} more)` : ""}. A room log is append-only; nothing was written.`);
    }
    for (const { cell, file } of targets) {
      createRoomLog(file, {
        goalStatement: cell.goal,
        criteria: cell.criteria,
        roster: manifest.roster,
        experiment: cell.header,
      });
      console.log(`Created ${file}`);
    }
    console.log(`${cells.length} room${cells.length === 1 ? "" : "s"}; serve each with \`roomyx serve <file>\``);
  },
};
