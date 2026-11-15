import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  normalizeState,
  createHostAdapter,
} from "../control-surface/host/adapter.mjs";
import { createHostStore } from "../control-surface/host/store.mjs";
import { createProject } from "../control-surface/project/model.mjs";
import { reconcileMixer } from "../control-surface/mixer/model.mjs";
import { validateProject } from "../control-surface/project/codec.mjs";
const raw = () =>
  JSON.parse(
    fs.readFileSync(new URL("./fixtures/host/snapshot.json", import.meta.url)),
  ).state;
test("new channel identity completion is transient while duplicate UUIDs remain errors", () => {
  const r = raw();
  r.channels.push({
    ...structuredClone(r.channels[0]),
    id: 99,
    chain_uuid: null,
    rack: [],
    sends: [],
  });
  assert.throws(
    () => normalizeState(r, 1, 1),
    (e) => e.transient === true,
  );
  r.channels.at(-1).chain_uuid = r.channels[0].chain_uuid;
  assert.throws(
    () => normalizeState(r, 1, 1),
    (e) => !e.transient && /Ambiguous/.test(e.message),
  );
});
test("subscriber failure cannot suspend valid host state or create a resync loop", async () => {
  let receive,
    resyncs = 0,
    good = 0;
  const errors = [];
  const adapter = createHostAdapter({
    state: {
      subscribe: async (f) => ((receive = f), () => {}),
      resync: async () => resyncs++,
    },
  });
  const store = createHostStore(adapter, { onError: (e) => errors.push(e) });
  await store.start();
  store.subscribe(() => {
    throw Error("invalid surface data");
  });
  store.subscribe(() => good++);
  receive({ type: "snapshot", revision: 1, state: raw() });
  assert.equal(store.getState().ready, true);
  assert.equal(resyncs, 0);
  assert.equal(good, 1);
  assert.equal(errors.length, 1);
  store.stop();
});
test("unkeyed sends have valid display-only IDs and never enter macro replay", () => {
  const r = raw(),
    c = r.channels[0];
  c.sends.push({
    dest: { kind: "output", pair: 1 },
    enabled: true,
    level_db: 0,
    tap: 2,
  });
  const host = normalizeState(r, 1, 1),
    s = host.channels.get(c.chain_uuid).sends.at(-1);
  assert.equal(typeof s.discriminator, "string");
  assert.equal(s.replayable, false);
  const p = reconcileMixer(createProject(host), host);
  assert.doesNotThrow(() => validateProject(p));
});
test("real bridge level notifications become typed notice events", () => {
  let callback, actual;
  const adapter = createHostAdapter({
    notifications: { subscribe: (f) => ((callback = f), () => {}) },
  });
  adapter.subscribeNotifications((e) => (actual = e));
  callback({ level: "recording_saved", name: "silent.wav", token: 4 });
  assert.equal(actual.type, "recording_saved");
});
test("a later native send UUID replaces its display-only key without duplicate rows", () => {
  const r = raw();
  r.channels[0].sends = [
    {
      dest: { kind: "chain", id: r.channels[1].id },
      enabled: true,
      level_db: 0,
      tap: 2,
    },
  ];
  const first = normalizeState(r, 1, 1),
    p = reconcileMixer(createProject(first), first),
    id = r.channels[0].chain_uuid;
  r.channels[0].sends[0].id = "new-native-send";
  const next = reconcileMixer(p, normalizeState(r, 2, 1));
  assert.deepEqual(next.channels[id].sendSlots, ["new-native-send"]);
  assert.doesNotThrow(() => validateProject(next));
});
test("identity completion patch recovers even when the requested snapshot is still incomplete", async () => {
  let receive,
    resyncs = 0;
  const adapter = createHostAdapter({
      state: {
        subscribe: async (f) => ((receive = f), () => {}),
        resync: async () => resyncs++,
      },
    }),
    store = createHostStore(adapter);
  await store.start();
  const base = raw();
  receive({ type: "snapshot", revision: 1, state: base });
  const pending = structuredClone(base);
  pending.channels.push({
    ...structuredClone(base.channels[0]),
    id: 99,
    chain_uuid: null,
    rack: [],
    sends: [],
  });
  receive({
    type: "patch",
    revision: 2,
    changes: { channels: pending.channels },
  });
  receive({ type: "snapshot", revision: 3, state: pending });
  assert.equal(store.getState().ready, false);
  pending.channels.at(-1).chain_uuid = "completed-channel";
  receive({
    type: "patch",
    revision: 4,
    changes: { channels: pending.channels },
  });
  assert.equal(store.getState().ready, true);
  assert.ok(store.getState().channels.has("completed-channel"));
  assert.equal(resyncs, 1);
  store.stop();
});
test("a revision gap after an incomplete snapshot can request another resync", async () => {
  let receive,
    resyncs = 0;
  const adapter = createHostAdapter({
      state: {
        subscribe: async (f) => ((receive = f), () => {}),
        resync: async () => resyncs++,
      },
    }),
    store = createHostStore(adapter);
  await store.start();
  const r = raw();
  receive({ type: "snapshot", revision: 1, state: r });
  r.channels.push({
    ...structuredClone(r.channels[0]),
    id: 99,
    chain_uuid: null,
    rack: [],
    sends: [],
  });
  receive({ type: "patch", revision: 2, changes: { channels: r.channels } });
  receive({ type: "snapshot", revision: 3, state: r });
  receive({ type: "change", revision: 5, key: "audio", value: r.audio });
  assert.equal(resyncs, 2);
  r.channels.at(-1).chain_uuid = "complete";
  receive({ type: "snapshot", revision: 6, state: r });
  assert.equal(store.getState().ready, true);
  store.stop();
});
