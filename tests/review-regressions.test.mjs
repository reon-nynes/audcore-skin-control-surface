import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  createRecoveryStore,
  createRecoveryGate,
} from "../control-surface/project/storage.mjs";
import { createProject } from "../control-surface/project/model.mjs";
import {
  createEpochGuard,
  createHostStore,
} from "../control-surface/host/store.mjs";
import {
  createHostAdapter,
  normalizeState,
  readEvent,
} from "../control-surface/host/adapter.mjs";
import {
  resolveOperation,
  enumerateOperations,
} from "../control-surface/operations/catalog.mjs";
const snapshot = JSON.parse(
  fs.readFileSync(
    new URL("./fixtures/host/live-snapshot.json", import.meta.url),
  ),
);
test("failed recovery read cannot be overwritten by automatic fresh-surface saves", async () => {
  const metadata = new Map(),
    data = new Map();
  let failed = false;
  const db = {
    get: async (id) => {
      if (failed) throw Error("temporary read failure");
      return data.get(id);
    },
    put: async (id, p) => data.set(id, p),
    delete: async (id) => data.delete(id),
  };
  const recovery = createRecoveryStore({
    metadataStorage: {
      getItem: (k) => metadata.get(k),
      setItem: (k, v) => metadata.set(k, v),
    },
    projectDatabase: db,
    delay: 0,
  });
  const saved = createProject({ channels: new Map() }, { id: "saved" });
  await recovery.save(saved, "saved.audctl");
  const active = [...metadata.values()][0],
    keys = [...data.keys()];
  failed = true;
  const gate = createRecoveryGate(recovery);
  await assert.rejects(gate.loadActive(), /read/);
  await assert.rejects(
    gate.save(createProject({ channels: new Map() }, { id: "fresh" }), ""),
    /paused/i,
  );
  await gate.flush();
  assert.equal([...metadata.values()][0], active);
  assert.deepEqual([...data.keys()], keys);
  failed = false;
  assert.deepEqual((await gate.loadActive()).project, saved);
});
test("queued fader leases expire on a revision gap even after resync restores matching IDs", async () => {
  let feed;
  const store = createHostStore(
    createHostAdapter({
      state: {
        subscribe: async (f) => {
          feed = f;
          f({ ...structuredClone(snapshot), revision: 1 });
          return () => {};
        },
        resync: async () => {},
      },
    }),
  );
  await store.start();
  const guard = createEpochGuard(store),
    valid = guard.capture();
  let release;
  const hold = new Promise((r) => (release = r)),
    calls = [];
  const pending = hold.then(() => {
    if (valid()) calls.push("stale gain");
  });
  feed({ type: "channel", revision: 3, id: 1, field: "gainDb", value: -3 });
  feed({ ...structuredClone(snapshot), revision: 4 });
  release();
  await pending;
  assert.deepEqual(calls, []);
  assert.equal(guard.capture()(), true);
  guard.dispose();
  store.stop();
});
test("consecutive same-document snapshot preserves epoch while documentLoaded snapshot increments epoch", async () => {
  let feed;
  const reasons = [];
  const store = createHostStore(
    createHostAdapter({
      state: {
        subscribe: async (f) => {
          feed = f;
          f({ ...structuredClone(snapshot), revision: 1 });
          return () => {};
        },
        resync: async () => {},
      },
    }),
  );
  await store.start();
  store.subscribe(({ reason }) => reasons.push(reason));
  const initialEpoch = store.getState().epoch;

  // Consecutive same-document snapshot (no gap, no documentLoaded, same document & channels) preserves epoch
  feed({ ...structuredClone(snapshot), revision: 2 });
  assert.equal(store.getState().epoch, initialEpoch);
  assert.equal(reasons.at(-1), "change");

  // Explicit documentLoaded snapshot still bumps epoch and publishes "snapshot"
  feed({ ...structuredClone(snapshot), revision: 3, documentLoaded: true });
  assert.equal(store.getState().epoch, initialEpoch + 1);
  assert.equal(reasons.at(-1), "snapshot");
  store.stop();
});
test("sidechain send resolves its destination UUID and hardware output sends refuse replay", () => {
  const raw = structuredClone(snapshot.state),
    before = normalizeState(raw, 1, 1),
    c = [...before.channels.values()].find((c) =>
      c.sends.some((s) => s.identity.dest.kind === "sidechain"),
    ),
    send = c.sends.find((s) => s.identity.dest.kind === "sidechain");
  const target = raw.channels
    .flatMap((c) => c.rack)
    .find((e) => e.instance === send.identity.dest.instance);
  assert.equal(send.targetChannelId, `sidechain:${target.effect_uuid}`);
  const op = {
    id: "s",
    kind: "send.level",
    channel: c.id,
    sendDiscriminator: send.discriminator,
    sendTarget: send.targetChannelId,
    value: -6,
  };
  resolveOperation(op, before);
  target.effect_uuid = "replacement";
  const after = normalizeState(raw, 2, 1);
  assert.throws(() => resolveOperation(op, after), /send/i);
  const output = [...before.channels.values()].find((c) =>
      c.sends.some((s) => s.identity.dest.kind === "output"),
    ),
    route = output.sends.find((s) => s.identity.dest.kind === "output");
  assert.throws(
    () =>
      resolveOperation(
        {
          ...op,
          channel: output.id,
          sendDiscriminator: route.discriminator,
          sendTarget: route.targetChannelId,
        },
        before,
      ),
    /send/i,
  );
  assert.ok(
    !enumerateOperations(before).some(
      (op) => op.sendDiscriminator === route.discriminator,
    ),
  );
});
test("reusing an effect runtime instance cannot inherit stale primary metadata", () => {
  const raw = structuredClone(snapshot.state),
    channels = structuredClone(raw.channels);
  channels[1].rack[0].effect_uuid = "new-effect";
  const next = readEvent(
    { type: "patch", revision: snapshot.revision + 1, changes: { channels } },
    raw,
  );
  assert.equal(
    normalizeState(next, 2, 1).channels.get(channels[1].chain_uuid).effects[0]
      .primaries.length,
    0,
  );
  const fresh = readEvent(
    {
      type: "patch",
      revision: snapshot.revision + 1,
      changes: { channels, primary: raw.primary },
    },
    raw,
  );
  assert.equal(
    normalizeState(fresh, 2, 1).channels.get(channels[1].chain_uuid).effects[0]
      .primaries.length,
    1,
  );
});
