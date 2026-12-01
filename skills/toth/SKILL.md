---
name: toth
description: >-
  Use the Toth repo atlas (.agent/repo.toon) before wide Grep. Build or update
  with the toth CLI when the atlas is missing or stale.
---

# Toth — read the atlas first

Toth maintains a git-synced [TOON](https://toonformat.dev/) map of the repository at `.agent/repo.toon`. Prefer it over sprawling search.

## Workflow

1. **Missing atlas** → run `toth build` (or `toth init` then `build`) from the repo root yourself when you can. Do not invent a map. Prefer a local/workspace `toth` binary over `npx` when `npx` fails.
2. **Large / dirty repos** → run `toth doctor`. If `stale: true`, run `toth update` first. Soft-stale means dirty files alone are OK after a successful update (blobs current); only out-of-date indexed paths or a moved HEAD force refresh.
3. **Never paste the full atlas** on repos with thousands of files (~100k+ tokens). Always `toth query …`.
4. **After multi-file edits** → `toth update` so blobs and the changes ring stay current.
5. **Content / string literals** (e.g. `import postgres from`) → Grep. Atlas maps paths/exports/imports, not source text.

## Query (monorepo-safe)

Default match mode is **token** (word / path-segment) so `orm` does not hit `form`.

```bash
toth query sqlite --pkg server --kind db
toth query "channel events" --pkg server --kind test
toth query "sqlite|drizzle" --path-prefix server
toth query postgres --substr          # legacy includes()
toth query "plugin-store" --limit 20 --offset 0 --json
toth query "*" --kind migration --pkg server --limit 0
```

- `|` = OR, spaces = AND
- Check `# N file(s)` footer; if N > shown, page with `--offset` / `--limit` or use `--json`
- Prefer `--pkg`, `--path-prefix`, `--kind` before broad needles (`sqlite`, `drizzle`)

## Rules

- Never invent paths that are not in the atlas without verifying on disk.
- Use atlas `kind` / `role` / `summary` / `exports` / `imports` to pick which files to open.
- Optional LLM enrichment: `toth build --llm` / `toth update --llm` (`OPENAI_API_KEY`); heuristics are enough for navigation.

## Install (agents / humans)

- **CLI:** `npm i -g @toth/cli`, repo script `npm run toth — …`, or `node packages/cli/dist/bin.js` from a toth checkout
- **Cursor skill:** copy this folder to `~/.cursor/skills/toth` (or project `.cursor/skills/toth`)
- **Claude Code:** copy into the project's `.claude/skills/toth` or your user skills directory
