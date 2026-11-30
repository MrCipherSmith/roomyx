import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { experimentSchema } from "../log/schema";
import type { ExperimentHeader } from "../log/types";

/**
 * D-22: an experiment is a manifest and a grid of rooms.
 *
 * roomyx does not run agents — a dispatcher does — so this module stops where
 * roomyx's job stops: it turns one manifest into the rooms a dispatcher should
 * run, each carrying, in its own header, exactly which variables made it. A
 * finished room is then a reproducible record rather than a directory whose
 * name someone has to remember.
 */

/** A grid bigger than this is almost always a typo (three lists of ten, not three of a hundred). */
export const MAX_CELLS = 500;

const scalarSchema = z.union([z.string(), z.number(), z.boolean()]);

const rosterEntrySchema = z.union([
  z.object({ id: z.string().min(1), name: z.string().min(1) }),
  z
    .string()
    .regex(/^[^:]+(:.+)?$/, "a roster entry is `id` or `id:Name`")
    .transform((spec) => {
      const [id = "", name] = spec.split(":");
      return { id, name: name ?? id };
    }),
]);

export const manifestSchema = z
  .object({
    name: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, "name becomes a file name: letters, digits, `.`, `_` and `-`"),
    goal: z.string().min(1),
    criteria: z.string().optional(),
    roster: z.array(rosterEntrySchema).default([]),
    /** Recorded, never acted on: roomyx does not call a model. */
    model: z.string().optional(),
    /** Recorded; with `repeats`, the cell's seed is `seed + repeat`. */
    seed: z.number().int().optional(),
    repeats: z.number().int().min(1).default(1),
    /** A list is a grid axis; a scalar is held constant in every cell. */
    variables: z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/), z.union([scalarSchema, z.array(scalarSchema).min(1)])).default({}),
  })
  .strict();

export type Manifest = z.infer<typeof manifestSchema>;

export class ManifestError extends Error {}

export interface Cell {
  /** Zero-based position in the grid, stable for a given manifest. */
  index: number;
  /** The room's file name without extension, e.g. `pricing-003`. */
  id: string;
  goal: string;
  criteria: string | undefined;
  header: ExperimentHeader;
}

/** `Bun.YAML` arrived in Bun 1.2.21; the floor in `engines` is lower, and raising it is a minor bump (D-13). */
function parseYaml(text: string): unknown {
  const yaml = (globalThis as { Bun?: { YAML?: { parse(input: string): unknown } } }).Bun?.YAML;
  if (yaml === undefined) {
    throw new ManifestError("reading a .yaml manifest needs Bun 1.2.21 or newer; write the manifest as .json, or upgrade Bun");
  }
  return yaml.parse(text);
}

/** Reads a manifest from a `.yaml`/`.yml`/`.json` file; the extension picks the grammar. */
export function loadManifest(path: string): { manifest: Manifest; digest: string } {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    throw new ManifestError(`cannot read ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  let raw: unknown;
  try {
    raw = path.endsWith(".json") ? JSON.parse(text) : parseYaml(text);
  } catch (error) {
    if (error instanceof ManifestError) throw error;
    throw new ManifestError(`${path} is not valid ${path.endsWith(".json") ? "JSON" : "YAML"}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const parsed = manifestSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "manifest"}: ${i.message}`).join("; ");
    throw new ManifestError(`${path}: ${issues}`);
  }
  return { manifest: parsed.data, digest: createHash("sha256").update(text).digest("hex") };
}

/** `{{name}}` → the cell's value. An unknown name is an error, not an empty string. */
function substitute(text: string, values: Record<string, string | number | boolean>, where: string): string {
  return text.replace(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g, (_match, key: string) => {
    if (!(key in values)) throw new ManifestError(`${where} uses {{${key}}}, but variables has no "${key}"`);
    return String(values[key]);
  });
}

/**
 * The full grid: the product of every list-valued variable, times `repeats`.
 *
 * Axes vary in the order the manifest declares them, last fastest, so cell
 * numbers do not move when a value is appended to the *last* axis — and a cell
 * is identified by its `index`, not by a hash, so two runs of one manifest
 * produce the same file names.
 */
export function expand(manifest: Manifest, digest: string): Cell[] {
  const axes = Object.entries(manifest.variables).filter(([, v]) => Array.isArray(v)) as [string, (string | number | boolean)[]][];
  const constants = Object.entries(manifest.variables).filter(([, v]) => !Array.isArray(v)) as [string, string | number | boolean][];

  const size = axes.reduce((n, [, values]) => n * values.length, 1) * manifest.repeats;
  if (size > MAX_CELLS) {
    throw new ManifestError(`the grid has ${size} cells, over the limit of ${MAX_CELLS}; narrow a variable or lower repeats`);
  }

  const combos: Record<string, string | number | boolean>[] = [Object.fromEntries(constants)];
  const grown = axes.reduce<Record<string, string | number | boolean>[]>(
    (acc, [key, values]) => acc.flatMap((combo) => values.map((value) => ({ ...combo, [key]: value }))),
    combos,
  );

  const width = String(size - 1).length;
  const cells: Cell[] = [];
  for (const variables of grown) {
    for (let repeat = 0; repeat < manifest.repeats; repeat++) {
      const index = cells.length;
      const header: ExperimentHeader = experimentSchema.parse({
        name: manifest.name,
        cell: index,
        cells: size,
        manifest_sha256: digest,
        variables,
        ...(manifest.model !== undefined ? { model: manifest.model } : {}),
        ...(manifest.seed !== undefined ? { seed: manifest.seed + repeat } : {}),
        ...(manifest.repeats > 1 ? { repeat } : {}),
      });
      cells.push({
        index,
        id: `${manifest.name}-${String(index).padStart(width, "0")}`,
        goal: substitute(manifest.goal, variables, "goal"),
        criteria: manifest.criteria === undefined ? undefined : substitute(manifest.criteria, variables, "criteria"),
        header,
      });
    }
  }
  return cells;
}
