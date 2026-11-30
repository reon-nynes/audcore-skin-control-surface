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
import { operationKey } from "../control-surface/operations/catalog.mjs";

const state = normalizeState(
  JSON.parse(
    fs.readFileSync(new URL("./fixtures/host/snapshot.json", import.meta.url)),
  ).state,
  1,
  1,
);

test("converting an authored normal button to toggle creates default opposite lists on OK and discards on Cancel", () => {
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
  // Staged only: live project is unchanged until OK (commit)
  assert.equal(project.buttons[0].type, "normal");
  assert.equal(model.getState().button.off[0].value, false);
  assert.equal(model.getState().list, "on");
  // Cancel discards staged edits
  model.close();
  assert.equal(project.buttons[0].type, "normal");
  // Re-open, edit, and commit applies changes
  model.open(button.id);
  model.setField("type", "toggle");
  model.commit();
  assert.equal(project.buttons[0].type, "toggle");
  assert.equal(project.buttons[0].off[0].value, false);
});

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
  assert.equal(starts[0].buttonId, b.id);
  assert.equal(starts[0].list, "off");
  assert.equal(typeof starts[0].onRecord, "function");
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
  model.setField("text", "Updated");
  // Staged until commit
  assert.equal(project.buttons[0].text, "Button");
  model.commit();
  assert.equal(project.buttons[0].state, true);
  assert.equal(project.buttons[0].text, "Updated");
});

test("setTargetTiming updates both On and Off toggle operations together", () => {
  let project = createProject(state);
  const c = [...state.channels.values()][1];
  const b = createButton("toggle");
  project.buttons = [b];
  const model = createEditorModel({
    getProject: () => project,
    editProject: (f) => (project = f(project)),
    store: { getState: () => state },
    recorder: { start() {}, stop() {}, isRecording: () => false },
  });
  model.open(b.id);
  model.addOperation({ kind: "channel.gain", channel: c.id, value: -12 });
  const key = operationKey(model.getState().button.on[0]);
  model.setTargetTiming(key, { delayMs: 250, durationMs: 500, curve: "ease-in" });
  model.commit();
  assert.equal(project.buttons[0].on[0].delayMs, 250);
  assert.equal(project.buttons[0].off[0].delayMs, 250);
  assert.equal(project.buttons[0].on[0].durationMs, 500);
  assert.equal(project.buttons[0].off[0].durationMs, 500);
  assert.equal(project.buttons[0].on[0].curve, "ease-in");
  assert.equal(project.buttons[0].off[0].curve, "ease-in");
});

test("completed icon upload belongs to its original button after commit", () => {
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
  assert.equal(project.buttons[0].icon, null);
  model.commit();
  assert.equal(project.buttons[0].icon, "asset");
  assert.equal(project.buttons[1].icon, null);
});

test("an open clean editor selects a valid list after the button type is restored by history", () => {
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
  model.commit();
  model.open(button.id);
  project = { ...project, buttons: [button] };
  assert.equal(model.getState().list, "on");
});

test("link setup stages edits until OK, shares toggle across channels after commit, and cancels cleanly", () => {
  let project = createProject(state);
  const model = createEditorModel({
    getProject: () => project,
    editProject: (f) => {
      project = f(project);
    },
    store: { getState: () => state },
    recorder: { stop() {}, isRecording: () => false },
  });
  const [a, b] = [...state.channels.keys()];
  model.openLink(a);
  model.createGroup();
  model.addOperation({ kind: "channel.mute", channel: b, value: true });
  // Cancel discards uncommitted link group
  model.close();
  assert.equal(project.linkGroups.length, 0);

  model.openLink(a);
  model.createGroup();
  model.addOperation({ kind: "channel.mute", channel: b, value: true });
  const id = model.getState().button.id;
  model.commit();
  assert.equal(project.linkGroups.length, 1);

  model.openLink(b);
  assert.equal(model.getState().button.id, id);
  assert.deepEqual(model.getState().button.members, [a, b]);
  assert.equal(model.getState().button.off[0].value, false);
  assert.throws(() =>
    model.addOperation({ kind: "channel.recording", channel: b, value: true }),
  );
});

test("a channel can belong to multiple independent link groups and switch between them in setup", () => {
  let p = createProject(state);
  const model = createEditorModel({
    getProject: () => p,
    editProject: (f) => (p = f(p)),
    store: { getState: () => state },
    recorder: { stop() {}, isRecording: () => false },
  });
  const [a, b] = [...state.channels.keys()];
  model.openLink(a);
  model.createGroup();
  const firstId = model.getState().button.id;
  model.addOperation({ kind: "channel.mute", channel: b, value: true });
  model.createNewGroup();
  const secondId = model.getState().button.id;
  assert.notEqual(firstId, secondId);
  assert.equal(model.getState().linkGroups.length, 2);
  // Still staged before commit
  assert.equal(p.linkGroups.length, 0);
  model.addOperation({ kind: "channel.mute", channel: b, value: false });
  assert.deepEqual(model.getState().button.members, [a, b]);
  model.selectLinkGroup(firstId);
  assert.equal(model.getState().button.id, firstId);
  // In Link Setup with autoGenerateOpposite=true, editing either On or Off boolean mirrors the opposite side!
  const onOpId = model.getState().button.on[0].id;
  const offOpId = model.getState().button.off[0].id;
  assert.equal(model.getState().button.on[0].value, true);
  assert.equal(model.getState().button.off[0].value, false);
  model.editOperation(offOpId, true, "off");
  assert.equal(model.getState().button.off[0].value, true);
  assert.equal(model.getState().button.on[0].value, false);
  model.editOperation(onOpId, true, "on");
  assert.equal(model.getState().button.on[0].value, true);
  assert.equal(model.getState().button.off[0].value, false);
  model.commit();
  assert.equal(p.linkGroups.length, 2);

  model.openLink(a);
  model.removeTarget(operationKey(model.getState().button.on[0]));
  assert.equal(model.getState().button.on.length, 0);
  assert.equal(model.getState().button.off.length, 0);
  // Deleting all link groups keeps Link Setup open in draft mode instead of closing.
  model.deleteGroup(firstId);
  model.deleteGroup(secondId);
  assert.equal(model.getState().link, true);
  assert.equal(model.getState().draft, true);
  assert.ok(model.getState().button);
  model.commit();
  assert.equal(p.linkGroups.length, 0);

  // deleteAllGroups clears every link group for the current track while preserving other tracks' groups.
  const [, , c] = [...state.channels.keys()];
  if (c) {
    p = {
      ...p,
      linkGroups: [
        {
          id: "other-track-group",
          type: "toggle",
          members: [c],
          state: false,
          autoGenerateOpposite: true,
          on: [],
          off: [],
        },
      ],
    };
  }
  model.openLink(a);
  model.createGroup();
  model.createNewGroup();
  assert.equal(model.getState().linkGroups.length, 2);
  model.deleteAllGroups();
  assert.equal(model.getState().linkGroups.length, 0);
  assert.equal(model.getState().link, true);
  assert.equal(model.getState().draft, true);
  model.commit();
  if (c) assert.equal(p.linkGroups.length, 1);
});

test("State links allow continuous controlled targets while Value links use 2-decimal multipliers", () => {
  let p = createProject(state);
  const model = createEditorModel({
    getProject: () => p,
    editProject: (f) => (p = f(p)),
    store: { getState: () => state },
    recorder: { stop() {}, start() {}, isRecording: () => false },
  });
  const [a, b] = [...state.channels.keys()];
  model.openLink(a);
  model.createGroup();
  assert.equal(model.getState().button.type, "toggle");

  // State link (toggle) accepts both mute (trigger) AND continuous gain (controlled with timing)
  model.addOperation({ kind: "channel.mute", channel: a, value: true });
  model.addOperation({ kind: "channel.gain", channel: b, value: -12 });
  assert.equal(model.getState().button.type, "toggle");
  assert.equal(model.getState().button.on.length, 2);
  assert.equal(model.getState().button.off.length, 2);
  const gainKey = operationKey(model.getState().button.on[1]);
  model.setTargetTiming(gainKey, { delayMs: 100, durationMs: 400, curve: "s-curve" });
  assert.equal(model.getState().button.on[1].durationMs, 400);
  assert.equal(model.getState().button.off[1].durationMs, 400);

  // Value link (relative) accepts continuous params with 2-decimal multipliers and rejects mute
  model.createNewGroup();
  model.setField("type", "relative");
  assert.equal(model.getState().button.type, "relative");
  assert.equal(model.getState().list, "targets");
  model.addOperation({ kind: "channel.gain", channel: a, multiplier: 1 });
  assert.throws(() => model.setField("type", "toggle"));
  assert.throws(() =>
    model.addOperation({ kind: "channel.mute", channel: b, value: true }),
  );
  model.addOperation({ kind: "channel.gain", channel: b, multiplier: -0.75 });
  assert.equal(model.getState().button.targets[1].multiplier, -0.75);
  const idB = model.getState().button.targets[1].id;
  model.editOperation(idB, 1.334, "targets");
  assert.equal(model.getState().button.targets[1].multiplier, 1.33);
  model.commit();
  assert.equal(p.linkGroups.length, 2);
  assert.equal(p.linkGroups[1].targets[1].multiplier, 1.33);
});

test("Link Setup deleteGroup selects next group, setGroupEnabled toggles enabled, and onCommit reports IDs", () => {
  let p = createProject(state);
  const committed = [];
  const model = createEditorModel({
    getProject: () => p,
    editProject: (f) => (p = f(p)),
    store: { getState: () => state },
    recorder: { stop() {}, start() {}, isRecording: () => false },
    onCommit: (col, id) => committed.push([col, id]),
  });
  const [a] = [...state.channels.keys()];
  model.openLink(a);
  model.createGroup();
  const id1 = model.getState().button.id;
  model.createNewGroup();
  const id2 = model.getState().button.id;
  model.createNewGroup();
  const id3 = model.getState().button.id;

  // Toggle enabled on group 2.
  model.setGroupEnabled(id2, false);
  assert.equal(
    model.getState().linkGroups.find((g) => g.id === id2).enabled,
    false,
  );
  model.setGroupEnabled(id2, true);
  assert.equal(
    model.getState().linkGroups.find((g) => g.id === id2).enabled,
    undefined,
  );

  // Deleting middle group (id2) selects the NEXT group (id3).
  model.selectLinkGroup(id2);
  model.deleteGroup(id2);
  assert.equal(model.getState().button.id, id3);

  // Deleting last group (id3) falls back to previous available (id1).
  model.deleteGroup(id3);
  assert.equal(model.getState().button.id, id1);

  model.commit();
  assert.equal(p.linkGroups.length, 1);
  assert.equal(p.linkGroups[0].id, id1);
  assert.ok(committed.some(([col, id]) => col === "linkGroups" && id === id1));
});
