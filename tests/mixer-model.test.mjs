import test from "node:test";
import assert from "node:assert/strict";
import { createProject } from "../control-surface/project/model.mjs";
import {
  reconcileMixer,
  placeEffect,
} from "../control-surface/mixer/model.mjs";
const state = () => ({
  channels: new Map([
    [
      "c",
      { hidden: true, effects: [{ instance: "fx-A" }, { instance: "fx-B" }] },
    ],
  ]),
});
test("surface visibility mirrors the host and reconciliation never reorders audio", () => {
  const host = state(),
    p = createProject(host);
  p.channels.c.visible = true;
  host.channels.get("c").hidden = true;
  assert.equal(reconcileMixer(p, host).channels.c.visible, false);
  p.channels.c.fxSlots = [null, "fx-A", "fx-B"];
  const next = placeEffect(p, { channelId: "c", instance: "fx-A", slot: 0 });
  assert.deepEqual(next.channels.c.fxSlots, ["fx-A", null, "fx-B"]);
  assert.deepEqual(
    host.channels.get("c").effects.map((e) => e.instance),
    ["fx-A", "fx-B"],
  );
});
test("unresolved slots survive replacement and new IDs fill genuinely empty cells", () => {
  const host = state(),
    p = createProject(host);
  p.channels.c.fxSlots = [null, "fx-A"];
  host.channels.get("c").effects = [{ instance: "fx-B" }];
  const next = reconcileMixer(p, host);
  assert.deepEqual(next.channels.c.fxSlots, ["fx-B", "fx-A"]);
  assert.throws(() =>
    placeEffect(p, { channelId: "c", instance: "fx-A", slot: -1 }),
  );
});
test("clearing a display cell keeps that gap and relocates its effect without audio edits", () => {
  const p = createProject(state());
  const next = placeEffect(p, { channelId: "c", instance: null, slot: 0 });
  assert.deepEqual(next.channels.c.fxSlots, [null, "fx-B", "fx-A"]);
});

test("native chain order controls relative FX order while saved empty cells stay empty", () => {
  const host = state(),
    p = createProject(host);
  p.channels.c.fxSlots = ["fx-A", null, "fx-B"];
  host.channels.get("c").effects.reverse();
  assert.deepEqual(reconcileMixer(p, host).channels.c.fxSlots, [
    "fx-B",
    null,
    "fx-A",
  ]);
});
