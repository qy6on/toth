export const ATLAS_SCHEMA = 1 as const;
export const ATLAS_RELATIVE_PATH = ".agent/repo.toon";
/** Worktree-heavy monorepos can touch hundreds of paths per update. */
export const CHANGES_RING = 500;
export const SUMMARY_MAX = 120;
/** Max import specs stored per file (was 12 — too lossy for atlas query). */
export const IMPORTS_MAX = 24;
export const EXPORTS_MAX = 16;

export type FileKind =
  | "route"
  | "component"
  | "test"
  | "config"
  | "script"
  | "doc"
  | "schema"
  | "style"
  | "db"
  | "migration"
  | "other";

export type PackageKind = "web" | "api" | "lib" | "app" | "other";

export interface AtlasMeta {
  schema: typeof ATLAS_SCHEMA;
  generatedAt: string;
  head: string;
  tree: string;
  ignore: string[];
}

export interface PackageRow {
  path: string;
  kind: PackageKind;
  lang: string;
}

export interface FileRow {
  path: string;
  kind: FileKind;
  role: string;
  lang: string;
  lines: number;
  exports: string;
  imports: string;
  summary: string;
  blob: string;
  mtime: number;
}

export interface ChangeRow {
  commit: string;
  path: string;
  op: "A" | "M" | "D" | "R" | "T" | "U";
  blobBefore: string;
  blobAfter: string;
}

export interface AtlasDocument {
  meta: AtlasMeta;
  packages: PackageRow[];
  files: FileRow[];
  changes: ChangeRow[];
}

export interface BuildOptions {
  root: string;
  all?: boolean;
  llm?: boolean;
  llmAll?: boolean;
  ignoreExtra?: string[];
}

export interface UpdateOptions extends BuildOptions {
  /** When true, also include dirty worktree paths vs HEAD. Default true. */
  worktree?: boolean;
}
