import test from "node:test";
import assert from "node:assert/strict";
import { defaultRange, mapValue } from "../control-surface/midi/mappings.mjs";
import { createProject } from "../control-surface/project/model.mjs";
import {
  parseProject,
  serializeProject,
  validateProject,
} from "../control-surface/project/codec.mjs";
test("scale and reverse target travel with independent units and threshold", () => {
  const gain = defaultRange({ kind: "channel.gain" }),
    send = defaultRange({ kind: "send.level" });
  assert.equal(mapValue(gain, 0), -60);
  assert.equal(mapValue(gain, 127), 12);
  assert.equal(mapValue(send, 127), 6);
  assert.equal(mapValue(gain, 64), -23.7);
  assert.equal(mapValue({ ...gain, min: 12, max: -60 }, 127), -60);
  assert.equal(
    defaultRange(
      { kind: "send.level" },
      { raw: { channelControls: { gainLimit: true } } },
    ).max,
    0,
  );
  const span = { type: "switch", min: 20, max: 80, decision: 25 };
  assert.equal(mapValue(span, 44), false);
  assert.equal(mapValue(span, 45), true);
  assert.equal(mapValue({ ...span, min: 80, max: 20 }, 82), true);
  assert.equal(mapValue({ ...span, min: 80, max: 20 }, 83), false);
});
test("legacy files load and shared targets round trip while malformed assignments fail", () => {
  const p = createProject({ channels: new Map() });
  assert.deepEqual(p.midiMappings, []);
  delete p.midiMappings;
  assert.deepEqual(parseProject(serializeProject(p)).midiMappings, []);
  const ref = { kind: "channel.mute", channel: "absent" };
  const target = { ref, range: defaultRange(ref) };
  const source = { portId: "a", channel: 1, family: "cc", number: 7 };
  p.midiMappings = [
    { source, targets: [target] },
    { source: { ...source, portId: "b" }, targets: [target] },
  ];
  assert.deepEqual(parseProject(serializeProject(p)), p);
  for (const bad of [
    { source: { ...source, channel: 0 }, targets: [target] },
    { source, targets: [target, target] },
    { source, targets: [{ ref, range: { ...target.range, max: 0 } }] },
    { source, targets: [{ ref, range: { ...target.range, min: NaN } }] },
    { source: { ...source, trigger: "off" }, targets: [target] },
    {
      source: { ...source, family: "note", trigger: "both" },
      targets: [target],
    },
  ]) {
    assert.throws(() => validateProject({ ...p, midiMappings: [bad] }));
  }
  const noteOff = {
    source: { portId: "a", channel: 1, family: "note", number: 60, trigger: "off" },
    targets: [target],
  };
  const noteOn = {
    source: { portId: "a", channel: 1, family: "note", number: 60 },
    targets: [target],
  };
  const withNotes = { ...p, midiMappings: [noteOn, noteOff] };
  assert.deepEqual(parseProject(serializeProject(withNotes)), withNotes);
});
