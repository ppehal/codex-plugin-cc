import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

import { makeTempDir, run } from "./helpers.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(ROOT, "scripts", "bump-version.mjs");

function writeJson(filePath, json) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(json, null, 2)}\n`);
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function makeVersionFixture() {
  const root = makeTempDir();

  writeJson(path.join(root, "package.json"), {
    name: "@openai/codex-plugin-cc",
    version: "1.0.2"
  });
  writeJson(path.join(root, "package-lock.json"), {
    name: "@openai/codex-plugin-cc",
    version: "1.0.2",
    lockfileVersion: 3,
    packages: {
      "": {
        name: "@openai/codex-plugin-cc",
        version: "1.0.2"
      }
    }
  });
  writeJson(path.join(root, "plugins", "codex", ".claude-plugin", "plugin.json"), {
    name: "codex",
    version: "1.0.2"
  });
  writeJson(path.join(root, ".claude-plugin", "marketplace.json"), {
    metadata: {
      version: "1.0.2"
    },
    plugins: [
      {
        name: "codex",
        version: "1.0.2"
      }
    ]
  });

  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "docs", "managed-fork.md"),
    "Version `1.0.2` identifies this fork's changes.\nUse `<tag>` such as `v1.0.2`:\nTags before `v1.0.2` lack the patch.\n"
  );
  fs.writeFileSync(
    path.join(root, "README.md"),
    "```bash\n/plugin marketplace add ppehal/codex-plugin-cc#v1.0.2\n```\n"
  );

  return root;
}

test("bump-version updates every release manifest", () => {
  const root = makeVersionFixture();

  const result = run("node", [SCRIPT, "--root", root, "1.2.3"], {
    cwd: ROOT
  });

  assert.equal(result.status, 0, result.stderr);
  assert.equal(readJson(path.join(root, "package.json")).version, "1.2.3");
  assert.equal(readJson(path.join(root, "package-lock.json")).version, "1.2.3");
  assert.equal(readJson(path.join(root, "package-lock.json")).packages[""].version, "1.2.3");
  assert.equal(readJson(path.join(root, "plugins", "codex", ".claude-plugin", "plugin.json")).version, "1.2.3");
  assert.equal(readJson(path.join(root, ".claude-plugin", "marketplace.json")).metadata.version, "1.2.3");
  assert.equal(readJson(path.join(root, ".claude-plugin", "marketplace.json")).plugins[0].version, "1.2.3");
});

test("bump-version updates current-version references in the documents and keeps historical ones", () => {
  const root = makeVersionFixture();

  const result = run("node", [SCRIPT, "--root", root, "1.2.3-ppehal.4"], { cwd: ROOT });

  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    fs.readFileSync(path.join(root, "docs", "managed-fork.md"), "utf8"),
    "Version `1.2.3-ppehal.4` identifies this fork's changes.\nUse `<tag>` such as `v1.2.3-ppehal.4`:\nTags before `v1.0.2` lack the patch.\n"
  );
  assert.equal(
    fs.readFileSync(path.join(root, "README.md"), "utf8"),
    "```bash\n/plugin marketplace add ppehal/codex-plugin-cc#v1.2.3-ppehal.4\n```\n"
  );
  assert.equal(run("node", [SCRIPT, "--root", root, "--check"], { cwd: ROOT }).status, 0);
});

test("bump-version check mode reports stale document versions", () => {
  const root = makeVersionFixture();
  for (const file of ["README.md", "docs/managed-fork.md"]) {
    const filePath = path.join(root, file);
    fs.writeFileSync(filePath, fs.readFileSync(filePath, "utf8").replaceAll("1.0.2", "1.0.1"));
  }

  const result = run("node", [SCRIPT, "--root", root, "--check"], { cwd: ROOT });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /docs\/managed-fork\.md fork version: expected 1\.0\.2, found 1\.0\.1/);
  assert.match(result.stderr, /docs\/managed-fork\.md example install tag: expected 1\.0\.2, found 1\.0\.1/);
  assert.match(result.stderr, /README\.md install tag: expected 1\.0\.2, found 1\.0\.1/);
});

test("bump-version writes nothing when a document reference is missing", () => {
  const root = makeVersionFixture();
  fs.writeFileSync(path.join(root, "README.md"), "No install command.\n");

  const result = run("node", [SCRIPT, "--root", root, "1.2.3"], { cwd: ROOT });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Could not find the install tag in README\.md/);
  assert.equal(readJson(path.join(root, "package.json")).version, "1.0.2");
});

test("repository version metadata and documents are in sync", () => {
  const result = run("node", [SCRIPT, "--check"], { cwd: ROOT });
  assert.equal(result.status, 0, result.stderr);
});

test("bump-version check mode reports stale metadata", () => {
  const root = makeVersionFixture();
  writeJson(path.join(root, "package.json"), {
    name: "@openai/codex-plugin-cc",
    version: "1.0.3"
  });

  const result = run("node", [SCRIPT, "--root", root, "--check"], {
    cwd: ROOT
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /plugins\/codex\/\.claude-plugin\/plugin\.json version/);
  assert.match(result.stderr, /\.claude-plugin\/marketplace\.json metadata\.version/);
});
