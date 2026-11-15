import test from "node:test";
import assert from "node:assert/strict";
import { createProject } from "../control-surface/project/model.mjs";
import * as embedded from "../control-surface/project/embedded.mjs";
const memory = () => {
  const data = new Map(),
    writes = [];
  return {
    data,
    writes,
    async get(k) {
      return structuredClone(data.get(k) ?? null);
    },
    async set(k, v) {
      writes.push([k, v]);
      data.set(k, structuredClone(v));
    },
  };
};
test("surface and large embedded icons roundtrip within bridge request bounds", async () => {
  const storage = memory(),
    p = createProject({ channels: new Map() });
  p.assets.x = {
    mime: "image/png",
    encoding: "base64",
    data: btoa(
      "\x89PNG\r\n\x1a\n" + "\0".repeat(4) + "IHDR" + "\0".repeat(1100000),
    ),
  };
  const store = embedded.createEmbeddedStore(storage);
  await store.save(p);
  assert.deepEqual(await embedded.createEmbeddedStore(storage).load(), p);
  assert.ok(
    storage.writes.every(
      ([key, value]) =>
        new TextEncoder().encode(JSON.stringify({ key, value })).length <
        1024 * 1024,
    ),
  );
  const before = storage.writes.length;
  p.name = "Edited";
  await store.save(p);
  assert.ok(
    storage.writes.length - before < 5,
    "an edit must reuse unchanged icon chunks",
  );
});
test("failed chunk writes retain previous committed surface and corruption cannot be loaded", async () => {
  const storage = memory(),
    p = createProject({ channels: new Map() }),
    store = embedded.createEmbeddedStore(storage);
  await store.save(p);
  const committed = structuredClone(storage.data.get(embedded.SURFACE_KEY));
  const set = storage.set;
  storage.set = async () => {
    throw Error("disk failure");
  };
  await assert.rejects(store.save({ ...p, name: "new" }), /disk failure/);
  assert.deepEqual(storage.data.get(embedded.SURFACE_KEY), committed);
  storage.set = set;
  const key = storage.writes.find(([key]) => key !== embedded.SURFACE_KEY)[0];
  storage.data.set(key, "broken");
  await assert.rejects(
    embedded.createEmbeddedStore(storage).load(),
    /damaged|integrity|incomplete/i,
  );
});
