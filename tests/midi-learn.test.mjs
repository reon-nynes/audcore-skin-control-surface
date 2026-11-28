import test from "node:test";
import assert from "node:assert/strict";
import { createMidiLearn } from "../control-surface/midi/learn.mjs";
const ref = { kind: "channel.mute", channel: "vocal" },
  gain = { kind: "channel.gain", channel: "vocal" };
const A = { portId: "a", channel: 1, family: "cc", number: 7 },
  B = { ...A, portId: "b" };
function setup() {
  let project = { midiMappings: [] },
    edits = 0;
  const learn = createMidiLearn({
    getProject: () => project,
    getState: () => ({}),
    editProject: (f) => {
      project = f(project);
      edits++;
    },
  });
  return {
    learn,
    get project() {
      return project;
    },
    get edits() {
      return edits;
    },
  };
}
test("latest eligible source retains distinct touches from either capture order", () => {
  const s = setup(),
    l = s.learn;
  l.start();
  l.touch(ref);
  l.stop();
  assert.equal(s.edits, 0);
  assert.equal(l.snapshot().message, "Move a MIDI control");
  l.start();
  l.sample({ source: A });
  l.stop();
  assert.equal(s.edits, 0);
  l.start();
  l.touch(ref);
  l.sample({ source: A });
  l.touch(ref);
  l.sample({ source: B });
  l.touch(gain);
  l.stop();
  assert.deepEqual(s.project.midiMappings[0].source, B);
  assert.equal(s.project.midiMappings[0].targets.length, 2);
  s.project.midiMappings[0].targets[1].range.max = -8;
  l.start();
  l.sample({ source: B });
  l.touch(gain);
  l.stop();
  assert.equal(s.project.midiMappings[0].targets[1].range.max, -8);
  assert.equal(s.edits, 1);
});
test("group shared targets, keep draft on Back, and commit once after confirmation", () => {
  const s = setup(),
    l = s.learn;
  for (const source of [A, B]) {
    l.start();
    l.sample({ source });
    l.touch(ref);
    l.touch(gain);
    l.stop();
  }
  assert.equal(l.snapshot().conflicts.length, 2);
  assert.equal(s.edits, 1);
  l.back();
  l.removeTarget(gain);
  l.stop();
  assert.equal(l.snapshot().conflicts.length, 1);
  l.confirm();
  assert.equal(s.edits, 2);
  assert.equal(s.project.midiMappings[1].targets.length, 1);
  assert.equal(s.project.midiMappings[0].targets.length, 2);
});
