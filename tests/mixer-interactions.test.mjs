import test from "node:test";
import assert from "node:assert/strict";
import { state } from "./helpers/host.mjs";
import { createProject } from "../control-surface/project/model.mjs";
import { validateProject } from "../control-surface/project/codec.mjs";
import {
  planSlotDrop,
  reorderTracks,
  reconcileMixer,
} from "../control-surface/mixer/model.mjs";
import { uiScale } from "../control-surface/ui/scale.mjs";
import { createHostAdapter } from "../control-surface/host/adapter.mjs";
import { placeContextMenu } from "../control-surface/ui/shell.mjs";
import { resolveHorizontalDropBoundary } from "../control-surface/mixer/drag.mjs";

test("100 percent uses the former 75 percent baseline independently of DPI", () => {
  assert.equal(uiScale(1), 0.75);
  assert.equal(uiScale(2), 1.5);
  assert.equal(uiScale(0.75), 0.5625);
  assert.equal(uiScale(undefined), 0.75);
});
test("spacer context menus open below or above and remain inside the viewport", () => {
  assert.deepEqual(
    placeContextMenu(
      { x: 40, y: 30, right: 41, bottom: 31 },
      { width: 180, height: 220 },
      { width: 800, height: 600 },
      4,
    ),
    { left: 40, top: 35, direction: "down" },
  );
  assert.deepEqual(
    placeContextMenu(
      { x: 760, y: 580, right: 761, bottom: 581 },
      { width: 180, height: 220 },
      { width: 800, height: 600 },
      4,
    ),
    { left: 612, top: 356, direction: "up" },
  );
  assert.deepEqual(
    placeContextMenu(
      { x: -20, y: 80, right: -19, bottom: 81 },
      { width: 180, height: 700 },
      { width: 800, height: 600 },
      4,
    ),
    { left: 8, top: 8, direction: "down" },
  );
});
test("horizontal drop boundaries expose both physical alignment-group edges", () => {
  const split = [
    { key: "channel:left", alignRight: false, left: 300, right: 418.5 },
    { key: "channel:right", alignRight: true, left: 595.5, right: 700 },
  ];
  assert.deepEqual(resolveHorizontalDropBoundary(split, 430), {
    x: 418.5,
    beforeItem: "channel:right",
    alignRight: false,
  });
  assert.deepEqual(resolveHorizontalDropBoundary(split, 585), {
    x: 595.5,
    beforeItem: "channel:right",
    alignRight: true,
  });
  assert.deepEqual(
    resolveHorizontalDropBoundary(
      [
        { key: "channel:A", alignRight: false, left: 10, right: 110 },
        { key: "channel:B", alignRight: false, left: 190, right: 290 },
      ],
      150,
    ),
    { x: 150, beforeItem: "channel:B", alignRight: false },
  );
});
test("slot drop moves through gaps without audio order changes, crossing FX produces a native index", () => {
  assert.deepEqual(
    planSlotDrop(["A", null, null, "B", null], "A", 2, ["A", "B"]),
    { slots: [null, null, "A", "B", null], index: null },
  );
  assert.deepEqual(
    planSlotDrop(["A", null, null, "B", null], "A", 4, ["A", "B"]),
    { slots: [null, null, null, "B", "A"], index: 1 },
  );
  assert.deepEqual(planSlotDrop([null, "A", null, "B"], "B", 0, ["A", "B"]), {
    slots: ["B", "A", null, null],
    index: 0,
  });
  assert.throws(() => planSlotDrop(["A", "B"], "A", 1, ["A", "B"]), /empty/);
  assert.equal(
    planSlotDrop([null, "B", null], "copy", 2, ["B"], { copy: true }).index,
    1,
  );
});
test("track reorder retains hidden channels and rejects missing target identities", () => {
  assert.deepEqual(reorderTracks(["A", "hidden", "B", "C"], "C", "A"), [
    "C",
    "A",
    "hidden",
    "B",
  ]);
  assert.deepEqual(reorderTracks(["A", "hidden", "B", "C"], "A", "B"), [
    "hidden",
    "B",
    "A",
    "C",
  ]);
  assert.throws(() => reorderTracks(["A", "B"], "A", "missing"), /missing/);
});
test("send slots and divider extend version1 projects without losing saved gaps", () => {
  const host = state(),
    p = createProject(host),
    c = [...host.channels.values()].find((c) => c.sends.length);
  const next = reconcileMixer(p, host);
  assert.ok(next.channels[c.id].sendSlots.includes(c.sends[0].discriminator));
  next.channels[c.id].sendSlots = [null, ...next.channels[c.id].sendSlots];
  next.mixer = { fxRatio: 0.7 };
  assert.doesNotThrow(() => validateProject(next));
  assert.equal(
    reconcileMixer(next, host).channels[c.id].sendSlots[0],
    c.sends[0].discriminator,
  );
  next.channels[c.id].sendSlots.push(next.channels[c.id].sendSlots[1]);
  assert.throws(() => validateProject(next), /send/i);
});
test("manual send controls freshly resolve native-only routes and refuse changed destinations", async () => {
  const host = state(),
    c = [...host.channels.values()].find((c) => c.sends.length),
    s = c.sends[0],
    calls = [];
  s.replayable = false;
  const adapter = createHostAdapter({
    channel: { setSendLevel: (...args) => calls.push(args) },
  });
  adapter.currentState = () => host;
  s.index = 3;
  await adapter.setSendValue(
    { channel: c.id, send: s.discriminator, destination: s.targetChannelId },
    "level",
    -9,
  );
  assert.equal(calls[0][1], 3);
  assert.equal(calls[0][3], s.identity);
  assert.throws(
    () =>
      adapter.setSendValue(
        { channel: c.id, send: s.discriminator, destination: "changed" },
        "level",
        -9,
      ),
    /route/,
  );
});
test("native drag commands include full current order, rack and identity guards", async () => {
  const host = state(),
    channels = [...host.channels.values()],
    source = channels.find((c) => c.effects.length > 1),
    target = channels.find((c) => c.id !== source.id),
    fx = source.effects[0],
    calls = [];
  const adapter = createHostAdapter({
    channel: {
      setOrder: (...a) => calls.push(["order", ...a]),
      moveSend: (...a) => calls.push(["send", ...a]),
    },
    effect: {
      move: (...a) => calls.push(["move", ...a]),
      copyTo: (...a) => calls.push(["copy", ...a]),
    },
  });
  adapter.currentState = () => host;
  await adapter.reorderTracks(channels.map((c) => c.id).reverse());
  assert.deepEqual(calls[0][1], channels.map((c) => c.identity.id).reverse());
  assert.deepEqual(
    calls[0][2],
    channels.map((c) => [
      c.identity.id,
      { chain_uuid: c.id, source_uuid: c.identity.source_uuid },
      c.hidden,
      c.alignRight,
    ]),
  );
  await adapter.moveEffect({ channel: source.id, instance: fx.instance }, 1);
  assert.equal(calls[1][4], fx.identity);
  await adapter.copyEffect(
    { channel: source.id, instance: fx.instance },
    target.id,
    0,
  );
  assert.equal(calls[2][5], fx.identity);
  assert.equal(calls[2][6], target.identity);
  assert.deepEqual(calls[2][7], target.identity.rack);
  const send = source.sends[0];
  await adapter.moveSend({ channel: source.id, send: send.discriminator }, 0);
  assert.deepEqual(calls[3][4], source.identity.sends);
  assert.equal(calls[3][5], source.identity);
});
