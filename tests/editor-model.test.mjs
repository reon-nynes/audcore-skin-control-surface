import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  createEditorModel,
  initializeToggle,
} from "../control-surface/editor/model.mjs";
import {
  createProject,
  createButton,
} from "../control-surface/project/model.mjs";
import { normalizeState } from "../control-surface/host/adapter.mjs";
test("converting an authored normal button to toggle creates default opposite lists", () => {
  let project = createProject(state);
  const button = createButton("normal"),
    c = [...state.channels.values()][1];
  button.actions = [
    { id: "mute", kind: "channel.mute", channel: c.id, value: true },
  ];
  project.buttons = [button];
  const model = createEditorModel({
    getProject: () => project,
    editProject: (f) => (project = f(project)),
    store: { getState: () => state },
    recorder: { stop() {}, isRecording: () => false },
  });
  model.open(button.id);
  model.setField("type", "toggle");
  assert.equal(project.buttons[0].off[0].value, false);
  assert.equal(model.getState().list, "on");
});
const state = normalizeState(
  JSON.parse(
    fs.readFileSync(new URL("./fixtures/host/snapshot.json", import.meta.url)),
  ).state,
  1,
  1,
);
test("record_uses_selected_off_tab and closing or switching stops recording", () => {
  let project = createProject(state);
  const b = createButton("toggle");
  b.state = true;
  project.buttons = [b];
  const starts = [],
    stops = [];
  const model = createEditorModel({
    getProject: () => project,
    editProject: (f) => (project = f(project)),
    store: { getState: () => state },
    recorder: {
      start: (x) => starts.push(x),
      stop: (x) => stops.push(x),
      isRecording: () => false,
    },
  });
  model.open(b.id);
  model.selectList("off");
  model.setRecording(true);
  assert.deepEqual(starts[0], { buttonId: b.id, list: "off" });
  assert.equal(project.buttons[0].state, true);
  model.selectList("on");
  model.close();
  assert.ok(stops.length >= 2);
});
test("new toggle uses live values once and existing latch is preserved while editing", () => {
  let project = createProject(state);
  const c = [...state.channels.values()][1];
  const b = createButton("toggle");
  project.buttons = [b];
  let initialized = initializeToggle(
    {
      ...b,
      on: [{ id: "o", kind: "channel.mute", channel: c.id, value: false }],
    },
    state,
  );
  assert.equal(initialized.state, true);
  const model = createEditorModel({
    getProject: () => project,
    editProject: (f) => (project = f(project)),
    store: { getState: () => state },
    recorder: { start() {}, stop() {}, isRecording: () => false },
  });
  model.open(b.id);
  model.addOperation({ kind: "channel.mute", channel: c.id, value: false });
  assert.equal(project.buttons[0].state, true);
  model.setField("text", "Updated");
  assert.equal(project.buttons[0].state, true);
});
test("completed icon upload belongs to its original button after editor selection changes", () => {
  let project = createProject(state);
  const a = createButton(),
    b = createButton();
  project.buttons = [a, b];
  const model = createEditorModel({
    getProject: () => project,
    editProject: (f) => (project = f(project)),
    store: { getState: () => state },
    recorder: { stop() {}, isRecording: () => false },
  });
  model.open(a.id);
  model.open(b.id);
  model.setIcon(
    {
      id: "asset",
      asset: {
        mime: "image/png",
        encoding: "base64",
        data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4E8AAAAASUVORK5CYII=",
      },
    },
    a.id,
  );
  assert.equal(project.buttons[0].icon, "asset");
  assert.equal(project.buttons[1].icon, null);
});

test("an open editor selects a valid list after the button type is restored by history", () => {
  let project = createProject(state);
  const button = createButton("toggle");
  project.buttons = [button];
  const model = createEditorModel({
    getProject: () => project,
    editProject: (update) => (project = update(project)),
    store: { getState: () => state },
    recorder: { stop() {}, isRecording: () => false },
  });
  model.open(button.id);
  model.setField("type", "normal");
  project = { ...project, buttons: [button] };
  assert.equal(model.getState().list, "on");
});
test("link setup from either channel edits the same toggle and canceling creation leaves no group",()=>{
  let project=createProject(state);
  const model=createEditorModel({getProject:()=>project,editProject:f=>{project=f(project)},store:{getState:()=>state},recorder:{stop(){},isRecording:()=>false}});
  const [a,b]=[...state.channels.keys()];
  model.openLink(a); model.close();assert.equal(project.linkGroups.length,0);
  model.openLink(a); model.createGroup(); model.addOperation({kind:"channel.mute",channel:b,value:true});
  const id=model.getState().button.id;
  model.openLink(b); assert.equal(model.getState().button.id,id);
  assert.deepEqual(model.getState().button.members,[a,b]);
  assert.equal(model.getState().button.off[0].value,false);
  assert.throws(()=>model.addOperation({kind:"channel.recording",channel:b,value:true}));
});
test("absorbing an inverse group through its generated action preserves the generated partner",()=>{
 let p=createProject(state);const model=createEditorModel({getProject:()=>p,editProject:f=>p=f(p),store:{getState:()=>state},recorder:{stop(){},isRecording:()=>false}});
 const [a,b]=[...state.channels.keys()];
 model.openLink(b);model.createGroup();model.addOperation({kind:"channel.mute",channel:b,value:true});
 model.openLink(a);model.createGroup();model.addOperation({kind:"channel.mute",channel:b,value:false});
 assert.equal(model.getState().button.on[0].origin,"generated");
 model.selectList("off");model.editOperation(model.getState().button.off[0].id,false);
 assert.equal(model.getState().button.on[0].value,true);
});
