import test from "node:test";
import assert from "node:assert/strict";
import {
  createProject,
  createButton,
  updateProject,
} from "../control-surface/project/model.mjs";
import {
  parseProject,
  serializeProject,
  validateProject,
} from "../control-surface/project/codec.mjs";
export const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4E8AAAAASUVORK5CYII=";
test("surface_round_trip_is_lossless", () => {
  for (const mode of ["docked", "floating", "fullscreen"]) {
    const p = createProject(
      {
        channels: new Map([
          ["c", { hidden: true, effects: [{ instance: "e" }] }],
        ]),
      },
      { id: "p", name: "Surface" },
    );
    p.panel.mode = mode;
    p.channels.c.fxSlots = [null, "e"];
    p.assets.a = { mime: "image/png", encoding: "base64", data: png };
    const b = createButton("toggle");
    Object.assign(b, { icon: "a", state: false, columnSpan: 2 });
    b.on = [
      {
        id: "on",
        kind: "channel.gain",
        channel: "c",
        value: -3,
        pairId: "pair",
        origin: "explicit",
      },
    ];
    b.off = [
      {
        id: "off",
        kind: "channel.gain",
        channel: "c",
        value: -12,
        pairId: "pair",
        origin: "generated",
      },
    ];
    p.buttons.push(b);
    assert.deepEqual(parseProject(serializeProject(p)), p);
    assert.equal(p.channels.c.visible, false);
  }
  assert.throws(
    () => parseProject('{"format":"audctl","version":999}'),
    /version/i,
  );
});
test("invalid imports cannot smuggle relative actions or broken dimensions and assets", () => {
  const p = createProject({ channels: new Map() }, { id: "p" });
  const b = createButton();
  p.buttons.push(b);
  for (const breakIt of [
    (q) => (q.panel.columns = 0),
    (q) => (q.panel.floating.width = Infinity),
    (q) =>
      (q.buttons[0].actions = [
        { id: "x", kind: "channel.incrementGain", channel: "c", value: 1 },
      ]),
    (q) =>
      (q.assets.a = { mime: "image/png", encoding: "base64", data: "AAAA" }),
    (q) =>
      (q.buttons[0].actions = [
        { id: "x", kind: "transport.playing", value: true },
        { id: "x", kind: "transport.playing", value: false },
      ]),
  ]) {
    const q = structuredClone(p);
    breakIt(q);
    assert.throws(() => serializeProject(q));
  }
  assert.throws(() => parseProject(" ".repeat(32 * 1024 * 1024 + 1)), /large/i);
  const before = structuredClone(p);
  assert.throws(() =>
    updateProject(p, (q) => ({ ...q, panel: { ...q.panel, columns: -1 } })),
  );
  assert.deepEqual(p, before);
});

test("validateProject accepts optional mixer.lowerHeight within [132, 10000] and rejects out-of-range values", () => {
  const p = createProject({ channels: new Map() }, { id: "p" });
  assert.doesNotThrow(() =>
    validateProject({ ...p, mixer: { fxRatio: 0.72 } }),
  );
  assert.doesNotThrow(() =>
    validateProject({ ...p, mixer: { fxRatio: 0.72, lowerHeight: 132 } }),
  );
  assert.doesNotThrow(() =>
    validateProject({ ...p, mixer: { fxRatio: 0.72, lowerHeight: 1400 } }),
  );
  assert.doesNotThrow(() =>
    validateProject({ ...p, mixer: { lowerHeight: 290 } }),
  );
  assert.throws(
    () => validateProject({ ...p, mixer: { fxRatio: 0.72, lowerHeight: 100 } }),
    /mixer/i,
  );
  assert.throws(
    () =>
      validateProject({ ...p, mixer: { fxRatio: 0.72, lowerHeight: 10001 } }),
    /mixer/i,
  );
});
