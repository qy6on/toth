import fs from "node:fs";
import path from "node:path";
import { decode, encode } from "@toon-format/toon";
import {
  ATLAS_RELATIVE_PATH,
  ATLAS_SCHEMA,
  CHANGES_RING,
  type AtlasDocument,
  type BuildOptions,
  type ChangeRow,
  type FileRow,
  type UpdateOptions,
} from "./types.js";
import { loadIgnorePatterns, shouldIndexFile } from "./ignore.js";
import {
  blobHash,
  diffNameStatus,
  dirtyNameStatus,
  getHead,
  getTree,
  isGitRepo,
  listTrackedFiles,
  short,
} from "./git.js";
import { detectPackages, enrichFile } from "./enrich.js";
import { createOpenAiProvider, enrichWithLlm } from "./llm.js";

export function atlasPath(root: string): string {
  return path.join(root, ATLAS_RELATIVE_PATH);
}

export function encodeAtlas(doc: AtlasDocument): string {
  // Shape for TOON tabular density: flat arrays of uniform objects.
  const payload = {
    meta: {
      schema: doc.meta.schema,
      generatedAt: doc.meta.generatedAt,
      head: short(doc.meta.head),
      tree: short(doc.meta.tree),
      ignore: doc.meta.ignore,
    },
    packages: doc.packages,
    files: doc.files,
    changes: doc.changes,
  };
  return encode(payload);
}

export function decodeAtlas(text: string): AtlasDocument {
  const raw = decode(text) as unknown as {
    meta: AtlasDocument["meta"];
    packages?: AtlasDocument["packages"];
    files?: AtlasDocument["files"];
    changes?: AtlasDocument["changes"];
  };
  return {
    meta: {
      schema: raw.meta?.schema ?? ATLAS_SCHEMA,
      generatedAt: raw.meta?.generatedAt ?? new Date().toISOString(),
      head: expandSha(raw.meta?.head ?? "0"),
      tree: expandSha(raw.meta?.tree ?? "0"),
      ignore: raw.meta?.ignore ?? [],
    },
    packages: raw.packages ?? [],
    files: raw.files ?? [],
    changes: raw.changes ?? [],
  };
}

function expandSha(s: string): string {
  // Keep short form as-is; callers compare with startsWith when needed.
  return s;
}

export function readAtlas(root: string): AtlasDocument | null {
  const p = atlasPath(root);
  if (!fs.existsSync(p)) return null;
  return decodeAtlas(fs.readFileSync(p, "utf8"));
}

export function writeAtlas(root: string, doc: AtlasDocument): string {
  const p = atlasPath(root);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const text = encodeAtlas(doc);
  fs.writeFileSync(p, text.endsWith("\n") ? text : text + "\n", "utf8");
  return p;
}

function collectPaths(root: string, opts: BuildOptions): { paths: string[]; ignore: string[] } {
  const ignore = loadIgnorePatterns(root, opts.ignoreExtra);
  const tracked = listTrackedFiles(root);
  const paths = tracked.filter((p) => shouldIndexFile(p, ignore, { all: opts.all }));
  return { paths, ignore };
}

async function maybeLlm(
  root: string,
  rows: FileRow[],
  opts: BuildOptions,
  force: boolean,
): Promise<FileRow[]> {
  if (!opts.llm && !opts.llmAll) return rows;
  if (!force && !opts.llm) return rows;
  const provider = createOpenAiProvider();
  if (!provider) {
    console.warn("toth: --llm set but OPENAI_API_KEY missing; keeping heuristic summaries");
    return rows;
  }
  return enrichWithLlm(root, rows, provider);
}

export async function buildAtlas(opts: BuildOptions): Promise<{ doc: AtlasDocument; path: string }> {
  const root = path.resolve(opts.root);
  if (!isGitRepo(root)) {
    throw new Error(`Not a git repository: ${root}`);
  }
  const { paths, ignore } = collectPaths(root, opts);
  let files = paths.map((p) => enrichFile(root, p));
  files = await maybeLlm(root, files, opts, Boolean(opts.llmAll || opts.llm));
  files.sort((a, b) => a.path.localeCompare(b.path));

  const doc: AtlasDocument = {
    meta: {
      schema: ATLAS_SCHEMA,
      generatedAt: new Date().toISOString(),
      head: getHead(root),
      tree: getTree(root),
      ignore: ignore.slice(0, 24),
    },
    packages: detectPackages(paths),
    files,
    changes: [],
  };
  const out = writeAtlas(root, doc);
  return { doc, path: out };
}

export async function updateAtlas(
  opts: UpdateOptions,
): Promise<{ doc: AtlasDocument; path: string; touched: number }> {
  const root = path.resolve(opts.root);
  const existing = readAtlas(root);
  if (!existing) {
    const built = await buildAtlas(opts);
    return { ...built, touched: built.doc.files.length };
  }

  const head = getHead(root);
  const from = existing.meta.head;
  const ignore = loadIgnorePatterns(root, opts.ignoreExtra);

  const status = [
    ...diffNameStatus(root, from, "HEAD"),
    ...(opts.worktree === false ? [] : dirtyNameStatus(root)),
  ];

  // Dedupe by path, last op wins
  const byPath = new Map<string, (typeof status)[number]>();
  for (const s of status) {
    if (!s.path || matchesAtlasSelf(s.path)) continue;
    if (!shouldIndexFile(s.path, ignore, { all: opts.all }) && s.op !== "D") continue;
    byPath.set(s.path, s);
  }

  const fileMap = new Map(existing.files.map((f) => [f.path, f]));
  const newChanges: ChangeRow[] = [];
  let touched = 0;
  const llmTargets: FileRow[] = [];

  for (const [p, st] of byPath) {
    const before = fileMap.get(p)?.blob ?? "0";
    if (st.op === "D") {
      fileMap.delete(p);
      newChanges.push({
        commit: short(head),
        path: p,
        op: "D",
        blobBefore: before,
        blobAfter: "0",
      });
      touched++;
      continue;
    }
    if (st.op === "R" && st.from) {
      const old = fileMap.get(st.from);
      if (old) fileMap.delete(st.from);
    }
    const row = enrichFile(root, p);
    fileMap.set(p, row);
    llmTargets.push(row);
    newChanges.push({
      commit: short(head),
      path: p,
      op: st.op === "R" ? "R" : before === "0" ? "A" : "M",
      blobBefore: before,
      blobAfter: row.blob || blobHash(root, p),
    });
    touched++;
  }

  let files = [...fileMap.values()];
  if (opts.llm && llmTargets.length) {
    const enriched = await maybeLlm(root, llmTargets, opts, true);
    const eMap = new Map(enriched.map((f) => [f.path, f]));
    files = files.map((f) => eMap.get(f.path) ?? f);
  }

  files.sort((a, b) => a.path.localeCompare(b.path));
  const changes = [...existing.changes, ...newChanges].slice(-CHANGES_RING);

  const doc: AtlasDocument = {
    meta: {
      schema: ATLAS_SCHEMA,
      generatedAt: new Date().toISOString(),
      head,
      tree: getTree(root),
      ignore: ignore.slice(0, 24),
    },
    packages: detectPackages(files.map((f) => f.path)),
    files,
    changes,
  };
  const out = writeAtlas(root, doc);
  return { doc, path: out, touched };
}

function matchesAtlasSelf(p: string): boolean {
  const norm = p.replace(/\\/g, "/");
  return (
    norm === ATLAS_RELATIVE_PATH ||
    norm === ".agent" ||
    norm.startsWith(".agent/") ||
    norm === ".atlasignore" ||
    norm === ".tothignore"
  );
}

export type StaleInfo = {
  stale: boolean;
  reason?: string;
  /** All dirty worktree paths (excluding atlas self). */
  dirtyTotal?: number;
  /** Dirty paths that are indexable and whose blob/membership disagrees with the atlas. */
  dirtyIndexed?: number;
};

/**
 * Soft-stale: a dirty worktree alone does not stale the atlas after `toth update`.
 * Stale when HEAD moved, or an indexable dirty path is missing / blob-mismatched / deleted-but-still-listed.
 */
export function isStale(root: string): StaleInfo {
  const doc = readAtlas(root);
  if (!doc) return { stale: true, reason: "missing atlas" };
  const head = getHead(root);
  if (!head.startsWith(doc.meta.head) && !doc.meta.head.startsWith(head.slice(0, doc.meta.head.length))) {
    if (short(head) !== short(doc.meta.head) && head !== doc.meta.head) {
      return { stale: true, reason: `head moved (${doc.meta.head} → ${short(head)})` };
    }
  }

  const ignore = loadIgnorePatterns(root);
  const dirty = dirtyNameStatus(root).filter((d) => !matchesAtlasSelf(d.path));
  const fileMap = new Map(doc.files.map((f) => [f.path.replace(/\\/g, "/"), f]));
  let dirtyIndexed = 0;

  for (const d of dirty) {
    const norm = d.path.replace(/\\/g, "/");
    if (d.op === "D") {
      if (fileMap.has(norm)) dirtyIndexed++;
      continue;
    }
    if (d.op === "R" && d.from) {
      const from = d.from.replace(/\\/g, "/");
      if (fileMap.has(from)) dirtyIndexed++;
    }
    if (!shouldIndexFile(norm, ignore)) continue;
    const row = fileMap.get(norm);
    if (!row) {
      dirtyIndexed++;
      continue;
    }
    const blob = blobHash(root, norm);
    if (blob !== "0" && blob !== row.blob) dirtyIndexed++;
  }

  if (dirtyIndexed > 0) {
    return {
      stale: true,
      reason: `${dirtyIndexed} indexed path(s) out of date (${dirty.length} dirty total)`,
      dirtyTotal: dirty.length,
      dirtyIndexed,
    };
  }
  return {
    stale: false,
    dirtyTotal: dirty.length,
    dirtyIndexed: 0,
    reason: dirty.length ? `${dirty.length} dirty path(s), atlas blobs current` : undefined,
  };
}

export function doctor(root: string): {
  git: boolean;
  atlas: boolean;
  stale: boolean;
  reason?: string;
  files: number;
  head?: string;
  dirtyTotal?: number;
  dirtyIndexed?: number;
} {
  const git = isGitRepo(root);
  const doc = readAtlas(root);
  const staleInfo = git ? isStale(root) : { stale: true, reason: "not a git repo" };
  return {
    git,
    atlas: Boolean(doc),
    stale: staleInfo.stale,
    reason: staleInfo.reason,
    files: doc?.files.length ?? 0,
    head: doc ? short(doc.meta.head) : undefined,
    dirtyTotal: staleInfo.dirtyTotal,
    dirtyIndexed: staleInfo.dirtyIndexed,
  };
}
