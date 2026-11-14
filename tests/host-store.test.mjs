import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHostAdapter } from "../control-surface/host/adapter.mjs";
import { createHostStore } from "../control-surface/host/store.mjs";
const snapshot = JSON.parse(
  fs.readFileSync(new URL("./fixtures/host/snapshot.json", import.meta.url)),
);
function setup() {
  let listener,
    subscriptions = 0,
    stops = 0,
    resyncs = 0;
  const bridge = {
    state: {
      subscribe: async (f) => {
        subscriptions++;
        listener = f;
        f(structuredClone(snapshot));
        return () => stops++;
      },
      resync: async () => resyncs++,
    },
  };
  const store = createHostStore(createHostAdapter(bridge));
  return {
    store,
    feed: (e) => listener(e),
    counts: () => ({ subscriptions, stops, resyncs }),
  };
}
test("ordered channel events update UUID identity and preserve raw command location", async () => {
  const s = setup();
  await s.store.start();
  s.feed({
    type: "channel",
    revision: 2,
    id: 1,
    field: "gainDb",
    graphField: "gain_db",
    value: -12,
  });
  const c = s.store
    .getState()
    .channels.get("a536e8e5-2a13-54c5-87e9-ac3c70501974");
  assert.equal(c.gainDb, -12);
  assert.equal(c.identity.id, 1);
  s.store.stop();
  s.store.stop();
  assert.equal(s.counts().stops, 1);
});
test("revision_gap_suspends_once", async () => {
  const s = setup();
  await s.store.start();
  const changes = [];
  s.store.subscribe((e) => {
    if (e.reason === "change") changes.push(e);
  });
  s.feed({ type: "channel", revision: 3, id: 1, field: "muted", value: true });
  s.feed({ type: "channel", revision: 4, id: 1, field: "gainDb", value: -2 });
  assert.equal(s.store.getState().ready, false);
  assert.equal(s.counts().resyncs, 1);
  assert.equal(changes.length, 0);
});
test("snapshots invalidate epoch without synthetic changes; stale deltas cannot overwrite them", async () => {
  const s = setup();
  await Promise.all([s.store.start(), s.store.start()]);
  const epoch = s.store.getState().epoch;
  const reasons = [];
  s.store.subscribe((e) => reasons.push(e.reason));
  s.feed({ ...structuredClone(snapshot), revision: 8 });
  s.feed({ type: "channel", revision: 7, id: 1, field: "muted", value: true });
  assert.equal(s.store.getState().epoch, epoch + 1);
  assert.equal([...s.store.getState().channels.values()][1].muted, false);
  assert.deepEqual(reasons, ["snapshot"]);
  assert.equal(s.counts().subscriptions, 1);
});
test("unknown delta schema suspends commands until verified snapshot", async () => {
  const s = setup();
  await s.store.start();
  s.feed({ type: "primary", revision: 2, unknown: true });
  assert.equal(s.store.getState().ready, false);
  assert.equal(s.counts().resyncs, 1);
  s.feed({ ...structuredClone(snapshot), revision: 3 });
  assert.equal(s.store.getState().ready, true);
});
test("observed patch and batches normalize real shapes", async () => {
  const s = setup();
  await s.store.start();
  const events = JSON.parse(
    fs.readFileSync(
      new URL("./fixtures/host/observed-events.json", import.meta.url),
    ),
  );
  let revision = 1;
  for (const e of events.filter((e) =>
    ["channel", "patch", "channel_batch"].includes(e.type),
  ))
    s.feed({ ...e, revision: ++revision });
  const c = [...s.store.getState().channels.values()][1];
  assert.equal(c.gainDb, -12);
  assert.equal(c.effects[0].bypass, true);
  assert.ok(Math.abs(c.effects[0].wet - 0.6) < 1e-6);
  assert.equal(c.phase, 180);
});
