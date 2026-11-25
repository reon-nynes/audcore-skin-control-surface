import fs from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { readEvent, normalizeState } from "../control-surface/host/adapter.mjs";
import { insertTrackSpacer, mixerItems } from "../control-surface/mixer/presentation.mjs";
test("new spacers touch the selected track even with existing neighboring spacers", () => {
  const channels = new Map(["a", "b", "c"].map(id => [id, { id, alignRight: id === "c" }]));
  const spacers = ["s", "t"].map(id => ({id, fraction: 1, beforeChannel: "b", alignRight: false}));
  spacers.push({id: "r", fraction: 1, beforeChannel: "c", alignRight: true});
  const project = {mixer: {spacers}}, state = {channels};
  const order = id => mixerItems({mixer: {spacers: insertTrackSpacer(project, state, id, {id:"new", fraction:1})}}, state)
    .map(item => item.channel?.id || item.spacer.id).join(" ");
  assert.equal(order("a"), "a new s t b r c");
  assert.equal(order("c"), "a s t b r new c");
  assert.equal(order(null), "a s t b new r c");
  channels.delete("a");
  channels.delete("b");
  assert.equal(order(null), "s t new r c");
});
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
