import path from "node:path";
import type { FileKind, FileRow, PackageKind, PackageRow } from "./types.js";
import { EXPORTS_MAX, IMPORTS_MAX, SUMMARY_MAX } from "./types.js";
import { blobHash, fileMtime, readFileText } from "./git.js";

const LANG_BY_EXT: Record<string, string> = {
  ts: "ts",
  tsx: "ts",
  js: "js",
  jsx: "js",
  mjs: "js",
  cjs: "js",
  py: "py",
  go: "go",
  rs: "rs",
  java: "java",
  kt: "kt",
  rb: "rb",
  php: "php",
  cs: "cs",
  md: "md",
  mdx: "md",
  json: "json",
  yaml: "yaml",
  yml: "yaml",
  toml: "toml",
  css: "css",
  scss: "css",
  html: "html",
  sql: "sql",
  sh: "sh",
  ps1: "ps1",
  graphql: "graphql",
  prisma: "prisma",
};

export function langOf(filePath: string): string {
  const ext = path.extname(filePath).slice(1).toLowerCase();
  return LANG_BY_EXT[ext] ?? (ext || "other");
}

export function kindOf(filePath: string): FileKind {
  const p = filePath.replace(/\\/g, "/").toLowerCase();
  const base = path.basename(p);
  if (/\.(test|spec)\./.test(base) || /\/__tests__\//.test(p) || /\/tests?\//.test(p)) {
    return "test";
  }
  if (
    /\/drizzle\/\d/.test(p) ||
    /\/migrations?\/\d/.test(p) ||
    /(^|\/)baseline\.sql$/.test(p) ||
    /(^|\/)migrate\.ts$/.test(p) ||
    /generate-baseline\.ts$/.test(p)
  ) {
    return "migration";
  }
  // DB runtime layer only — keep `db/schema/*` as schema and `*.sql` as migration/schema.
  if (
    !/\/schema\//.test(p) &&
    !/\.sql$/.test(p) &&
    (/(^|\/)db\/sqlite\//.test(p) ||
      /(^|\/)db\/(client|orm)\.ts$/.test(p) ||
      /(^|\/)sqlite\/(client|orm|migrate|smoke)\.ts$/.test(p) ||
      /(^|\/)orm\.ts$/.test(p))
  ) {
    return "db";
  }
  if (/\.(css|scss|sass|less)$/.test(p)) return "style";
  if (/\.(md|mdx|txt|rst)$/.test(p)) return "doc";
  if (
    /\/routes?\//.test(p) ||
    /\/pages?\//.test(p) ||
    /\.route\./.test(base) ||
    base.startsWith("route.")
  ) {
    return "route";
  }
  if (
    /\/components?\//.test(p) ||
    /\.(tsx|jsx)$/.test(p) ||
    /\/ui\//.test(p)
  ) {
    return "component";
  }
  if (
    /(^|\/)(schema|schemas)\//.test(p) ||
    /\.(prisma|graphql|gql|sql)$/.test(p) ||
    /drizzle/.test(p)
  ) {
    return "schema";
  }
  if (
    /(^|\/)scripts?\//.test(p) ||
    /\.(sh|ps1|bash)$/.test(p) ||
    base === "makefile"
  ) {
    return "script";
  }
  if (
    /(^|\/)(config|configs)\//.test(p) ||
    /\.config\./.test(base) ||
    /^(tsconfig|package|pyproject|cargo|go\.mod|docker|compose)/.test(base) ||
    base.endsWith(".json") ||
    base.endsWith(".yml") ||
    base.endsWith(".yaml") ||
    base.endsWith(".toml")
  ) {
    return "config";
  }
  return "other";
}

export function roleOf(filePath: string): string {
  const p = filePath.replace(/\\/g, "/");
  const parts = p.split("/").filter(Boolean);
  const top = parts[0] ?? "";
  const base = path.basename(p, path.extname(p));
  const parent = path.posix.basename(path.posix.dirname(p));
  const pkgPrefix =
    top && !top.startsWith(".") && parts.length > 1 && !top.includes(".")
      ? `${top}-`
      : "";
  // routes/_authed.tsx → auth-shell-ish
  if (/\/routes?\//.test(p) || /\/pages?\//.test(p)) {
    return slugify(pkgPrefix + base.replace(/^_/, "").replace(/\./g, "-")).slice(0, 48) || "route";
  }
  if (parent && parent !== "." && !["src", "lib", "app"].includes(parent)) {
    return slugify(`${pkgPrefix}${parent}-${base}`).slice(0, 48);
  }
  return slugify(pkgPrefix + base).slice(0, 48) || "file";
}

function slugify(s: string): string {
  return s
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
}

export function extractExportsImports(
  source: string,
  lang: string,
): { exports: string[]; imports: string[] } {
  const exports: string[] = [];
  const imports: string[] = [];
  if (!source) return { exports, imports };

  if (lang === "ts" || lang === "js") {
    for (const m of source.matchAll(
      /export\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|let|var|type|interface|enum)\s+([A-Za-z_$][\w$]*)/g,
    )) {
      if (m[1]) exports.push(m[1]);
    }
    for (const m of source.matchAll(/export\s+\{\s*([^}]+)\s*\}/g)) {
      for (const part of (m[1] ?? "").split(",")) {
        const name = part.trim().split(/\s+as\s+/).pop()?.trim();
        if (name && name !== "default") exports.push(name);
      }
    }
    for (const m of source.matchAll(
      /import\s+(?:type\s+)?(?:[\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g,
    )) {
      if (m[1]) imports.push(shortModule(m[1]));
    }
    for (const m of source.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      if (m[1]) imports.push(shortModule(m[1]));
    }
  } else if (lang === "py") {
    for (const m of source.matchAll(/^def\s+([A-Za-z_][\w]*)/gm)) {
      if (m[1] && !m[1].startsWith("_")) exports.push(m[1]);
    }
    for (const m of source.matchAll(/^class\s+([A-Za-z_][\w]*)/gm)) {
      if (m[1]) exports.push(m[1]);
    }
    for (const m of source.matchAll(/^(?:from\s+(\S+)\s+)?import\s+(\S+)/gm)) {
      imports.push(shortModule(m[1] || m[2] || ""));
    }
  }

  return {
    exports: unique(exports).slice(0, EXPORTS_MAX),
    imports: unique(imports).slice(0, IMPORTS_MAX),
  };
}

function shortModule(mod: string): string {
  if (mod.startsWith(".")) return mod.split("/").slice(0, 4).join("/");
  if (mod.startsWith("@")) return mod.split("/").slice(0, 2).join("/");
  return mod.split("/")[0] ?? mod;
}

function unique(xs: string[]): string[] {
  return [...new Set(xs.filter(Boolean))];
}

export function heuristicSummary(
  kind: FileKind,
  role: string,
  exportsList: string[],
): string {
  const top = exportsList.slice(0, 3).join(", ");
  let s: string;
  switch (kind) {
    case "route":
      s = `Route ${role}${top ? `; exports ${top}` : ""}`;
      break;
    case "component":
      s = `UI ${role}${top ? `; exports ${top}` : ""}`;
      break;
    case "test":
      s = `Tests for ${role}`;
      break;
    case "config":
      s = `Config ${role}`;
      break;
    case "schema":
      s = `Schema ${role}${top ? `; ${top}` : ""}`;
      break;
    case "script":
      s = `Script ${role}`;
      break;
    case "doc":
      s = `Docs ${role}`;
      break;
    case "style":
      s = `Styles ${role}`;
      break;
    default:
      s = `${role}${top ? `; exports ${top}` : ""}`;
  }
  return clampSummary(s);
}

export function clampSummary(s: string): string {
  const one = s.replace(/\s+/g, " ").trim();
  if (one.length <= SUMMARY_MAX) return one;
  return one.slice(0, SUMMARY_MAX - 1) + "…";
}

export function enrichFile(root: string, relPath: string): FileRow {
  const lang = langOf(relPath);
  const kind = kindOf(relPath);
  const role = roleOf(relPath);
  const text = readFileText(root, relPath);
  const lines = text ? text.split(/\r?\n/).length : 0;
  const { exports, imports } = extractExportsImports(text, lang);
  return {
    path: relPath.replace(/\\/g, "/"),
    kind,
    role,
    lang,
    lines,
    exports: exports.join(","),
    imports: imports.join(","),
    summary: heuristicSummary(kind, role, exports),
    blob: blobHash(root, relPath),
    mtime: fileMtime(root, relPath),
  };
}

export function detectPackages(files: string[]): PackageRow[] {
  const roots = new Map<string, PackageRow>();
  for (const f of files) {
    const norm = f.replace(/\\/g, "/");
    if (norm === "package.json" || norm.endsWith("/package.json")) {
      const dir = norm === "package.json" ? "." : path.posix.dirname(norm);
      if (dir === ".") continue;
      const top = dir.split("/")[0]!;
      if (!roots.has(top)) {
        roots.set(top, {
          path: top,
          kind: guessPackageKind(top),
          lang: "ts",
        });
      }
    }
  }
  // Fallback: top-level dirs that look like packages
  if (roots.size === 0) {
    for (const f of files) {
      const top = f.replace(/\\/g, "/").split("/")[0];
      if (!top || top.startsWith(".")) continue;
      if (["src", "lib", "docs", "scripts", "tests", "test"].includes(top)) continue;
      if (!roots.has(top) && files.some((x) => x.startsWith(top + "/"))) {
        roots.set(top, { path: top, kind: guessPackageKind(top), lang: "ts" });
      }
      if (roots.size >= 8) break;
    }
  }
  return [...roots.values()].sort((a, b) => a.path.localeCompare(b.path));
}

function guessPackageKind(name: string): PackageKind {
  const n = name.toLowerCase();
  if (/(^|-)(app|web|frontend|ui)$/.test(n) || n === "app") return "web";
  if (/(^|-)(api|server|backend)$/.test(n) || n === "server") return "api";
  if (/(^|-)(lib|core|sdk|pkg)$/.test(n)) return "lib";
  return "app";
}
