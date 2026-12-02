/**
 * Builds the Claude Code plugin in `plugin/` from the sources it ships.
 *
 *   bun scripts/build-plugin.ts           write plugin/.claude-plugin/plugin.json and plugin/skills/
 *   bun scripts/build-plugin.ts --check   exit 1 if either differs from what would be written
 *
 * The skill and the persona library live once, under `src/bundled-*`, because
 * the npm package and `roomyx skills sync` ship them from there. The plugin
 * needs its own copy inside `plugin/` (a plugin path may not leave the plugin
 * root), so the copy is generated and `--check` keeps it from drifting.
 * `plugin/commands/` and `plugin/assets/` are hand-written and not touched.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const root = join(import.meta.dir, "..");
const pluginRoot = join(root, "plugin");
const skillTarget = join(pluginRoot, "skills", "startup-room");
const repo = "https://github.com/MrCipherSmith/roomyx";

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? filesUnder(full) : [full];
  });
}

function expected(): Map<string, string> {
  const out = new Map<string, string>();
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string };
  const manifest = {
    name: "roomyx",
    displayName: "roomyx",
    version: pkg.version,
    description:
      "Run a room of persona subagents that debate toward a stated goal: one dispatcher, an append-only log, a shared protocol, a model poll per group, a live terminal view, and a closing report.",
    author: { name: "MrCipherSmith", url: "https://github.com/MrCipherSmith" },
    homepage: `${repo}#readme`,
    repository: repo,
    license: "MIT",
    keywords: ["multi-agent", "personas", "subagents", "debate", "review", "brainstorm"],
    icon: "./assets/icon.png",
    documentationUrl: `${repo}#readme`,
    supportUrl: `${repo}/issues`,
    privacyPolicyUrl: `${repo}/blob/main/docs/PRIVACY.md`,
    termsOfServiceUrl: `${repo}/blob/main/docs/TERMS.md`,
  };
  out.set(join(pluginRoot, ".claude-plugin", "plugin.json"), JSON.stringify(manifest, null, 2) + "\n");

  const skillSource = join(root, "src", "bundled-skills", "startup-room");
  for (const file of filesUnder(skillSource)) {
    out.set(join(skillTarget, relative(skillSource, file)), readFileSync(file, "utf8"));
  }
  const personaSource = join(root, "src", "bundled-personas");
  for (const file of filesUnder(personaSource)) {
    out.set(join(skillTarget, "personas", relative(personaSource, file)), readFileSync(file, "utf8"));
  }
  return out;
}

function onDisk(): Set<string> {
  const files = new Set<string>();
  if (existsSync(skillTarget)) for (const f of filesUnder(skillTarget)) files.add(f);
  const manifest = join(pluginRoot, ".claude-plugin", "plugin.json");
  if (existsSync(manifest)) files.add(manifest);
  return files;
}

const want = expected();
if (process.argv.includes("--check")) {
  const problems: string[] = [];
  for (const [path, content] of want) {
    if (!existsSync(path)) problems.push(`missing  ${relative(root, path)}`);
    else if (readFileSync(path, "utf8") !== content) problems.push(`differs  ${relative(root, path)}`);
  }
  for (const path of onDisk()) if (!want.has(path)) problems.push(`extra    ${relative(root, path)}`);
  if (problems.length > 0) {
    console.error(`plugin/ is out of date with its sources. Run \`bun scripts/build-plugin.ts\`.\n${problems.join("\n")}`);
    process.exit(1);
  }
  console.log(`plugin/ matches its sources (${want.size} files).`);
} else {
  rmSync(skillTarget, { recursive: true, force: true });
  for (const [path, content] of want) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  console.log(`Wrote ${want.size} files under plugin/.`);
}
