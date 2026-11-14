import fs from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { readEvent, normalizeState } from "../control-surface/host/adapter.mjs";
const initial = JSON.parse(
  fs.readFileSync(new URL("./fixtures/host/snapshot.json", import.meta.url)),
).state;
const events = JSON.parse(
  fs.readFileSync(
    new URL("./fixtures/host/mixer-order-changes.json", import.meta.url),
  ),
);
test("actual native order events reorder current identities without a resync or altering values", () => {
  const raw = readEvent(events[1], initial),
    ids = events[1].ids;
  assert.deepEqual(
    raw.channels.map((c) => c.id),
    ids,
  );
  assert.deepEqual(
    raw.graph.chains.map((c) => c.id),
    ids,
  );
  assert.equal(
    normalizeState(raw, events[1].revision, 1).channels.values().next().value
      .identity.id,
    ids[0],
  );
  assert.deepEqual(
    initial.channels.map((c) => c.id),
    events[0].ids,
  );
  assert.throws(
    () => readEvent({ ...events[1], ids: ids.map(() => 0) }, initial),
    /order/i,
  );
});
