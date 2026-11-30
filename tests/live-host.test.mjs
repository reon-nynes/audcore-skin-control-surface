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
  dbMeterFraction,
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

  // Loudness parsing (LUFS/dB), stereo fallback, and maxDb rail scaling.
  const firstId = [...state.channels.keys()][0];
  const withStereoLoudness = normalizeMeters(
    [
      {
        id: 0,
        peak: 0.5,
        peak_l: 0.5,
        peak_r: 0.4,
        rms: 0.2,
        loudness: -18,
        stereo_loudness: [-16, -20],
      },
    ],
    state,
  ).get(firstId);
  assert.equal(withStereoLoudness.loudness, -18);
  assert.equal(withStereoLoudness.loudnessL, -16);
  assert.equal(withStereoLoudness.loudnessR, -20);

  const withMonoLoudness = normalizeMeters(
    [
      {
        id: 0,
        peak: 0.5,
        peak_l: 0.5,
        peak_r: 0.4,
        rms: 0.2,
        loudness: -22,
        stereo_loudness: null,
      },
    ],
    state,
  ).get(firstId);
  assert.equal(withMonoLoudness.loudness, -22);
  assert.equal(withMonoLoudness.loudnessL, -22);
  assert.equal(withMonoLoudness.loudnessR, -22);

  const withoutLoudness = normalizeMeters(
    [{ id: 0, peak: 0.5, peak_l: 0.5, peak_r: 0.4, rms: 0.2, loudness: NaN }],
    state,
  ).get(firstId);
  assert.equal(withoutLoudness.loudness, null);
  assert.equal(withoutLoudness.loudnessL, null);
  assert.equal(withoutLoudness.loudnessR, null);

  assert.equal(dbMeterFraction(-120), 0);
  assert.equal(dbMeterFraction(-60), 0);
  assert.equal(dbMeterFraction(NaN), 0);
  assert.equal(dbMeterFraction(-24, 12), 0.5);
  assert.equal(dbMeterFraction(0, 12), 5 / 6);
  assert.equal(dbMeterFraction(12, 12), 1);
  assert.equal(dbMeterFraction(0, 0), 1);
  assert.equal(dbMeterFraction(-30, 0), 0.5);
  assert.equal(meterFraction(1, 0), 1);
  assert.equal(stepPeakHold(undefined, 1, 0, 1000, 0).level, 1);

  let subArgs = null;
  const meterAdapter = createHostAdapter({
    meters: {
      subscribe(fn, options) {
        subArgs = [fn, options];
        return () => {};
      },
    },
  });
  const listener = () => {};
  meterAdapter.subscribeMeters(listener, false);
  assert.deepEqual(subArgs[1], { loudness: false });
  meterAdapter.subscribeMeters(listener, true);
  assert.equal(subArgs[0], listener);
  assert.deepEqual(subArgs[1], { loudness: true });
});

test("sidechain labels preserve the target alias and omit the host descriptor", () => {
  const raw = structuredClone(snapshot.state);
  const target = raw.channels.flatMap(c => c.rack)[0];
  target.alias = "侧链 Bus";
  delete raw.effectLabels[target.instance];
  raw.sidechainLabels[target.instance] = "侧链 侧链 Bus";
  raw.channels[1].sends = [{id:"test-send", enabled:true, level_db:0, tap:1, dest:{kind:"sidechain",instance:target.instance}}];
  const sender = normalizeState(raw, 1, 1).channels.get(raw.channels[1].chain_uuid);
  assert.equal(sender.sends[0].label, "侧链 Bus");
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

test("readEvent and normalizeState clamp out-of-range FX primary and wet values to 0-1", () => {
  const highEvent = {
    type: "primary",
    revision: snapshot.revision + 1,
    instance: 2,
    parameter: {
      ...snapshot.state.primary["2"],
      normalized: 1.15,
    },
  };
  const rawHigh = readEvent(highEvent, snapshot.state);
  assert.equal(rawHigh.primary[2].normalized, 1);

  const lowEvent = {
    type: "primary",
    revision: snapshot.revision + 2,
    instance: 2,
    parameter: {
      ...snapshot.state.primary["2"],
      normalized: -0.05,
    },
  };
  const rawLow = readEvent(lowEvent, rawHigh);
  assert.equal(rawLow.primary[2].normalized, 0);

  rawLow.channels[1].rack[0].wet = 1.4;
  const normalized = normalizeState(rawLow, snapshot.revision + 2, 1);
  const fx = [...normalized.channels.values()][1].effects[0];
  assert.equal(fx.wet, 1);
  assert.equal(fx.primaries[0].normalized, 0);
});
