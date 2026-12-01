#!/usr/bin/env node
import path from "node:path";
import {
  ATLAS_RELATIVE_PATH,
  buildAtlas,
  doctor,
  queryAtlas,
  readAtlas,
  updateAtlas,
} from "@toth/core";

function usage(): never {
  console.log(`toth — git-synced TOON repo atlas for AI agents

Usage:
  toth init                 Create .agent/ + .atlasignore stub
  toth build [--all] [--llm] [--llm-all] [--root <dir>]
  toth update [--all] [--llm] [--root <dir>]
  toth query <needle> [--root <dir>]
  toth doctor [--root <dir>]

Env for --llm:
  OPENAI_API_KEY, OPENAI_BASE_URL?, OPENAI_MODEL? (default gpt-4o-mini)
`);
  process.exit(1);
}

function getFlag(args: string[], name: string): boolean {
  return args.includes(name);
}

function getOpt(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  if (i >= 0) return args[i + 1];
  return undefined;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  if (!cmd || cmd === "-h" || cmd === "--help") usage();

  const root = path.resolve(getOpt(argv, "--root") || process.cwd());
  const all = getFlag(argv, "--all");
  const llm = getFlag(argv, "--llm");
  const llmAll = getFlag(argv, "--llm-all");

  if (cmd === "init") {
    const fs = await import("node:fs");
    const agentDir = path.join(root, ".agent");
    fs.mkdirSync(agentDir, { recursive: true });
    const ignore = path.join(root, ".atlasignore");
    if (!fs.existsSync(ignore)) {
      fs.writeFileSync(
        ignore,
        `# Extra ignore patterns for Toth (gitignore-style)\n*.min.js\ncoverage/\n`,
        "utf8",
      );
    }
    const readme = path.join(agentDir, "README.md");
    if (!fs.existsSync(readme)) {
      fs.writeFileSync(
        readme,
        `# Agent atlas\n\nRun \`npx toth build\` to generate \`${ATLAS_RELATIVE_PATH}\`.\nAgents should read that file before wide Grep.\n`,
        "utf8",
      );
    }
    console.log(`initialized ${agentDir}`);
    console.log(`next: npx toth build`);
    return;
  }

  if (cmd === "build") {
    const { path: out, doc } = await buildAtlas({ root, all, llm, llmAll });
    console.log(`wrote ${out}`);
    console.log(`files=${doc.files.length} packages=${doc.packages.length} head=${doc.meta.head.slice(0, 7)}`);
    return;
  }

  if (cmd === "update") {
    const { path: out, doc, touched } = await updateAtlas({ root, all, llm, worktree: true });
    console.log(`wrote ${out}`);
    console.log(`touched=${touched} files=${doc.files.length} changes=${doc.changes.length}`);
    return;
  }

  if (cmd === "query") {
    const needle = argv[1];
    if (!needle || needle.startsWith("-")) {
      console.error("usage: toth query <needle>");
      process.exit(1);
    }
    const doc = readAtlas(root);
    if (!doc) {
      console.error(`missing ${ATLAS_RELATIVE_PATH} — run: toth build`);
      process.exit(2);
    }
    const { files, packages } = queryAtlas(doc, needle);
    for (const p of packages) console.log(`pkg\t${p.path}\t${p.kind}\t${p.lang}`);
    for (const f of files.slice(0, 50)) {
      console.log(`${f.path}\t${f.kind}\t${f.role}\t${f.summary}`);
    }
    console.log(`# ${files.length} file(s), ${packages.length} package(s)`);
    return;
  }

  if (cmd === "doctor") {
    const d = doctor(root);
    console.log(JSON.stringify(d, null, 2));
    process.exit(d.git && d.atlas && !d.stale ? 0 : 1);
  }

  usage();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
