import test from "node:test";
import assert from "node:assert/strict";
import {
  MIN_LOWER_HEIGHT,
  DEFAULT_LOWER_HEIGHT,
  MAX_LOWER_HEIGHT,
  TOOL_ORDER,
  DEFAULT_TOOL_METRICS,
  resolveChannelControls,
  clampOperationValue,
  visibleToolButtons,
  faderScaleTicks,
  effectLatencyMs,
  hasHighEffectDelay,
} from "../control-surface/mixer/strip-layout.mjs";

test("resolveChannelControls applies captured defaults and honors explicit flags and gainLimit", () => {
  assert.equal(MIN_LOWER_HEIGHT, 132);
  assert.equal(DEFAULT_LOWER_HEIGHT, 290);
  assert.equal(MAX_LOWER_HEIGHT, 10000);
  assert.deepEqual(TOOL_ORDER, [
    "fx",
    "solo",
    "phase",
    "link",
    "shortcut",
    "record",
  ]);
  assert.deepEqual(DEFAULT_TOOL_METRICS, {
    topOffset: 56,
    bottomReserved: 52,
    buttonHeight: 26,
    gap: 3,
  });

  assert.deepEqual(resolveChannelControls(undefined), {
    input: true,
    effects: true,
    sends: true,
    fx: false,
    solo: false,
    phase: true,
    recording: true,
    gainLimit: false,
    faderMaxDb: 12,
    sendMaxDb: 6,
  });

  assert.deepEqual(
    resolveChannelControls({
      channelControls: {
        input: false,
        effects: false,
        sends: false,
        fx: true,
        solo: true,
        phase: false,
        recording: false,
        gainLimit: true,
      },
    }),
    {
      input: false,
      effects: false,
      sends: false,
      fx: true,
      solo: true,
      phase: false,
      recording: false,
      gainLimit: true,
      faderMaxDb: 0,
      sendMaxDb: 0,
    },
  );
});

test("clampOperationValue caps channel.gain and send.level at 0 dB only when gainLimit is true", () => {
  const unlimited = { raw: { channelControls: { gainLimit: false } } };
  const limited = { raw: { channelControls: { gainLimit: true } } };

  assert.deepEqual(
    clampOperationValue({ kind: "channel.gain", channel: "c1", value: 6 }, unlimited),
    { kind: "channel.gain", channel: "c1", value: 6 },
  );
  assert.deepEqual(
    clampOperationValue({ kind: "channel.gain", channel: "c1", value: 6 }, limited),
    { kind: "channel.gain", channel: "c1", value: 0 },
  );
  assert.deepEqual(
    clampOperationValue({ kind: "channel.gain", channel: "c1", value: -5 }, limited),
    { kind: "channel.gain", channel: "c1", value: -5 },
  );
  assert.deepEqual(
    clampOperationValue({ kind: "send.level", channel: "c1", index: 0, value: 3 }, limited),
    { kind: "send.level", channel: "c1", index: 0, value: 0 },
  );
  assert.deepEqual(
    clampOperationValue({ kind: "send.level", channel: "c1", index: 0, value: -12 }, limited),
    { kind: "send.level", channel: "c1", index: 0, value: -12 },
  );
  assert.deepEqual(
    clampOperationValue({ kind: "channel.phase", channel: "c1", value: 180 }, limited),
    { kind: "channel.phase", channel: "c1", value: 180 },
  );
});

test("visibleToolButtons drops from top down (FX first) and adapts to enabled subset", () => {
  // 6 buttons need 26 + 5*29 = 171px budget -> 171 + 56 + 52 = 279px (fits comfortably at DEFAULT_LOWER_HEIGHT = 290)
  assert.deepEqual(visibleToolButtons(TOOL_ORDER, DEFAULT_LOWER_HEIGHT), [
    "fx",
    "solo",
    "phase",
    "link",
    "shortcut",
    "record",
  ]);
  // A bound or unbound shortcut reserves the same 37px.
  assert.deepEqual(visibleToolButtons(TOOL_ORDER, 270), [
    "solo",
    "phase",
    "link",
    "shortcut",
    "record",
  ]);
  assert.deepEqual(visibleToolButtons(TOOL_ORDER, 240), [
    "phase",
    "link",
    "shortcut",
    "record",
  ]);
  assert.deepEqual(visibleToolButtons(TOOL_ORDER, 210), [
    "link",
    "shortcut",
    "record",
  ]);
  assert.deepEqual(visibleToolButtons(TOOL_ORDER, 173), ["record"]);
  assert.deepEqual(visibleToolButtons(TOOL_ORDER, 174), ["shortcut", "record"]);
  assert.deepEqual(visibleToolButtons(TOOL_ORDER, 180), ["shortcut", "record"]);
  assert.deepEqual(visibleToolButtons(TOOL_ORDER, 150), ["record"]);
  assert.deepEqual(visibleToolButtons(TOOL_ORDER, 132), []);

  // Three buttons including the taller shortcut fit at 203px.
  assert.deepEqual(visibleToolButtons(["link", "shortcut", "record"], 203), [
    "link",
    "shortcut",
    "record",
  ]);
});

test("faderScaleTicks adapts step density (6, 12, 24 dB) and respects maxDb", () => {
  const ticks6 = faderScaleTicks({ minDb: -60, maxDb: 12, railHeight: 240 });
  assert.equal(ticks6[0].db, 12);
  assert.equal(ticks6[0].label, "12");
  assert.equal(ticks6[0].fraction, 1);
  assert.equal(ticks6[1].db, 6);
  assert.equal(ticks6[1].label, "6");
  assert.equal(ticks6[2].db, 0);
  assert.equal(ticks6[2].label, "0");
  assert.equal(ticks6[3].db, -6);
  assert.equal(ticks6[3].label, "6");
  assert.equal(ticks6.at(-2).db, -54);
  assert.equal(ticks6.at(-2).label, "54");
  assert.deepEqual(ticks6.at(-1), { db: -60, label: "∞", fraction: 0 });

  const ticks12 = faderScaleTicks({ minDb: -60, maxDb: 12, railHeight: 120 });
  assert.deepEqual(
    ticks12.map((t) => t.label),
    ["12", "0", "12", "24", "36", "48", "∞"],
  );

  const ticks24 = faderScaleTicks({ minDb: -60, maxDb: 12, railHeight: 70 });
  assert.deepEqual(
    ticks24.map((t) => t.label),
    ["12", "12", "36", "∞"],
  );

  const ticksLimited = faderScaleTicks({ minDb: -60, maxDb: 0, railHeight: 200 });
  assert.deepEqual(ticksLimited[0], { db: 0, label: "0", fraction: 1 });
  assert.deepEqual(ticksLimited.at(-1), { db: -60, label: "∞", fraction: 0 });
});

test("effectLatencyMs and hasHighEffectDelay flag active >= 10 ms plugins only", () => {
  const raw = {
    audio: { sampleRate: 48000 },
    effectInfo: {
      101: { latencySamples: 480 },
      102: { latencySamples: 479 },
    },
  };
  const fxHigh = { identity: { instance: 101 }, bypass: false, offline: false };
  const fxLow = { identity: { instance: 102 }, bypass: false, offline: false };

  assert.equal(effectLatencyMs(fxHigh, raw), 10);
  assert.equal(hasHighEffectDelay(fxHigh, raw), true);
  assert.ok(effectLatencyMs(fxLow, raw) < 10);
  assert.equal(hasHighEffectDelay(fxLow, raw), false);

  assert.equal(effectLatencyMs({ ...fxHigh, bypass: true }, raw), 0);
  assert.equal(hasHighEffectDelay({ ...fxHigh, bypass: true }, raw), false);
  assert.equal(effectLatencyMs({ ...fxHigh, offline: true }, raw), 0);
  assert.equal(hasHighEffectDelay({ ...fxHigh, offline: true }, raw), false);
  assert.equal(effectLatencyMs(fxHigh, { effectInfo: raw.effectInfo }), 0);
  assert.equal(hasHighEffectDelay(fxHigh, { effectInfo: raw.effectInfo }), false);
});
