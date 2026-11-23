import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  normalizeState,
  readEvent,
  createHostAdapter,
} from "../control-surface/host/adapter.mjs";
import {
  getOperationDefinitions,
  resolveOperation,
  readOperationValue,
  diffRecordable,
} from "../control-surface/operations/catalog.mjs";
import {
  normalizeMeters,
  meterFraction,
  stepPeakHold,
  PEAK_HOLD_MS,
} from "../control-surface/mixer/meters.mjs";
const snapshot = JSON.parse(
  fs.readFileSync(
    new URL("./fixtures/host/live-snapshot.json", import.meta.url),
  ),
);
const changes = JSON.parse(
  fs.readFileSync(
    new URL("./fixtures/host/native-editor-changes.json", import.meta.url),
  ),
)
  .events.map((m) => m.event)
  .filter(Boolean);
test("native editor primary events produce absolute recordable changes without resync", () => {
  const before = normalizeState(snapshot.state, snapshot.revision, 1),
    event = changes.find((e) => e.type === "primary"),
    raw = readEvent(event, snapshot.state),
    after = normalizeState(raw, event.revision, 1),
    channel = [...after.channels.values()].find((c) => c.identity.id === 1);
  assert.equal(channel.effects[0].primaries[0].id, "0");
  assert.equal(channel.effects[0].primaries[0].name, "强度");
  const diff = diffRecordable(
    before,
    after,
    getOperationDefinitions({ primary: true }),
  ).find((c) => c.kind === "effect.primary");
  assert.equal(diff.target.parameter, "0");
  assert.equal(diff.before, 0.15000000596046448);
  assert.equal(diff.after, event.parameter.normalized);
});
test("primary resolver pins the parameter ID and adapter uses numeric host ID", async () => {
  const state = normalizeState(snapshot.state, snapshot.revision, 1),
    channel = [...state.channels.values()][1],
    effect = channel.effects[0],
    op = {
      id: "p",
      kind: "effect.primary",
      channel: channel.id,
      instance: effect.instance,
      parameter: "0",
      value: 0.4,
    },
    calls = [];
  const target = resolveOperation(op, state);
  assert.equal(readOperationValue(op, state), 0.15000000596046448);
  const adapter = createHostAdapter({
    effect: { setPrimary: async (...args) => calls.push(args) },
  });
  await adapter.execute(op, target);
  assert.deepEqual(calls[0].slice(0, 4), [1, 2, 0, 0.4]);
  assert.throws(
    () => resolveOperation({ ...op, parameter: "999" }, state),
    /parameter/i,
  );
});
test("meter frames map runtime IDs to current channel UUIDs, clamp finite amplitude and stay outside authoritative state", () => {
  const state = normalizeState(snapshot.state, snapshot.revision, 1),
    frame = JSON.parse(
      fs.readFileSync(new URL("./fixtures/host/meters.json", import.meta.url)),
    ).meters;
  const levels = normalizeMeters(frame, state);
  assert.equal(levels.size, 9);
  assert.equal(levels.get([...state.channels.keys()][1]).peak, frame[1].peak);
  assert.equal(meterFraction(1), 5 / 6);
  assert.equal(meterFraction(0), 0);
  assert.equal(meterFraction(0.001), 0);
  assert.equal(meterFraction(0.1), 5 / 9);
  assert.equal(meterFraction(NaN), 0);
  assert.equal(normalizeMeters([{ id: 999, peak: 1 }], state).size, 0);
  assert.equal(state.revision, snapshot.revision);

  // Stereo RMS scaling and DAW peak-hold ballistics.
  const stereo = normalizeMeters(
    [{ id: 0, peak: 0.8, peak_l: 0.8, peak_r: 0.4, rms: 0.2 }],
    state,
  ).get([...state.channels.keys()][0]);
  assert.ok(Math.abs(stereo.rmsL - 0.2) < 1e-9);
  assert.ok(Math.abs(stereo.rmsR - 0.1) < 1e-9);

  let hold = stepPeakHold(undefined, 0.8, meterFraction(0.2), 1000);
  const initialLevel = hold.level;
  assert.ok(initialLevel > meterFraction(0.2));
  // Holds steady during PEAK_HOLD_MS even after signal drops to silence.
  hold = stepPeakHold(hold, 0, 0, 1000 + PEAK_HOLD_MS - 50);
  assert.equal(hold.level, initialLevel);
  // Smoothly decays downward after PEAK_HOLD_MS.
  hold = stepPeakHold(hold, 0, 0, 1000 + PEAK_HOLD_MS + 300);
  assert.ok(hold.level < initialLevel && hold.level > 0);
  // Settles cleanly to 0 after sufficient time.
  hold = stepPeakHold(hold, 0, 0, 10000);
  assert.equal(hold.level, 0);
});

test("new toggle matching tolerates native float32 parameter roundoff", async () => {
  const { initializeToggle } =
    await import("../control-surface/editor/model.mjs");
  const { createButton } = await import("../control-surface/project/model.mjs");
  const state = normalizeState(snapshot.state, snapshot.revision, 1),
    channel = [...state.channels.values()][1],
    effect = channel.effects[0];
  const button = {
    ...createButton("toggle"),
    on: [
      {
        id: "p",
        kind: "effect.primary",
        channel: channel.id,
        instance: effect.instance,
        parameter: "0",
        value: 0.15,
      },
    ],
  };
  assert.equal(initializeToggle(button, state).state, true);
});
