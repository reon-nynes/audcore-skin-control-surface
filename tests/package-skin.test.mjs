import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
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

test("packages the declared entry, preview and licenses with a runtime manifest", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "audcore-skin-"));
  t.after(() => rmSync(cwd, { recursive: true }));
  const name = "out/Example Skin.skin.audcore";
  const run = () =>
    spawnSync(process.execPath, [script, name], { cwd, encoding: "utf8" });
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  const archive = readFileSync(join(cwd, name));
  const files = unzipSync(archive);
  const { build, ...manifest } = JSON.parse(projectFile("manifest.json"));
  assert.deepEqual(JSON.parse(Buffer.from(files["manifest.json"])), manifest);
  assert.deepEqual(
    Object.keys(files).sort(),
    ["manifest.json", ...build.files].sort(),
  );
  for (const name of build.files)
    assert.deepEqual(Buffer.from(files[name]), projectFile(name));
  assert.ok(Object.hasOwn(files, manifest.entry));
  assert.ok(Object.hasOwn(files, "LICENSE"));
  assert.ok(Object.hasOwn(files, "assets/LICENSE"));
  assert.ok(Object.hasOwn(files, "assets/README.md"));
  assert.ok(!Object.hasOwn(files, "assets/preview.svg"));
  const png = Buffer.from(files[manifest.preview]);
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(png.readUInt32BE(16), 160);
  assert.equal(png.readUInt32BE(20), 120);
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
