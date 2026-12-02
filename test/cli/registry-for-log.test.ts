import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultRegistryPath, registryPathForLog } from "../../src/cli/shared";

const made: string[] = [];
function tmp(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "roomyx-reg-")));
  made.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("registryPathForLog", () => {
  test("uses the nearest .roomyx above the log, not the working directory", () => {
    const project = tmp();
    mkdirSync(join(project, ".roomyx", "rooms", "logs"), { recursive: true });
    const log = join(project, ".roomyx", "rooms", "logs", "room.jsonl");
    expect(registryPathForLog(log)).toBe(join(project, ".roomyx", "rooms", "registry.json"));
  });

  test("finds a .roomyx several directories up", () => {
    const project = tmp();
    mkdirSync(join(project, ".roomyx"), { recursive: true });
    mkdirSync(join(project, "a", "b"), { recursive: true });
    expect(registryPathForLog(join(project, "a", "b", "room.jsonl"))).toBe(
      join(project, ".roomyx", "rooms", "registry.json"),
    );
  });

  test("falls back to the working directory when no .roomyx is above the log", () => {
    const bare = tmp();
    expect(registryPathForLog(join(bare, "room.jsonl"))).toBe(defaultRegistryPath());
  });
});
