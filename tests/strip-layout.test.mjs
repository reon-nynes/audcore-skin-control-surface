import test from "node:test";
import assert from "node:assert/strict";
import {
  MIN_LOWER_HEIGHT,
  MIN_COMPACT_LOWER_HEIGHT,
  MIN_ROUTING_HEIGHT,
  DEFAULT_LOWER_HEIGHT,
  MAX_LOWER_HEIGHT,
  TOOL_ORDER,
  DEFAULT_TOOL_METRICS,
  resolveChannelControls,
  resolveEffectiveChannelControls,
  resolveStripVerticalLayout,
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
  assert.deepEqual(
    clampOperationValue(
      { kind: "effect.primary", channel: "c1", instance: "fx1", parameter: "0", value: 1.4 },
      unlimited,
    ),
    { kind: "effect.primary", channel: "c1", instance: "fx1", parameter: "0", value: 1 },
  );
  assert.deepEqual(
    clampOperationValue(
      { kind: "effect.primary", channel: "c1", instance: "fx1", parameter: "0", value: -0.2 },
      unlimited,
    ),
    { kind: "effect.primary", channel: "c1", instance: "fx1", parameter: "0", value: 0 },
  );
  assert.deepEqual(
    clampOperationValue(
      { kind: "effect.wet", channel: "c1", instance: "fx1", value: 1.5 },
      unlimited,
    ),
    { kind: "effect.wet", channel: "c1", instance: "fx1", value: 1 },
  );
  assert.deepEqual(
    clampOperationValue(
      { kind: "effect.wet", channel: "c1", instance: "fx1", value: -0.1 },
      unlimited,
    ),
    { kind: "effect.wet", channel: "c1", instance: "fx1", value: 0 },
  );
});

test("visibleToolButtons drops from top down (FX first) and adapts to enabled subset", () => {
  // 6 buttons need 34 + 36 + 36 + 34 + 37 + 26 + 5*3 = 218px budget -> 218 + 56 + 52 = 326px
  assert.deepEqual(visibleToolButtons(TOOL_ORDER, 326), [
    "fx",
    "solo",
    "phase",
    "link",
    "shortcut",
    "record",
  ]);
  // At DEFAULT_LOWER_HEIGHT = 290, 5 buttons fit (solo..record need 181 + 108 = 289px).
  assert.deepEqual(visibleToolButtons(TOOL_ORDER, DEFAULT_LOWER_HEIGHT), [
    "solo",
    "phase",
    "link",
    "shortcut",
    "record",
  ]);
  // A bound or unbound shortcut reserves 37px; solo & phase reserve 36px; link reserves 34px.
  assert.deepEqual(visibleToolButtons(TOOL_ORDER, 250), [
    "phase",
    "link",
    "shortcut",
    "record",
  ]);
  assert.deepEqual(visibleToolButtons(TOOL_ORDER, 211), [
    "link",
    "shortcut",
    "record",
  ]);
  assert.deepEqual(visibleToolButtons(TOOL_ORDER, 173), ["record"]);
  assert.deepEqual(visibleToolButtons(TOOL_ORDER, 174), ["shortcut", "record"]);
  assert.deepEqual(visibleToolButtons(TOOL_ORDER, 180), ["shortcut", "record"]);
  assert.deepEqual(visibleToolButtons(TOOL_ORDER, 150), ["record"]);
  assert.deepEqual(visibleToolButtons(TOOL_ORDER, 132), []);

  // Three buttons including the enlarged link and taller shortcut fit at 211px.
  assert.deepEqual(visibleToolButtons(["link", "shortcut", "record"], 211), [
    "link",
    "shortcut",
    "record",
  ]);
});

test("faderScaleTicks adapts step density (6, 12, 24 dB) and respects maxDb", () => {
  const ticks6 = faderScaleTicks({ minDb: -60, maxDb: 12, railHeight: 240 });
  assert.equal(ticks6[0].db, 12);
  assert.equal(ticks6[0].label, "+12");
  assert.equal(ticks6[0].fraction, 1);
  assert.equal(ticks6[1].db, 6);
  assert.equal(ticks6[1].label, "+6");
  assert.equal(ticks6[2].db, 0);
  assert.equal(ticks6[2].label, "0");
  assert.equal(ticks6[3].db, -6);
  assert.equal(ticks6[3].label, "-6");
  assert.equal(ticks6.at(-2).db, -54);
  assert.equal(ticks6.at(-2).label, "-54");
  assert.deepEqual(ticks6.at(-1), { db: -60, label: "-∞", fraction: 0 });

  const ticks12 = faderScaleTicks({ minDb: -60, maxDb: 12, railHeight: 120 });
  assert.deepEqual(
    ticks12.map((t) => t.label),
    ["+12", "0", "-12", "-24", "-36", "-48", "-∞"],
  );

  const ticks24 = faderScaleTicks({ minDb: -60, maxDb: 12, railHeight: 70 });
  assert.deepEqual(
    ticks24.map((t) => t.label),
    ["+12", "-12", "-36", "-∞"],
  );

  const ticksLimited = faderScaleTicks({ minDb: -60, maxDb: 0, railHeight: 200 });
  assert.deepEqual(ticksLimited[0], { db: 0, label: "0", fraction: 1 });
  assert.deepEqual(ticksLimited.at(-1), { db: -60, label: "-∞", fraction: 0 });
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

  // Default Audcore policy keeps bypassed plugin latency; keepBypassLatency: false drops it.
  assert.equal(effectLatencyMs({ ...fxHigh, bypass: true }, raw), 10);
  assert.equal(hasHighEffectDelay({ ...fxHigh, bypass: true }, raw), true);
  const dropBypass = { ...raw, latencyPolicy: { keepBypassLatency: false } };
  assert.equal(effectLatencyMs({ ...fxHigh, bypass: true }, dropBypass), 0);
  assert.equal(hasHighEffectDelay({ ...fxHigh, bypass: true }, dropBypass), false);
  assert.equal(effectLatencyMs({ ...fxHigh, offline: true }, raw), 0);
  assert.equal(hasHighEffectDelay({ ...fxHigh, offline: true }, raw), false);
  // Missing audio.sampleRate falls back to graph.sample_rate or 48000 Hz.
  assert.equal(effectLatencyMs(fxHigh, { effectInfo: raw.effectInfo }), 10);
  assert.equal(hasHighEffectDelay(fxHigh, { effectInfo: raw.effectInfo }), true);
});

test("resolveStripVerticalLayout fits Audcore minimum heights without overflowing footer behind status bar", () => {
  assert.equal(MIN_COMPACT_LOWER_HEIGHT, 96);
  assert.equal(MIN_ROUTING_HEIGHT, 64);

  // Normal height reserves MIN_ROUTING_HEIGHT (64px) for routing and keeps desired lowerHeight
  const normal = resolveStripVerticalLayout({
    viewportHeight: 824,
    desiredLowerHeight: 290,
    hasInput: true,
    showRouting: true,
  });
  assert.equal(normal.compactHeight, false);
  assert.equal(normal.effectiveLowerHeight, 290);
  assert.equal(normal.maxLowerHeight, 687);
  assert.equal(normal.routingHeight, 461);

  // Audcore lowest height (~320px WebView -> 244px mixer): keeps 132px lower, shrinks routing to 39px, no vertical scroll
  const audcoreMin = resolveStripVerticalLayout({
    viewportHeight: 244,
    desiredLowerHeight: 290,
    hasInput: true,
    showRouting: true,
  });
  assert.equal(audcoreMin.compactHeight, false);
  assert.equal(audcoreMin.stripHeight, 244);
  assert.equal(audcoreMin.effectiveLowerHeight, 132);
  assert.equal(audcoreMin.routingHeight, 39);
  assert.equal(
    audcoreMin.chromeHeight + audcoreMin.routingHeight + audcoreMin.effectiveLowerHeight,
    244,
  );

  // Even shorter viewport (252px WebView -> 176px mixer, or 320px @ 1.25x -> 180px): collapses routing, compacts lower cleanly
  const compact = resolveStripVerticalLayout({
    viewportHeight: 176,
    desiredLowerHeight: 290,
    hasInput: true,
    showRouting: true,
  });
  assert.equal(compact.compactHeight, false);
  assert.equal(compact.stripHeight, 176);
  assert.equal(compact.effectiveLowerHeight, 103);
  assert.equal(compact.routingHeight, 0);
  assert.equal(
    compact.chromeHeight + compact.routingHeight + compact.effectiveLowerHeight,
    176,
  );

  // Ultra-tiny viewport below minStripHeight activates .compact-height scroll fallback
  const tiny = resolveStripVerticalLayout({
    viewportHeight: 24,
    desiredLowerHeight: 290,
    hasInput: true,
    showRouting: true,
  });
  assert.equal(tiny.compactHeight, true);
  assert.equal(tiny.stripHeight, 169);
  assert.equal(tiny.effectiveLowerHeight, 96);
  assert.equal(tiny.routingHeight, 0);

  // Without routing or input, minStripHeight adapts accordingly
  const noRouting = resolveStripVerticalLayout({
    viewportHeight: 160,
    desiredLowerHeight: 290,
    hasInput: false,
    showRouting: false,
  });
  assert.equal(noRouting.compactHeight, false);
  assert.equal(noRouting.minStripHeight, 130);
  assert.equal(noRouting.effectiveLowerHeight, 126);
  assert.equal(noRouting.routingHeight, 0);
});

test("resolveEffectiveChannelControls syncs initial normal-mode visibility from Audcore and keeps Zen mode independent", () => {
  const rawHidden = {
    channelControls: {
      input: false,
      effects: false,
      sends: false,
      fx: false,
      solo: false,
      phase: false,
      recording: false,
      gainLimit: true,
    },
  };
  // First-time load (no saved skin controls): normal mode syncs Audcore channelControls while skin-only controls default on
  const syncedHidden = resolveEffectiveChannelControls(rawHidden, {
    zenMode: false,
  });
  assert.deepEqual(syncedHidden, {
    input: false,
    effects: false,
    sends: false,
    fx: false,
    solo: false,
    phase: false,
    link: true,
    shortcut: true,
    recording: false,
    statusBar: true,
    gainLimit: true,
    faderMaxDb: 0,
    sendMaxDb: 0,
  });

  // Audcore default-like snapshot (effects on, fx bypass off, solo off, phase off) keeps FX visible and hides solo/phase
  const rawTypical = {
    channelControls: {
      input: true,
      effects: true,
      sends: true,
      fx: false,
      solo: false,
      phase: false,
      recording: true,
      gainLimit: false,
    },
  };
  const syncedTypical = resolveEffectiveChannelControls(rawTypical, {
    zenMode: false,
  });
  assert.equal(syncedTypical.input, true);
  assert.equal(syncedTypical.effects, true);
  assert.equal(syncedTypical.fx, true);
  assert.equal(syncedTypical.sends, true);
  assert.equal(syncedTypical.solo, false);
  assert.equal(syncedTypical.phase, false);
  assert.equal(syncedTypical.recording, true);

  // Without Audcore channelControls, normal mode defaults all 9 controls on
  const fallbackNormal = resolveEffectiveChannelControls(undefined, {
    zenMode: false,
  });
  assert.equal(fallbackNormal.solo, true);
  assert.equal(fallbackNormal.phase, true);
  assert.equal(fallbackNormal.statusBar, true);

  // Zen mode defaults to only solo, shortcut, and rec (independent of Audcore channelControls)
  const zen = resolveEffectiveChannelControls(rawHidden, { zenMode: true });
  assert.deepEqual(zen, {
    input: false,
    effects: false,
    sends: false,
    fx: false,
    solo: true,
    phase: false,
    link: false,
    shortcut: true,
    recording: true,
    statusBar: false,
    gainLimit: true,
    faderMaxDb: 0,
    sendMaxDb: 0,
  });

  // Explicit skin overrides take precedence over Audcore defaults independently for normal vs Zen modes
  const customNormal = resolveEffectiveChannelControls(rawHidden, {
    zenMode: false,
    controls: { fx: true, solo: true, statusBar: false },
    zenControls: { phase: true },
  });
  assert.equal(customNormal.fx, true);
  assert.equal(customNormal.effects, true);
  assert.equal(customNormal.solo, true);
  assert.equal(customNormal.phase, false);
  assert.equal(customNormal.statusBar, false);

  const customZen = resolveEffectiveChannelControls(rawHidden, {
    zenMode: true,
    controls: { fx: true, statusBar: false },
    zenControls: { phase: true, rec: false },
  });
  assert.equal(customZen.phase, true);
  assert.equal(customZen.recording, false);
  assert.equal(customZen.solo, true);
  assert.equal(customZen.shortcut, true);
  assert.equal(customZen.fx, false);
});
