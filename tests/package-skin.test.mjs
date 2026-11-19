import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { unzipSync } from "fflate";

const script = fileURLToPath(
  new URL("../tools/package-skin.mjs", import.meta.url),
);
const projectFile = (file) =>
  readFileSync(new URL(`../${file}`, import.meta.url));

test("packages the skin at the ZIP root and includes the licensed icon set", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "audcore-skin-"));
  t.after(() => rmSync(cwd, { recursive: true }));
  const name = "out/Example Skin.skin.audcore";
  const run = () =>
    spawnSync(process.execPath, [script, name], { cwd, encoding: "utf8" });
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  const archive = readFileSync(join(cwd, name));
  const files = unzipSync(archive);
  const matchesFile = (archived, source) =>
    assert.deepEqual(Buffer.from(files[archived]), projectFile(source));
  matchesFile("manifest.json", "control-surface/manifest.json");
  matchesFile("index.html", "control-surface/index.html");
  matchesFile("ui/dom.mjs", "control-surface/ui/dom.mjs");
  for (const file of readdirSync(new URL("../assets/", import.meta.url)))
    matchesFile(`assets/${file}`, `assets/${file}`);
  assert.ok(
    !Object.keys(files).some((name) =>
      /^(control-surface\/|tools\/|tests\/|node_modules\/)|\\/.test(name),
    ),
  );
  assert.ok(!Object.hasOwn(files, "assets/close.svg"));
  const second = run();
  assert.equal(second.status, 0, second.stderr);
  assert.deepEqual(readFileSync(join(cwd, name)), archive);
});

test("refuses non-skin output names and an archive inside the source", () => {
  for (const [destination, error] of [
    ["build.zip", /must end in \.skin\.audcore/],
    [
      fileURLToPath(
        new URL("../control-surface/out.skin.audcore", import.meta.url),
      ),
      /outside the skin source/,
    ],
  ]) {
    const run = spawnSync(process.execPath, [script, destination], {
      encoding: "utf8",
    });
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, error);
  }
});
