import test from "node:test";
import assert from "node:assert/strict";
import { createMidiPlayback } from "../control-surface/midi/playback.mjs";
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
