import fs from "node:fs";
import path from "node:path";

const DEFAULT_IGNORE = [
  "node_modules",
  ".git",
  "dist",
  "build",
  "coverage",
  ".next",
  ".turbo",
  ".cache",
  "out",
  ".agent",
  "*.min.js",
  "*.map",
  "pnpm-lock.yaml",
  "package-lock.json",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
  "*.sqlite",
  "*.sqlite-*",
  "*.log",
  ".DS_Store",
];

const BINARY_EXT = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "ico",
  "pdf",
  "zip",
  "gz",
  "tgz",
  "woff",
  "woff2",
  "ttf",
  "eot",
  "mp4",
  "mp3",
  "wasm",
  "exe",
  "dll",
  "so",
  "dylib",
  "bin",
  "parquet",
  "db",
]);

function readIgnoreFile(file: string, patterns: string[]): void {
  if (!fs.existsSync(file)) return;
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const t = line.trim();
    // Negation (!…) needs a real gitignore engine; skip rather than mis-apply.
    if (!t || t.startsWith("#") || t.startsWith("!")) continue;
    patterns.push(t);
  }
}

export function loadIgnorePatterns(root: string, extra: string[] = []): string[] {
  const patterns = [...DEFAULT_IGNORE, ...extra];
  // Pull common .gitignore entries so atlas defaults track the repo's own noise.
  readIgnoreFile(path.join(root, ".gitignore"), patterns);
  for (const name of [".atlasignore", ".tothignore"]) {
    readIgnoreFile(path.join(root, name), patterns);
  }
  return patterns;
}

export function isProbablyBinary(filePath: string): boolean {
  const ext = path.extname(filePath).slice(1).toLowerCase();
  return BINARY_EXT.has(ext);
}

/** Minimal gitignore-style matcher for common cases (prefix, suffix *, exact). */
export function matchesIgnore(relPath: string, patterns: string[]): boolean {
  const norm = relPath.replace(/\\/g, "/");
  const parts = norm.split("/");
  for (const raw of patterns) {
    const p = raw.replace(/\\/g, "/").replace(/^\.\//, "");
    if (!p) continue;
    if (p.endsWith("/")) {
      const dir = p.slice(0, -1);
      if (norm === dir || norm.startsWith(dir + "/") || parts.includes(dir)) return true;
      continue;
    }
    if (p.startsWith("*.")) {
      const ext = p.slice(1);
      if (norm.endsWith(ext)) return true;
      continue;
    }
    if (p.includes("*")) {
      const re = new RegExp(
        "^" +
          p
            .split("*")
            .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
            .join(".*") +
          "$",
      );
      if (re.test(norm) || parts.some((part) => re.test(part))) return true;
      continue;
    }
    if (norm === p || norm.startsWith(p + "/") || parts.includes(p)) return true;
  }
  return false;
}

export function shouldIndexFile(
  relPath: string,
  patterns: string[],
  opts: { all?: boolean } = {},
): boolean {
  if (matchesIgnore(relPath, patterns)) return false;
  if (opts.all) return true;
  if (isProbablyBinary(relPath)) return false;
  return true;
}
