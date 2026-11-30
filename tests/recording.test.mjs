import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { normalizeState } from "../control-surface/host/adapter.mjs";
import {
  createProject,
  createButton,
} from "../control-surface/project/model.mjs";
import { createRecorder } from "../control-surface/operations/recorder.mjs";
const raw = JSON.parse(
  fs.readFileSync(new URL("./fixtures/host/snapshot.json", import.meta.url)),
).state;
function setup() {
  let state = normalizeState(structuredClone(raw), 1, 1),
    listener,
    project = createProject(state);
  const b = createButton("toggle");
  b.state = true;
  project.buttons = [b];
  const warnings = [];
  const recorder = createRecorder({
    store: {
      getState: () => state,
      subscribe: (f) => ((listener = f), () => {}),
    },
    getProject: () => project,
    commitProject: (p) => (project = p),
    onWarning: (x) => warnings.push(x),
  });
  return {
    recorder,
    b,
    project: () => project,
    warnings,
    change(edit, reason = "change") {
      const before = state;
      state = structuredClone(state);
      state.revision++;
      edit([...state.channels.values()][1], state);
      listener({ before, after: state, reason });
    },
  };
}

test("synced visibility is recorded as paired absolute values without unsupported warnings", () => {
  const s = setup();
  s.recorder.start({ buttonId: s.b.id, list: "off" });
  s.change((c) => (c.hidden = true));
  const button = s.project().buttons[0];
  assert.deepEqual(
    button.off.map((op) => [op.kind, op.value]),
    [["channel.hidden", true]],
  );
  assert.deepEqual(
    button.on.map((op) => [op.kind, op.value]),
    [["channel.hidden", false]],
  );
  assert.deepEqual(s.warnings, []);
});
test("interleaved recording retains first fader baseline and final absolute value", () => {
  const s = setup();
  s.change((c) => (c.gainDb = -12));
  s.recorder.start({ buttonId: s.b.id, list: "on" });
  s.change((c) => (c.gainDb = -8));
  s.change((c) => (c.muted = true));
  s.change((c) => (c.gainDb = -3));
  s.recorder.stop();
  const b = s.project().buttons[0];
  assert.deepEqual(
    b.on.map((op) => [op.kind, op.value]),
    [
      ["channel.gain", -3],
      ["channel.mute", true],
    ],
  );
  assert.deepEqual(
    b.off.map((op) => op.value),
    [-12, false],
  );
  assert.equal(b.state, true);
});
test("Off is the recording destination independently of remembered toggle latch", () => {
  const s = setup();
  s.change((c) => (c.gainDb = -6));
  s.recorder.start({ buttonId: s.b.id, list: "off" });
  s.change((c) => (c.gainDb = -18));
  assert.equal(s.project().buttons[0].off[0].value, -18);
  assert.equal(s.project().buttons[0].on[0].value, -6);
  s.change((c, state) => state.epoch++, "snapshot");
  assert.equal(s.recorder.isRecording(), false);
  const before = JSON.stringify(s.project());
  s.change((c) => (c.muted = true));
  assert.equal(JSON.stringify(s.project()), before);
  assert.ok(s.warnings.length);
});
test("structural changes are excluded and reported while supported values are recorded", () => {
  const s = setup();
  s.recorder.start({ buttonId: s.b.id, list: "on" });
  s.change((c) => {
    c.effects = [];
    c.gainDb = -4;
  });
  assert.deepEqual(
    s.project().buttons[0].on.map((op) => op.kind),
    ["channel.gain"],
  );
  assert.ok(s.warnings.length);
});
test("observable input changes are reported instead of silently ignored", () => {
  const s = setup();
  s.recorder.start({ buttonId: s.b.id, list: "on" });
  s.change((c) => (c.input = [99]));
  assert.equal(s.project().buttons[0].on.length, 0);
  assert.ok(s.warnings.length);
});
test("native-only output send changes are reported and excluded from macros", () => {
  const s = setup();
  s.change(
    (c) =>
      (c.sends = [
        {
          targetChannelId: "output:0",
          discriminator: "out",
          index: 0,
          levelDb: 0,
          enabled: true,
          tap: 2,
          replayable: false,
          identity: { id: "out", dest: { kind: "output", pair: 0 } },
        },
      ]),
  );
  s.recorder.start({ buttonId: s.b.id, list: "on" });
  s.change((c) => (c.sends[0].levelDb = -6));
  assert.equal(s.project().buttons[0].on.length, 0);
  assert.ok(s.warnings.length);
});
test("Link Setup captures only the intended direct target and ignores native REC and unrelated edits",async()=>{
  const s=setup(), group={...s.b,id:"group",members:[]};s.project().linkGroups.push(group);
  let channel;
  s.change(c=>{channel=c.id; c.muted=false;});
  const captured=[];
  s.recorder.start({collection:"linkGroups",buttonId:"group",list:"on",capture:(op,before)=>captured.push([op.kind,op.value,before])});
  s.change(c=>{c.recording=true;});
  const op={id:"mixer",kind:"channel.mute",channel,value:true};
  await s.recorder.captureDirect(op,async()=>s.change(c=>{c.muted=true;c.solo=true;}));
  assert.deepEqual(captured,[["channel.mute",true,false]]);
});
test("Link Setup recording also captures plugin wet/primary changes from native plugin windows", () => {
  const s = setup();
  const group = { id: "rel-group", type: "relative", members: [], targets: [] };
  s.project().linkGroups.push(group);
  const captured = [];
  s.recorder.start({
    collection: "linkGroups",
    buttonId: "rel-group",
    list: "targets",
    capture: (op, before) => captured.push([op.kind, op.value, before]),
  });
  s.change((c) => {
    if (c.effects[0]) c.effects[0].wet = 0.42;
  });
  assert.deepEqual(captured, [["effect.wet", 0.42, 1]]);
});
