import type { AtlasDocument, FileKind, FileRow, PackageRow } from "./types.js";

export type QueryMode = "token" | "substr" | "regex";

export interface QueryOptions {
  /** Default `token` — word/path-segment aware. `substr` is legacy includes(). */
  mode?: QueryMode;
  kind?: FileKind | FileKind[];
  /** Package top-level dir, e.g. `server`. */
  pkg?: string;
  /** Path must start with this prefix (slash-normalized). */
  pathPrefix?: string;
  limit?: number;
  offset?: number;
}

export interface QueryHit {
  file: FileRow;
  score: number;
}

export interface QueryResult {
  files: FileRow[];
  packages: PackageRow[];
  totalFiles: number;
  totalPackages: number;
  offset: number;
  limit: number;
}

const DEFAULT_LIMIT = 50;

/** Split `a|b c` → OR groups of AND tokens: [["a"],["b","c"]] is wrong; we want OR of alts, AND of words.
 *  Grammar: `|` separates OR alternatives; whitespace separates AND tokens within an alternative.
 */
export function parseNeedle(q: string): string[][] {
  const trimmed = q.trim();
  if (!trimmed) return [];
  return trimmed
    .split("|")
    .map((alt) =>
      alt
        .trim()
        .split(/\s+/)
        .map((t) => t.trim())
        .filter(Boolean),
    )
    .filter((alt) => alt.length > 0);
}

function normPath(p: string): string {
  return p.replace(/\\/g, "/");
}

function pathSegments(p: string): string[] {
  return normPath(p).split("/").filter(Boolean);
}

function fieldsOf(f: FileRow): string[] {
  return [f.path, f.kind, f.role, f.lang, f.exports, f.imports, f.summary];
}

function haystack(f: FileRow): string {
  return fieldsOf(f).join(" ").toLowerCase();
}

/** Whole-token / path-segment match — avoids `orm` ⊆ `form`. */
export function tokenMatches(hay: string, token: string, path: string): boolean {
  const t = token.toLowerCase();
  if (!t) return true;
  const segs = pathSegments(path).map((s) => s.toLowerCase());
  if (segs.includes(t)) return true;
  // basename without extension
  const base = segs[segs.length - 1] ?? "";
  const baseNoExt = base.replace(/\.[^.]+$/, "");
  if (baseNoExt === t || baseNoExt.startsWith(t + ".") || baseNoExt.endsWith("." + t)) {
    return true;
  }
  if (baseNoExt.includes("-" + t) || baseNoExt.includes(t + "-") || baseNoExt.includes("_" + t) || baseNoExt.includes(t + "_")) {
    return true;
  }
  // Word boundary on joined hay (exports, role, summary, imports)
  const escaped = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(^|[^a-z0-9_])${escaped}([^a-z0-9_]|$)`, "i");
  return re.test(hay);
}

function substrMatches(hay: string, token: string): boolean {
  return hay.includes(token.toLowerCase());
}

function fileMatchesMode(f: FileRow, alts: string[][], mode: QueryMode, re?: RegExp): boolean {
  if (mode === "regex") {
    if (!re) return false;
    return fieldsOf(f).some((field) => re.test(field));
  }
  if (alts.length === 0) return true;
  const hay = haystack(f);
  return alts.some((andTokens) =>
    andTokens.every((tok) =>
      mode === "substr" ? substrMatches(hay, tok) : tokenMatches(hay, tok, f.path),
    ),
  );
}

function scoreFile(f: FileRow, alts: string[][]): number {
  const path = normPath(f.path).toLowerCase();
  const segs = pathSegments(path);
  const exports = f.exports.toLowerCase().split(",").map((s) => s.trim());
  const imports = f.imports.toLowerCase().split(",").map((s) => s.trim());
  let best = 0;
  for (const andTokens of alts.length ? alts : [[]]) {
    let s = 0;
    for (const raw of andTokens) {
      const t = raw.toLowerCase();
      if (!t) continue;
      if (segs.includes(t)) s += 100;
      else if (path.includes("/" + t + "/") || path.startsWith(t + "/") || path.endsWith("/" + t)) s += 80;
      else if (path.includes(t)) s += 40;
      if (exports.includes(t)) s += 60;
      if (imports.includes(t)) s += 50;
      if (f.kind === t) s += 30;
      if (f.role.toLowerCase().includes(t)) s += 10;
    }
    best = Math.max(best, s);
  }
  // Prefer shorter paths slightly when scores tie (more specific files)
  return best * 1000 - path.length;
}

function filterKind(f: FileRow, kind?: FileKind | FileKind[]): boolean {
  if (!kind) return true;
  const set = Array.isArray(kind) ? kind : [kind];
  return set.includes(f.kind);
}

function filterPkg(f: FileRow, pkg?: string): boolean {
  if (!pkg) return true;
  const top = pathSegments(f.path)[0];
  return top === pkg.replace(/\\/g, "/").replace(/\/$/, "");
}

function filterPrefix(f: FileRow, pathPrefix?: string): boolean {
  if (!pathPrefix) return true;
  const pref = normPath(pathPrefix).replace(/^\.\//, "");
  const p = normPath(f.path);
  return p === pref || p.startsWith(pref.endsWith("/") ? pref : pref + "/");
}

export function queryAtlas(
  doc: AtlasDocument,
  q: string,
  opts: QueryOptions = {},
): QueryResult {
  const mode: QueryMode = opts.mode ?? "token";
  const matchAll = !q.trim() || q.trim() === "*" || q.trim() === ".";
  const alts = mode === "regex" || matchAll ? [] : parseNeedle(q);
  let re: RegExp | undefined;
  if (mode === "regex" && !matchAll) {
    try {
      re = new RegExp(q, "i");
    } catch {
      re = /$^/; // match nothing on bad regex
    }
  }

  const matched = doc.files.filter(
    (f) =>
      filterKind(f, opts.kind) &&
      filterPkg(f, opts.pkg) &&
      filterPrefix(f, opts.pathPrefix) &&
      fileMatchesMode(f, alts, mode, re),
  );

  const ranked: QueryHit[] = matched
    .map((file) => ({ file, score: scoreFile(file, alts) }))
    .sort((a, b) => b.score - a.score || a.file.path.localeCompare(b.file.path));

  const offset = Math.max(0, opts.offset ?? 0);
  const limit = Math.max(0, opts.limit ?? DEFAULT_LIMIT);
  const slice = ranked.slice(offset, offset + limit).map((h) => h.file);

  const packages = doc.packages.filter((p) => {
    if (opts.pkg && p.path !== opts.pkg) return false;
    if (mode === "regex" && re) {
      return re.test(p.path) || re.test(p.kind) || re.test(p.lang);
    }
    if (alts.length === 0) return true;
    const hay = [p.path, p.kind, p.lang].join(" ").toLowerCase();
    return alts.some((andTokens) =>
      andTokens.every((tok) =>
        mode === "substr"
          ? hay.includes(tok.toLowerCase())
          : tokenMatches(hay, tok, p.path),
      ),
    );
  });

  return {
    files: slice,
    packages,
    totalFiles: matched.length,
    totalPackages: packages.length,
    offset,
    limit,
  };
}
