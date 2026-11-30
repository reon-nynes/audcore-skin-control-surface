import test from "node:test";
import assert from "node:assert/strict";
import { createMidiPlayback } from "../control-surface/midi/playback.mjs";
import { validateMappings } from "../control-surface/midi/mappings.mjs";
const source = (portId) => ({ portId, channel: 1, family: "cc", number: 7 });
const target = (kind, type) => ({
  ref: { kind, channel: "c", buttonId: "key" },
  range: { type, min: 0, max: 100, decision: 50 },
});
const mute = target("channel.mute", "switch"),
  key = target("surface.button", "action");
test("a second learned press reaches the executor while the first timed macro is running", async () => {
  const { promise, resolve } = Promise.withResolvers();
  const presses = [];
  const { send } = setup([key], {
    pressButton: (id) => {
      presses.push(id);
      return promise;
    },
  });
  const first = send("a", 127),
    second = send("b", 127);
  await new Promise((r) => setTimeout(r, 0));
  const beforeFinish = presses.length;
  resolve();
  await Promise.all([first, second]);
  assert.equal(beforeFinish, 2);
});
function setup(targets, options = {}) {
  const writes = [],
    presses = [];
  const p = createMidiPlayback({
    getMappings: () =>
      ["a", "b"].map((id) => ({ source: source(id), targets })),
    writeTarget: async (ref, v) => writes.push(v),
    pressButton: async (id) => presses.push(id),
    isAvailable: () => true,
    onError: (e) => {
      throw e;
    },
    ...options,
  });
  return {
    p,
    writes,
    presses,
    send: (id, value) => p.receive({ source: source(id), value }),
  };
}
test("an unrelated mapping edit preserves held buttons; deleting a binding cancels its queued write", async () => {
  let mappings = [
    { source: source("a"), targets: [key] },
    { source: source("b"), targets: [mute] },
  ];
  const { p, send, presses, writes } = setup([], {
    getMappings: () => mappings,
  });
  await send("a", 127);
  const pending = send("b", 127);
  mappings = [structuredClone(mappings[0])];
  p.refreshMappings();
  await pending;
  await send("a", 127);
  assert.deepEqual(presses, ["key"]);
  assert.deepEqual(writes, []);
});
test("interleaved sources keep all switch writes in arrival order; triggers are independent", async () => {
  const actual = [];
  const { send, presses } = setup([mute, key], {
    writeTarget: async (_, v) => {
      if (!actual.length) await new Promise((r) => setTimeout(r, 6));
      actual.push(v);
    },
  });
  await Promise.all([
    send("a", 127),
    send("b", 0),
    send("a", 127),
    send("b", 127),
  ]);
  assert.deepEqual(actual, [true, false, true, true]);
  assert.equal(presses.length, 2);
  await send("a", 0);
  await send("a", 127);
  assert.equal(presses.length, 3);
});
test("reset cancels queued work; disconnect rearms; missing target cannot block another", async () => {
  const { p, send, writes, presses } = setup([mute, key], {
    isAvailable: (r) => r.kind !== "channel.mute",
  });
  const pending = send("a", 127);
  p.reset();
  await pending;
  assert.deepEqual(presses, []);
  await send("a", 127);
  p.forgetPort("a");
  assert.equal(presses.length, 1);
  await send("a", 127);
  assert.equal(presses.length, 2);
  assert.deepEqual(writes, []);
});

test("continuous MIDI writes coalesce stale intermediate values while an earlier write is in flight", async () => {
  const fader = {
    ref: { kind: "channel.gain", channel: "c" },
    range: { type: "continuous", min: -60, max: 0, step: 0.1 },
  };
  let releaseFirst;
  const writes = [];
  const { send } = setup([fader], {
    writeTarget: async (_, value) => {
      writes.push(value);
      if (writes.length === 1) {
        await new Promise((resolve) => {
          releaseFirst = resolve;
        });
      }
    },
  });
  const p1 = send("a", 10);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(writes.length, 1);
  // Burst 4 intermediate CC values while write #1 is still in flight; only the latest (127 -> 0 dB) should run next.
  const burst = [send("a", 30), send("a", 60), send("a", 90), send("a", 127)];
  releaseFirst();
  await Promise.all([p1, ...burst]);
  assert.equal(writes.length, 2);
  assert.equal(writes[1], 0);
});

test("single CC sweep across a switch decision point skips redundant same-state writes", async () => {
  const writes = [];
  const { send } = setup([mute], {
    writeTarget: async (_, v) => {
      writes.push(v);
    },
  });
  for (const cc of [0, 10, 30, 50, 63, 64, 80, 127, 63, 20]) {
    await send("a", cc);
  }
  assert.deepEqual(writes, [false, true, false]);
});

test("note mappings support Note On (default) and Note Off triggers independently on the same note", async () => {
  const noteOnSource = { portId: "k", channel: 1, family: "note", number: 60 };
  const noteOffSource = {
    portId: "k",
    channel: 1,
    family: "note",
    number: 60,
    trigger: "off",
  };
  const presses = [];
  const p = createMidiPlayback({
    getMappings: () => [
      {
        source: noteOnSource,
        targets: [
          {
            ref: { kind: "surface.button", buttonId: "on-btn" },
            range: { type: "action", min: 0, max: 100, decision: 50 },
          },
        ],
      },
      {
        source: noteOffSource,
        targets: [
          {
            ref: { kind: "surface.button", buttonId: "off-btn" },
            range: { type: "action", min: 0, max: 100, decision: 50 },
          },
        ],
      },
    ],
    writeTarget: async () => {},
    pressButton: async (id) => presses.push(id),
    isAvailable: () => true,
    onError: (e) => {
      throw e;
    },
  });
  // Press note -> fires on-btn, rearms off-btn
  await p.receive({ source: noteOnSource, value: 100 });
  assert.deepEqual(presses, ["on-btn"]);
  // Release note -> fires off-btn, rearms on-btn
  await p.receive({ source: noteOnSource, value: 0 });
  assert.deepEqual(presses, ["on-btn", "off-btn"]);
  // Press again -> fires on-btn again
  await p.receive({ source: noteOnSource, value: 110 });
  assert.deepEqual(presses, ["on-btn", "off-btn", "on-btn"]);
});

test("disabled MIDI mappings pass validation and are skipped at runtime", async () => {
  const src = { portId: "k", channel: 1, family: "cc", number: 21 };
  const mapping = {
    id: "m1",
    name: "Muted CC",
    enabled: false,
    source: src,
    targets: [
      {
        ref: { kind: "surface.button", buttonId: "btn-1" },
        range: { type: "action", min: 0, max: 100, decision: 50 },
      },
    ],
  };
  validateMappings([mapping], 64, () => {});
  assert.throws(() =>
    validateMappings([{ ...mapping, enabled: "false" }], 64, () => {}),
  );

  const presses = [];
  const p = createMidiPlayback({
    getMappings: () => [mapping],
    writeTarget: async () => {},
    pressButton: async (id) => presses.push(id),
    isAvailable: () => true,
    onError: (e) => {
      throw e;
    },
  });
  await p.receive({ source: src, value: 127 });
  assert.deepEqual(presses, []);

  // Re-enabling restores execution.
  delete mapping.enabled;
  await p.receive({ source: src, value: 127 });
  assert.deepEqual(presses, ["btn-1"]);
});
