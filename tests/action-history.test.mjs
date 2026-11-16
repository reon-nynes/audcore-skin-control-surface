import test from "node:test";
import assert from "node:assert/strict";
import { createActionHistory } from "../control-surface/operations/history.mjs";
import { createExecutor } from "../control-surface/operations/executor.mjs";
import {
  createProject,
  createButton,
} from "../control-surface/project/model.mjs";
import { state } from "./helpers/host.mjs";
function setup(type = "toggle", options = {}) {
  let host = state(),
    project = createProject(host),
    past = [],
    future = [],
    start,
    groups = 0;
  const listeners = new Set(),
    c = [...host.channels.keys()][0],
    button = createButton(type);
  const ops = [
    { id: "m", kind: "channel.mute", channel: c, value: true },
    { id: "g", kind: "channel.gain", channel: c, value: -7 },
  ];
  if (type === "toggle") {
    button.on = ops;
    button.off = ops.map((o) => ({
      ...o,
      id: o.id + "off",
      value: o.kind === "channel.mute" ? false : 0,
    }));
  } else button.actions = ops;
  project.buttons = [button];
  const publish = (next, type = "channel") => {
    const before = host;
    host = next;
    for (const f of listeners)
      f({
        before,
        after: host,
        hostEvent: {
          type,
          changes: type === "patch" ? { graph: {} } : undefined,
        },
      });
  };
  const store = {
    getState: () => host,
    subscribe: (f) => (listeners.add(f), () => listeners.delete(f)),
  };
  const adapter = {
    capabilities: {},
    beginEdit: async () => {
      start = structuredClone(host);
      groups++;
    },
    endEdit: async () => {
      past.push(start);
      future = [];
    },
    execute: async (op) => {
      const next = structuredClone(host);
      if (op.kind === "transport.playing") next.playing = op.value;
      else
        next.channels.get(c)[
          op.kind === "channel.mute"
            ? "muted"
            : op.kind === "channel.recording"
              ? "recording"
              : "gainDb"
        ] = op.value;
      publish(next);
    },
    bridge: {
      history: {
        undo: async () => {
          if (past.length) {
            future.push(structuredClone(host));
            publish(past.pop(), "patch");
          }
        },
        redo: async () => {
          if (future.length) {
            past.push(structuredClone(host));
            publish(future.pop(), "patch");
          }
        },
      },
      transport: {
        setPlaying: async (playing) => publish({ ...host, playing }),
      },
    },
  };
  const commitProject = (p) => (project = p);
  const history = createActionHistory({
    adapter,
    store,
    getProject: () => project,
    commitProject,
    idle: options.idle,
  });
  const executor = createExecutor({
    adapter,
    store,
    getProject: () => project,
    commitProject,
    actionHistory: history,
  });
  return {
    history,
    executor,
    button,
    project: () => project,
    host: () => host,
    groups: () => groups,
    replaceContext: () => {
      project = { ...project, id: "replacement" };
      publish({ ...host, epoch: host.epoch + 1 });
      history.clear();
    },
    adapter,
    manual: async () => {
      past.push(structuredClone(host));
      const next = structuredClone(host);
      next.channels.get(c).gainDb = -12;
      publish(next);
    },
  };
}
test("toggle native bundle undo redo restores audio and latch, including intervening manual edit", async () => {
  const s = setup();
  await s.executor.press(s.button.id);
  assert.equal(s.groups(), 1);
  assert.equal(s.project().buttons[0].state, true);
  await s.manual();
  await s.history.undo();
  assert.equal(s.project().buttons[0].state, true);
  await s.history.undo();
  assert.equal(s.project().buttons[0].state, false);
  await s.history.redo();
  assert.equal(s.project().buttons[0].state, true);
  await s.history.redo();
  assert.equal([...s.host().channels.values()][0].gainDb, -12);
});
test("queued undo and redo cannot reach a replacement document after waiting for executor idle", async () => {
  let release;
  const waiting = new Promise((r) => (release = r)),
    s = setup("toggle", { idle: () => waiting });
  let calls = 0;
  s.adapter.bridge.history.undo = async () => calls++;
  s.adapter.bridge.history.redo = async () => calls++;
  const undo = s.history.undo(),
    redo = s.history.redo();
  undo.catch(() => {});
  redo.catch(() => {});
  await new Promise((r) => setImmediate(r));
  s.replaceContext();
  release();
  await assert.rejects(undo, /project changed/i);
  await assert.rejects(redo, /project changed/i);
  assert.equal(calls, 0);
});
test("disposing history invalidates undo already waiting for idle", async () => {
  let release;
  const waiting = new Promise((r) => (release = r)),
    s = setup("normal", { idle: () => waiting });
  let calls = 0;
  s.adapter.bridge.history.undo = async () => calls++;
  const undo = s.history.undo();
  undo.catch(() => {});
  await new Promise((r) => setImmediate(r));
  s.history.dispose();
  release();
  await assert.rejects(undo, /project changed/i);
  assert.equal(calls, 0);
});
test("push bundle has no latch, native undo/redo still restores all assignments", async () => {
  const s = setup("normal");
  await s.executor.press(s.button.id);
  await s.history.undo();
  assert.equal([...s.host().channels.values()][0].gainDb, 0);
  await s.history.redo();
  assert.equal([...s.host().channels.values()][0].gainDb, -7);
  assert.equal(s.project().buttons[0].state, undefined);
});
test("no-op toggle and transport-only normal presses have local history without consuming previous native edit", async () => {
  const s = setup();
  s.button.on = [];
  s.button.off = [];
  await s.executor.press(s.button.id);
  await s.history.undo();
  assert.equal(s.project().buttons[0].state, false);
  await s.history.redo();
  assert.equal(s.project().buttons[0].state, true);
});
test("manual matching parameter changes do not change a toggle latch", async () => {
  const s = setup();
  await s.executor.press(s.button.id);
  await s.adapter.execute({ kind: "channel.mute", value: false });
  await s.adapter.execute({ kind: "channel.gain", value: 0 });
  assert.equal(s.project().buttons[0].state, true);
});
test("identical repeated toggles undo and redo in stack order", async () => {
  const s = setup();
  for (let i = 0; i < 4; i++) await s.executor.press(s.button.id);
  for (let i = 0; i < 4; i++) {
    await s.history.undo();
    assert.equal(s.project().buttons[0].state, i % 2 === 0);
  }
  for (let i = 0; i < 4; i++) {
    await s.history.redo();
    assert.equal(s.project().buttons[0].state, i % 2 === 0);
  }
});
test("transport-only press undo redo restores playing without consuming native audio history", async () => {
  const s = setup("normal"),
    before = s.host().playing;
  s.button.actions = [{ id: "t", kind: "transport.playing", value: !before }];
  await s.executor.press(s.button.id);
  assert.equal(s.host().playing, !before);
  await s.history.undo();
  assert.equal(s.host().playing, before);
  await s.history.redo();
  assert.equal(s.host().playing, !before);
});
