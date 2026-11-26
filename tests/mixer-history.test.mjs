import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHostAdapter } from "../control-surface/host/adapter.mjs";
import { createHostStore } from "../control-surface/host/store.mjs";
import { createActionHistory } from "../control-surface/operations/history.mjs";
import { createProject, updateProject } from "../control-surface/project/model.mjs";
import { createMixerActions } from "../control-surface/mixer/actions.mjs";

const snapshot = JSON.parse(
  readFileSync(new URL("./fixtures/host/snapshot.json", import.meta.url)),
);
const emptyHistory = { disabled: false, canUndo: false, canRedo: false };
const suspendedHistory = { disabled: true, canUndo: false, canRedo: false };

async function setup(t, configure = () => {}) {
  let listener, revision = snapshot.revision, project;
  const calls = [], statuses = [], storeErrors = [];
  const bridge = {
    state: {
      subscribe(receive) {
        listener = receive;
        const initial = structuredClone(snapshot);
        configure(initial.state.channels, initial.state.graph);
        receive(initial);
        return () => { listener = undefined; };
      },
      resync() {
        calls.push("resync");
        publish({ type: "snapshot", state: raw() });
      },
    },
    history: {},
    channel: {},
  };
  const adapter = createHostAdapter(bridge);
  const store = createHostStore(adapter, { onError: e => storeErrors.push(e) });
  adapter.currentState = store.getState;
  await store.start();
  project = createProject(store.getState());
  const history = createActionHistory({
    adapter,
    store,
    getProject: () => project,
    commitProject: next => { project = updateProject(next, p => p); },
    onStatusChange: status => statuses.push(status),
  });
  const binding = {};
  history.bindDocument(binding);
  const actions = createMixerActions({
    store,
    adapter,
    getProject: () => project,
    editProject: update => {
      const next = updateProject(project, update);
      const previous = project;
      project = next;
      history.recordProject(previous, project);
    },
    getGeneration: () => 0,
    runEdit: history.runEdit,
  });
  t.after(() => {
    actions.dispose();
    history.dispose();
    store.stop();
    assert.deepEqual(storeErrors, []);
  });

  const raw = () => structuredClone(store.getState().raw);
  const channel = id => [...store.getState().channels.values()]
    .find(c => c.identity.id === id);
  const publish = event => listener({ ...event, revision: ++revision });
  const channelEvent = (id, field, value, graphField) =>
    publish({ type: "channel", id, field, value, graphField });
  const gainEvent = (id, value) => channelEvent(id, "gainDb", value, "gain_db");
  const muteEvents = (value) => {
    channelEvent(3, "muted", value);
    channelEvent(4, "muted", value);
  };
  const patchChannels = update => {
    const { channels, graph, primary } = raw();
    for (const c of channels) update(c);
    publish({ type: "patch", changes: { channels, graph, primary } });
  };
  const mutePatch = value => patchChannels(c => {
    if (c.mute_group === "A2") c.muted = value;
  });
  const scriptHistory = (method, work) => {
    bridge.history[method] = async () => {
      calls.push(method);
      return work?.();
    };
  };
  for (const method of ["beginEdit", "endEdit"]) scriptHistory(method);
  for (const method of ["undo", "redo"]) {
    scriptHistory(method, () => assert.fail(`Unexpected native ${method}`));
  }
  bridge.channel.setGain = async (id, value) => {
    calls.push(`gain ${id} ${value}`);
    gainEvent(id, value);
  };

  const gain = (edit, value) => edit.operation({
    id: "gain", kind: "channel.gain", channel: channel(0).id, value,
  });
  const mutes = () => [2, 3, 4].map(id => channel(id).muted);
  const slots = () => project.channels[channel(0).id].fxSlots;
  const addGap = edit => edit.project(p => {
    p.channels[channel(0).id].fxSlots.unshift(null);
    return p;
  });
  return {
    adapter, actions, bridge, history, binding, calls, statuses, channel,
    publish, channelEvent, gainEvent, muteEvents, mutePatch, patchChannels, scriptHistory,
    gain, mutes, slots, addGap,
    editGain: value => history.runEdit(edit => gain(edit, value)),
  };
}

test("one external linked mute uses one native Undo and Redo", async t => {
  const s = await setup(t);
  assert.deepEqual(s.mutes(), [true, false, false]);

  // Audcore 4317 published one channel event per A2 member for one native mute.
  // Its single Undo published a graph patch restoring both members together.
  s.muteEvents(true);
  assert.deepEqual(s.mutes(), [true, true, true]);
  assert.equal(s.history.getStatus().canUndo, true);
  s.scriptHistory("undo", () => s.mutePatch(false));
  s.scriptHistory("redo", () => s.mutePatch(true));

  await s.history.undo();
  assert.deepEqual(s.mutes(), [true, false, false]);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canRedo: true });
  await s.history.redo();
  assert.deepEqual(s.mutes(), [true, true, true]);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });
  await s.history.undo();
  assert.deepEqual(s.mutes(), [true, false, false]);
  assert.deepEqual(s.calls, ["undo", "redo", "undo"]);
});

test("an external unmute restores the opposite mute group in the same undo step", async t => {
  const s = await setup(t, channels => {
    channels.find(c => c.id === 2).muted = false;
    for (const c of channels) {
      if (c.mute_group === "A2") c.muted = true;
    }
  });
  s.channelEvent(2, "muted", true);
  await new Promise(resolve => setImmediate(resolve));
  s.muteEvents(false);
  const patch = active => s.patchChannels(c => {
    if (c.id === 2) c.muted = !active;
    if (c.mute_group === "A2") c.muted = active;
  });
  s.scriptHistory("undo", () => patch(true));
  s.scriptHistory("redo", () => patch(false));

  await s.history.undo();
  assert.deepEqual(s.mutes(), [false, true, true]);
  await s.history.redo();
  assert.deepEqual(s.mutes(), [true, false, false]);
  assert.deepEqual(s.calls, ["undo", "redo"]);
});

const linkedTracks = [0, 1];

function nativeGainLink(channels, graph) {
  for (const c of channels) {
    if (linkedTracks.includes(c.id)) c.mute_group = "A2";
    else c.mute_group = null;
  }
  graph.link_groups = { A2: { mute: true, gain: true, fx: false } };
}

test("first drag of either native A2 fader accepts channel-order echoes and round-trips", async t => {
  for (const target of linkedTracks) {
    const s = await setup(t, nativeGainLink);
    assert.deepEqual(s.history.getStatus(), emptyHistory);
    const gains = () => linkedTracks.map(id => s.channel(id).gainDb);
    const initial = gains();
    s.bridge.channel.setGain = async (id, value) => {
      assert.equal(id, target);
      for (const member of linkedTracks) s.gainEvent(member, value);
    };
    const restore = values => s.patchChannels(c => {
      if (linkedTracks.includes(c.id)) c.gainDb = c.gain_db = values[c.id];
    });
    s.scriptHistory("undo", () => restore(initial));
    s.scriptHistory("redo", () => restore([-8, -8]));
    const gesture = s.history.beginGesture();
    gesture.write(edit => edit.operation({
      id: "mixer", kind: "channel.gain", channel: s.channel(target).id, value: -8,
    }));
    await gesture.finish();
    assert.deepEqual(gains(), [-8, -8]);
    await s.history.undo();
    assert.deepEqual(gains(), initial);
    await s.history.redo();
    assert.deepEqual(gains(), [-8, -8]);
    assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });
  }
});

test("split native A2 gain notifications replay as one external edit", async t => {
  const s = await setup(t, nativeGainLink);
  for (const id of linkedTracks) s.gainEvent(id, -8);
  const restore = value => s.patchChannels(c => {
    if (linkedTracks.includes(c.id)) c.gainDb = c.gain_db = value;
  });
  s.scriptHistory("undo", () => restore(0));
  s.scriptHistory("redo", () => restore(-8));
  await s.history.undo();
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canRedo: true });
  await s.history.redo();
  assert.deepEqual(linkedTracks.map(id => s.channel(id).gainDb), [-8, -8]);
});

test("an A2 mute link with gain linking off cannot explain a peer fader write", async t => {
  const s = await setup(t, (channels, graph) => {
    nativeGainLink(channels, graph);
    graph.link_groups.A2.gain = false;
  });
  s.bridge.channel.setGain = async (id, value) => {
    s.gainEvent(1, value);
    s.gainEvent(id, value);
  };
  await assert.rejects(s.editGain(-8), /History state was not confirmed/);
  assert.deepEqual(s.history.getStatus(), suspendedHistory);
});

function linkTracks(channels) {
  for (const c of channels) {
    if (linkedTracks.includes(c.id)) c.link_group = "link-test";
  }
}

const linkedControls = [
  {
    name: "fader",
    kind: "channel.gain",
    field: "gainDb",
    graphField: "gain_db",
    setter: "setGain",
    values: [-9, -6],
  },
  {
    name: "FX bypass",
    kind: "channel.fxBypass",
    field: "fxBypass",
    graphField: "fx_bypass",
    setter: "setFxBypass",
    values: [true, true],
  },
];

function scriptLinkedControl(s, control) {
  const { kind, field, graphField, setter, values } = control;
  const read = () => linkedTracks.map(id => s.channel(id)[field]);
  const before = read();
  const notify = id => s.channelEvent(id, field, values[id], graphField);
  const restore = state => s.patchChannels(c => {
    if (!linkedTracks.includes(c.id)) return;
    c[field] = c[graphField] = state[c.id];
  });
  s.scriptHistory("undo", () => restore(before));
  s.scriptHistory("redo", () => restore(values));
  return {
    before,
    read,
    notify,
    write: (editLayout = () => {}) => s.history.runEdit(async edit => {
      await edit.operation({
        id: "mixer", kind, channel: s.channel(0).id, value: values[0],
      });
      editLayout(edit);
    }),
    onWrite(work) {
      s.bridge.channel[setter] = async (id, value) => {
        assert.deepEqual([id, value], [0, values[0]]);
        s.calls.push(setter);
        work();
      };
    },
  };
}

for (const control of linkedControls) {
  for (const timing of ["before the target update", "during native group close"]) {
    test(`skin-owned linked ${control.name} replays when the peer reports ${timing}`, async t => {
      const s = await setup(t, linkTracks);
      const linked = scriptLinkedControl(s, control);
      linked.onWrite(() => {
        if (timing === "before the target update") linked.notify(1);
        linked.notify(0);
      });
      if (timing === "during native group close") {
        s.scriptHistory("endEdit", () => linked.notify(1));
      }

      await linked.write();
      assert.deepEqual(linked.read(), control.values);
      await s.history.undo();
      assert.deepEqual(linked.read(), linked.before);
      assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canRedo: true });
      await s.history.redo();
      assert.deepEqual(linked.read(), control.values);
      assert.deepEqual(s.calls, ["beginEdit", control.setter, "endEdit", "undo", "redo"]);
    });
  }

  test(`a late linked ${control.name} notification replays with its owned edit`, async t => {
    const s = await setup(t, linkTracks);
    const linked = scriptLinkedControl(s, control);
    linked.onWrite(() => linked.notify(0));
    const openingSlots = [...s.slots()];

    await linked.write(s.addGap);
    assert.deepEqual(linked.read(), [control.values[0], linked.before[1]]);
    // The native edit already includes the peer, but its bridge update arrives
    // after the owned group closed. Undo returns both channels in one patch.
    linked.notify(1);
    assert.deepEqual(linked.read(), control.values);

    await s.history.undo();
    assert.deepEqual(linked.read(), linked.before);
    assert.deepEqual(s.slots(), openingSlots);
    assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canRedo: true });
    await s.history.redo();
    assert.deepEqual(linked.read(), control.values);
    assert.deepEqual(s.slots(), [null, ...openingSlots]);
    assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });
    assert.deepEqual(s.calls, ["beginEdit", control.setter, "endEdit", "undo", "redo"]);
  });
}

test("a linked native mismatch cannot merge across two owned fader edits", async t => {
  const s = await setup(t, linkTracks);
  await s.editGain(-9);
  await s.history.runEdit(edit => edit.operation({
    id: "mixer", kind: "channel.gain", channel: s.channel(1).id, value: -6,
  }));
  s.scriptHistory("undo", () => s.patchChannels(c => {
    if (linkedTracks.includes(c.id)) c.gainDb = c.gain_db = 0;
  }));

  await assert.rejects(s.history.undo(), /History state was not confirmed/);
  assert.deepEqual(s.history.getStatus(), suspendedHistory);
  assert.deepEqual(s.calls, [
    "beginEdit", "gain 0 -9", "endEdit",
    "beginEdit", "gain 1 -6", "endEdit",
    "undo",
  ]);
});

test("two linked fader writes in one gesture undo and redo together", async t => {
  const s = await setup(t, channels => {
    linkTracks(channels);
    channels.find(c => c.id === 1).gainDb = -3;
  });
  const gains = () => linkedTracks.map(id => s.channel(id).gainDb);
  let publishFirst;
  const firstWrite = new Promise(resolve => { publishFirst = resolve; });
  s.bridge.channel.setGain = async (id, value) => {
    assert.equal(id, 0);
    s.calls.push(`gain ${value}`);
    s.gainEvent(1, value - 3);
    s.gainEvent(0, value);
    if (value === -6) publishFirst();
  };
  const publishGains = values => s.patchChannels(c => {
    if (linkedTracks.includes(c.id)) c.gainDb = c.gain_db = values[c.id];
  });
  s.scriptHistory("undo", () => {
    publishGains([-6, -9]);
    publishGains([0, -3]);
  });
  s.scriptHistory("redo", () => {
    publishGains([-6, -9]);
    publishGains([-9, -12]);
  });

  const gesture = s.history.beginGesture();
  const running = gesture.write(edit => s.gain(edit, -6), "gain");
  await Promise.race([firstWrite, running]);
  gesture.write(edit => s.gain(edit, -9), "gain");
  await gesture.finish();
  assert.deepEqual(gains(), [-9, -12]);
  await s.history.undo();
  assert.deepEqual(gains(), [0, -3]);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canRedo: true });
  await s.history.redo();
  assert.deepEqual(gains(), [-9, -12]);
  assert.deepEqual(s.calls, ["beginEdit", "gain -6", "gain -9", "endEdit", "undo", "redo"]);
});

function publishSolo(s, changes) {
  s.publish({
    type: "channel_batch",
    changes: changes.map(([id, solo]) => ({ id, fields: { solo } })),
  });
}

for (const [name, initialPeerSolo, peerSoloOnWrite, replay] of [
  ["restores both tracks when both started off", false, value => value, []],
  ["preserves a peer that was already soloed", true, value => value, ["solo 1 true"]],
  ["restores a peer cleared by an exclusive solo", true, () => false, ["solo 1 true"]],
]) {
  test(`linked solo ${name}`, async t => {
    const s = await setup(t, channels => {
      linkTracks(channels);
      channels.find(c => c.id === 0).solo = false;
      channels.find(c => c.id === 1).solo = initialPeerSolo;
    });
    const solo = () => linkedTracks.map(id => s.channel(id).solo);
    s.bridge.channel.setSolo = async (id, value) => {
      s.calls.push(`solo ${id} ${value}`);
      if (id === 1) publishSolo(s, [[1, value]]);
      else publishSolo(s, [[0, value], [1, peerSoloOnWrite(value)]]);
    };

    assert.deepEqual(solo(), [false, initialPeerSolo]);
    await s.history.runEdit(edit => edit.operation({
      id: "mixer", kind: "channel.solo", channel: s.channel(0).id, value: true,
    }));
    assert.deepEqual(solo(), [true, peerSoloOnWrite(true)]);
    await s.history.undo();
    assert.deepEqual(solo(), [false, initialPeerSolo]);
    assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canRedo: true });
    await s.history.redo();
    assert.deepEqual(solo(), [true, peerSoloOnWrite(true)]);
    assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });
    assert.deepEqual(s.calls, ["solo 0 true", "solo 0 false", ...replay, "solo 0 true"]);
  });
}

test("Undo suspends history when a lockstep solo setter cannot restore unequal values", async t => {
  const s = await setup(t, channels => {
    linkTracks(channels);
    channels.find(c => c.id === 1).solo = true;
  });
  s.bridge.channel.setSolo = async (id, value) => {
    s.calls.push(`solo ${id} ${value}`);
    publishSolo(s, linkedTracks.map(track => [track, value]));
  };
  await s.history.runEdit(edit => edit.operation({
    id: "mixer", kind: "channel.solo", channel: s.channel(0).id, value: true,
  }));

  await assert.rejects(s.history.undo(), /Solo state was not restored/);
  assert.deepEqual(s.calls, ["solo 0 true", "solo 0 false", "solo 1 true"]);
  assert.deepEqual(s.history.getStatus(), suspendedHistory);
});

test("solo Undo and Redo preserve an independent peer change made after the edit", async t => {
  const s = await setup(t, channels => {
    linkTracks(channels);
    channels.find(c => c.id === 1).solo = true;
  });
  const solo = () => linkedTracks.map(id => s.channel(id).solo);
  s.bridge.channel.setSolo = async (id, value) => {
    s.calls.push(`solo ${id} ${value}`);
    if (id === 0) publishSolo(s, [[0, value], [1, value]]);
    else publishSolo(s, [[1, value]]);
  };
  await s.history.runEdit(edit => edit.operation({
    id: "mixer", kind: "channel.solo", channel: s.channel(0).id, value: true,
  }));
  assert.deepEqual(solo(), [true, true]);
  publishSolo(s, [[1, false]]);

  await s.history.undo();
  assert.deepEqual(solo(), [false, false]);
  await s.history.redo();
  assert.deepEqual(solo(), [true, false]);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });
  assert.deepEqual(s.calls, ["solo 0 true", "solo 0 false", "solo 0 true", "solo 1 false"]);
});

test("external multi-channel solo updates leave a linked fader edit undoable", async t => {
  const s = await setup(t, linkTracks);
  const linked = scriptLinkedControl(s, linkedControls[0]);
  linked.notify(0);
  linked.notify(1);
  publishSolo(s, [[0, true], [1, false]]);
  publishSolo(s, [[0, false], [1, true]]);

  await s.history.undo();
  assert.deepEqual(linked.read(), linked.before);
  assert.deepEqual(linkedTracks.map(id => s.channel(id).solo), [false, true]);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canRedo: true });
  await s.history.redo();
  assert.deepEqual(linked.read(), [-9, -6]);
  assert.deepEqual(linkedTracks.map(id => s.channel(id).solo), [false, true]);
  assert.deepEqual(s.calls, ["undo", "redo"]);
});

for (const [field, graphField, values] of [
  ["gainDb", "gain_db", [-9, -6]],
  ["phase", "phase", [180, 180]],
  ["fxBypass", "fx_bypass", [true, true]],
]) {
  test(`a native Undo can confirm one ${field} edit across linked channels`, async t => {
    const s = await setup(t, linkTracks);
    const original = [0, 1].map(id => s.channel(id)[field]);
    s.channelEvent(0, field, values[0], graphField);
    s.channelEvent(1, field, values[1], graphField);
    const replay = next => s.patchChannels(c => {
      if (c.id > 1) return;
      c[field] = next[c.id];
      c[graphField] = next[c.id];
    });
    s.scriptHistory("undo", () => replay(original));
    s.scriptHistory("redo", () => replay(values));

    await s.history.undo();
    assert.deepEqual([0, 1].map(id => s.channel(id)[field]), original);
    assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canRedo: true });
    await s.history.redo();
    assert.deepEqual([0, 1].map(id => s.channel(id)[field]), values);
    assert.deepEqual(s.calls, ["undo", "redo"]);
  });
}

test("separate fader edits on linked tracks still require separate native undos", async t => {
  const s = await setup(t, linkTracks);
  s.gainEvent(0, -9);
  s.gainEvent(1, -6);
  const gains = () => [s.channel(0).gainDb, s.channel(1).gainDb];

  s.scriptHistory("undo", () => s.gainEvent(1, 0));
  await s.history.undo();
  assert.deepEqual(gains(), [-9, 0]);
  assert.equal(s.history.getStatus().canUndo, true);
  s.scriptHistory("undo", () => s.gainEvent(0, 0));
  await s.history.undo();
  assert.deepEqual(gains(), [0, 0]);
  assert.deepEqual(s.calls, ["undo", "undo"]);
});

test("a native channel batch can confirm Undo of linked edits published in separate updates", async t => {
  const s = await setup(t, channels => {
    for (const c of channels) {
      if (c.id < 3) c.link_group = "link-test";
    }
  });
  const batch = (ids, value) => s.publish({
    type: "channel_batch",
    changes: ids.map(id => ({ id, fields: { gainDb: value } })),
  });
  s.gainEvent(0, -6);
  batch([1, 2], -6);
  s.scriptHistory("undo", () => batch([0, 1, 2], 0));
  s.scriptHistory("redo", () => {
    s.gainEvent(0, -6);
    batch([1, 2], -6);
  });

  const gains = () => [0, 1, 2].map(id => s.channel(id).gainDb);
  await s.history.undo();
  assert.deepEqual(gains(), [0, 0, 0]);
  await s.history.redo();
  assert.deepEqual(gains(), [-6, -6, -6]);
  assert.deepEqual(s.calls, ["undo", "redo"]);
});

test("a linked native replay cannot swallow two successive changes to the same track", async t => {
  const s = await setup(t, linkTracks);
  s.gainEvent(0, -9);
  s.gainEvent(0, -12);
  s.gainEvent(1, -6);
  s.scriptHistory("undo", () => s.patchChannels(c => {
    if (c.id <= 1) c.gainDb = c.gain_db = 0;
  }));

  await assert.rejects(s.history.undo(), /History state was not confirmed/);
  assert.deepEqual(s.history.getStatus(), suspendedHistory);
  assert.deepEqual(s.calls, ["undo"]);
});

for (const [boundary, configure] of [
  ["unlinked channels", undefined],
  ["a mixer layout edit", linkTracks],
]) {
  test(`an unexpected native Undo cannot consolidate across ${boundary}`, async t => {
    const s = await setup(t, configure);
    const originalSlots = [...s.slots()];
    s.gainEvent(0, -9);
    if (configure) await s.history.runEdit(s.addGap);
    s.gainEvent(1, -6);
    s.scriptHistory("undo", () => s.patchChannels(c => {
      if (c.id <= 1) c.gainDb = c.gain_db = 0;
    }));

    await assert.rejects(s.history.undo(), /History state was not confirmed/);
    assert.deepEqual(s.slots(), configure ? [null, ...originalSlots] : originalSlots);
    assert.deepEqual(s.history.getStatus(), suspendedHistory);
    assert.deepEqual(s.calls, ["undo"]);
  });
}

test("one external fader move can replay a single native step in each direction", async t => {
  const s = await setup(t);
  s.gainEvent(0, -6);
  s.scriptHistory("undo", () => s.gainEvent(0, 0));
  s.scriptHistory("redo", () => s.gainEvent(0, -6));

  await s.history.undo();
  assert.equal(s.channel(0).gainDb, 0);
  await s.history.redo();
  assert.equal(s.channel(0).gainDb, -6);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });
  assert.deepEqual(s.calls, ["undo", "redo"]);
});

test("a skin-owned linked mute waits for both native notifications and uses one undo step", async t => {
  const s = await setup(t);
  s.bridge.channel.setMute = async (id, value) => {
    assert.equal(id, 3);
    s.calls.push(`mute ${id} ${value}`);
    setImmediate(() => s.muteEvents(value));
    return null;
  };
  s.scriptHistory("undo", () => s.mutePatch(false));
  s.scriptHistory("redo", () => s.mutePatch(true));

  await s.history.runEdit(edit => edit.operation({
    id: "mute-a2", kind: "channel.mute", channel: s.channel(3).id, value: true,
  }));
  assert.deepEqual(s.mutes(), [true, true, true]);
  await s.history.undo();
  assert.deepEqual(s.mutes(), [true, false, false]);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canRedo: true });
  await s.history.redo();
  assert.deepEqual(s.mutes(), [true, true, true]);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });
  assert.deepEqual(s.calls, ["beginEdit", "mute 3 true", "endEdit", "undo", "redo"]);
});

test("a fader gesture queues its final write before Undo and replays as one edit", async t => {
  const s = await setup(t);
  s.scriptHistory("undo", () => s.gainEvent(0, 0));
  s.scriptHistory("redo", () => s.gainEvent(0, -9));
  const gesture = s.history.beginGesture();
  gesture.write(edit => s.gain(edit, -3), "gain");
  gesture.write(edit => s.gain(edit, -9), "gain");

  await s.history.undo();
  assert.equal(s.channel(0).gainDb, 0);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canRedo: true });
  await s.history.redo();
  assert.equal(s.channel(0).gainDb, -9);
  assert.deepEqual(s.calls, ["beginEdit", "gain 0 -9", "endEdit", "undo", "redo"]);
});

test("a mixer-only edit replaces a native redo branch without a bridge history call", async t => {
  const s = await setup(t);
  const originalSlots = [...s.slots()];
  s.scriptHistory("undo", () => s.gainEvent(0, 0));
  await s.editGain(-6);
  await s.history.undo();
  assert.equal(s.history.getStatus().canRedo, true);

  await s.history.runEdit(s.addGap);
  await s.history.redo();
  assert.equal(s.channel(0).gainDb, 0);
  assert.deepEqual(s.slots(), [null, ...originalSlots]);
  await s.history.undo();
  assert.deepEqual(s.slots(), originalSlots);
  await s.history.redo();
  assert.deepEqual(s.slots(), [null, ...originalSlots]);
  assert.deepEqual(s.calls, ["beginEdit", "gain 0 -6", "endEdit", "undo"]);
});

test("a no-op edit leaves the previous fader move available to redo", async t => {
  const s = await setup(t);
  s.scriptHistory("undo", () => s.gainEvent(0, 0));
  s.scriptHistory("redo", () => s.gainEvent(0, -6));
  await s.editGain(-6);
  await s.history.undo();

  await s.editGain(0);
  await s.history.redo();
  assert.equal(s.channel(0).gainDb, -6);
  assert.deepEqual(s.calls, ["beginEdit", "gain 0 -6", "endEdit", "undo", "redo"]);
});

for (const [failure, publishedGain, replyRejected, status] of [
  ["rejected before mutation", undefined, true, { ...emptyHistory, canUndo: true }],
  ["rejected after mutation", -6, true, suspendedHistory],
  ["reported with the wrong gain", -9, false, suspendedHistory],
]) {
  test(`mixer history handles a write ${failure}`, async t => {
    const s = await setup(t);
    s.bridge.channel.setGain = async (id, value) => {
      s.calls.push(`gain ${id} ${value}`);
      if (publishedGain !== undefined) s.gainEvent(id, publishedGain);
      if (replyRejected) throw Error("Native write rejected");
    };
    await s.history.runEdit(s.addGap);

    await assert.rejects(s.editGain(-6),
      replyRejected ? /Native write rejected/ : /History state was not confirmed/);
    assert.equal(s.channel(0).gainDb, publishedGain ?? 0);
    assert.deepEqual(s.calls, ["beginEdit", "gain 0 -6", "endEdit"]);
    assert.deepEqual(s.history.getStatus(), status);
  });
}

test("a failed second write preserves the confirmed gesture prefix for Undo", async t => {
  const s = await setup(t);
  s.bridge.channel.setGain = async (id, value) => {
    s.calls.push(`gain ${id} ${value}`);
    if (value === -12) throw Error("Native write rejected");
    s.gainEvent(id, value);
  };
  s.scriptHistory("undo", () => s.gainEvent(0, 0));
  s.scriptHistory("redo", () => s.gainEvent(0, -6));

  await assert.rejects(s.history.runEdit(async edit => {
    await s.gain(edit, -6);
    await s.gain(edit, -12);
  }), /Native write rejected/);
  assert.equal(s.channel(0).gainDb, -6);
  await s.history.undo();
  assert.equal(s.channel(0).gainDb, 0);
  await s.history.redo();
  assert.equal(s.channel(0).gainDb, -6);
  assert.deepEqual(s.calls, ["beginEdit", "gain 0 -6", "gain 0 -12", "endEdit", "undo", "redo"]);
});

test("an unrelated graph edit during a fader write suspends history and closes the group", async t => {
  const s = await setup(t);
  s.bridge.channel.setGain = async (id, value) => {
    s.gainEvent(1, -9);
    s.gainEvent(id, value);
  };

  await assert.rejects(s.editGain(-6), /History state was not confirmed/);
  assert.equal(s.channel(0).gainDb, -6);
  assert.equal(s.channel(1).gainDb, -9);
  assert.deepEqual(s.history.getStatus(), suspendedHistory);
  assert.deepEqual(s.calls, ["beginEdit", "endEdit"]);
});

for (const method of ["beginEdit", "endEdit"]) {
  test(`native ${method} rejection suspends history without retrying the group`, async t => {
    const s = await setup(t);
    s.scriptHistory(method, () => { throw Error(`Failed to ${method}`); });

    await assert.rejects(s.editGain(-6), new RegExp(`Failed to ${method}`));
    assert.deepEqual(s.history.getStatus(), suspendedHistory);
    assert.deepEqual(s.calls,
      method === "beginEdit" ? ["beginEdit"] : ["beginEdit", "gain 0 -6", "endEdit"]);
    assert.equal(s.channel(0).gainDb, method === "beginEdit" ? 0 : -6);
  });
}

for (const direction of ["undo", "redo"]) {
  test(`a failed native ${direction} leaves the mixer layout on its current side`, async t => {
    const s = await setup(t);
    const originalSlots = [...s.slots()];
    await s.history.runEdit(async edit => {
      await s.gain(edit, -6);
      s.addGap(edit);
    });
    const gappedSlots = [null, ...originalSlots];
    if (direction === "redo") {
      s.scriptHistory("undo", () => s.gainEvent(0, 0));
      await s.history.undo();
    }
    const before = [...s.calls];
    s.scriptHistory(direction, () => { throw Error("Native replay rejected"); });

    await assert.rejects(s.history[direction](), /Native replay rejected/);
    assert.deepEqual(s.slots(), direction === "undo" ? gappedSlots : originalSlots);
    assert.equal(s.channel(0).gainDb, direction === "undo" ? -6 : 0);
    assert.deepEqual(s.history.getStatus(), suspendedHistory);
    assert.deepEqual(s.calls, [...before, direction]);
  });
}

test("an unexpected first Undo in a compound edit skips the second step and layout restore", async t => {
  const s = await setup(t);
  const originalSlots = [...s.slots()];
  await s.history.runEdit(async edit => {
    await s.gain(edit, -6);
    await edit.closeNativeGroup();
    await s.gain(edit, -12);
    s.addGap(edit);
  });
  s.scriptHistory("undo", () => s.gainEvent(0, -2));

  await assert.rejects(s.history.undo(), /History state was not confirmed/);
  assert.equal(s.channel(0).gainDb, -2);
  assert.deepEqual(s.slots(), [null, ...originalSlots]);
  assert.deepEqual(s.calls.filter(call => call === "undo"), ["undo"]);
  assert.deepEqual(s.history.getStatus(), suspendedHistory);
});

test("queued history requests stop after the first unconfirmed replay", async t => {
  const s = await setup(t);
  await s.editGain(-6);
  await s.editGain(-12);
  s.scriptHistory("undo", () => s.gainEvent(0, -2));

  const first = s.history.undo();
  const second = s.history.undo();
  const redo = s.history.redo();
  await assert.rejects(first, /History state was not confirmed/);
  await Promise.all([second, redo]);
  assert.deepEqual(s.history.getStatus(), suspendedHistory);
  assert.equal(s.channel(0).gainDb, -2);
  assert.deepEqual(s.calls.slice(6), ["undo"]);
});

test("an acknowledged Undo without a state notification suspends history", async t => {
  const s = await setup(t);
  s.scriptHistory("undo", () => null);
  await s.editGain(-6);

  await assert.rejects(s.history.undo(), /History state was not confirmed/);
  assert.equal(s.channel(0).gainDb, -6);
  assert.deepEqual(s.history.getStatus(), suspendedHistory);
  assert.deepEqual(s.calls, ["beginEdit", "gain 0 -6", "endEdit", "undo"]);
});

test("suspension survives a same-document resync and resets on a new binding", async t => {
  const s = await setup(t);
  await s.editGain(-6);
  s.scriptHistory("undo", () => s.gainEvent(0, -2));
  await assert.rejects(s.history.undo(), /History state was not confirmed/);

  await s.adapter.resync();
  s.history.bindDocument(s.binding);
  const originalSlots = [...s.slots()];
  await s.history.runEdit(s.addGap);
  await s.editGain(-9);
  await s.history.undo();
  await s.history.redo();
  assert.deepEqual(s.slots(), [null, ...originalSlots]);
  assert.equal(s.channel(0).gainDb, -9);
  assert.deepEqual(s.history.getStatus(), suspendedHistory);
  assert.deepEqual(s.statuses.filter(status => status.disabled), [suspendedHistory]);
  assert.deepEqual(s.calls, [
    "beginEdit", "gain 0 -6", "endEdit", "undo", "resync", "beginEdit", "gain 0 -9", "endEdit",
  ]);

  s.history.bindDocument({});
  assert.deepEqual(s.history.getStatus(), emptyHistory);
  s.scriptHistory("undo", () => s.gainEvent(0, -9));
  await s.editGain(-12);
  await s.history.undo();
  assert.equal(s.channel(0).gainDb, -9);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canRedo: true });
});

test("a link group with mute disabled only mutates the target channel without suspending history", async t => {
  const s = await setup(t, (channels, graph) => {
    graph.link_groups = {
      A2: { mute: false, gain: true, fx: false, slots: false, solo: false },
    };
  });
  s.bridge.channel.setMute = async (id, value) => {
    s.calls.push(`mute ${id} ${value}`);
    s.channelEvent(id, "muted", value);
  };
  s.scriptHistory("undo", () => s.channelEvent(3, "muted", false));
  s.scriptHistory("redo", () => s.channelEvent(3, "muted", true));

  await s.history.runEdit(edit => edit.operation({
    id: "mute-only-self", kind: "channel.mute", channel: s.channel(3).id, value: true,
  }));
  assert.deepEqual(s.mutes(), [true, true, false]);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });
  await s.history.undo();
  assert.deepEqual(s.mutes(), [true, false, false]);
  await s.history.redo();
  assert.deepEqual(s.mutes(), [true, true, false]);
  assert.deepEqual(s.calls, ["beginEdit", "mute 3 true", "endEdit", "undo", "redo"]);
});

test("unmuting a third numbered mute subgroup A3 mutes both A1 and A2 and round-trips", async t => {
  const s = await setup(t, channels => {
    channels.find(c => c.id === 5).mute_group = "A3";
    channels.find(c => c.id === 5).muted = true;
    channels.find(c => c.id === 2).muted = false;
    channels.find(c => c.id === 3).muted = false;
    channels.find(c => c.id === 4).muted = false;
  });
  const mutes4 = () => [2, 3, 4, 5].map(id => s.channel(id).muted);
  s.bridge.channel.setMute = async (id, value) => {
    assert.equal(id, 5);
    assert.equal(value, false);
    s.calls.push(`mute ${id} ${value}`);
    for (const peer of [2, 3, 4]) s.channelEvent(peer, "muted", true);
    s.channelEvent(5, "muted", false);
  };
  const restore = values => s.patchChannels(c => {
    const idx = [2, 3, 4, 5].indexOf(c.id);
    if (idx >= 0) c.muted = values[idx];
  });
  s.scriptHistory("undo", () => restore([false, false, false, true]));
  s.scriptHistory("redo", () => restore([true, true, true, false]));

  await s.history.runEdit(edit => edit.operation({
    id: "mute-a3", kind: "channel.mute", channel: s.channel(5).id, value: false,
  }));
  assert.deepEqual(mutes4(), [true, true, true, false]);
  await s.history.undo();
  assert.deepEqual(mutes4(), [false, false, false, true]);
  await s.history.redo();
  assert.deepEqual(mutes4(), [true, true, true, false]);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });
});

test("native link_groups fx flag replays skin-owned and external linked FX bypass", async t => {
  const s = await setup(t, (channels, graph) => {
    graph.link_groups = {
      A2: { mute: true, gain: false, fx: true, slots: false, solo: false },
    };
  });
  const read = () => [3, 4].map(id => s.channel(id).fxBypass);
  s.bridge.channel.setFxBypass = async (id, value) => {
    s.calls.push(`fxBypass ${id} ${value}`);
    s.channelEvent(3, "fxBypass", value, "fx_bypass");
    s.channelEvent(4, "fxBypass", value, "fx_bypass");
  };
  const restore = value => s.patchChannels(c => {
    if (c.mute_group === "A2") c.fxBypass = c.fx_bypass = value;
  });
  s.scriptHistory("undo", () => restore(false));
  s.scriptHistory("redo", () => restore(true));

  await s.history.runEdit(edit => edit.operation({
    id: "fx-bypass", kind: "channel.fxBypass", channel: s.channel(3).id, value: true,
  }));
  assert.deepEqual(read(), [true, true]);
  await s.history.undo();
  assert.deepEqual(read(), [false, false]);
  await s.history.redo();
  assert.deepEqual(read(), [true, true]);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });

  // External split fxBypass notifications also consolidate on Undo.
  s.channelEvent(3, "fxBypass", false, "fx_bypass");
  s.channelEvent(4, "fxBypass", false, "fx_bypass");
  s.scriptHistory("undo", () => restore(true));
  s.scriptHistory("redo", () => restore(false));
  await s.history.undo();
  assert.deepEqual(read(), [true, true]);
  await s.history.redo();
  assert.deepEqual(read(), [false, false]);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });
});

test("native link_groups slots flag accepts linked effect bypass at the same slot and round-trips", async t => {
  const s = await setup(t, (channels, graph) => {
    graph.link_groups = {
      A2: { mute: true, gain: false, fx: false, slots: true, solo: false },
    };
    const e3 = channels.find(c => c.id === 3).rack[0];
    const e4 = channels.find(c => c.id === 4).rack[0];
    graph.link_slots = { [e3.instance]: 1, [e4.instance]: 1 };
  });
  const e3 = s.channel(3).effects[0];
  const read = () => [3, 4].map(id => s.channel(id).effects[0].bypass);
  const patchBypass = value => s.patchChannels(c => {
    if (c.mute_group === "A2" && c.rack[0]) c.rack[0].bypass = value;
  });
  s.bridge.effect = {
    setBypass: async (id, instance, value) => {
      assert.equal(id, 3);
      assert.equal(instance, e3.identity.instance);
      s.calls.push(`effect.bypass ${value}`);
      patchBypass(value);
    },
  };
  const initial = read();
  const next = !initial[0];
  s.scriptHistory("undo", () => s.patchChannels(c => {
    if (c.id === 3) c.rack[0].bypass = initial[0];
    if (c.id === 4) c.rack[0].bypass = initial[1];
  }));
  s.scriptHistory("redo", () => patchBypass(next));

  await s.history.runEdit(edit => edit.operation({
    id: "slot-bypass",
    kind: "effect.bypass",
    channel: s.channel(3).id,
    instance: e3.instance,
    value: next,
  }));
  assert.deepEqual(read(), [next, next]);
  await s.history.undo();
  assert.deepEqual(read(), initial);
  await s.history.redo();
  assert.deepEqual(read(), [next, next]);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });
});

test("a multi-write linked fader gesture with a late final peer echo still replays as one Undo", async t => {
  const s = await setup(t, nativeGainLink);
  const gains = () => linkedTracks.map(id => s.channel(id).gainDb);
  let writeCount = 0;
  s.bridge.channel.setGain = async (id, value) => {
    writeCount++;
    s.calls.push(`gain ${id} ${value}`);
    if (writeCount === 1) {
      // Write 1 updates both channels before endEdit().
      s.gainEvent(0, value);
      s.gainEvent(1, value);
    } else {
      // Write 2 reports only the target before endEdit(); peer echo arrives afterward.
      s.gainEvent(0, value);
    }
  };
  const restore = values => s.patchChannels(c => {
    if (linkedTracks.includes(c.id)) c.gainDb = c.gain_db = values[c.id];
  });
  s.scriptHistory("undo", () => restore([0, 0]));
  s.scriptHistory("redo", () => restore([-10, -10]));

  await s.history.runEdit(async edit => {
    await s.gain(edit, -6);
    await s.gain(edit, -10);
  });
  // Late peer echo for the final write arrives after the owned group closed.
  s.gainEvent(1, -10);
  assert.deepEqual(gains(), [-10, -10]);

  await s.history.undo();
  assert.deepEqual(gains(), [0, 0]);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canRedo: true });
  await s.history.redo();
  assert.deepEqual(gains(), [-10, -10]);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });
});

test("setting and clearing a channel mute_shortcut undo and redo cleanly", async t => {
  const s = await setup(t);
  await s.editGain(-6);
  // Set channel 0 shortcut via native popup (emits channel event).
  s.channelEvent(0, "mute_shortcut", "F5");
  assert.equal(s.channel(0).identity.mute_shortcut, "F5");
  // Clear channel 0 shortcut via native popup.
  s.channelEvent(0, "mute_shortcut", null);
  assert.equal(s.channel(0).identity.mute_shortcut, null);

  const undoSteps = [
    () => s.channelEvent(0, "mute_shortcut", "F5"),
    () => s.channelEvent(0, "mute_shortcut", null),
    () => s.gainEvent(0, 0),
  ];
  const redoSteps = [
    () => s.gainEvent(0, -6),
    () => s.channelEvent(0, "mute_shortcut", "F5"),
    () => s.channelEvent(0, "mute_shortcut", null),
  ];
  let undoIndex = 0, redoIndex = 0;
  s.scriptHistory("undo", () => undoSteps[undoIndex++]());
  s.scriptHistory("redo", () => redoSteps[redoIndex++]());

  await s.history.undo();
  assert.equal(s.channel(0).identity.mute_shortcut, "F5");
  await s.history.undo();
  assert.equal(s.channel(0).identity.mute_shortcut, null);
  await s.history.undo();
  assert.equal(s.channel(0).gainDb, 0);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canRedo: true });

  await s.history.redo();
  assert.equal(s.channel(0).gainDb, -6);
  await s.history.redo();
  assert.equal(s.channel(0).identity.mute_shortcut, "F5");
  await s.history.redo();
  assert.equal(s.channel(0).identity.mute_shortcut, null);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });
});

test("setting and clearing an effect bypass_shortcut and recording_tap undo and redo cleanly", async t => {
  const s = await setup(t);
  const setFxShortcut = value => s.patchChannels(c => {
    if (c.id === 0 && c.rack[0]) c.rack[0].bypass_shortcut = value;
  });

  setFxShortcut("Ctrl+1");
  assert.equal(s.channel(0).effects[0].identity.bypass_shortcut, "Ctrl+1");
  setFxShortcut(null);
  assert.equal(s.channel(0).effects[0].identity.bypass_shortcut, null);
  s.channelEvent(0, "recording_tap", 1);
  assert.equal(s.channel(0).identity.recording_tap, 1);

  const undoSteps = [
    () => s.channelEvent(0, "recording_tap", null),
    () => setFxShortcut("Ctrl+1"),
    () => setFxShortcut(undefined),
  ];
  const redoSteps = [
    () => setFxShortcut("Ctrl+1"),
    () => setFxShortcut(null),
    () => s.channelEvent(0, "recording_tap", 1),
  ];
  let undoIndex = 0, redoIndex = 0;
  s.scriptHistory("undo", () => undoSteps[undoIndex++]());
  s.scriptHistory("redo", () => redoSteps[redoIndex++]());

  await s.history.undo();
  assert.equal(s.channel(0).identity.recording_tap, null);
  await s.history.undo();
  assert.equal(s.channel(0).effects[0].identity.bypass_shortcut, "Ctrl+1");
  await s.history.undo();
  assert.equal(s.channel(0).effects[0].identity.bypass_shortcut, undefined);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canRedo: true });

  await s.history.redo();
  assert.equal(s.channel(0).effects[0].identity.bypass_shortcut, "Ctrl+1");
  await s.history.redo();
  assert.equal(s.channel(0).effects[0].identity.bypass_shortcut, null);
  await s.history.redo();
  assert.equal(s.channel(0).identity.recording_tap, 1);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });
});

test("changing graph.link_groups settings with no assigned channels undoes and redoes cleanly", async t => {
  const s = await setup(t);
  const patchLinkGroups = nextGroups => {
    const raw = structuredClone(s.adapter.currentState().raw);
    raw.graph.link_groups = nextGroups;
    s.publish({ type: "patch", changes: { graph: raw.graph } });
  };
  const updated = {
    B1: { mute: true, gain: true, fx: false, slots: false, solo: false },
  };
  patchLinkGroups(updated);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });

  s.scriptHistory("undo", () => patchLinkGroups({}));
  s.scriptHistory("redo", () => patchLinkGroups(updated));

  await s.history.undo();
  assert.deepEqual(s.adapter.currentState().raw.graph.link_groups, {});
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canRedo: true });
  await s.history.redo();
  assert.deepEqual(s.adapter.currentState().raw.graph.link_groups, updated);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });
});

test("coalesced link-group assignment + peer mute sync splits cleanly on Undo and replays on Redo", async t => {
  const s = await setup(t, channels => {
    channels.find(c => c.id === 0).mute_group = null;
    channels.find(c => c.id === 0).muted = false;
    channels.find(c => c.id === 2).mute_group = "A1";
    channels.find(c => c.id === 2).muted = true;
  });

  // Audcore's Link menu executes ApplyGraphDiff (mute_group="A1") followed
  // immediately by SetMute(0, true). When coalesced into one bridge update,
  // Audcore still holds two separate undo snapshots on its stack.
  s.patchChannels(c => {
    if (c.id === 0) {
      c.mute_group = "A1";
      c.muted = true;
    }
  });
  assert.equal(s.channel(0).identity.mute_group, "A1");
  assert.equal(s.channel(0).muted, true);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });

  let undoCount = 0;
  s.scriptHistory("undo", () => {
    undoCount++;
    if (undoCount % 2 === 1) {
      // Native undo #1 pops SetMute: restores muted=false while mute_group is still "A1".
      s.channelEvent(0, "muted", false);
    } else {
      // Native undo #2 pops ApplyGraphDiff: restores mute_group=null.
      s.channelEvent(0, "mute_group", null);
    }
  });
  let redoCount = 0;
  s.scriptHistory("redo", () => {
    redoCount++;
    if (redoCount % 2 === 1) {
      // Native redo #1 reapplies ApplyGraphDiff: mute_group="A1".
      s.channelEvent(0, "mute_group", "A1");
    } else {
      // Native redo #2 reapplies SetMute: muted=true.
      s.channelEvent(0, "muted", true);
    }
  });

  await s.history.undo();
  assert.equal(s.channel(0).identity.mute_group, null);
  assert.equal(s.channel(0).muted, false);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canRedo: true });

  await s.history.redo();
  assert.equal(s.channel(0).identity.mute_group, "A1");
  assert.equal(s.channel(0).muted, true);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });

  await s.history.undo();
  assert.equal(s.channel(0).identity.mute_group, null);
  assert.equal(s.channel(0).muted, false);
  assert.deepEqual(s.calls, ["undo", "undo", "redo", "redo", "undo", "undo"]);
});

test("effect.offline operation toggles offline cleanly and round-trips through Undo and Redo", async t => {
  const s = await setup(t);
  const fx = s.channel(0).effects[0];
  const patchOffline = (offline, keepPrimary = !offline) => {
    const raw = structuredClone(s.adapter.currentState().raw);
    const e = raw.channels.find(c => c.id === 0).rack.find(r => r.instance === fx.identity.instance);
    e.offline = offline;
    if (keepPrimary) {
      raw.primary[fx.identity.instance] = {
        id: 1,
        label: "Mix",
        normalized: 0.75,
        default_normalized: 0.5,
      };
    } else {
      delete raw.primary[fx.identity.instance];
    }
    s.publish({ type: "patch", changes: { channels: raw.channels, primary: raw.primary } });
  };
  // Seed a non-default primary parameter on the online effect first.
  patchOffline(false, true);
  s.history.bindDocument({});

  s.bridge.effect = {
    setOffline: async (id, instance, offline) => {
      assert.equal(id, 0);
      assert.equal(instance, fx.identity.instance);
      s.calls.push(`effect.offline ${offline}`);
      patchOffline(offline);
    },
  };
  s.scriptHistory("undo", () => patchOffline(false, true));
  s.scriptHistory("redo", () => patchOffline(true, false));

  await s.history.runEdit(edit => edit.operation({
    id: "mixer",
    kind: "effect.offline",
    channel: s.channel(0).id,
    instance: fx.instance,
    value: true,
  }));
  assert.equal(s.channel(0).effects[0].offline, true);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });

  await s.history.undo();
  assert.equal(s.channel(0).effects[0].offline, false);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canRedo: true });

  await s.history.redo();
  assert.equal(s.channel(0).effects[0].offline, true);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });
});

test("slots-linked effect.offline mirrors peer slot offline without breaking undo or redo", async t => {
  const s = await setup(t, (channels, graph) => {
    graph.link_groups = {
      A2: { mute: true, gain: false, fx: false, slots: true, solo: false },
    };
    const e3 = channels.find(c => c.id === 3).rack[0];
    const e4 = channels.find(c => c.id === 4).rack[0];
    graph.link_slots = { [e3.instance]: 1, [e4.instance]: 1 };
  });
  const e3 = s.channel(3).effects[0];
  const read = () => [s.channel(3).effects[0].offline, s.channel(4).effects[0].offline];
  const patchOffline = value => s.patchChannels(c => {
    if (c.id === 3 || c.id === 4) c.rack[0].offline = value;
  });
  s.bridge.effect = {
    setOffline: async (id, instance, offline) => {
      assert.equal(id, 3);
      assert.equal(instance, e3.identity.instance);
      patchOffline(offline);
    },
  };
  s.scriptHistory("undo", () => patchOffline(false));
  s.scriptHistory("redo", () => patchOffline(true));

  await s.history.runEdit(edit => edit.operation({
    id: "slot-offline",
    kind: "effect.offline",
    channel: s.channel(3).id,
    instance: e3.instance,
    value: true,
  }));
  assert.deepEqual(read(), [true, true]);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });

  await s.history.undo();
  assert.deepEqual(read(), [false, false]);
  await s.history.redo();
  assert.deepEqual(read(), [true, true]);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });
});

test("effect.offline confirmed by Audcore 4405 channel rack and effect_batch delta events records clean undo and redo without gap", async t => {
  const s = await setup(t);
  const fx = s.channel(0).effects[0];
  const initialEpoch = s.adapter.currentState().epoch;
  const publishRack = (offline, viaBatch = false) => {
    const rack = structuredClone(
      s.adapter.currentState().raw.channels.find(c => c.id === 0).rack,
    );
    rack.find(e => e.instance === fx.identity.instance).offline = offline;
    if (viaBatch) {
      s.publish({ type: "effect_batch", changes: [{ id: 0, rack }] });
    } else {
      s.publish({ type: "channel", id: 0, field: "rack", graphField: "rack", value: rack });
    }
  };
  s.bridge.effect = {
    setOffline: async (id, instance, offline) => {
      assert.equal(id, 0);
      assert.equal(instance, fx.identity.instance);
      publishRack(offline, false);
    },
  };
  s.scriptHistory("undo", () => publishRack(false, true));
  s.scriptHistory("redo", () => publishRack(true, true));

  await s.history.runEdit(edit => edit.operation({
    id: "mixer",
    kind: "effect.offline",
    channel: s.channel(0).id,
    instance: fx.instance,
    value: true,
  }));
  assert.equal(s.adapter.currentState().epoch, initialEpoch);
  assert.equal(s.channel(0).effects[0].offline, true);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });

  await s.history.undo();
  assert.equal(s.adapter.currentState().epoch, initialEpoch);
  assert.equal(s.channel(0).effects[0].offline, false);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canRedo: true });

  await s.history.redo();
  assert.equal(s.adapter.currentState().epoch, initialEpoch);
  assert.equal(s.channel(0).effects[0].offline, true);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });
});

test("deleting a sidechain destination FX cascades incoming sends cleanly, restores both on undo, and still guards unrelated changes", async t => {
  const s = await setup(t, (channels) => {
    const targetFx = channels.find(c => c.id === 0).rack[0];
    const c3 = channels.find(c => c.id === 3);
    const c4 = channels.find(c => c.id === 4);
    c3.sends.unshift({
      dest: { kind: "sidechain", instance: targetFx.instance },
      enabled: true,
      level_db: -3,
      tap: 0,
    });
    c4.sends.unshift({
      dest: { kind: "sidechain", instance: targetFx.instance },
      enabled: false,
      level_db: -6,
      tap: 0,
    });
  });
  const ch0 = s.channel(0);
  const targetFx = ch0.effects[0];
  const scTarget = `sidechain:${targetFx.instance}`;
  const hasInbound = () => [3, 4].map(id =>
    s.channel(id).sends.some(send => send.targetChannelId === scTarget),
  );
  assert.deepEqual(hasInbound(), [true, true]);

  const snapshotBefore = structuredClone(s.adapter.currentState().raw.channels);
  let snapshotAfter;
  s.bridge.effect = {
    remove: async (channelId, runtimeInstance) => {
      assert.equal(channelId, 0);
      assert.equal(runtimeInstance, targetFx.identity.instance);
      s.patchChannels(c => {
        if (c.id === 0) c.rack = c.rack.filter(e => e.instance !== runtimeInstance);
        c.sends = c.sends.filter(
          send => !(send.dest?.kind === "sidechain" && send.dest?.instance === runtimeInstance),
        );
      });
      snapshotAfter = structuredClone(s.adapter.currentState().raw.channels);
    },
  };
  s.scriptHistory("undo", () => s.publish({ type: "patch", changes: { channels: structuredClone(snapshotBefore) } }));
  s.scriptHistory("redo", () => s.publish({ type: "patch", changes: { channels: structuredClone(snapshotAfter) } }));

  await s.actions.remove({
    kind: "effect",
    channel: ch0.id,
    id: targetFx.instance,
    epoch: s.adapter.currentState().epoch,
    generation: 0,
  });
  assert.equal(s.channel(0).effects.some(e => e.instance === targetFx.instance), false);
  assert.deepEqual(hasInbound(), [false, false]);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });

  await s.history.undo();
  assert.equal(s.channel(0).effects.some(e => e.instance === targetFx.instance), true);
  assert.deepEqual(hasInbound(), [true, true]);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canRedo: true });

  await s.history.redo();
  assert.equal(s.channel(0).effects.some(e => e.instance === targetFx.instance), false);
  assert.deepEqual(hasInbound(), [false, false]);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });

  // Safeguard check: an unrelated channel mutation during FX removal still suspends history.
  const otherFx = s.channel(1).effects[0];
  s.bridge.effect.remove = async () => {
    s.patchChannels(c => {
      if (c.id === 1) c.rack = c.rack.filter(e => e.instance !== otherFx.identity.instance);
      if (c.id === 2) c.muted = !c.muted;
    });
  };
  await assert.rejects(
    s.actions.remove({
      kind: "effect",
      channel: s.channel(1).id,
      id: otherFx.instance,
      epoch: s.adapter.currentState().epoch,
      generation: 0,
    }),
    /History state was not confirmed/,
  );
  assert.equal(s.history.getStatus().disabled, true);
});

test("same-document consecutive host snapshot during selectEffect does not bump epoch or break prior fader undo", async t => {
  const s = await setup(t);
  const mix = s.channel(6);
  const mic = s.channel(1);
  const original = mic.effects[0];
  const initialMixGain = mix.gainDb;

  // 1. Prior fader edit on Mix
  const setMixGain = (v) => s.patchChannels(c => {
    if (c.id === 6) c.gainDb = c.gain_db = v;
  });
  s.bridge.channel.setGain = async (id, v) => {
    assert.equal(id, 6);
    setMixGain(v);
  };
  await s.history.runEdit(edit => edit.operation({
    id: "mixer",
    kind: "channel.gain",
    channel: mix.id,
    value: -8,
  }));
  assert.equal(s.channel(6).gainDb, -8);

  // 2. Replace Mic's first FX while an unsolicited consecutive same-document snapshot arrives mid-replacement
  const initialEpoch = s.adapter.currentState().epoch;
  const beforeReplace = structuredClone(s.adapter.currentState().raw.channels);
  const addedUuid = "73cd7654-9b25-473c-8261-c9bfe9dcb8b3";
  let afterAdd, afterMove;
  s.bridge.effect = {
    openBrowser: async () => {
      s.patchChannels(c => {
        if (c.id === 1) {
          c.rack.push({
            ...structuredClone(c.rack[0]),
            instance: 99,
            effect_uuid: addedUuid,
            name: "XIAN",
            alias: null,
          });
        }
      });
      afterAdd = structuredClone(s.adapter.currentState().raw.channels);
      return { selected: true };
    },
    move: async (channelId, runtimeInstance, index) => {
      assert.equal(channelId, 1);
      assert.equal(runtimeInstance, 99);
      // Audcore 4405 publishes an unsolicited consecutive same-document snapshot right before/during move!
      const snapState = structuredClone(s.adapter.currentState().raw);
      snapState.effectLabels = { ...(snapState.effectLabels || {}), 99: "Limiter" };
      s.publish({ type: "snapshot", state: snapState });
      s.patchChannels(c => {
        if (c.id === 1) {
          const from = c.rack.findIndex(e => e.instance === runtimeInstance);
          const [moved] = c.rack.splice(from, 1);
          c.rack.splice(index, 0, moved);
        }
      });
      afterMove = structuredClone(s.adapter.currentState().raw.channels);
    },
    remove: async (channelId, runtimeInstance) => {
      assert.equal(channelId, 1);
      assert.equal(runtimeInstance, original.identity.instance);
      s.patchChannels(c => {
        if (c.id === 1) c.rack = c.rack.filter(e => e.instance !== runtimeInstance);
      });
    },
  };
  const undoSteps = [
    () => s.publish({ type: "patch", changes: { channels: structuredClone(afterMove) } }),
    () => s.publish({ type: "patch", changes: { channels: structuredClone(afterAdd) } }),
    () => s.publish({ type: "patch", changes: { channels: structuredClone(beforeReplace) } }),
    () => setMixGain(initialMixGain),
  ];
  s.scriptHistory("undo", () => undoSteps.shift()());

  await s.actions.selectEffect({ channel: mic.id, instance: original.instance });
  assert.equal(s.adapter.currentState().epoch, initialEpoch);
  assert.equal(s.channel(1).effects[0].instance, addedUuid);
  assert.equal(s.channel(1).effects.some(e => e.instance === original.instance), false);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canUndo: true });

  // Undo replacement (3 native steps), then undo prior Mix fader edit cleanly!
  await s.history.undo();
  assert.equal(s.channel(1).effects[0].instance, original.instance);
  assert.equal(s.channel(1).effects.some(e => e.instance === addedUuid), false);
  await s.history.undo();
  assert.equal(s.channel(6).gainDb, initialMixGain);
  assert.deepEqual(s.history.getStatus(), { ...emptyHistory, canRedo: true });
});
