---
name: toth
description: >-
  Use the Toth repo atlas (.agent/repo.toon) before wide Grep. Build or update
  with the toth CLI when the atlas is missing or stale.
---

# Toth — read the atlas first

Toth maintains a git-synced [TOON](https://toonformat.dev/) map of the repository at `.agent/repo.toon`. Prefer it over sprawling search.

## Workflow

1. **Missing atlas** → tell the user to run `npx toth build` (or `npx toth init` then `build`) from the repo root. Do not invent a map.
2. **Atlas present** → for small repos, `Read` `.agent/repo.toon`; for large repos, run `npx toth query <needle>` (or read only the `packages` / matching rows) before repo-wide Grep. Do not paste a multi‑thousand-file atlas into every turn.
3. **After multi-file edits** → run `npx toth update` so blob hashes and the changes ring stay current.
4. **Stale?** → `npx toth doctor` (nonzero exit if missing/stale). Then `update` or `build`.

## Rules

- Never invent paths that are not in the atlas without verifying on disk.
- Use atlas `kind` / `role` / `summary` / `exports` to pick which files to open.
- Keep summaries short; do not paste the whole atlas into every turn if `query` answers the need.
- Optional LLM enrichment is `toth build --llm` / `toth update --llm` (needs `OPENAI_API_KEY`); heuristics alone are enough for navigation.

## Install (agents / humans)

- **CLI:** `npm i -g @toth/cli` or `npx toth …`
- **Cursor skill:** copy this folder to `~/.cursor/skills/toth` (or project `.cursor/skills/toth`)
- **Claude Code:** copy into the project's `.claude/skills/toth` or your user skills directory
