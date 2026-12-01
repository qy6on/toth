import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseNeedle, queryAtlas, tokenMatches } from "./query.js";
import { ATLAS_SCHEMA, type AtlasDocument, type FileRow } from "./types.js";

function file(partial: Partial<FileRow> & Pick<FileRow, "path">): FileRow {
  return {
    kind: "other",
    role: "x",
    lang: "ts",
    lines: 1,
    exports: "",
    imports: "",
    summary: "",
    blob: "1",
    mtime: 1,
    ...partial,
  };
}

function doc(files: FileRow[]): AtlasDocument {
  return {
    meta: {
      schema: ATLAS_SCHEMA,
      generatedAt: "2026-12-01T00:00:00.000Z",
      head: "abc",
      tree: "def",
      ignore: [],
    },
    packages: [
      { path: "server", kind: "api", lang: "ts" },
      { path: "app", kind: "web", lang: "ts" },
    ],
    files,
    changes: [],
  };
}

describe("parseNeedle", () => {
  it("splits OR and AND", () => {
    assert.deepEqual(parseNeedle("sqlite|drizzle kit"), [["sqlite"], ["drizzle", "kit"]]);
  });
});

describe("tokenMatches", () => {
  it("does not match orm inside form", () => {
    assert.equal(tokenMatches("app/src/lib/form.ts form", "orm", "app/src/lib/form.ts"), false);
  });

  it("matches path segment orm", () => {
    assert.equal(
      tokenMatches("server/src/db/sqlite/orm.ts", "orm", "server/src/db/sqlite/orm.ts"),
      true,
    );
  });

  it("matches export word boundaries", () => {
    assert.equal(tokenMatches("exports queryAtlas, foo", "queryAtlas", "x.ts"), true);
  });
});

describe("queryAtlas", () => {
  const atlas = doc([
    file({
      path: "app/src/lib/form.ts",
      kind: "other",
      role: "app-lib-form",
      exports: "Form",
      summary: "form helper",
    }),
    file({
      path: "server/src/db/sqlite/orm.ts",
      kind: "db",
      role: "server-sqlite-orm",
      exports: "eq,sql",
      imports: "bun:sqlite",
      summary: "sqlite orm",
    }),
    file({
      path: "server/drizzle/0001_swift.sql",
      kind: "migration",
      role: "server-drizzle-0001",
      summary: "migration",
    }),
    file({
      path: "server/tests/plugin-store.integration.test.ts",
      kind: "test",
      role: "server-tests-plugin-store",
      summary: "Tests for plugin-store",
    }),
  ]);

  it("token mode avoids orm⊆form false positive", () => {
    const r = queryAtlas(atlas, "orm", { mode: "token" });
    assert.equal(r.totalFiles, 1);
    assert.equal(r.files[0]?.path, "server/src/db/sqlite/orm.ts");
  });

  it("substr mode still hits form for orm", () => {
    const r = queryAtlas(atlas, "orm", { mode: "substr", limit: 10 });
    assert.ok(r.totalFiles >= 2);
  });

  it("supports OR needles", () => {
    const r = queryAtlas(atlas, "orm|migration", { mode: "token" });
    assert.equal(r.totalFiles, 2);
  });

  it("filters by pkg, kind, path-prefix", () => {
    const r = queryAtlas(atlas, "", {
      mode: "token",
      pkg: "server",
      kind: "test",
      pathPrefix: "server/tests",
    });
    assert.equal(r.totalFiles, 1);
    assert.match(r.files[0]!.path, /plugin-store/);
  });

  it("paginates with totalFiles intact", () => {
    const r = queryAtlas(atlas, "server", { mode: "substr", limit: 1, offset: 0 });
    assert.equal(r.files.length, 1);
    assert.ok(r.totalFiles >= 3);
  });

  it("ranks path segment hits first", () => {
    const r = queryAtlas(atlas, "orm", { mode: "token" });
    assert.equal(r.files[0]?.path, "server/src/db/sqlite/orm.ts");
  });
});
