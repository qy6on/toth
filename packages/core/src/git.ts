import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

function git(root: string, args: string[], opts?: { trim?: boolean }): string {
  const raw = execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
  // Do not trim porcelain/status output — a leading space is part of XY codes (e.g. " M path").
  if (opts?.trim === false) return raw.replace(/\n$/, "").replace(/\r\n$/, "");
  return raw.trim();
}

export function isGitRepo(root: string): boolean {
  try {
    git(root, ["rev-parse", "--is-inside-work-tree"]);
    return true;
  } catch {
    return false;
  }
}

export function getHead(root: string): string {
  try {
    return git(root, ["rev-parse", "HEAD"]);
  } catch {
    return "0000000000000000000000000000000000000000";
  }
}

export function getTree(root: string): string {
  try {
    return git(root, ["rev-parse", "HEAD^{tree}"]);
  } catch {
    return "0000000000000000000000000000000000000000";
  }
}

export function listTrackedFiles(root: string): string[] {
  try {
    const out = git(root, ["ls-files", "-z"]);
    if (!out) return [];
    return out.split("\0").filter(Boolean);
  } catch {
    return walkFallback(root);
  }
}

function walkFallback(root: string, dir = root, acc: string[] = []): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const e of entries) {
    if (e.name === ".git" || e.name === "node_modules") continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) walkFallback(root, abs, acc);
    else if (e.isFile()) acc.push(path.relative(root, abs).replace(/\\/g, "/"));
  }
  return acc;
}

export function blobHash(root: string, relPath: string): string {
  try {
    return git(root, ["hash-object", relPath]);
  } catch {
    return "0";
  }
}

export function fileMtime(root: string, relPath: string): number {
  try {
    return Math.floor(fs.statSync(path.join(root, relPath)).mtimeMs / 1000);
  } catch {
    return 0;
  }
}

export function readFileText(root: string, relPath: string, maxBytes = 200_000): string {
  try {
    const buf = fs.readFileSync(path.join(root, relPath));
    if (buf.includes(0)) return "";
    return buf.subarray(0, maxBytes).toString("utf8");
  } catch {
    return "";
  }
}

export interface NameStatus {
  op: "A" | "M" | "D" | "R" | "T" | "U";
  path: string;
  from?: string;
}

export function diffNameStatus(root: string, fromRev: string, toRev = "HEAD"): NameStatus[] {
  try {
    const out = git(root, ["diff", "--name-status", "-z", `${fromRev}..${toRev}`]);
    if (!out) return [];
    return parseNameStatusZ(out);
  } catch {
    return [];
  }
}

export function dirtyNameStatus(root: string): NameStatus[] {
  try {
    // Prefer line-based porcelain (avoids brittle -z splitting across git versions).
    const out = git(root, ["status", "--porcelain=v1", "--untracked-files=normal"], {
      trim: false,
    });
    if (!out.trim()) return [];
    const rows: NameStatus[] = [];
    for (const line of out.split(/\r?\n/)) {
      if (line.length < 4) continue;
      const xy = line.slice(0, 2);
      const rest = line.slice(3);
      if (xy[0] === "R" || xy[0] === "C" || xy[1] === "R" || xy[1] === "C") {
        const [fromRaw, toRaw] = rest.split(" -> ");
        const from = (fromRaw ?? "").trim().replace(/\\/g, "/");
        const to = (toRaw ?? from).trim().replace(/\\/g, "/");
        rows.push({ op: "R", path: to, from });
        continue;
      }
      const p = rest.trim().replace(/\\/g, "/").replace(/^"(.*)"$/, "$1");
      if (!p) continue;
      if (xy.includes("D")) rows.push({ op: "D", path: p });
      else if (xy === "??" || xy.includes("A")) rows.push({ op: "A", path: p });
      else rows.push({ op: "M", path: p });
    }
    return rows;
  } catch {
    return [];
  }
}

function parseNameStatusZ(out: string): NameStatus[] {
  const parts = out.split("\0").filter(Boolean);
  const rows: NameStatus[] = [];
  for (let i = 0; i < parts.length; i++) {
    const token = parts[i]!;
    const opChar = token[0];
    if (opChar === "R" || opChar === "C") {
      // git -z: R100\0old\0new (or C…)
      const status = token;
      const from = parts[++i] ?? "";
      const to = parts[++i] ?? from;
      rows.push({
        op: status.startsWith("R") ? "R" : "M",
        path: to.replace(/\\/g, "/"),
        from: from.replace(/\\/g, "/"),
      });
    } else {
      // STATUS\tpath or STATUS path — with -z it's often "M\0path" so token may be just status
      if (token.length === 1 && "AMDTRU".includes(token)) {
        const p = (parts[++i] ?? "").replace(/\\/g, "/");
        rows.push({ op: token as NameStatus["op"], path: p });
      } else {
        const m = token.match(/^([AMDTRU])\t?(.*)$/);
        if (m) {
          rows.push({
            op: m[1] as NameStatus["op"],
            path: (m[2] || "").replace(/\\/g, "/"),
          });
        }
      }
    }
  }
  return rows.filter((r) => r.path);
}

export function short(sha: string, n = 7): string {
  return sha.slice(0, n);
}
