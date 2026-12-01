#!/usr/bin/env node
import path from "node:path";
import {
  ATLAS_RELATIVE_PATH,
  buildAtlas,
  doctor,
  queryAtlas,
  readAtlas,
  updateAtlas,
  type FileKind,
  type QueryMode,
} from "@toth/core";

function usage(): never {
  console.log(`toth — git-synced TOON repo atlas for AI agents

Usage:
  toth init                 Create .agent/ + .atlasignore stub
  toth build [--all] [--llm] [--llm-all] [--root <dir>]
  toth update [--all] [--llm] [--root <dir>]
  toth query <needle> [options]
  toth doctor [--root <dir>]

Query options:
  --token          Word/path-segment match (default; avoids orm⊆form)
  --substr         Legacy substring includes()
  --regex          Treat needle as RegExp
  --kind <k>       Filter kind: route|component|test|config|script|doc|schema|style|db|migration|other
  --pkg <name>     Top-level package dir (e.g. server)
  --path-prefix <p> Path must start with p
  --limit <n>      Max file rows to print (default 50; 0 = all)
  --offset <n>     Skip first n matches (default 0)
  --json           Machine-readable JSON (full page + totals)
  --root <dir>

Needle tips:
  Use | for OR, spaces for AND:  sqlite|drizzle   channel events
  Prefer --pkg / --path-prefix / --kind on large monorepos.
  Check the "# N file(s)" footer — CLI pages at --limit.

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

function parseIntOpt(args: string[], name: string, fallback: number): number {
  const raw = getOpt(args, name);
  if (raw === undefined) return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : fallback;
}

const KINDS = new Set<FileKind>([
  "route",
  "component",
  "test",
  "config",
  "script",
  "doc",
  "schema",
  "style",
  "db",
  "migration",
  "other",
]);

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
        `# Agent atlas\n\nRun \`npx toth build\` to generate \`${ATLAS_RELATIVE_PATH}\`.\nAgents should query that atlas before wide Grep — never paste the full file on large repos.\n`,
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
      console.error("usage: toth query <needle> [--token|--substr|--regex] [--kind k] [--pkg p] [--path-prefix p] [--limit n] [--offset n] [--json]");
      process.exit(1);
    }
    const doc = readAtlas(root);
    if (!doc) {
      console.error(`missing ${ATLAS_RELATIVE_PATH} — run: toth build`);
      process.exit(2);
    }

    let mode: QueryMode = "token";
    if (getFlag(argv, "--substr")) mode = "substr";
    if (getFlag(argv, "--regex")) mode = "regex";
    if (getFlag(argv, "--token")) mode = "token";

    const kindRaw = getOpt(argv, "--kind");
    let kind: FileKind | undefined;
    if (kindRaw) {
      if (!KINDS.has(kindRaw as FileKind)) {
        console.error(`unknown --kind ${kindRaw}`);
        process.exit(1);
      }
      kind = kindRaw as FileKind;
    }

    const limitFlag = getOpt(argv, "--limit");
    const limit = limitFlag === undefined ? 50 : parseIntOpt(argv, "--limit", 50);
    const offset = parseIntOpt(argv, "--offset", 0);
    const asJson = getFlag(argv, "--json");

    const result = queryAtlas(doc, needle, {
      mode,
      kind,
      pkg: getOpt(argv, "--pkg"),
      pathPrefix: getOpt(argv, "--path-prefix"),
      limit: limit === 0 ? Number.MAX_SAFE_INTEGER : limit,
      offset,
    });

    if (asJson) {
      console.log(
        JSON.stringify(
          {
            needle,
            mode,
            offset: result.offset,
            limit: result.limit === Number.MAX_SAFE_INTEGER ? 0 : result.limit,
            totalFiles: result.totalFiles,
            totalPackages: result.totalPackages,
            packages: result.packages,
            files: result.files.map((f) => ({
              path: f.path,
              kind: f.kind,
              role: f.role,
              lang: f.lang,
              exports: f.exports,
              imports: f.imports,
              summary: f.summary,
              lines: f.lines,
            })),
          },
          null,
          2,
        ),
      );
      return;
    }

    for (const p of result.packages) console.log(`pkg\t${p.path}\t${p.kind}\t${p.lang}`);
    for (const f of result.files) {
      console.log(`${f.path}\t${f.kind}\t${f.role}\t${f.summary}`);
    }
    const shown = result.files.length;
    const more =
      result.totalFiles > offset + shown
        ? ` (showing ${offset + 1}-${offset + shown}; use --offset / --limit / --json)`
        : "";
    console.log(`# ${result.totalFiles} file(s), ${result.totalPackages} package(s)${more}`);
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
