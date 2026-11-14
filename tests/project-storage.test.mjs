import test from "node:test";
import assert from "node:assert/strict";
import { createRecoveryStore } from "../control-surface/project/storage.mjs";
import { createProject } from "../control-surface/project/model.mjs";
function setup() {
  const metadata = new Map(),
    data = new Map();
  let fail = false;
  const database = {
    async put(id, p) {
      if (fail) throw Error("quota");
      data.set(id, structuredClone(p));
    },
    async get(id) {
      return data.get(id);
    },
  };
  const store = createRecoveryStore({
    metadataStorage: {
      getItem: (k) => metadata.get(k),
      setItem: (k, v) => metadata.set(k, v),
    },
    projectDatabase: database,
    delay: 0,
  });
  return { store, data, metadata, fail: () => (fail = true) };
}
test("recovery writes assets to database, metadata only to localStorage", async () => {
  const s = setup(),
    p = createProject({ channels: new Map() }, { id: "p" });
  await s.store.save(p, "surface.audctl");
  await s.store.flush();
  const m = JSON.parse([...s.metadata.values()][0]);
  assert.equal(m.sourceName, "surface.audctl");
  assert.equal(m.id, "p");
  assert.equal("buttons" in m, false);
  assert.deepEqual((await s.store.loadActive()).project, p);
});
test("failed persistence retains previous recovery and latest queued generation wins", async () => {
  const s = setup(),
    p = createProject({ channels: new Map() }, { id: "p" });
  await s.store.save(p, "old");
  const one = s.store.save({ ...p, name: "first" }, "one");
  const two = s.store.save({ ...p, name: "latest" }, "two");
  await Promise.all([one, two]);
  await s.store.flush();
  assert.equal((await s.store.loadActive()).project.name, "latest");
  s.fail();
  await assert.rejects(s.store.save({ ...p, name: "broken" }, "bad"), /quota/);
  assert.equal((await s.store.loadActive()).project.name, "latest");
});
