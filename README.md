# Toth

**Git-synced [TOON](https://toonformat.dev/) repo atlas for AI coding agents.**

Agents read `.agent/repo.toon` once instead of burning tokens on blind Grep. Toth maps each file (kind, role, exports, imports, short summary, git blob) and incrementally refreshes from commits.

```bash
npx toth init
npx toth build
npx toth query route --pkg app
toth query "sqlite|orm" --pkg server --kind db --json
npx toth update
npx toth doctor
```

## Why

| Approach | What agents load | Cost shape |
|---|---|---|
| Grep storm | Repeated path hits + snippets | Grows every turn |
| Path dump | Flat file list | Cheap but blind |
| **Toth atlas (TOON)** | One compact map + open only what you need | Pay once per refresh |

TOON is Token-Oriented Object Notation — JSON data model, fewer tokens (tabular rows for uniform file records).

## Install

```bash
npm i -g @toth/cli
# or
npx toth build
```

Node 20+.

### Agent skill

Copy [`skills/toth`](./skills/toth) to:

- Cursor: `~/.cursor/skills/toth`
- Claude Code: `.claude/skills/toth`

## Atlas shape

Generated at `.agent/repo.toon`:

```toon
meta:
  schema: 1
  generatedAt: 2026-12-01T12:00:00.000Z
  head: abcdef0
  tree: deadbeef
  ignore[3]: node_modules,.git,dist
packages[1]{path,kind,lang}:
  app,web,ts
files[2]{path,kind,role,lang,lines,exports,imports,summary,blob,mtime}:
  src/routes/_authed.tsx,route,authed,ts,20,Route,@tanstack,Route authed; exports Route,abc,1700000000
  src/lib/math.ts,other,math,ts,8,"add,clamp",,math; exports add, clamp,def,1700000000
changes[0]{commit,path,op,blobBefore,blobAfter}:
```

Ignore via `.gitignore` semantics plus `.atlasignore`. Skip binaries/lockfiles by default (`--all` to include more).

## Commands

- `toth init` — stub `.agent/` + `.atlasignore`
- `toth build [--all] [--llm] [--llm-all] [--root <dir>]` — full scan
- `toth update [--llm]` — patch from `meta.head..HEAD` + dirty worktree
- `toth query <needle> [options]` — filter atlas rows (see below)
- `toth doctor` — git/atlas/staleness check (soft-stale: dirty OK if blobs match)

### Query options (large repos)

| Flag | Meaning |
|---|---|
| *(default)* / `--token` | Word / path-segment match (`orm` ≠ `form`) |
| `--substr` | Legacy substring `includes()` |
| `--regex` | Needle as `RegExp` |
| `--kind` | `route\|component\|test\|config\|script\|doc\|schema\|style\|db\|migration\|other` |
| `--pkg` | Top-level package directory |
| `--path-prefix` | Path prefix filter |
| `--limit` / `--offset` | Pagination (default limit 50; `0` = all) |
| `--json` | Structured result with `totalFiles` |

Needle: `|` = OR, spaces = AND. Always read the `# N file(s)` footer — the CLI pages results.

### Doctor soft-stale

On long-lived dirty branches, `doctor` no longer fails merely because paths are modified. After `toth update`, blobs are current → `stale: false` (reports `dirtyTotal`). Stale only when HEAD moved or an **indexable** dirty path is missing / blob-mismatched.

Optional LLM summaries (`--llm`) need `OPENAI_API_KEY` (and optional `OPENAI_BASE_URL`, `OPENAI_MODEL`). Heuristics work without a model.

## Cost eval

```bash
npm run eval:tokens
node scripts/eval-tokens.mjs path/to/.agent/repo.toon
```

Dogfood on a ~3k-file app (BunnyApp):

- **TOON vs pretty JSON:** ~**43%** fewer tokens for the same atlas.
- **`toth query` (~25 rows) vs Grep-storm:** ~**86%** fewer tokens for navigation context.
- Full atlas ≈183k tokens — agents should **query**, not re-paste the whole map every turn.

Details: [EVAL.md](./EVAL.md).

## Monorepo

- `@toth/core` — scanner, enrichers, TOON codec
- `@toth/cli` — `toth` binary
- `examples/fixture-repo` — demo tree
- `skills/toth` — agent instructions

```bash
npm install
npm run build
npm test
node packages/cli/dist/bin.js build --root examples/fixture-repo
```

## License

MIT
