import test from "node:test";
import assert from "node:assert/strict";
import {
  createProject,
  createButton,
} from "../control-surface/project/model.mjs";
import * as embedded from "../control-surface/project/embedded.mjs";
const nativeMemory = () => {
  const data = new Map(),
    writes = [];
  return {
    data,
    writes,
    async get(k) {
      return structuredClone(data.get(k) ?? null);
    },
    async set(k, v) {
      const next = new Map(data);
      next.set(k, v);
      if (
        new TextEncoder().encode(JSON.stringify(Object.fromEntries(next)))
          .length >
        1024 * 1024
      )
        throw Error("native storage quota");
      writes.push([k, structuredClone(v)]);
      data.set(k, structuredClone(v));
    },
    async keys() {
      return [...data.keys()];
    },
    async remove(k) {
      data.delete(k);
    },
  };
};
const projectWithIcon = (size) => {
  const p = createProject({ channels: new Map() }),
    b = createButton();
  b.icon = "x";
  p.buttons = [b];
  p.assets.x = {
    mime: "image/png",
    encoding: "base64",
    data: btoa(
      "\x89PNG\r\n\x1a\n" + "\0".repeat(4) + "IHDR" + "\0".repeat(size),
    ),
  };
  return p;
};
test("one bounded project value retains icons and repeated edits do not accumulate data", async () => {
  const storage = nativeMemory(),
    p = projectWithIcon(500000),
    store = embedded.createEmbeddedStore(storage);
  await store.save(p);
  assert.deepEqual(await embedded.createEmbeddedStore(storage).load(), p);
  for (let i = 0; i < 30; i++) await store.save({ ...p, name: "Edit " + i });
  assert.deepEqual(await storage.keys(), [embedded.SURFACE_KEY]);
  assert.equal(storage.data.get(embedded.SURFACE_KEY).version, 2);
  const count = storage.writes.length;
  await store.save({ ...p, name: "Edit 29" });
  assert.equal(
    storage.writes.length,
    count,
    "unchanged content must not add a native history edit",
  );
});
test("saving a loaded v1 inline surface writes its migrated page data", async () => {
  const storage = nativeMemory(), old = projectWithIcon(20);
  old.version = 1;
  delete old.pages;
  old.buttons[0].row = 65535;
  old.buttons[0].column = 0;
  await storage.set(embedded.SURFACE_KEY, {version: 2, id: "prior", project: old});
  const store = embedded.createEmbeddedStore(storage);
  const migrated = await store.load();
  assert.equal(migrated.pages.length, 1);
  assert.equal(migrated.buttons[0].pageId, migrated.pages[0].id);
  await store.save(migrated);
  assert.equal(storage.data.get(embedded.SURFACE_KEY).project.version, 2);
});

test("oversized surface is rejected before writes and leaves committed project intact", async () => {
  const storage = nativeMemory(),
    store = embedded.createEmbeddedStore(storage),
    original = projectWithIcon(30);
  await store.save(original);
  const count = storage.writes.length;
  await assert.rejects(store.save(projectWithIcon(1100000)), /1 MiB/);
  assert.equal(storage.writes.length, count);
  assert.deepEqual(await store.load(), original);
});
test("failed atomic replacement preserves the prior value and malformed data cannot load", async () => {
  const storage = nativeMemory(),
    store = embedded.createEmbeddedStore(storage),
    p = projectWithIcon(30);
  await store.save(p);
  const set = storage.set;
  storage.set = async () => {
    throw Error("disk failure");
  };
  await assert.rejects(store.save({ ...p, name: "changed" }), /disk failure/);
  storage.set = set;
  assert.deepEqual(await store.load(), p);
  storage.data.set(embedded.SURFACE_KEY, {
    version: 2,
    id: "corrupt",
    project: {},
  });
  await assert.rejects(
    embedded.createEmbeddedStore(storage).load(),
    /format|surface|project/i,
  );
});
test("legacy chunks migrate after atomic commit and unrelated skin keys survive", async () => {
  const storage = nativeMemory(),
    p = createProject({ channels: new Map() }),
    text = JSON.stringify({ ...p, assets: {} }),
    hash = Array.from(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
      ),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
  const blob = "surface.blob.v1." + hash + ".0";
  await storage.set(blob, text);
  await storage.set(embedded.SURFACE_KEY, {
    version: 1,
    id: "legacy",
    core: { hash, parts: 1, length: text.length },
    assets: {},
  });
  await storage.set("unrelated", { kept: true });
  const store = embedded.createEmbeddedStore(storage);
  assert.deepEqual(await store.load(), p);
  storage.data.set(blob, "corrupt");
  await assert.rejects(store.load(), /integrity|incomplete|damaged/);
  storage.data.set(blob, text);
  await store.save(p);
  assert.deepEqual(
    (await storage.keys()).sort(),
    [embedded.SURFACE_KEY, "unrelated"].sort(),
  );
  assert.deepEqual(await store.load(), p);
});

test("stale storage read failures are cancellations rather than errors in the next project", async () => {
  let current = true,
    rejectRead;
  const storage = {
    get: () => new Promise((_, reject) => (rejectRead = reject)),
  };
  const store = embedded.createEmbeddedStore(storage, {
      isCurrent: () => current,
    }),
    read = store.load();
  current = false;
  rejectRead(Error("old document read failure"));
  await assert.rejects(read, (e) => e.cancelled === true);
});
test("document rebind cancels queued old writes and failed current writes can retry", async () => {
  const first = nativeMemory(),
    second = nativeMemory(),
    a = createProject({ channels: new Map() }, { name: "A" }),
    b = createProject({ channels: new Map() }, { name: "B" });
  await embedded.createEmbeddedStore(first).save(a);
  await embedded.createEmbeddedStore(second).save(b);
  let active = first;
  const bridge = Object.fromEntries(
    ["get", "set", "keys", "remove"].map((key) => [
      key,
      (...args) => active[key](...args),
    ]),
  );
  const persistence = embedded.createDocumentPersistence(bridge, {
    delay: 60000,
  });
  await persistence.load();
  persistence.save({ ...a, name: "old queued edit" });
  persistence.rebind();
  active = second;
  assert.equal((await persistence.load()).name, "B");
  await persistence.flush();
  assert.equal((await embedded.createEmbeddedStore(second).load()).name, "B");
  const originalSet = second.set;
  second.set = async () => {
    throw Error("temporary failure");
  };
  persistence.save({ ...b, name: "retry me" });
  await assert.rejects(persistence.flush(), /temporary/);
  second.set = originalSet;
  await persistence.flush();
  assert.equal(
    (await embedded.createEmbeddedStore(second).load()).name,
    "retry me",
  );
  persistence.dispose();
});
test("UTF8 storage budget and asset pruning preserve only referenced icons", () => {
  const p = createProject({ channels: new Map() });
  Object.assign(p.panel, {rows: 10, columns:20});
  p.buttons = Array.from({ length: 200 }, () => ({
    ...createButton(),
    text: "你".repeat(2000),
  }));
  assert.throws(() => embedded.prepareEmbeddedProject(p), /1 MiB/);
  p.buttons = [];
  p.assets = projectWithIcon(30).assets;
  assert.deepEqual(embedded.prepareEmbeddedProject(p).assets, {});
});

test("an empty newly opened namespace differs from a previously committed document", async () => {
  const storage = nativeMemory(),
    p = createProject({ channels: new Map() });
  await embedded.createEmbeddedStore(storage).save(p);
  const persistence = embedded.createDocumentPersistence(storage);
  await persistence.load();
  storage.data.clear();
  assert.equal(await persistence.changed(), true);
  persistence.dispose();
});

test("a rebound document is not writable before its namespace has loaded", async () => {
  const storage = nativeMemory(),
    p = createProject({ channels: new Map() });
  const persistence = embedded.createDocumentPersistence(storage);
  await persistence.load();
  persistence.rebind();
  assert.throws(() => persistence.save(p), /Waiting|protected/);
  await assert.rejects(persistence.flush(), /Waiting|protected/);
  await persistence.load();
  persistence.save(p);
  await persistence.flush();
  persistence.dispose();
});

test("missing MIDI targets remain in embedded projects", async () => {
  const store = embedded.createEmbeddedStore(nativeMemory());
  const project = createProject({channels:new Map()});
  project.midiMappings = [{source:{portId:"p",channel:1,family:"cc",number:7},
    targets:[{ref:{kind:"surface.button",buttonId:"missing"},range:{type:"action",min:0,max:100,decision:50}}]}];
  await store.save(project);
  assert.deepEqual((await store.load()).midiMappings,project.midiMappings);
});
