import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  extractExportsImports,
  heuristicSummary,
  kindOf,
  langOf,
  roleOf,
} from "./enrich.js";
import { encodeAtlas, decodeAtlas } from "./atlas.js";
import { ATLAS_SCHEMA } from "./types.js";
import { matchesIgnore, shouldIndexFile } from "./ignore.js";

describe("enrich", () => {
  it("detects route kind and role", () => {
    assert.equal(kindOf("app/src/routes/_authed.tsx"), "route");
    assert.equal(langOf("app/src/routes/_authed.tsx"), "ts");
    assert.match(roleOf("app/src/routes/_authed.tsx"), /authed/);
  });

  it("detects db and migration kinds", () => {
    assert.equal(kindOf("server/src/db/sqlite/orm.ts"), "db");
    assert.equal(kindOf("server/drizzle/0001_swift.sql"), "migration");
    assert.equal(kindOf("server/src/db/sqlite/baseline.sql"), "migration");
    assert.match(roleOf("server/src/db/sqlite/client.ts"), /^server-/);
  });

  it("extracts ts exports/imports", () => {
    const src = `
import { foo } from '@tanstack/react-router'
import bar from './local'
export function loader() {}
export const component = 1
export { helper as help }
`;
    const { exports, imports } = extractExportsImports(src, "ts");
    assert.ok(exports.includes("loader"));
    assert.ok(exports.includes("component"));
    assert.ok(imports.includes("@tanstack/react-router"));
  });

  it("clamps summary style", () => {
    const s = heuristicSummary("route", "authed", ["loader", "component"]);
    assert.ok(s.length <= 120);
    assert.match(s, /Route/);
  });
});

describe("ignore", () => {
  it("skips node_modules and binaries", () => {
    assert.equal(matchesIgnore("node_modules/x", ["node_modules"]), true);
    assert.equal(shouldIndexFile("photo.png", []), false);
    assert.equal(shouldIndexFile("src/a.ts", ["node_modules"]), true);
  });
});

describe("toon roundtrip", () => {
  it("encode/decode preserves files", () => {
    const doc = {
      meta: {
        schema: ATLAS_SCHEMA,
        generatedAt: "2026-12-01T00:00:00.000Z",
        head: "abcdef0123456789",
        tree: "deadbeefdeadbeef",
        ignore: ["node_modules", ".git"],
      },
      packages: [{ path: "app", kind: "web" as const, lang: "ts" }],
      files: [
        {
          path: "app/src/a.ts",
          kind: "other" as const,
          role: "a",
          lang: "ts",
          lines: 10,
          exports: "foo",
          imports: "bar",
          summary: "File a",
          blob: "111",
          mtime: 1,
        },
      ],
      changes: [],
    };
    const text = encodeAtlas(doc);
    assert.match(text, /files/);
    const back = decodeAtlas(text);
    assert.equal(back.files.length, 1);
    assert.equal(back.files[0]?.path, "app/src/a.ts");
    assert.equal(back.packages[0]?.path, "app");
  });
});
