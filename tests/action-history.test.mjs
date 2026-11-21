import test from "node:test";
import assert from "node:assert/strict";
import {
  createActionHistory,
  rackExpectation,
} from "../control-surface/operations/history.mjs";
import { createExecutor } from "../control-surface/operations/executor.mjs";
import { createRecorder } from "../control-surface/operations/recorder.mjs";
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
    groups = 0,
    closes = 0;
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
        reason: "change",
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
    classifyHistoryEvent: (event) =>
      event?.type === "verified-forward" ? "forward" : undefined,
    beginEdit: async () => {
      start = structuredClone(host);
      groups++;
    },
    endEdit: async () => {
      closes++;
      if (
        JSON.stringify([...start.channels]) ===
        JSON.stringify([...host.channels])
      )
        return;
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
    beginRecording: (ownsChange) => recorder.beginGesture(ownsChange),
    beforeNavigate: () => recorder.stop(),
  });
  const recorder = createRecorder({
    store,
    getProject: () => project,
    commitProject,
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
    edit: (update) => {
      const before = project;
      commitProject(update(structuredClone(before)));
      history.recordProject(before, project);
    },
    setHost: publish,
    groups: () => groups,
    closes: () => closes,
    recorder,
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
      publish(next, "verified-forward");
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

test("button edits and gap-only moves interleave with native edits in both directions", async () => {
  const s = setup(),
    channel = [...s.host().channels.keys()][0];
  const original = s.project().channels[channel].fxSlots;
  s.edit((p) => {
    p.channels[channel].fxSlots.unshift(null);
    return p;
  });
  await s.manual();
  s.edit((p) => {
    p.buttons[0].text = "Renamed";
    return p;
  });
  await s.history.undo();
  assert.equal(s.project().buttons[0].text, s.button.text);
  assert.equal(s.host().channels.get(channel).gainDb, -12);
  await s.history.undo();
  assert.equal(s.host().channels.get(channel).gainDb, 0);
  await s.history.undo();
  assert.deepEqual(s.project().channels[channel].fxSlots, original);
  await s.history.redo();
  assert.deepEqual(s.project().channels[channel].fxSlots, [null, ...original]);
  await s.history.redo();
  await s.history.redo();
  assert.equal(s.project().buttons[0].text, "Renamed");
  assert.equal(s.host().channels.get(channel).gainDb, -12);
});
test("one undo or redo restores the native order and sparse slot layout together", async () => {
  const s = setup();
  const channel = [...s.host().channels.values()].find(
    (c) => c.effects.length > 1,
  );
  const order = channel.effects.map((e) => e.instance);
  const sparse = [order[0], null, ...order.slice(1)];
  s.edit((p) => {
    p.channels[channel.id].fxSlots = sparse;
    return p;
  });
  const moved = [...order.slice(1), null, order[0]];
  await s.history.runEdit(async (edit) => {
    const next = structuredClone(s.host());
    next.channels
      .get(channel.id)
      .effects.push(next.channels.get(channel.id).effects.shift());
    await edit.native(
      { inspect: (_, after) => (after === next ? "applied" : "unexpected") },
      () => s.setHost(next),
    );
    edit.project((p) => {
      p.channels[channel.id].fxSlots = moved;
      return p;
    });
  });
  await s.history.undo();
  assert.deepEqual(s.project().channels[channel.id].fxSlots, sparse);
  assert.deepEqual(
    s
      .host()
      .channels.get(channel.id)
      .effects.map((e) => e.instance),
    order,
  );
  await s.history.redo();
  assert.deepEqual(s.project().channels[channel.id].fxSlots, moved);
  assert.deepEqual(
    s
      .host()
      .channels.get(channel.id)
      .effects.map((e) => e.instance),
    moved.filter(Boolean),
  );
});
test("a fresh button edit discards the previously undone native redo", async () => {
  const s = setup(),
    channel = [...s.host().channels.keys()][0];
  await s.manual();
  await s.history.undo();
  s.edit((p) => {
    p.buttons[0].text = "New branch";
    return p;
  });
  await s.history.redo();
  assert.equal(s.host().channels.get(channel).gainDb, 0);
});

test("skin history stops at the untracked Audcore boundary", async () => {
  const s = setup(),
    channel = [...s.host().channels.keys()][0];
  await s.manual();
  s.history.clear(); // Audcore can already have history when the skin opens.
  s.edit((p) => {
    p.buttons[0].text = "Later skin edit";
    return p;
  });
  await s.history.undo();
  await s.history.undo();
  assert.equal(s.host().channels.get(channel).gainDb, -12);
  await s.history.redo();
  assert.equal(s.project().buttons[0].text, "Later skin edit");
});

test("an ambiguous graph restoration never replays a local latch", async () => {
  const s = setup(),
    before = s.host();
  await s.executor.press(s.button.id);
  s.setHost(before, "patch");
  assert.equal(s.project().buttons[0].state, true);
  assert.deepEqual(s.history.getStatus(), {
    disabled: true,
    canUndo: false,
    canRedo: false,
  });
  let calls = 0;
  s.adapter.bridge.history.undo = s.adapter.bridge.history.redo = async () =>
    calls++;
  s.history.invalidatePending();
  await s.history.undo();
  await s.history.redo();
  assert.equal(calls, 0);
  assert.equal(s.history.getStatus().disabled, true);
  s.history.bindDocument({});
  assert.equal(s.history.getStatus().disabled, false);
});

test("a project-only runEdit never opens a native edit group", async () => {
  const s = setup();
  await s.history.runEdit((edit) =>
    edit.project((p) => ({ ...p, name: "Local" })),
  );
  assert.equal(s.project().name, "Local");
  assert.equal(s.groups(), 0);
  await s.history.undo();
  assert.notEqual(s.project().name, "Local");
  await s.history.redo();
  assert.equal(s.project().name, "Local");
});

test("a recorded drag drains once and restores both gain and macro", async () => {
  const s = setup("normal"),
    channel = [...s.host().channels.keys()][0];
  s.button.actions = [];
  s.recorder.start({ buttonId: s.button.id, list: "actions" });
  s.history.beginGesture().finish();
  assert.equal(s.groups(), 0);
  const group = s.history.beginGesture();
  const op = { id: "gain", kind: "channel.gain", channel };
  for (const value of [-2, -3, -9])
    group.write((edit) => edit.operation({ ...op, value }));
  const finished = group.finish();
  assert.equal(group.finish(), finished);
  await finished;
  assert.deepEqual([s.groups(), s.closes()], [1, 1]);
  assert.deepEqual(
    s.project().buttons[0].actions.map((op) => op.value),
    [-9],
  );
  await s.history.undo();
  assert.equal(s.host().channels.get(channel).gainDb, 0);
  assert.deepEqual(s.project().buttons[0].actions, []);
  await s.history.redo();
  assert.equal(s.host().channels.get(channel).gainDb, -9);
  assert.deepEqual(
    s.project().buttons[0].actions.map((op) => op.value),
    [-9],
  );
});

test("a confirmed native add survives a rejected skin placement", async () => {
  const s = setup(),
    channel = [...s.host().channels.keys()][0];
  const original = structuredClone(s.host().channels.get(channel).effects);
  const inserting = s.history.runEdit(async (edit) => {
    await edit.native(
      rackExpectation(channel, "effects", "add", null, undefined, true),
      async () => {
        const draft = structuredClone(s.host());
        draft.channels.get(channel).effectIdentityPending = true;
        s.setHost(draft, "patch");
        setImmediate(() => {
          assert.equal(s.closes(), 0);
          const identified = structuredClone(s.host()),
            rack = identified.channels.get(channel);
          rack.effectIdentityPending = false;
          rack.effects.push({ ...rack.effects[0], instance: "selected" });
          s.setHost(identified, "patch");
        });
      },
    );
    edit.project(() => {
      throw Error("Placement rejected");
    });
  });
  await assert.rejects(inserting, /Placement rejected/);
  assert.equal(s.history.getStatus().canUndo, true);
  assert.equal(s.closes(), 1);
  await s.history.undo();
  assert.deepEqual(s.host().channels.get(channel).effects, original);
});

test("split native replay waits for the final state before restoring the latch", async () => {
  const s = setup();
  await s.executor.press(s.button.id);
  const originalUndo = s.adapter.bridge.history.undo;
  s.adapter.bridge.history.undo = async () => {
    const intermediate = structuredClone(s.host());
    intermediate.channels.values().next().value.gainDb = 0;
    s.setHost(intermediate, "patch");
    assert.equal(s.project().buttons[0].state, true);
    await originalUndo();
  };
  await s.history.undo();
  assert.equal(s.project().buttons[0].state, false);
  assert.equal(s.history.getStatus().disabled, false);
});
