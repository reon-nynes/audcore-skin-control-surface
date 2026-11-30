import test from "node:test";
import assert from "node:assert/strict";
import { state } from "./helpers/host.mjs";
import { readEvent, normalizeState } from "../control-surface/host/adapter.mjs";
import { fxDelay } from "../control-surface/mixer/presentation.mjs";
import {
  effectLatencyMs,
  hasHighEffectDelay,
} from "../control-surface/mixer/strip-layout.mjs";
import {
  createLatencyCalculator,
  isRouteBridge,
  resolveSampleRate,
} from "../control-surface/mixer/latency.mjs";

test("isRouteBridge matches Audcore WDM route bridge aliases up to u8 max", () => {
  assert.equal(isRouteBridge({ alias: "@wdm-play-0" }), true);
  assert.equal(isRouteBridge({ alias: "@wdm-rec-255" }), true);
  assert.equal(isRouteBridge({ identity: { alias: "@wdm-play-+12" } }), true);
  assert.equal(isRouteBridge({ alias: "@wdm-play-256" }), false);
  assert.equal(isRouteBridge({ alias: "@wdm-play--1" }), false);
  assert.equal(isRouteBridge({ alias: "EQ" }), false);
  assert.equal(isRouteBridge({}), false);
});

test("resolveSampleRate prefers live audio sampleRate, then graph sample_rate, then 48000", () => {
  assert.equal(
    resolveSampleRate({ audio: { sampleRate: 44100 }, graph: { sample_rate: 96000 } }),
    44100,
  );
  assert.equal(
    resolveSampleRate({ audio: { sampleRate: 0 }, graph: { sample_rate: 96000 } }),
    96000,
  );
  assert.equal(
    resolveSampleRate({ audio: { sampleRate: 0 }, graph: { sample_rate: null } }),
    48000,
  );
  assert.equal(resolveSampleRate({}), 48000);
});

test("fxDelay and effectLatencyMs respect latencyPolicy.keepBypassLatency, offline, and route bridges", () => {
  const host = state();
  const c = [...host.channels.values()][1];
  host.raw.audio = { sampleRate: 48000, running: true };
  host.raw.graph.sample_rate = 48000;
  host.raw.graph.pdc = true;
  host.raw.effectInfo = {};
  for (const [i, e] of c.effects.entries()) {
    e.bypass = false;
    e.offline = false;
    host.raw.effectInfo[e.identity.instance] = {
      latencySamples: i === 0 ? 480 : i === 1 ? 240 : 0,
    };
  }
  c.fxBypass = false;

  // Default Audcore policy keeps bypass latency (10ms + 5ms = 15ms -> "15ms")
  assert.deepEqual(fxDelay(c, host.raw), {
    milliseconds: 15,
    text: "15ms",
    mismatchMilliseconds: 0,
    mismatch: "",
    high: true,
    ignored: false,
  });

  // Bypassing an effect or whole FX chain keeps latency when keepBypassLatency is omitted/true
  c.effects[0].bypass = true;
  assert.equal(effectLatencyMs(c.effects[0], host.raw, false), 10);
  assert.equal(hasHighEffectDelay(c.effects[0], host.raw, false), true);
  assert.equal(fxDelay(c, host.raw).text, "15ms");

  c.fxBypass = true;
  assert.equal(effectLatencyMs(c.effects[0], host.raw, true), 10);
  assert.equal(fxDelay(c, host.raw).text, "15ms");

  // With keepBypassLatency: false, bypassed effects and fxBypass channels drop to 0
  host.raw.latencyPolicy = { keepBypassLatency: false };
  assert.equal(effectLatencyMs(c.effects[0], host.raw, false), 0);
  assert.equal(hasHighEffectDelay(c.effects[0], host.raw, false), false);
  assert.equal(fxDelay(c, host.raw), null);

  c.fxBypass = false;
  assert.equal(fxDelay(c, host.raw).text, "5.0ms");

  // Route bridges keep their latency even when bypassed with keepBypassLatency: false
  c.effects[0].identity.alias = "@wdm-play-0";
  assert.equal(effectLatencyMs(c.effects[0], host.raw, false), 10);
  assert.equal(fxDelay(c, host.raw).text, "15ms");

  // Offline always drops latency to 0 even for route bridges and keepBypassLatency: true
  host.raw.latencyPolicy = { keepBypassLatency: true };
  c.effects[0].offline = true;
  assert.equal(effectLatencyMs(c.effects[0], host.raw, false), 0);
  assert.equal(fxDelay(c, host.raw).text, "5.0ms");
});

test("fxDelay formatting matches Audcore rounding and hides sub-0.05ms totals without mismatch", () => {
  const host = state();
  const c = [...host.channels.values()][1];
  host.raw.audio = { sampleRate: 0, running: false };
  host.raw.graph.sample_rate = 48000;
  host.raw.graph.pdc = true;
  c.fxBypass = false;
  for (const e of c.effects) {
    e.bypass = false;
    e.offline = false;
  }

  // Falls back to graph.sample_rate when audio.sampleRate is 0
  host.raw.effectInfo = { [c.effects[0].identity.instance]: { latencySamples: 24 } };
  assert.equal(fxDelay(c, host.raw).text, "0.5ms");
  assert.equal(fxDelay(c, host.raw).high, false);

  // >= 10ms formats to integer ms
  host.raw.effectInfo = { [c.effects[0].identity.instance]: { latencySamples: 600 } }; // 12.5ms
  assert.equal(fxDelay(c, host.raw).text, "13ms");
  assert.equal(fxDelay(c, host.raw).high, true);

  // Rounds to 0.0ms -> hidden when no mismatch
  host.raw.effectInfo = { [c.effects[0].identity.instance]: { latencySamples: 1 } }; // 0.0208ms
  assert.equal(fxDelay(c, host.raw), null);
});

test("createLatencyCalculator computes uncompensated route delay mismatch when graph.pdc is false", () => {
  const raw = {
    audio: { sampleRate: 48000, running: true },
    latencyPolicy: { keepBypassLatency: false },
    effectInfo: {
      10: { latencySamples: 240 }, // 5.0ms on Singing
      20: { latencySamples: 480 }, // 10ms on Reverb
      30: { latencySamples: 24 },  // 0.5ms on Mix
    },
    graph: {
      sample_rate: 48000,
      pdc: false,
      chains: [
        {
          id: 1,
          inputs: [0],
          fx_bypass: false,
          ignore_latency: false,
          rack: [],
          sends: [
            { dest: { kind: "chain", id: 2 }, enabled: true, tap: 2 },
            { dest: { kind: "chain", id: 3 }, enabled: true, tap: 2 },
          ],
        },
        {
          id: 2, // Chat: 0ms rack -> Wet
          inputs: [],
          fx_bypass: false,
          ignore_latency: false,
          rack: [],
          sends: [{ dest: { kind: "chain", id: 5 }, enabled: true, tap: 2 }],
        },
        {
          id: 3, // Singing: 5ms rack -> Reverb (post-FX) and Wet (post-FX) and DirectPre (pre-FX)
          inputs: [],
          fx_bypass: false,
          ignore_latency: false,
          rack: [{ instance: 10, bypass: false, offline: false }],
          sends: [
            { dest: { kind: "chain", id: 4 }, enabled: true, tap: 2 },
            { dest: { kind: "chain", id: 5 }, enabled: true, tap: 2 },
            { dest: { kind: "chain", id: 7 }, enabled: true, tap: 0 }, // pre-FX: 0ms
            { dest: { kind: "chain", id: 7 }, enabled: true, tap: 2 }, // post-FX: 5ms
            { dest: { kind: "sidechain", instance: 30 }, enabled: true, tap: 2 },
          ],
        },
        {
          id: 4, // Reverb: 10ms rack -> Wet (total 15ms)
          inputs: [],
          fx_bypass: false,
          ignore_latency: false,
          rack: [{ instance: 20, bypass: false, offline: false }],
          sends: [
            { dest: { kind: "chain", id: 5 }, enabled: true, tap: 2 },
            { dest: { kind: "chain", id: 6 }, enabled: false, tap: 2 }, // disabled
          ],
        },
        {
          id: 5, // Wet: receives 0ms (Chat), 5ms (Singing), 15ms (Reverb) => mismatch 15ms, own delay 0ms
          inputs: [],
          fx_bypass: false,
          ignore_latency: true,
          rack: [],
          sends: [{ dest: { kind: "chain", id: 6 }, enabled: true, tap: 2 }],
        },
        {
          id: 6, // Mix: has virtual_input (0ms) + Wet (15ms) => mismatch 15ms, own delay 0.5ms
          inputs: [],
          virtual_input: 1,
          fx_bypass: false,
          ignore_latency: false,
          rack: [{ instance: 30, bypass: false, offline: false }],
          sends: [],
        },
        {
          id: 7, // Pre-FX vs Post-FX tap mismatch = 5.0ms
          inputs: [],
          fx_bypass: false,
          ignore_latency: false,
          rack: [],
          sends: [],
        },
      ],
    },
  };

  const calc = createLatencyCalculator(raw);

  // Wet has 0ms own delay, 15ms mismatch, ignored flag true (no own delay so text is "")
  assert.deepEqual(calc(5), {
    milliseconds: 0,
    text: "",
    mismatchMilliseconds: 15,
    mismatch: "⚠15",
    high: false,
    ignored: true,
  });

  // Mix has both own delay (0.5ms) and mismatch (15ms)
  assert.deepEqual(calc(6), {
    milliseconds: 0.5,
    text: "0.5ms",
    mismatchMilliseconds: 15,
    mismatch: "⚠15",
    high: false,
    ignored: false,
  });

  // Pre-FX tap (0ms) vs post-FX tap (5ms) produces ⚠5.0
  assert.equal(calc(7).mismatch, "⚠5.0");

  // With pdc enabled, mismatch disappears and Wet returns null
  raw.graph.pdc = true;
  const pdcCalc = createLatencyCalculator(raw);
  assert.equal(pdcCalc(5), null);
  assert.equal(pdcCalc(6).mismatch, "");
  assert.equal(pdcCalc(7), null);
});

test("createLatencyCalculator handles cyclic graphs without hanging or poisoning cache", () => {
  const raw = {
    audio: { sampleRate: 48000 },
    effectInfo: { 1: { latencySamples: 240 } },
    graph: {
      sample_rate: 48000,
      pdc: false,
      chains: [
        {
          id: 1,
          inputs: [0],
          fx_bypass: false,
          rack: [{ instance: 1, bypass: false, offline: false }],
          sends: [{ dest: { kind: "chain", id: 2 }, enabled: true, tap: 2 }],
        },
        {
          id: 2,
          inputs: [],
          fx_bypass: false,
          rack: [],
          sends: [{ dest: { kind: "chain", id: 1 }, enabled: true, tap: 2 }],
        },
      ],
    },
  };
  const calc = createLatencyCalculator(raw);
  assert.equal(calc(1).text, "5.0ms");
  assert.equal(calc(2), null);
});

test("adapter handles latencyPolicy change events and syncs fx_bypass/fxBypass", () => {
  const host = state();
  const next = readEvent(
    {
      type: "change",
      revision: host.revision + 1,
      key: "latencyPolicy",
      value: { keepBypassLatency: false },
    },
    host.raw,
  );
  assert.deepEqual(next.latencyPolicy, { keepBypassLatency: false });

  const chId = next.channels[0].id;
  const bypassed = readEvent(
    {
      type: "channel",
      revision: host.revision + 2,
      id: chId,
      field: "fx_bypass",
      value: true,
    },
    next,
  );
  const normalized = normalizeState(bypassed, host.revision + 2, host.epoch);
  assert.equal(normalized.channels.get(next.channels[0].chain_uuid).fxBypass, true);
});
