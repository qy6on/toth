# Toth cost-reduction eval

## Question

How much can a coding agent save by using a Toth TOON atlas (and especially `toth query`) instead of stuffing exploratory Grep hits into context?

## Method

```bash
npx toth build --root <repo>
node scripts/eval-tokens.mjs <repo>/.agent/repo.toon
```

- Token estimate: `ceil(utf8_bytes / 4)` (rough; not a billed tokenizer).
- Default price: **$0.15 / M input** (`EVAL_INPUT_PER_MTOK` to override).
- Session length: **20 turns** (`EVAL_TURNS`).

| Scenario | Meaning |
|---|---|
| Full atlas TOON | Entire `.agent/repo.toon` |
| Full atlas JSON | Same data as pretty / compact JSON |
| **query slice** | ~25 matching rows as TOON (typical navigation) |
| Path listing | All paths, no metadata |
| Grep-storm | 8 greps × 40 hits × ~120 chars |

## Measured results (2026-12-01)

### Fixture (`examples/fixture-repo`, 7 files)

| Scenario | ≈Tokens | $/20 turns @ $0.15/M |
|---|---:|---:|
| Full TOON | 323 | $0.0010 |
| Pretty JSON | 697 | $0.0021 |
| Query slice | 105 | $0.0003 |
| Grep-storm | 9,322 | $0.0280 |

- **TOON vs pretty JSON:** ~**54%** fewer tokens for the same atlas.
- **Query vs Grep-storm:** ~**99%** fewer tokens (~$0.028 saved / 20 turns at $0.15/M; ~**$0.55** at $3/M).

### BunnyApp dogfood (2,963 files)

| Scenario | ≈Tokens | $/20 turns @ $0.15/M |
|---|---:|---:|
| Full TOON | 183,173 | $0.55 |
| Pretty JSON | 318,830 | $0.96 |
| Compact JSON | 252,000 | $0.76 |
| **Query slice (~25 rows)** | **1,350** | **$0.004** |
| Path listing | 28,415 | $0.085 |
| Grep-storm | 9,322 | $0.028 |

- **Encoding:** TOON is ~**43%** smaller than pretty JSON for the same 2,963-file map.
- **Navigation:** query slice vs Grep-storm saves ~**86%** tokens (~$0.024 / 20 turns at $0.15/M; ~**$0.48** at $3/M).
- **Scale rule:** do **not** paste the full 183k-token atlas every turn — use `toth query`.

## Honest limits

- `chars/4` ≠ provider billed tokens.
- Grep-storm is synthetic; real agents vary.
- Full-atlas load on huge monorepos is itself expensive — the skill tells agents to query first.
