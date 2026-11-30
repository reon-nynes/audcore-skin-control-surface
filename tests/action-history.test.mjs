import test from "node:test";
import assert from "node:assert/strict";
import {
  createActionHistory,
  rackExpectation,
} from "../control-surface/operations/history.mjs";
import { createExecutor } from "../control-surface/operations/executor.mjs";
import { createRecorder } from "../control-surface/operations/recorder.mjs";
import { createMixerActions } from "../control-surface/mixer/actions.mjs";
import { reconcileMixer } from "../control-surface/mixer/model.mjs";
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
    freezePlayback: () => executor.freeze(),
    playbackActive: () => executor.playing,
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
    ...options.clock,
  });
  if (options.mixer)
    store.subscribe(() => {
      const before = project;
      project = reconcileMixer(project, host);
      history.recordDerived(before, project);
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
    store,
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
function holdFirstWrite(adapter) {
  const entered = Promise.withResolvers(), held = Promise.withResolvers();
  const execute = adapter.execute;
  adapter.execute = async op => {
    entered.resolve();
    await held.promise;
    return execute(op);
  };
  return { entered: entered.promise, release: held.resolve };
}

test("Undo separates a surface edit made while a fade write awaits its native echo", async () => {
  const s = setup("normal");
  const gain = { ...s.button.actions[1], delayMs: 1 };
  s.button.actions = [gain];
  const oldName = s.project().name;
  const paused = holdFirstWrite(s.adapter);
  const press = s.executor.press(s.button.id);
  await paused.entered;
  s.edit(p => ({ ...p, name: "Live show" }));
  paused.release();
  await press;
  await s.history.undo();
  assert.equal(s.project().name, oldName);
  assert.equal(s.host().channels.get(gain.channel).gainDb, gain.value);
  await s.history.undo();
  assert.equal(s.host().channels.get(gain.channel).gainDb, 0);
  await s.history.redo();
  await s.history.redo();
  assert.equal(s.project().name, "Live show");
});

test("manual native movement survives a delayed acknowledgement with history enabled", async () => {
  const s = setup("normal");
  const gain = { ...s.button.actions[1], delayMs: 1 };
  s.button.actions = [gain];
  const paused = holdFirstWrite(s.adapter);
  const press = s.executor.press(s.button.id);
  await paused.entered;
  const after = structuredClone(s.host());
  after.channels.get(gain.channel).gainDb = -3;
  s.setHost(after);
  paused.release();
  await press;
  assert.equal(s.host().channels.get(gain.channel).gainDb, -3);
  assert.equal(s.history.getStatus().disabled, false);
});

test("an outstanding instant press cannot cancel the following fade", async () => {
  const s = setup("normal");
  const gain = s.button.actions[1];
  s.button.actions = [gain];
  const paused = holdFirstWrite(s.adapter);
  const first = s.executor.press(s.button.id);
  await paused.entered;
  s.button.actions = [{ ...gain, value: -12, durationMs: 55 }];
  const second = s.executor.press(s.button.id);
  paused.release();
  await first;
  assert.equal((await second).applied, 1);
  assert.equal(s.host().channels.get(gain.channel).gainDb, -12);
});

test("Undo during the initial delay cancels the press and preserves earlier edits", async () => {
  const s = setup("normal");
  s.edit(p => ({ ...p, name: "Live show" }));
  const button = s.project().buttons[0];
  button.actions = [{ ...button.actions[1], delayMs: 10000 }];
  const press = s.executor.press(button.id);
  await s.history.undo();
  assert.equal((await press).applied, 0);
  assert.equal(s.project().name, "Live show");
});

test("Undo and Redo retain the three boundaries around a manual move during two fades", async () => {
  let time = 0, nextTick;
  const s = setup("normal", { clock: {
    now: () => time,
    wakeAfter: (_, cb) => {
      nextTick = cb;
      return () => { nextTick = undefined; };
    },
  } });
  const [music, voice] = [...s.host().channels.keys()];
  const gain = channel => s.host().channels.get(channel).gainDb;
  const values = () => [gain(music), gain(voice)];
  s.adapter.execute = async op => {
    const after = structuredClone(s.host());
    after.channels.get(op.channel).gainDb = op.value;
    s.setHost(after);
  };
  const at = async ms => {
    time = ms;
    nextTick?.();
    await new Promise(resolve => setImmediate(resolve));
  };
  s.button.actions = [[music, -12], [voice, -8]].map(([channel, value]) =>
    ({ id: channel, kind: "channel.gain", channel, value, durationMs: 200 }));
  const press = s.executor.press(s.button.id);
  await at(0);
  await at(100);
  assert.deepEqual(values(), [-6, -4]);
  const manual = { ...s.button.actions[0], value: -3 };
  s.executor.takeManual(manual);
  const gesture = s.history.beginGesture();
  await gesture.write(edit => edit.operation(manual));
  await gesture.finish();
  await at(200);
  await press;
  assert.deepEqual(values(), [-3, -8]);
  for (const expected of [[-3, -4], [-6, -4], [0, 0]]) {
    await s.history.undo();
    assert.deepEqual(values(), expected);
  }
  for (const expected of [[-6, -4], [-3, -4], [-3, -8]]) {
    await s.history.redo();
    assert.deepEqual(values(), expected);
  }
});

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
function linkedMuteToggle(unexpectedField) {
  const s = setup();
  const [unlinked, , a1, target, peer, , mix] = [...s.host().channels.keys()];
  const mute = (channel, value) => ({ id: channel, kind: "channel.mute", channel, value });
  const gain = (value) => ({ id: mix, kind: "channel.gain", channel: mix, value });
  s.button.on = [mute(target, true), mute(peer, true), mute(a1, false), gain(-7)];
  s.button.off = [mute(target, false), mute(peer, false), mute(a1, true), gain(0)];
  const writes = [];
  const publish = (id, field, value) => {
    const next = structuredClone(s.host());
    next.channels.get(id)[field] = value;
    s.setHost(next);
  };
  s.adapter.execute = async (op) => {
    writes.push(op);
    if (op.kind === "channel.gain") publish(mix, "gainDb", op.value);
    else if (op.channel === a1) publish(a1, "muted", op.value);
    else {
      if (!op.value) {
        publish(a1, "muted", true); // Native exclusivity patch before the target.
        if (unexpectedField === "rollback") publish(a1, "muted", false);
        else if (unexpectedField)
          publish(unlinked, unexpectedField, unexpectedField === "muted" ? true : -4);
      }
      publish(target, "muted", op.value);
      setImmediate(() => publish(peer, "muted", op.value)); // Reply first.
    }
  };
  const values = () => [a1, target, peer, mix].map((id, i) =>
    s.host().channels.get(id)[i === 3 ? "gainDb" : "muted"]);
  return { ...s, writes, values };
}
test("linked mute toggle waits for the peer and groups Off into one native undo and redo", async () => {
  const s = linkedMuteToggle();
  assert.deepEqual(s.values(), [true, false, false, 0]);
  await s.executor.press(s.button.id);
  assert.deepEqual(s.values(), [false, true, true, -7]);
  assert.equal(s.project().buttons[0].state, true);
  await s.executor.press(s.button.id);
  assert.deepEqual(s.values(), [true, false, false, 0]);
  assert.equal(s.project().buttons[0].state, false);
  assert.equal(s.groups(), 2);
  assert.equal(s.closes(), 2);
  assert.deepEqual(s.writes.slice(3).map((op) => op.kind), ["channel.mute", "channel.gain"]);
  await s.history.undo();
  assert.deepEqual(s.values(), [false, true, true, -7]);
  assert.equal(s.project().buttons[0].state, true);
  await s.history.redo();
  assert.deepEqual(s.values(), [true, false, false, 0]);
  assert.equal(s.project().buttons[0].state, false);
  assert.equal(s.history.getStatus().disabled, false);
});
for (const field of ["muted", "gainDb", "rollback"]) {
  test(`linked mute does not absorb an unexpected ${field} transition`, async () => {
    const s = linkedMuteToggle(field);
    await s.executor.press(s.button.id);
    await assert.rejects(s.executor.press(s.button.id), /0\/4 accepted/);
    assert.equal(s.history.getStatus().disabled, true);
    assert.equal(s.project().buttons[0].state, true);
  });
}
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

test("manual takeover during beginEdit keeps unrelated delayed actions and reports success", async () => {
  const s = setup("normal");
  let signal, release;
  const opened = new Promise(resolve => signal=resolve);
  const resume = new Promise(resolve => release=resolve);
  const begin = s.adapter.beginEdit;
  s.adapter.beginEdit = async () => {await begin(); signal(); await resume;};
  const [mute,gain]=s.button.actions;
  s.button.actions=[{...gain,durationMs:60}, {...mute,delayMs:80}];
  const press=s.executor.press(s.button.id);
  await opened;
  s.executor.takeManual(gain);
  release();
  const result=await press;
  assert.equal(result.superseded,1);
  assert.equal(s.host().channels.get(mute.channel).muted,true);
});
test("one Undo and Redo restore a timed gain and its accepted latch", async () => {
  const s = setup();
  s.button.on = [{...s.button.on[1],durationMs:70,curve:"linear"}];
  await s.executor.press(s.button.id);
  const channel = s.button.on[0].channel;
  assert.equal(s.host().channels.get(channel).gainDb,-7);
  assert.equal(s.project().buttons[0].state,true);
  await s.history.undo();
  assert.equal(s.host().channels.get(channel).gainDb,0);
  assert.equal(s.project().buttons[0].state,false);
  await s.history.redo();
  assert.equal(s.host().channels.get(channel).gainDb,-7);
  assert.equal(s.project().buttons[0].state,true);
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

for (const kind of ["effect", "send"]) {
  test(`one ${kind} insert replays both native steps and restores exact slots`, async () => {
    const s = setup("toggle", { mixer: true });
    const effect = kind === "effect",
      list = effect ? "effects" : "sends",
      key = effect ? "instance" : "discriminator",
      slots = effect ? "fxSlots" : "sendSlots";
    const c = [...s.host().channels.values()].find((c) => c[list].length >= 2);
    const order = () => s.host().channels.get(c.id)[list].map((item) => item[key]);
    const currentSlots = () => s.project().channels[c.id][slots];
    const initial = order();
    const originalSlots = effect
      ? [null, ...initial, null, null]
      : [...initial, null, null];
    s.edit((p) => {
      p.channels[c.id][slots] = originalSlots;
      return p;
    });
    s.history.clear();
    const add = async () => {
      const next = structuredClone(s.host()),
        items = next.channels.get(c.id)[list];
      items.push({ ...items[0], [key]: "inserted", ...(effect && { primaries: [] }) });
      s.setHost(next, "patch");
      if (effect) {
        const hydrated = structuredClone(next);
        hydrated.channels.get(c.id).effects.at(-1).primaries = [
          { id: "0", normalized: 0.5, defaultNormalized: 0.5 },
        ];
        s.setHost(hydrated, "primary");
      }
    };
    const move = async (_, index) => {
      const next = structuredClone(s.host()),
        items = next.channels.get(c.id)[list];
      items.splice(index, 0, items.pop());
      s.setHost(next, "patch");
    };
    const actions = createMixerActions({
      store: s.store,
      adapter: { addEffect: add, openMenu: add, moveEffect: move, moveSend: move },
      getProject: s.project,
      getGeneration: () => 0,
      runEdit: s.history.runEdit,
    });
    const insert = (slot, baseOrder) => actions.insert({
      kind,
      channel: c.id,
      slot,
      order: JSON.stringify(baseOrder),
      generation: 0,
      epoch: s.host().epoch,
    }, {});
    await insert(effect ? 1 : 0, initial);
    assert.equal(s.groups(), 2, "placement must have its own native boundary");
    const insertedOrder = effect
      ? ["inserted", ...initial]
      : [initial[0], "inserted", ...initial.slice(1)];
    assert.deepEqual(order(), insertedOrder);
    const placed = [...currentSlots()];
    assert.notDeepEqual(placed, originalSlots);

    let undoCalls = 0,
      redoCalls = 0;
    const { undo, redo } = s.adapter.bridge.history;
    s.adapter.bridge.history.undo = async () => {
      undoCalls++;
      await undo();
    };
    s.adapter.bridge.history.redo = async () => {
      redoCalls++;
      await redo();
      // Audcore can redo the insert without restoring the default primary metadata.
      if (effect) {
        const next = structuredClone(s.host());
        next.channels
          .get(c.id)
          .effects.find((item) => item.instance === "inserted").primaries = [];
        s.setHost(next, "patch");
      }
    };
    await s.history.undo();
    assert.equal(undoCalls, 2);
    assert.deepEqual(order(), initial);
    assert.deepEqual(currentSlots(), originalSlots);
    assert.equal(s.history.getStatus().canUndo, false);
    await s.history.redo();
    assert.equal(redoCalls, 2);
    assert.deepEqual(order(), insertedOrder);
    assert.deepEqual(currentSlots(), placed);
    assert.equal(s.history.getStatus().canRedo, false);

    s.adapter.bridge.history.undo = async () => {
      undoCalls++;
      const unexpected = structuredClone(s.host());
      unexpected.channels.get(c.id).gainDb -= 1;
      s.setHost(unexpected, "patch");
    };
    await assert.rejects(s.history.undo(), /not confirmed/);
    assert.equal(undoCalls, 3, "never replay the next step after a mismatch");
    assert.equal(s.history.getStatus().disabled, true);
    actions.dispose();
  });
}

test("FX insertion at the end of the native rack uses only one undo step", async () => {
  const s = setup("toggle", { mixer: true });
  const c = [...s.host().channels.values()].find((c) => c.effects.length);
  const order = c.effects.map((effect) => effect.instance);
  const actions = createMixerActions({
    store: s.store,
    adapter: {
      async addEffect() {
        const next = structuredClone(s.host());
        next.channels.get(c.id).effects.push({ ...c.effects[0], instance: "end" });
        s.setHost(next, "patch");
      },
      moveEffect: () => assert.fail("Already at the requested native index"),
    },
    getProject: s.project,
    getGeneration: () => 0,
    runEdit: s.history.runEdit,
  });
  const originalSlots = [...s.project().channels[c.id].fxSlots];
  await actions.insert({
    kind: "effect",
    channel: c.id,
    slot: originalSlots.length + 1,
    order: JSON.stringify(order),
    generation: 0,
    epoch: s.host().epoch,
  }, {});
  assert.deepEqual(s.project().channels[c.id].fxSlots, [...originalSlots, null, "end"]);
  assert.equal(s.groups(), 1);
  let undoCalls = 0;
  const { undo } = s.adapter.bridge.history;
  s.adapter.bridge.history.undo = async () => {
    undoCalls++;
    await undo();
  };
  await s.history.undo();
  assert.equal(undoCalls, 1);
  assert.deepEqual(s.project().channels[c.id].fxSlots, originalSlots);
  actions.dispose();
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

test("float32 primary jitter and non-mutating patches never suspend history", async () => {
  const s = setup("toggle", { mixer: true });
  const c = [...s.host().channels.values()].find((ch) => ch.effects.length);
  await s.executor.press(s.button.id);
  // Non-mutating patch (e.g. latency / graph metadata update).
  s.setHost(structuredClone(s.host()), "patch");
  assert.equal(s.history.getStatus().disabled, false);
  // Default primary arriving with float32 jitter (0.15000000596046448 vs 0.15).
  const jittered = structuredClone(s.host());
  jittered.channels.get(c.id).effects[0].primaries = [
    { id: "0", normalized: 0.15000000596046448, defaultNormalized: 0.15 },
  ];
  s.setHost(jittered, "primary");
  assert.equal(s.history.getStatus().disabled, false);
  await s.history.undo();
  assert.equal(s.project().buttons[0].state, false);
  assert.equal(s.history.getStatus().disabled, false);
});

test("net-zero send level gesture and rejected pre-mutation command never suspend history", async () => {
  const s = setup();
  const c = [...s.host().channels.values()].find((ch) => ch.sends.length);
  const send = c.sends[0];
  const initialLevel = send.levelDb;
  s.adapter.setSendValue = async (target, field, value) => {
    const next = structuredClone(s.host());
    const live = next.channels
      .get(target.channel)
      .sends.find((item) => item.discriminator === target.send);
    live[field === "level" ? "levelDb" : field] = value;
    s.setHost(next, "channel");
  };
  const g = s.history.beginGesture();
  g.write(
    (edit) =>
      edit.sendValue(
        {
          channel: c.id,
          send: send.discriminator,
          destination: send.targetChannelId,
        },
        "level",
        initialLevel - 6,
      ),
  );
  g.write(
    (edit) =>
      edit.sendValue(
        {
          channel: c.id,
          send: send.discriminator,
          destination: send.targetChannelId,
        },
        "level",
        initialLevel,
      ),
  );
  await g.finish();
  assert.equal(s.history.getStatus().disabled, false);
  assert.equal(s.history.getStatus().canUndo, false);

  // Bridge rejection before any state mutation must not disable history.
  const originalExecute = s.adapter.execute;
  s.adapter.execute = async () => {
    throw Error("Bridge rejected");
  };
  await assert.rejects(
    s.history.runEdit((edit) =>
      edit.operation({
        id: "mixer",
        kind: "channel.gain",
        channel: c.id,
        value: -3,
      }),
    ),
    /Bridge rejected/,
  );
  s.adapter.execute = originalExecute;
  assert.equal(s.history.getStatus().disabled, false);
});

test("unowned native menu edit and transient channel identity resync become undoable action groups", async () => {
  const s = setup("toggle", { mixer: true });
  delete s.adapter.classifyHistoryEvent;
  const c = [...s.host().channels.values()].find((ch) => ch.effects.length >= 2);
  const originalOrder = c.effects.map((e) => e.instance);
  const sparse = [originalOrder[0], null, ...originalOrder.slice(1)];
  s.edit((p) => {
    p.channels[c.id].fxSlots = sparse;
    return p;
  });
  s.history.clear();

  // Simulate an unowned native Effect menu removal -> reconciled fxSlots merges into same Action Group.
  const removed = structuredClone(s.host());
  const nativeUndoStack = [structuredClone(s.host())];
  const nativeRedoStack = [];
  removed.channels.get(c.id).effects.splice(1, 1);
  s.adapter.bridge.history.undo = async () => {
    nativeRedoStack.push(structuredClone(s.host()));
    s.setHost(nativeUndoStack.pop(), "patch");
  };
  s.adapter.bridge.history.redo = async () => {
    nativeUndoStack.push(structuredClone(s.host()));
    s.setHost(nativeRedoStack.pop(), "patch");
  };
  s.setHost(removed, "patch");
  assert.equal(s.history.getStatus().disabled, false);
  assert.equal(s.history.getStatus().canUndo, true);
  assert.deepEqual(
    s.project().channels[c.id].fxSlots.includes(originalOrder[1]),
    false,
  );
  await s.history.undo();
  assert.deepEqual(s.project().channels[c.id].fxSlots, sparse);
  await s.history.redo();
  assert.equal(
    s.project().channels[c.id].fxSlots.includes(originalOrder[1]),
    false,
  );

  // Simulate transient channel-identity gap (AddChannel -> identityPending -> resync snapshot).
  const beforeAdd = structuredClone(s.host());
  nativeUndoStack.push(beforeAdd);
  s.setHost({ ...beforeAdd, ready: false, identityPending: true }, "gap");
  assert.equal(s.history.getStatus().disabled, false);
  const afterAdd = structuredClone(beforeAdd);
  afterAdd.epoch += 1;
  const template = structuredClone([...afterAdd.channels.values()][0]);
  template.id = "new-channel-uuid";
  template.identity.id = 99;
  template.identity.chain_uuid = "new-channel-uuid";
  afterAdd.channels.set("new-channel-uuid", template);
  s.setHost(afterAdd, "snapshot");
  assert.equal(s.history.getStatus().disabled, false);
  assert.equal(s.host().channels.has("new-channel-uuid"), true);
  await s.history.undo();
  assert.equal(s.host().channels.has("new-channel-uuid"), false);
  assert.equal(s.history.getStatus().disabled, false);
});

test("coalesced gesture writes drop stale intermediate drag values", async () => {
  const s = setup();
  const c = [...s.host().channels.keys()][0];
  const seen = [];
  const baseExecute = s.adapter.execute;
  let releaseFirst;
  s.adapter.execute = async (op) => {
    seen.push(op.value);
    if (seen.length === 1) await new Promise((r) => (releaseFirst = r));
    return baseExecute(op);
  };
  const g = s.history.beginGesture();
  g.write(
    (edit) => edit.operation({ id: "mixer", kind: "channel.gain", channel: c, value: -1 }),
    `gain:${c}`,
  );
  while (!releaseFirst) await new Promise((r) => setImmediate(r));
  for (const v of [-2, -3, -4, -5])
    g.write(
      (edit) => edit.operation({ id: "mixer", kind: "channel.gain", channel: c, value: v }),
      `gain:${c}`,
    );
  const done = g.finish();
  releaseFirst();
  await done;
  assert.deepEqual(seen, [-1, -5]);
  assert.equal(s.host().channels.get(c).gainDb, -5);
  await s.history.undo();
  assert.equal(s.host().channels.get(c).gainDb, 0);
});

test("panel position, size, mode, and visibility changes are excluded from history and preserved across undo", async () => {
  const s = setup();

  // Moving/resizing/docking/toggling visibility/switching page/moving tool windows creates NO history entries
  s.edit((p) => ({
    ...p,
    panel: { ...p.panel, floating: { x: 120, y: 80, width: 520, height: 460 } },
  }));
  s.edit((p) => ({ ...p, panel: { ...p.panel, dockWidth: 440 } }));
  s.edit((p) => ({ ...p, panel: { ...p.panel, mode: "floating" } }));
  s.edit((p) => ({ ...p, panel: { ...p.panel, visible: false } }));
  s.edit((p) => ({ ...p, panel: { ...p.panel, activePageId: "page-2" } }));
  s.edit((p) => ({
    ...p,
    panel: {
      ...p.panel,
      windows: {
        editor: { x: 50, y: 70, width: 640, height: 500, open: true, buttonId: "btn-1" },
        link: { x: 90, y: 110, width: 620, height: 480, open: false, channelId: "ch-1", groupId: null },
        midi: { x: 140, y: 80, width: 700, height: 520, open: true },
      },
    },
  }));
  assert.equal(s.history.getStatus().canUndo, false);

  // Grid columns/rows ARE recorded, and undoing them preserves current floating position/size & window state
  s.edit((p) => ({ ...p, panel: { ...p.panel, columns: 5, rows: 3 } }));
  assert.equal(s.history.getStatus().canUndo, true);
  const updatedWindows = {
    editor: { x: 80, y: 95, width: 660, height: 510, open: false, buttonId: null },
    midi: { x: 200, y: 120, width: 740, height: 540, open: true },
  };
  s.edit((p) => ({
    ...p,
    panel: {
      ...p.panel,
      floating: { x: 200, y: 150, width: 600, height: 500 },
      activePageId: "page-3",
      windows: updatedWindows,
    },
  }));
  await s.history.undo();
  assert.equal(s.project().panel.columns, 3);
  assert.equal(s.project().panel.rows, 4);
  assert.deepEqual(s.project().panel.floating, {
    x: 200,
    y: 150,
    width: 600,
    height: 500,
  });
  assert.equal(s.project().panel.dockWidth, 440);
  assert.equal(s.project().panel.mode, "floating");
  assert.equal(s.project().panel.visible, false);
  assert.equal(s.project().panel.activePageId, "page-3");
  assert.deepEqual(s.project().panel.windows, updatedWindows);
  s.history.dispose();
});

test("untracked MIDI operations and MIDI-triggered buttons never enter undo history or break later undo", async () => {
  const s = setup("toggle");
  const c = [...s.host().channels.keys()][0];
  // Direct untracked MIDI gain write: no history entry, no native edit group
  await s.history.runUntracked((edit) =>
    edit.operation({ id: "midi-g", kind: "channel.gain", channel: c, value: -9 }),
  );
  assert.equal(s.host().channels.get(c).gainDb, -9);
  assert.equal(s.history.getStatus().canUndo, false);
  assert.equal(s.history.getStatus().disabled, false);
  assert.equal(s.groups(), 0);

  // MIDI-triggered Control Surface button press: applies ops + toggle latch without history
  await s.executor.press(s.button.id, { trackHistory: false });
  assert.equal(s.project().buttons[0].state, true);
  assert.equal(s.host().channels.get(c).gainDb, -7);
  assert.equal(s.history.getStatus().canUndo, false);
  assert.equal(s.history.getStatus().disabled, false);
  assert.equal(s.groups(), 0);

  // Subsequent normal skin edit + MIDI move -> Undo undoes ONLY the skin edit cleanly
  s.edit((p) => ({ ...p, name: "After MIDI" }));
  assert.equal(s.history.getStatus().canUndo, true);
  await s.history.runUntracked((edit) =>
    edit.operation({ id: "midi-g2", kind: "channel.gain", channel: c, value: -3 }),
  );
  assert.equal(s.host().channels.get(c).gainDb, -3);
  await s.history.undo();
  assert.equal(s.project().name, "Untitled");
  assert.equal(s.host().channels.get(c).gainDb, -3);
  assert.equal(s.history.getStatus().disabled, false);
  s.history.dispose();
});

test("mixer.lowerHeight and mixer.fxRatio are excluded from history and preserved across spacer undo", async () => {
  const s = setup();

  s.edit((p) => ({ ...p, mixer: { fxRatio: 0.6, lowerHeight: 240 } }));
  assert.equal(s.history.getStatus().canUndo, false);

  const c = [...s.host().channels.keys()][0];
  s.edit((p) => ({
    ...p,
    mixer: {
      ...p.mixer,
      spacers: [{ id: "sp1", fraction: 0.5, beforeChannel: c }],
    },
  }));
  assert.equal(s.history.getStatus().canUndo, true);

  s.edit((p) => ({
    ...p,
    mixer: { ...p.mixer, fxRatio: 0.45, lowerHeight: 340 },
  }));

  await s.history.undo();
  assert.equal(s.project().mixer.spacers, undefined);
  assert.equal(s.project().mixer.fxRatio, 0.45);
  assert.equal(s.project().mixer.lowerHeight, 340);
  s.history.dispose();
});

test("channel.solo and channel.soloSafe act as runtime extra operations without consuming native history or breaking on multi-channel channel_batch", async () => {
  let host = state(),
    project = createProject(host),
    nativeUndos = 0;
  const listeners = new Set(),
    ids = [...host.channels.keys()],
    c0 = ids[0],
    c1 = ids[1];
  const publish = (next, type = "channel_batch") => {
    const before = host;
    host = next;
    for (const f of listeners)
      f({ before, after: host, reason: "change", hostEvent: { type } });
  };
  const store = {
    getState: () => host,
    subscribe: (f) => (listeners.add(f), () => listeners.delete(f)),
  };
  const adapter = {
    capabilities: {},
    beginEdit: async () => {
      throw Error("Solo must not open a native edit group");
    },
    endEdit: async () => {},
    execute: async (op) => {
      const next = structuredClone(host);
      if (op.kind === "channel.solo") {
        // Simulate exclusive_solo / multi-channel runtime channel_batch
        next.channels.get(op.channel).solo = op.value;
        if (op.value) {
          for (const channel of [c0, c1]) {
            if (channel !== op.channel) next.channels.get(channel).solo = false;
          }
        }
      } else if (op.kind === "channel.soloSafe") {
        next.channels.get(op.channel).soloSafe = op.value;
      }
      publish(next, "channel_batch");
    },
    bridge: {
      history: {
        undo: async () => {
          nativeUndos++;
        },
        redo: async () => {},
      },
    },
  };
  // Pre-set c1 solo = true to verify multi-channel solo batch doesn't trip mask()
  host.channels.get(c1).solo = true;

  const history = createActionHistory({
    adapter,
    store,
    getProject: () => project,
    commitProject: (p) => (project = p),
  });

  await history.runEdit((edit) =>
    edit.operation({ id: "s0", kind: "channel.solo", channel: c0, value: true }),
  );
  assert.equal(host.channels.get(c0).solo, true);
  assert.equal(history.getStatus().disabled, false);
  assert.equal(history.getStatus().canUndo, true);

  await history.undo();
  assert.equal(nativeUndos, 0);
  assert.equal(host.channels.get(c0).solo, false);
  assert.equal(host.channels.get(c1).solo, true);
  assert.equal(history.getStatus().disabled, false);

  await history.redo();
  assert.equal(host.channels.get(c0).solo, true);
  assert.equal(host.channels.get(c1).solo, false);

  // External native Solo menu toggling solo_safe and clearing solo leaves history healthy
  const ext = structuredClone(host);
  ext.channels.get(c0).solo = false;
  ext.channels.get(c1).soloSafe = true;
  publish(ext, "channel_batch");
  assert.equal(history.getStatus().disabled, false);
  history.dispose();
});

test("executing > 0 dB gain operation under gainLimit clamps expectation to 0 dB without suspending history", async () => {
  let host = state();
  host.raw = { ...host.raw, channelControls: { gainLimit: true } };
  const c = [...host.channels.keys()][0];
  host.channels.get(c).gainDb = -6;
  let project = createProject(host);
  const listeners = new Set();
  const publish = (next) => {
    const before = host;
    host = next;
    for (const f of listeners)
      f({ before, after: host, reason: "change", hostEvent: { type: "channel" } });
  };
  const store = {
    getState: () => host,
    subscribe: (f) => (listeners.add(f), () => listeners.delete(f)),
  };
  const adapter = {
    capabilities: {},
    beginEdit: async () => {},
    endEdit: async () => {},
    execute: async (op) => {
      const next = structuredClone(host);
      // Host caps gain to 0 when gainLimit is active
      next.channels.get(op.channel).gainDb = Math.min(op.value, 0);
      publish(next);
    },
    bridge: { history: { undo: async () => {}, redo: async () => {} } },
  };
  const history = createActionHistory({
    adapter,
    store,
    getProject: () => project,
    commitProject: (p) => (project = p),
  });

  await history.runEdit((edit) =>
    edit.operation({ id: "g", kind: "channel.gain", channel: c, value: 6 }),
  );
  assert.equal(host.channels.get(c).gainDb, 0);
  assert.equal(history.getStatus().disabled, false);
  assert.equal(history.getStatus().canUndo, true);

  // Executing +6 dB again when already at 0 dB is a clean no-op
  await history.runEdit((edit) =>
    edit.operation({ id: "g2", kind: "channel.gain", channel: c, value: 6 }),
  );
  assert.equal(history.getStatus().disabled, false);
  history.dispose();
});

test("dynamic gainLimit activation caps positive gains without pushing un-undoable native step or breaking prior undo", async () => {
  let host = state(),
    project = createProject(host),
    past = [],
    future = [],
    start;
  const listeners = new Set(),
    ids = [...host.channels.keys()],
    c0 = ids[0],
    c1 = ids[1];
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
    beginEdit: async () => {
      start = structuredClone(host);
    },
    endEdit: async () => {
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
      if (op.kind === "channel.mute")
        next.channels.get(op.channel).muted = op.value;
      else if (op.kind === "channel.gain")
        next.channels.get(op.channel).gainDb = op.value;
      publish(next);
    },
    bridge: {
      history: {
        undo: async () => {
          if (past.length) {
            future.push(structuredClone(host));
            const restored = past.pop();
            // When gainLimit is active in host, restored snapshots remain capped at <= 0 dB
            if (host.raw?.channelControls?.gainLimit === true) {
              restored.raw = {
                ...restored.raw,
                channelControls: { gainLimit: true },
              };
              for (const ch of restored.channels.values())
                if (ch.gainDb > 0) ch.gainDb = 0;
            }
            publish(restored, "patch");
          }
        },
        redo: async () => {},
      },
    },
  };
  const history = createActionHistory({
    adapter,
    store,
    getProject: () => project,
    commitProject: (p) => (project = p),
  });

  // Put c0 at +6 dB via an initial recorded edit (-6 -> +6), and mute c1 as a second edit
  host.channels.get(c0).gainDb = -6;
  await history.runEdit((edit) =>
    edit.operation({ id: "g0", kind: "channel.gain", channel: c0, value: 6 }),
  );
  await history.runEdit((edit) =>
    edit.operation({ id: "m1", kind: "channel.mute", channel: c1, value: true }),
  );
  assert.equal(host.channels.get(c0).gainDb, 6);
  assert.equal(host.channels.get(c1).muted, true);

  // Host preference gainLimit turns true and caps c0 gainDb -> 0 outside native history
  const capped = structuredClone(host);
  capped.raw = { ...capped.raw, channelControls: { gainLimit: true } };
  capped.channels.get(c0).gainDb = 0;
  publish(capped, "patch");

  assert.equal(history.getStatus().disabled, false);

  // First Undo must undo c1's mute (NOT fail trying to undo the preference cap!)
  await history.undo();
  assert.equal(history.getStatus().disabled, false);
  assert.equal(host.channels.get(c1).muted, false);
  assert.equal(host.channels.get(c0).gainDb, 0);

  // Second Undo restores c0 back to -6 dB cleanly
  await history.undo();
  assert.equal(history.getStatus().disabled, false);
  assert.equal(host.channels.get(c0).gainDb, -6);
  assert.equal(history.getStatus().canUndo, false);

  // Also verify 0 -> +6 edit collapsed to 0 -> 0 under gainLimit keeps native stack aligned
  host.raw = { ...host.raw, channelControls: { gainLimit: false } };
  host.channels.get(c0).gainDb = 0;
  await history.runEdit((edit) =>
    edit.operation({ id: "m2", kind: "channel.mute", channel: c1, value: true }),
  );
  await history.runEdit((edit) =>
    edit.operation({ id: "g2", kind: "channel.gain", channel: c0, value: 6 }),
  );
  const cappedZero = structuredClone(host);
  cappedZero.raw = { ...cappedZero.raw, channelControls: { gainLimit: true } };
  cappedZero.channels.get(c0).gainDb = 0;
  publish(cappedZero, "patch");

  await history.undo(); // pops 0 -> 0 clamped native step cleanly
  assert.equal(history.getStatus().disabled, false);
  await history.undo(); // pops c1 mute
  assert.equal(history.getStatus().disabled, false);
  assert.equal(host.channels.get(c1).muted, false);
  history.dispose();
});

test("history has no artificial upper cap when host retains more than 256 steps", async () => {
  let host = state(),
    project = createProject(host),
    past = [],
    future = [],
    start;
  const listeners = new Set(),
    c0 = [...host.channels.keys()][0];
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
    beginEdit: async () => {
      start = structuredClone(host);
    },
    endEdit: async () => {
      past.push(start);
      future = [];
    },
    execute: async (op) => {
      const next = structuredClone(host);
      next.channels.get(op.channel).gainDb = op.value;
      publish(next);
    },
    bridge: {
      history: {
        undo: async () => {
          if (!past.length) return;
          future.push(structuredClone(host));
          publish(past.pop(), "patch");
        },
        redo: async () => {
          if (!future.length) return;
          past.push(structuredClone(host));
          publish(future.pop(), "patch");
        },
      },
    },
  };
  const history = createActionHistory({
    adapter,
    store,
    getProject: () => project,
    commitProject: (p) => (project = p),
    timeoutMs: 30,
  });

  const count = 270;
  for (let i = 1; i <= count; i++) {
    const value = Math.round(-0.05 * i * 100) / 100;
    await history.runEdit((edit) =>
      edit.operation({ id: `g-${i}`, kind: "channel.gain", channel: c0, value }),
    );
  }
  for (let i = 0; i < count; i++) await history.undo();
  assert.equal(host.channels.get(c0).gainDb, 0);
  assert.deepEqual(history.getStatus(), {
    disabled: false,
    canUndo: false,
    canRedo: true,
  });
  for (let i = 0; i < count; i++) await history.redo();
  assert.equal(host.channels.get(c0).gainDb, -13.5);
  assert.deepEqual(history.getStatus(), {
    disabled: false,
    canUndo: true,
    canRedo: false,
  });
  history.dispose();
});

test("hitting native undo exhaustion stops cleanly without disabling history and preserves Redo", async () => {
  let host = state(),
    project = createProject(host),
    past = [],
    future = [],
    start,
    nativeUndos = 0;
  const listeners = new Set(),
    c0 = [...host.channels.keys()][0];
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
    beginEdit: async () => {
      start = structuredClone(host);
    },
    endEdit: async () => {
      past.push(start);
      if (past.length > 80) past.shift();
      future = [];
    },
    execute: async (op) => {
      const next = structuredClone(host);
      next.channels.get(op.channel).gainDb = op.value;
      publish(next);
    },
    bridge: {
      history: {
        undo: async () => {
          nativeUndos++;
          if (!past.length) return;
          future.push(structuredClone(host));
          publish(past.pop(), "patch");
        },
        redo: async () => {
          if (!future.length) return;
          past.push(structuredClone(host));
          publish(future.pop(), "patch");
        },
      },
    },
  };
  const history = createActionHistory({
    adapter,
    store,
    getProject: () => project,
    commitProject: (p) => (project = p),
    timeoutMs: 30,
  });

  for (let i = 1; i <= 81; i++) {
    const value = Math.round(-0.1 * i * 10) / 10;
    await history.runEdit((edit) =>
      edit.operation({ id: `g-${i}`, kind: "channel.gain", channel: c0, value }),
    );
  }
  assert.equal(host.channels.get(c0).gainDb, -8.1);

  for (let i = 0; i < 80; i++) await history.undo();
  assert.equal(host.channels.get(c0).gainDb, -0.1);
  // 81st undo hits empty native stack -> dynamically detects boundary without disabling.
  await history.undo();
  assert.equal(host.channels.get(c0).gainDb, -0.1);
  assert.deepEqual(history.getStatus(), {
    disabled: false,
    canUndo: false,
    canRedo: true,
  });

  // Subsequent undo at boundary is a no-op and never hits native history again.
  const beforeExtra = nativeUndos;
  await history.undo();
  assert.equal(nativeUndos, beforeExtra);

  for (let i = 0; i < 80; i++) await history.redo();
  assert.equal(host.channels.get(c0).gainDb, -8.1);
  assert.deepEqual(history.getStatus(), {
    disabled: false,
    canUndo: true,
    canRedo: false,
  });
  history.dispose();
});

test("compound multi-step undo rolls back partial substeps cleanly when native history is exhausted", async () => {
  let host = state(),
    project = createProject(host),
    past = [],
    future = [],
    start;
  const listeners = new Set(),
    [c0, c1] = [...host.channels.keys()];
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
    beginEdit: async () => {
      start = structuredClone(host);
    },
    endEdit: async () => {
      past.push(start);
      if (past.length > 80) past.shift();
      future = [];
    },
    execute: async (op) => {
      const next = structuredClone(host);
      next.channels.get(op.channel).gainDb = op.value;
      publish(next);
    },
    bridge: {
      history: {
        undo: async () => {
          if (!past.length) return;
          future.push(structuredClone(host));
          publish(past.pop(), "patch");
        },
        redo: async () => {
          if (!future.length) return;
          past.push(structuredClone(host));
          publish(future.pop(), "patch");
        },
      },
    },
  };
  const history = createActionHistory({
    adapter,
    store,
    getProject: () => project,
    commitProject: (p) => (project = p),
    timeoutMs: 30,
  });

  // 17 compound groups of 5 native steps each (85 steps) + 1 single step = 86 steps.
  // Native 80-step cap evicts compound #1 (5) and 1 substep of compound #2; undoing
  // compound #2 replays 4 substeps, hits native exhaustion on substep 5, rolls back
  // those 4 substeps via redo, and trims the unreachable prefix cleanly.
  const compoundAfter = [];
  for (let rep = 1; rep <= 17; rep++) {
    await history.runEdit(async (edit) => {
      for (let sub = 1; sub <= 5; sub++) {
        const value = Math.round(-(rep * 0.5 + sub * 0.05) * 100) / 100;
        await edit.operation({
          id: `c-${rep}-${sub}`,
          kind: "channel.gain",
          channel: c0,
          value,
        });
        await edit.closeNativeGroup();
      }
    });
    compoundAfter.push(host.channels.get(c0).gainDb);
  }
  await history.runEdit((edit) =>
    edit.operation({ id: "final", kind: "channel.gain", channel: c1, value: -7 }),
  );

  // Undo final + 15 full compound groups + attempt compound #2 (which rolls back cleanly).
  let attempts = 0;
  while (history.getStatus().canUndo) {
    await history.undo();
    attempts++;
  }
  assert.equal(attempts, 17);
  assert.equal(host.channels.get(c1).gainDb, 0);
  // Rolled back to compound #2's complete post-state, never partway through compound #2.
  assert.equal(host.channels.get(c0).gainDb, compoundAfter[1]);
  assert.deepEqual(history.getStatus(), {
    disabled: false,
    canUndo: false,
    canRedo: true,
  });

  let redos = 0;
  while (history.getStatus().canRedo) {
    await history.redo();
    redos++;
  }
  assert.equal(redos, 16);
  assert.equal(host.channels.get(c0).gainDb, compoundAfter[16]);
  assert.equal(host.channels.get(c1).gainDb, -7);
  assert.deepEqual(history.getStatus(), {
    disabled: false,
    canUndo: true,
    canRedo: false,
  });
  history.dispose();
});

function delayedLinkedMacroHarness({
  linkGain = true,
  linkFx = true,
  peerGainValue,
  unexpectedPeerOnSecond,
  latePeerAfterEndEdit = false,
} = {}) {
  let host = state();
  const keys = [...host.channels.keys()];
  const [mic, , , sing, verb, , mix] = keys;
  host.raw = {
    ...host.raw,
    graph: {
      ...(host.raw?.graph || {}),
      link_groups: {
        A2: { mute: true, gain: linkGain, fx: linkFx, slots: false, solo: false },
      },
    },
  };
  for (const id of [sing, verb]) {
    host.channels.get(id).identity = {
      ...host.channels.get(id).identity,
      mute_group: "A2",
      link_group: null,
    };
  }
  let project = createProject(host),
    past = [],
    future = [],
    start;
  const listeners = new Set();
  const button = createButton("toggle");
  project.buttons = [button];
  const publish = (next, type = "channel", field = "gainDb") => {
    const before = host;
    host = next;
    for (const f of listeners)
      f({
        before,
        after: host,
        reason: "change",
        hostEvent: {
          type,
          field,
          changes: type === "patch" ? { graph: {} } : undefined,
        },
      });
  };
  const emitChannel = (id, field, value) => {
    const next = structuredClone(host);
    next.channels.get(id)[field] = value;
    publish(next, "channel", field);
  };
  let deferredPeer = null;
  let deferredAfterClose = null;
  const store = {
    getState: () => host,
    subscribe: (f) => (listeners.add(f), () => listeners.delete(f)),
  };
  const adapter = {
    capabilities: {},
    beginEdit: async () => {
      start = structuredClone(host);
    },
    endEdit: async () => {
      if (
        JSON.stringify([...start.channels]) ===
        JSON.stringify([...host.channels])
      )
        return;
      past.push(start);
      future = [];
    },
    execute: async (op) => {
      // If a delayed linked peer notification from Action 1 is queued, deliver it
      // right when Action 2 is requested (before Action 2 confirms).
      if (deferredPeer) {
        const deliver = deferredPeer;
        deferredPeer = null;
        deliver();
      }
      if (op.kind === "channel.gain") {
        emitChannel(op.channel, "gainDb", op.value);
        if (op.channel === sing && linkGain) {
          const v =
            unexpectedPeerOnSecond ??
            peerGainValue ??
            op.value;
          const deliver = () => emitChannel(verb, "gainDb", v);
          if (latePeerAfterEndEdit) deferredAfterClose = deliver;
          else deferredPeer = deliver;
        }
      } else if (op.kind === "channel.fxBypass") {
        emitChannel(op.channel, "fxBypass", op.value);
        if (op.channel === sing && linkFx) {
          deferredPeer = () => emitChannel(verb, "fxBypass", op.value);
        }
      } else if (op.kind === "channel.solo") {
        emitChannel(op.channel, "solo", op.value);
      } else if (op.kind === "send.level") {
        const next = structuredClone(host);
        const send = next.channels
          .get(op.channel)
          .sends.find(
            (s) =>
              s.discriminator === op.sendDiscriminator &&
              s.targetChannelId === op.sendTarget,
          );
        send.levelDb = op.value;
        publish(next, "patch");
      }
    },
    bridge: {
      history: {
        undo: async () => {
          if (!past.length) return;
          future.push(structuredClone(host));
          publish(past.pop(), "patch");
        },
        redo: async () => {
          if (!future.length) return;
          past.push(structuredClone(host));
          publish(future.pop(), "patch");
        },
      },
    },
  };
  const history = createActionHistory({
    adapter,
    store,
    getProject: () => project,
    commitProject: (p) => (project = p),
  });
  const executor = createExecutor({
    adapter,
    store,
    getProject: () => project,
    commitProject: (p) => (project = p),
    actionHistory: history,
  });
  return {
    mic,
    sing,
    verb,
    mix,
    initial: {
      singGain: host.channels.get(sing).gainDb,
      verbGain: host.channels.get(verb).gainDb,
      mixGain: host.channels.get(mix).gainDb,
    },
    button,
    history,
    executor,
    host: () => host,
    project: () => project,
    flushLatePeer: () => {
      if (deferredAfterClose) {
        const fn = deferredAfterClose;
        deferredAfterClose = null;
        fn();
      }
    },
  };
}

test("delayed linked-channel peer echo during second macro action succeeds and round-trips Undo/Redo", async () => {
  const s = delayedLinkedMacroHarness();
  s.button.on = [
    { id: "a1", kind: "channel.gain", channel: s.sing, value: -12 },
    { id: "a2", kind: "channel.gain", channel: s.mix, value: -17 },
  ];
  await s.executor.press(s.button.id);
  assert.equal(s.host().channels.get(s.sing).gainDb, -12);
  assert.equal(s.host().channels.get(s.verb).gainDb, -12);
  assert.equal(s.host().channels.get(s.mix).gainDb, -17);
  assert.equal(s.project().buttons[0].state, true);
  assert.deepEqual(s.history.getStatus(), {
    disabled: false,
    canUndo: true,
    canRedo: false,
  });

  await s.history.undo();
  assert.equal(s.host().channels.get(s.sing).gainDb, s.initial.singGain);
  assert.equal(s.host().channels.get(s.verb).gainDb, s.initial.verbGain);
  assert.equal(s.host().channels.get(s.mix).gainDb, s.initial.mixGain);
  assert.equal(s.project().buttons[0].state, false);

  await s.history.redo();
  assert.equal(s.host().channels.get(s.sing).gainDb, -12);
  assert.equal(s.host().channels.get(s.verb).gainDb, -12);
  assert.equal(s.host().channels.get(s.mix).gainDb, -17);
  assert.equal(s.project().buttons[0].state, true);
  s.history.dispose();
});

test("delayed linked peer echo works before fxBypass, send.level, and channel.solo actions", async () => {
  // 1. Linked fxBypass then Mix gain
  const s1 = delayedLinkedMacroHarness();
  s1.button.on = [
    { id: "b1", kind: "channel.fxBypass", channel: s1.sing, value: true },
    { id: "b2", kind: "channel.gain", channel: s1.mix, value: -17 },
  ];
  await s1.executor.press(s1.button.id);
  assert.equal(s1.host().channels.get(s1.sing).fxBypass, true);
  assert.equal(s1.host().channels.get(s1.verb).fxBypass, true);
  assert.equal(s1.host().channels.get(s1.mix).gainDb, -17);
  assert.equal(s1.project().buttons[0].state, true);
  await s1.history.undo();
  assert.equal(s1.host().channels.get(s1.verb).fxBypass, false);
  assert.equal(s1.host().channels.get(s1.mix).gainDb, s1.initial.mixGain);
  assert.equal(s1.project().buttons[0].state, false);
  await s1.history.redo();
  assert.equal(s1.host().channels.get(s1.verb).fxBypass, true);
  assert.equal(s1.host().channels.get(s1.mix).gainDb, -17);
  s1.history.dispose();

  // 2. Linked gain then send.level
  const s2 = delayedLinkedMacroHarness();
  const micSend = s2.host().channels.get(s2.mic).sends[0];
  s2.button.on = [
    { id: "s1", kind: "channel.gain", channel: s2.sing, value: -12 },
    {
      id: "s2",
      kind: "send.level",
      channel: s2.mic,
      sendDiscriminator: micSend.discriminator,
      sendTarget: micSend.targetChannelId,
      value: -11,
    },
  ];
  await s2.executor.press(s2.button.id);
  assert.equal(s2.host().channels.get(s2.verb).gainDb, -12);
  assert.equal(s2.host().channels.get(s2.mic).sends[0].levelDb, -11);
  assert.equal(s2.project().buttons[0].state, true);
  await s2.history.undo();
  assert.equal(s2.host().channels.get(s2.verb).gainDb, s2.initial.verbGain);
  assert.equal(s2.host().channels.get(s2.mic).sends[0].levelDb, micSend.levelDb);
  await s2.history.redo();
  assert.equal(s2.host().channels.get(s2.verb).gainDb, -12);
  assert.equal(s2.host().channels.get(s2.mic).sends[0].levelDb, -11);
  s2.history.dispose();

  // 3. Linked gain then channel.solo (extra non-native action)
  const s3 = delayedLinkedMacroHarness();
  s3.button.on = [
    { id: "k1", kind: "channel.gain", channel: s3.sing, value: -12 },
    { id: "k2", kind: "channel.solo", channel: s3.mic, value: true },
  ];
  await s3.executor.press(s3.button.id);
  assert.equal(s3.host().channels.get(s3.verb).gainDb, -12);
  assert.equal(s3.host().channels.get(s3.mic).solo, true);
  assert.equal(s3.project().buttons[0].state, true);
  await s3.history.undo();
  assert.equal(s3.host().channels.get(s3.verb).gainDb, s3.initial.verbGain);
  assert.equal(s3.host().channels.get(s3.mic).solo, false);
  await s3.history.redo();
  assert.equal(s3.host().channels.get(s3.verb).gainDb, -12);
  assert.equal(s3.host().channels.get(s3.mic).solo, true);
  s3.history.dispose();
});

test("unexpected value on linked peer during second macro action still suspends history", async () => {
  const s = delayedLinkedMacroHarness({ unexpectedPeerOnSecond: -9 });
  s.button.on = [
    { id: "a1", kind: "channel.gain", channel: s.sing, value: -12 },
    { id: "a2", kind: "channel.gain", channel: s.mix, value: -17 },
  ];
  await assert.rejects(s.executor.press(s.button.id), /1\/2 accepted/);
  assert.equal(s.history.getStatus().disabled, true);
  assert.equal(s.project().buttons[0].state, false);
  s.history.dispose();
});

test("late linked peer echo arriving after endEdit on multi-action macro collapses on Undo", async () => {
  const s = delayedLinkedMacroHarness({ latePeerAfterEndEdit: true });
  s.button.on = [
    { id: "a1", kind: "channel.gain", channel: s.mix, value: -17 },
    { id: "a2", kind: "channel.gain", channel: s.sing, value: -12 },
  ];
  await s.executor.press(s.button.id);
  s.flushLatePeer();
  assert.equal(s.host().channels.get(s.verb).gainDb, -12);
  assert.equal(s.project().buttons[0].state, true);

  await s.history.undo();
  assert.equal(s.host().channels.get(s.mix).gainDb, s.initial.mixGain);
  assert.equal(s.host().channels.get(s.sing).gainDb, s.initial.singGain);
  assert.equal(s.host().channels.get(s.verb).gainDb, s.initial.verbGain);
  assert.equal(s.project().buttons[0].state, false);
  assert.deepEqual(s.history.getStatus(), {
    disabled: false,
    canUndo: false,
    canRedo: true,
  });

  await s.history.redo();
  assert.equal(s.host().channels.get(s.mix).gainDb, -17);
  assert.equal(s.host().channels.get(s.sing).gainDb, -12);
  assert.equal(s.host().channels.get(s.verb).gainDb, -12);
  assert.equal(s.project().buttons[0].state, true);
  s.history.dispose();
});

test("history persists across UI recreation in session storage without saving into project, and invalidates on drift or document switch", async () => {
  const backing = new Map();
  const storage = {
    get: async (k) => (backing.has(k) ? backing.get(k) : null),
    set: async (k, v) => {
      backing.set(k, v);
    },
    remove: async (k) => {
      backing.delete(k);
    },
  };

  let host = state(),
    project = createProject(host),
    past = [],
    future = [],
    start;
  const listeners = new Set(),
    [c0, c1] = [...host.channels.keys()];
  const button = createButton("toggle");
  button.on = [
    { id: "m1", kind: "channel.gain", channel: c0, value: -12 },
    { id: "m2", kind: "channel.solo", channel: c1, value: true },
  ];
  project.buttons = [button];
  const initialGain = host.channels.get(c0).gainDb;

  const publish = (next, type = "channel", field = "gainDb") => {
    const before = host;
    host = next;
    for (const f of listeners)
      f({
        before,
        after: host,
        reason: "change",
        hostEvent: {
          type,
          field,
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
    },
    endEdit: async () => {
      if (JSON.stringify([...start.channels]) === JSON.stringify([...host.channels]))
        return;
      past.push(start);
      future = [];
    },
    execute: async (op) => {
      const next = structuredClone(host);
      if (op.kind === "channel.gain") next.channels.get(op.channel).gainDb = op.value;
      else if (op.kind === "channel.solo") next.channels.get(op.channel).solo = op.value;
      publish(next, "channel", op.kind === "channel.solo" ? "solo" : "gainDb");
    },
    bridge: {
      history: {
        undo: async () => {
          if (!past.length) return;
          future.push(structuredClone(host));
          publish(past.pop(), "patch");
        },
        redo: async () => {
          if (!future.length) return;
          past.push(structuredClone(host));
          publish(future.pop(), "patch");
        },
      },
    },
  };
  const mountSession = () => {
    const history = createActionHistory({
      adapter,
      store,
      getProject: () => project,
      commitProject: (p) => (project = p),
      storage,
    });
    const executor = createExecutor({
      adapter,
      store,
      getProject: () => project,
      commitProject: (p) => (project = p),
      actionHistory: history,
    });
    return { history, executor };
  };

  // Session 1: execute macro (native gain + solo Map + toggle latch) + skin-only edit, then undo 1 step.
  const ui1 = mountSession();
  await ui1.executor.press(button.id);
  const beforeSkin = project;
  project = {
    ...structuredClone(project),
    buttons: [...project.buttons, createButton("normal")],
  };
  ui1.history.recordProject(beforeSkin, project);
  await ui1.history.undo();
  assert.equal(project.buttons.length, 1);
  assert.deepEqual(ui1.history.getStatus(), {
    disabled: false,
    canUndo: true,
    canRedo: true,
  });
  await ui1.history.idle();
  // Project object itself must never contain persisted history.
  assert.equal("history" in project, false);
  // Ignored panel layout tweaks before recreation must not invalidate persisted history.
  project = {
    ...structuredClone(project),
    panel: { ...project.panel, dockWidth: 420 },
  };
  ui1.history.dispose();

  // Session 2 (UI recreated in same host process): restores both Undo and Redo!
  const ui2 = mountSession();
  assert.equal(await ui2.history.restorePersisted(), true);
  assert.deepEqual(ui2.history.getStatus(), {
    disabled: false,
    canUndo: true,
    canRedo: true,
  });

  // Redo skin edit, then undo both skin edit and macro (native gain + solo Map + latch).
  await ui2.history.redo();
  assert.equal(project.buttons.length, 2);
  await ui2.history.undo();
  assert.equal(project.buttons.length, 1);
  await ui2.history.undo();
  assert.equal(host.channels.get(c0).gainDb, initialGain);
  assert.equal(host.channels.get(c1).solo, false);
  assert.equal(project.buttons[0].state, false);
  assert.deepEqual(ui2.history.getStatus(), {
    disabled: false,
    canUndo: false,
    canRedo: true,
  });

  // Redo macro cleanly across recreation boundary.
  await ui2.history.redo();
  assert.equal(host.channels.get(c0).gainDb, -12);
  assert.equal(host.channels.get(c1).solo, true);
  assert.equal(project.buttons[0].state, true);
  await ui2.history.idle();
  ui2.history.dispose();

  // Session 3: if native audio state drifted while UI was closed, reject stale history cleanly.
  const drifted = structuredClone(host);
  drifted.channels.get(c0).gainDb = -3;
  host = drifted;
  const ui3 = mountSession();
  assert.equal(await ui3.history.restorePersisted(), false);
  assert.deepEqual(ui3.history.getStatus(), {
    disabled: false,
    canUndo: false,
    canRedo: false,
  });
  assert.equal(backing.size, 0);

  // Session 4: binding a new document clears persisted history.
  await ui3.history.runEdit((edit) =>
    edit.operation({ id: "g1", kind: "channel.gain", channel: c0, value: -6 }),
  );
  await ui3.history.idle();
  assert.equal(backing.size, 1);
  ui3.history.bindDocument({});
  await ui3.history.idle();
  assert.equal(backing.size, 0);
  ui3.history.dispose();
});

test("continuous link and MIDI writes to quantized or out-of-range FX parameters clamp to 0-1 and never suspend history", async () => {
  let host = state();
  const c0 = [...host.channels.keys()][0];
  const ch0 = host.channels.get(c0);
  const fx = ch0.effects[0];
  // Real Audcore plugin primary: 0..100 with step 1 (quantizes normalized to 0.01 increments).
  fx.primaries = [
    {
      id: "0",
      name: "Intensity",
      normalized: 0.15,
      defaultNormalized: 0.15,
      metadata: {
        id: 0,
        label: "Intensity",
        minimum: 0,
        maximum: 100,
        step: 1,
        skew: 1,
        inverted: false,
        default_normalized: 0.15,
      },
    },
  ];
  let project = createProject(host);
  const past = [];
  const future = [];
  let start = null;
  const listeners = new Set();
  const publish = (next, type = "primary") => {
    const before = host;
    host = next;
    for (const f of listeners)
      f({ before, after: host, reason: "change", hostEvent: { type } });
  };
  const store = {
    getState: () => host,
    subscribe: (f) => (listeners.add(f), () => listeners.delete(f)),
  };
  const executed = [];
  const adapter = {
    capabilities: { primary: true },
    beginEdit: async () => {
      start = structuredClone(host);
    },
    endEdit: async () => {
      if (JSON.stringify([...start.channels]) === JSON.stringify([...host.channels]))
        return;
      past.push(start);
      future.length = 0;
    },
    execute: async (op) => {
      executed.push({ kind: op.kind, value: op.value });
      const next = structuredClone(host);
      if (op.kind === "channel.gain") {
        next.channels.get(op.channel).gainDb = op.value;
        publish(next, "channel");
        return;
      }
      if (op.kind === "effect.primary") {
        // Simulate real VST/CLAP plugin quantization to 0.01 steps + float32 jitter.
        const quantized = Math.fround(
          Math.max(0, Math.min(1, Math.round(op.value * 100) / 100)),
        );
        const targetFx = next.channels
          .get(op.channel)
          .effects.find((e) => e.instance === op.instance);
        const param = targetFx.primaries.find((p) => p.id === op.parameter);
        if (Math.abs(param.normalized - quantized) < 1e-6) {
          // Real plugins emit no host event when quantized value is unchanged.
          return;
        }
        param.normalized = quantized;
        publish(next, "primary");
        return;
      }
      if (op.kind === "effect.wet") {
        const targetFx = next.channels
          .get(op.channel)
          .effects.find((e) => e.instance === op.instance);
        targetFx.wet = Math.max(0, Math.min(1, Math.round(op.value * 100) / 100));
        publish(next, "channel");
      }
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
    },
  };
  const history = createActionHistory({
    adapter,
    store,
    getProject: () => project,
    commitProject: (p) => (project = p),
    timeoutMs: 120,
  });

  // 1) Continuous link gesture: fader + stepped FX parameter where 0.155 quantizes to 0.16,
  //    and 0.164 quantizes back to 0.16 (no-op step).
  const gesture = history.beginGesture();
  gesture.write((edit) =>
    edit.operation({ id: "g", kind: "channel.gain", channel: c0, value: -1 }),
  );
  gesture.write((edit) =>
    edit.operation({
      id: "link",
      kind: "effect.primary",
      channel: c0,
      instance: fx.instance,
      parameter: "0",
      value: 0.155,
    }),
  );
  gesture.write((edit) =>
    edit.operation({
      id: "link",
      kind: "effect.primary",
      channel: c0,
      instance: fx.instance,
      parameter: "0",
      value: 0.164,
    }),
  );
  // Out-of-range FX value (> 1) must clamp cleanly to 1 without throwing or suspending.
  gesture.write((edit) =>
    edit.operation({
      id: "link",
      kind: "effect.primary",
      channel: c0,
      instance: fx.instance,
      parameter: "0",
      value: 1.35,
    }),
  );
  await gesture.finish();
  assert.equal(history.getStatus().disabled, false);
  assert.equal(host.channels.get(c0).gainDb, -1);
  assert.equal(
    host.channels.get(c0).effects[0].primaries[0].normalized,
    1,
  );

  // Undo & Redo must work cleanly after quantized FX link gesture.
  await history.undo();
  assert.equal(history.getStatus().disabled, false);
  assert.equal(host.channels.get(c0).gainDb, 0);
  assert.ok(
    Math.abs(host.channels.get(c0).effects[0].primaries[0].normalized - 0.15) < 1e-4,
  );
  await history.redo();
  assert.equal(history.getStatus().disabled, false);
  assert.equal(host.channels.get(c0).gainDb, -1);
  assert.equal(host.channels.get(c0).effects[0].primaries[0].normalized, 1);

  // 2) MIDI untracked writes to skewed/quantized FX primary & out-of-range negative value.
  host.channels.get(c0).effects[0].primaries[0].metadata.skew = 0.65;
  await history.runUntracked((edit) =>
    edit.operation({
      id: "midi",
      kind: "effect.primary",
      channel: c0,
      instance: fx.instance,
      parameter: "0",
      value: 0.504,
    }),
  );
  assert.equal(history.getStatus().disabled, false);
  await history.runUntracked((edit) =>
    edit.operation({
      id: "midi",
      kind: "effect.primary",
      channel: c0,
      instance: fx.instance,
      parameter: "0",
      value: -0.25,
    }),
  );
  assert.equal(history.getStatus().disabled, false);
  assert.equal(host.channels.get(c0).effects[0].primaries[0].normalized, 0);
  assert.ok(
    executed
      .filter((e) => e.kind === "effect.primary")
      .every((e) => e.value >= 0 && e.value <= 1),
  );
  history.dispose();
});

test("New surface replacement changing project.id undoes and redoes cleanly without disabling history", async () => {
  const host = state();
  let project = createProject(host, { name: "Original" });
  const originalId = project.id;
  const c0 = [...host.channels.keys()][0];
  const btn = createButton("normal");
  btn.text = "Keep Me";
  project.buttons = [btn];

  const store = {
    getState: () => host,
    subscribe: () => () => {},
  };
  const adapter = {
    capabilities: {},
    beginEdit: async () => {},
    endEdit: async () => {},
    execute: async () => {},
    bridge: { history: { undo: async () => {}, redo: async () => {} } },
  };
  const history = createActionHistory({
    adapter,
    store,
    getProject: () => project,
    commitProject: (p) => (project = p),
    restoreProject: (p) => (project = reconcileMixer(p, host)),
  });

  // Replace surface with a fresh New surface (new project.id).
  const previous = project;
  const fresh = createProject(host, { name: "Fresh" });
  assert.notEqual(fresh.id, originalId);
  history.invalidatePending();
  project = fresh;
  history.recordProject(previous, project);
  assert.equal(project.buttons.length, 0);

  await history.undo();
  assert.equal(history.getStatus().disabled, false);
  assert.equal(project.id, originalId);
  assert.equal(project.buttons.length, 1);
  assert.equal(project.buttons[0].text, "Keep Me");

  await history.redo();
  assert.equal(history.getStatus().disabled, false);
  assert.equal(project.id, fresh.id);
  assert.equal(project.buttons.length, 0);

  // Subsequent edits on the restored surface still work.
  await history.undo();
  const prevBtn = project;
  project = {
    ...project,
    buttons: [...project.buttons, { ...createButton("normal"), id: "b2" }],
  };
  history.recordProject(prevBtn, project);
  assert.equal(project.buttons.length, 2);
  await history.undo();
  assert.equal(project.buttons.length, 1);
  assert.equal(history.getStatus().disabled, false);
  history.dispose();
});

test("untracked MIDI timed button overlapping tracked UI timed button preserves tracked UI session", async () => {
  let host = state();
  let project = createProject(host);
  const [c0, c1] = [...host.channels.keys()];
  const listeners = new Set();
  const store = {
    getState: () => host,
    subscribe: (f) => (listeners.add(f), () => listeners.delete(f)),
  };
  const adapter = {
    capabilities: {},
    beginEdit: async () => {},
    endEdit: async () => {},
    execute: async (op) => {
      const before = host;
      host = structuredClone(host);
      host.channels.get(op.channel).gainDb = op.value;
      for (const f of listeners)
        f({ before, after: host, reason: "change", hostEvent: { type: "channel" } });
    },
    bridge: { history: { undo: async () => {}, redo: async () => {} } },
  };
  const history = createActionHistory({
    adapter,
    store,
    getProject: () => project,
    commitProject: (p) => (project = p),
  });
  let ms = 0,
    wake;
  const executor = createExecutor({
    adapter,
    store,
    getProject: () => project,
    commitProject: (p) => (project = p),
    actionHistory: history,
    now: () => ms,
    wakeAfter: (_d, cb) => {
      wake = cb;
      return () => {
        wake = undefined;
      };
    },
  });

  const midiBtn = createButton("toggle");
  midiBtn.on = [{ id: "m1", kind: "channel.gain", channel: c0, value: -10, delayMs: 0, durationMs: 200 }];
  midiBtn.off = [{ id: "m2", kind: "channel.gain", channel: c0, value: 0, delayMs: 0, durationMs: 200 }];
  const uiBtn = createButton("toggle");
  uiBtn.on = [{ id: "u1", kind: "channel.gain", channel: c1, value: -12, delayMs: 0, durationMs: 200 }];
  uiBtn.off = [{ id: "u2", kind: "channel.gain", channel: c1, value: 0, delayMs: 0, durationMs: 200 }];
  project.buttons = [midiBtn, uiBtn];

  // MIDI timed button starts first (untracked), then UI timed button starts while MIDI is active.
  const pMidi = executor.press(midiBtn.id, { trackHistory: false });
  ms = 50;
  wake?.();
  await new Promise((r) => setTimeout(r, 10));
  const pUi = executor.press(uiBtn.id, { trackHistory: true });
  ms = 100;
  wake?.();
  await new Promise((r) => setTimeout(r, 10));
  ms = 260;
  wake?.();
  await Promise.all([pMidi, pUi]);
  await history.idle();

  assert.equal(host.channels.get(c0).gainDb, -10);
  assert.equal(host.channels.get(c1).gainDb, -12);
  assert.equal(project.buttons[1].state, true);
  assert.equal(history.getStatus().canUndo, true);
  assert.equal(history.getStatus().disabled, false);
  history.dispose();
  executor.dispose();
});

test("same-effect ramped wet + offline toggle executes offline after ramp on On and online before wet on Off", async () => {
  let host = state();
  let project = createProject(host);
  const c0 = [...host.channels.keys()][0];
  const fx = host.channels.get(c0).effects[0];
  const listeners = new Set();
  const store = {
    getState: () => host,
    subscribe: (f) => (listeners.add(f), () => listeners.delete(f)),
  };
  const opsLog = [];
  const adapter = {
    capabilities: { effectOffline: true },
    beginEdit: async () => {},
    endEdit: async () => {},
    execute: async (op) => {
      opsLog.push(`${op.kind}:${op.value}`);
      const before = host;
      host = structuredClone(host);
      const eff = host.channels.get(c0).effects[0];
      if (op.kind === "effect.wet") {
        if (eff.offline) throw Error("effect unavailable");
        eff.wet = op.value;
      } else if (op.kind === "effect.offline") {
        eff.offline = op.value;
      } else if (op.kind === "effect.bypass") {
        eff.bypass = op.value;
      }
      for (const f of listeners)
        f({ before, after: host, reason: "change", hostEvent: { type: "channel" } });
    },
    bridge: { history: { undo: async () => {}, redo: async () => {} } },
  };
  let ms = 0,
    wake;
  const executor = createExecutor({
    adapter,
    store,
    getProject: () => project,
    commitProject: (p) => (project = p),
    now: () => ms,
    wakeAfter: (_d, cb) => {
      wake = cb;
      return () => {
        wake = undefined;
      };
    },
  });
  const btn = createButton("toggle");
  btn.on = [
    { id: "w1", kind: "effect.wet", channel: c0, instance: fx.instance, value: 0.4, delayMs: 0, durationMs: 200 },
    { id: "o1", kind: "effect.offline", channel: c0, instance: fx.instance, value: true, delayMs: 0, durationMs: 0 },
  ];
  btn.off = [
    { id: "w2", kind: "effect.wet", channel: c0, instance: fx.instance, value: 1, delayMs: 0, durationMs: 200 },
    { id: "o2", kind: "effect.offline", channel: c0, instance: fx.instance, value: false, delayMs: 0, durationMs: 0 },
  ];
  project.buttons = [btn];

  const pOn = executor.press(btn.id);
  ms = 100;
  wake?.();
  await new Promise((r) => setTimeout(r, 10));
  ms = 200;
  wake?.();
  await pOn;
  assert.equal(host.channels.get(c0).effects[0].offline, true);
  assert.equal(host.channels.get(c0).effects[0].wet, 0.4);
  assert.equal(opsLog.at(-1), "effect.offline:true");

  opsLog.length = 0;
  const pOff = executor.press(btn.id);
  ms = 300;
  wake?.();
  await new Promise((r) => setTimeout(r, 10));
  ms = 400;
  wake?.();
  await pOff;
  assert.equal(host.channels.get(c0).effects[0].offline, false);
  assert.equal(host.channels.get(c0).effects[0].wet, 1);
  assert.equal(opsLog[0], "effect.offline:false");
  executor.dispose();
});
