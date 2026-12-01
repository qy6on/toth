#!/usr/bin/env node
/**
 * Rough token/cost eval for Toth atlases.
 * Uses a chars/4 heuristic (OpenAI-ish).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { encode as toonEncode, decode as toonDecode } from "@toon-format/toon";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

function estTokens(text) {
  return Math.ceil(Buffer.byteLength(text, "utf8") / 4);
}

function usd(tokens, perMillion) {
  return (tokens / 1_000_000) * perMillion;
}

function loadAtlasPath() {
  const candidates = [
    process.argv[2],
    path.join(root, ".agent", "repo.toon"),
    path.join(root, "examples", "fixture-repo", ".agent", "repo.toon"),
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function rowsToToonSlice(files) {
  return toonEncode({
    files: files.map((f) => ({
      path: f.path,
      kind: f.kind,
      role: f.role,
      lang: f.lang,
      lines: f.lines,
      exports: f.exports,
      imports: f.imports,
      summary: f.summary,
    })),
  });
}

function pathListing(files) {
  return `Tracked files:\n${files.map((f) => f.path).join("\n")}\n`;
}

/** Simulate N exploratory Greps returning ~hitLines hits of ~hitChars each. */
function grepStorm(files, { greps = 8, hitLines = 40, hitChars = 120 } = {}) {
  const chunks = [];
  for (let g = 0; g < greps; g++) {
    chunks.push(`--- grep #${g + 1} ---`);
    for (let i = 0; i < hitLines; i++) {
      const f = files[(g * hitLines + i) % Math.max(files.length, 1)];
      const pathName = f?.path || `file-${i}.ts`;
      const pad = "x".repeat(Math.max(0, hitChars - pathName.length - 10));
      chunks.push(`${pathName}:${10 + i}: ${pad}`);
    }
  }
  return `Exploratory Grep session (no atlas):\n${chunks.join("\n")}\n`;
}

const atlasPath = loadAtlasPath();
if (!atlasPath) {
  console.error("No atlas found. Pass a path or run toth build first.");
  process.exit(1);
}

const toonText = fs.readFileSync(atlasPath, "utf8");
const doc = toonDecode(toonText);
const files = doc.files || [];
const asJson = JSON.stringify(doc, null, 2);
const asJsonCompact = JSON.stringify(doc);

const queryHits = files
  .filter((f) => /route|component|server|lib/i.test(`${f.path} ${f.kind} ${f.role}`))
  .slice(0, 25);
const querySlice =
  queryHits.length > 0 ? queryHits : files.slice(0, Math.min(25, files.length));

const inputPrice = Number(process.env.EVAL_INPUT_PER_MTOK || 0.15);
const turns = Number(process.env.EVAL_TURNS || 20);

const scenarios = [
  {
    name: "Full atlas TOON (load entire map)",
    tokens: estTokens(toonText),
    note: "Only practical for small repos; large repos should use query.",
  },
  {
    name: "Full atlas pretty JSON",
    tokens: estTokens(asJson),
  },
  {
    name: "Full atlas compact JSON",
    tokens: estTokens(asJsonCompact),
  },
  {
    name: "toth query slice (~25 rows, TOON)",
    tokens: estTokens(rowsToToonSlice(querySlice)),
    note: "Typical agent navigation load.",
  },
  {
    name: "Path listing (all paths, no metadata)",
    tokens: estTokens(pathListing(files)),
  },
  {
    name: "Exploratory Grep-storm (8×40 hits)",
    tokens: estTokens(grepStorm(files)),
    note: "Stand-in for multi-Grep exploration without an atlas.",
  },
];

console.log(`# Toth token eval`);
console.log(`atlas: ${atlasPath}`);
console.log(`files indexed: ${files.length}`);
console.log(
  `TOON bytes: ${Buffer.byteLength(toonText)} | JSON pretty: ${Buffer.byteLength(asJson)} | JSON compact: ${Buffer.byteLength(asJsonCompact)}`,
);
console.log(`pricing: $${inputPrice}/M input · ${turns} turns`);
console.log("");

const queryTok = scenarios.find((s) => s.name.startsWith("toth query")).tokens;
const grepTok = scenarios.find((s) => s.name.startsWith("Exploratory")).tokens;
const fullToon = scenarios[0].tokens;
const fullPretty = scenarios[1].tokens;

for (const s of scenarios) {
  const per = usd(s.tokens, inputPrice);
  console.log(`## ${s.name}`);
  console.log(`tokens≈${s.tokens}  $/turn≈$${per.toFixed(6)}  $/${turns}≈$${(per * turns).toFixed(4)}`);
  if (s.note) console.log(`note: ${s.note}`);
  console.log("");
}

const encSave = ((fullPretty - fullToon) / fullPretty) * 100;
const navSave = ((grepTok - queryTok) / grepTok) * 100;
const navUsd = usd(grepTok - queryTok, inputPrice) * turns;

console.log(`## Verdict`);
console.log(
  `- Encoding: TOON atlas is ~${encSave.toFixed(0)}% fewer tokens than pretty JSON for the same ${files.length} files.`,
);
console.log(
  `- Navigation: a query slice (~${querySlice.length} rows) vs an 8×40 Grep-storm saves ~${navSave.toFixed(0)}% tokens (~$${Math.max(navUsd, 0).toFixed(4)} over ${turns} turns at $${inputPrice}/M).`,
);
if (fullToon > 50_000) {
  console.log(
    `- Scale warning: full atlas ≈${fullToon} tokens — agents should Prefer \`toth query\` / package filters, not paste the whole file every turn.`,
  );
}
console.log(
  `- At higher input prices (e.g. $3/M), multiply $ figures by ${ (3 / inputPrice).toFixed(0) }×.`,
);
