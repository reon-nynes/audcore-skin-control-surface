import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHostAdapter, normalizeState } from "../control-surface/host/adapter.mjs";
import { createHostStore } from "../control-surface/host/store.mjs";
import { createProject } from "../control-surface/project/model.mjs";
import { reconcileMixer } from "../control-surface/mixer/model.mjs";
import { createMixerActions } from "../control-surface/mixer/actions.mjs";
import { createActionHistory } from "../control-surface/operations/history.mjs";

const snapshot = JSON.parse(
  readFileSync(new URL("./fixtures/host/snapshot.json", import.meta.url)),
);
const nativeId = 1;

function fixture({ slotsLinked = true, peerEffects = 4 } = {}) {
  const raw = structuredClone(snapshot.state);
  const channel = raw.channels.find(c => c.id === nativeId);
  const { rack } = channel;
  if (slotsLinked) {
    channel.mute_group = "A2";
    raw.graph.link_groups = {
      ...raw.graph.link_groups,
      A2: { mute: true, gain: false, fx: false, slots: true, solo: false },
    };
    const peer = raw.channels.find(c => c.id !== nativeId && c.mute_group === "A2");
    if (peer) {
      const template = peer.rack[0] || rack[0];
      while (peer.rack.length < peerEffects) {
        const idx = peer.rack.length;
        peer.rack.push({
          ...structuredClone(template),
          instance: 900 + idx,
          effect_uuid: `peer-fx-${idx}`,
        });
      }
      peer.rack.length = peerEffects;
    }
  }
  raw.graph.link_slots = Object.fromEntries(
    rack.map((effect, index) => [effect.instance, index + 1]),
  );
  return raw;
}

test("a slots-linked channel follows the host's zero-based FX positions and clears on unlink", () => {
  const raw = fixture({ slotsLinked: true });
  const state = normalizeState(raw, 1, 1);
  const track = [...state.channels.values()].find(c => c.identity.id === nativeId);
  const ids = track.effects.map(e => e.instance);
  const project = createProject(state);
  assert.deepEqual(project.channels[track.id].fxSlots, [null, ...ids]);
  assert.equal(project.channels[track.id].fxSlotsNative, true);

  project.channels[track.id].fxSlots = [...ids, null];
  const read = reconcileMixer(project, state);
  assert.deepEqual(read.channels[track.id].fxSlots, [null, ...ids]);

  raw.graph.link_slots = {};
  const cleared = normalizeState(raw, 2, 1);
  assert.deepEqual(reconcileMixer(read, cleared, state).channels[track.id].fxSlots, ids);
});

test("a slots-linked channel clamps stale link_slots to the group's max rack count like Audcore", () => {
  const raw = fixture({ slotsLinked: true, peerEffects: 1 });
  const state = normalizeState(raw, 1, 1);
  const track = [...state.channels.values()].find(c => c.identity.id === nativeId);
  const ids = track.effects.map(e => e.instance);
  // Group max rack length is 3 (nativeId has 3, peers have 1), so {1,2,3} clamps to [0,1,2].
  assert.equal(track.linkedSlotCount, 3);
  assert.deepEqual(track.nativeFxSlots, ids);
});

test("stale link_slots never invert display order relative to rack processing order", () => {
  const raw = fixture({ slotsLinked: false });
  const channel = raw.channels.find(c => c.id === nativeId);
  channel.rack.reverse();
  const state = normalizeState(raw, 1, 1);
  const track = [...state.channels.values()].find(c => c.identity.id === nativeId);
  assert.deepEqual(
    track.nativeFxSlots,
    [null, ...track.effects.map(e => e.instance)],
  );
});

async function setup(t, supported, { sparse = true, slotsLinked = true, peerEffects = 4 } = {}) {
  const raw = fixture({ slotsLinked, peerEffects });
  const channel = raw.channels.find(c => c.id === nativeId);
  if (!sparse) raw.graph.link_slots = {};
  let listener,
    revision = 1,
    editing = false,
    pendingBefore = null,
    project;
  const undoStack = [];
  const redoStack = [];
  const calls = [];
  const snapshotNative = () => ({
    link_slots: structuredClone(raw.graph.link_slots),
    rack: structuredClone(channel.rack),
  });
  const linkedSlotsFor = (target) => {
    const groupMax = Math.max(
      ...raw.channels
        .filter(c => c.mute_group === target.mute_group)
        .map(c => c.rack.length),
    );
    const slots = Array(groupMax).fill(null);
    let next = 0;
    for (let i = 0; i < target.rack.length; i++) {
      const rawPos = raw.graph.link_slots?.[target.rack[i].instance];
      const desired = Number.isInteger(rawPos) && rawPos >= 0 ? rawPos : next;
      const maxSlot = groupMax - (target.rack.length - i);
      const slot = Math.max(next, Math.min(desired, maxSlot));
      slots[slot] = target.rack[i];
      next = slot + 1;
    }
    return slots;
  };
  const commitNative = (before) => {
    const after = snapshotNative();
    if (!editing) {
      undoStack.push({ before, after });
      redoStack.length = 0;
    }
  };
  const publish = (slots, { sortBySlots = slotsLinked } = {}) => {
    raw.graph.link_slots = structuredClone(slots);
    if (sortBySlots && channel.rack.every(e => Object.hasOwn(slots, e.instance)))
      channel.rack.sort((a, b) => slots[a.instance] - slots[b.instance]);
    listener({ type: "patch", revision: ++revision, changes: {
      graph: raw.graph, channels: raw.channels,
    }});
  };
  const bridge = {
    state: {
      subscribe(callback) {
        listener = callback;
        callback({ type: "snapshot", revision, state: raw });
        return () => {};
      },
    },
    effect: {
      async moveSlot(id, instance, index, effect, target) {
        assert.equal(id, nativeId);
        assert.equal(effect.instance, instance);
        calls.push(["moveSlot", instance, index]);
        if (!supported || !raw.graph.link_groups?.[channel.mute_group]?.slots)
          throw Error("linked slots unavailable");
        const currentSlots = linkedSlotsFor(channel);
        if (index < 0 || index >= currentSlots.length)
          throw Error("invalid position");
        const occupant = currentSlots[index];
        if (occupant) {
          if (!target || target.instance !== occupant.instance)
            throw Error("effect target changed");
        } else if (target !== null && target !== undefined) {
          throw Error("effect target changed");
        }
        const from = currentSlots.findIndex(e => e?.instance === instance);
        if (from < 0) throw Error("effect unavailable");
        const before = snapshotNative();
        [currentSlots[from], currentSlots[index]] = [currentSlots[index], currentSlots[from]];
        channel.rack = currentSlots.filter(Boolean);
        const nextSlots = { ...raw.graph.link_slots };
        for (const [slot, item] of currentSlots.entries())
          if (item) nextSlots[item.instance] = slot;
        publish(nextSlots, { sortBySlots: false });
        commitNative(before);
      },
      async move(id, instance, index, effect, target) {
        assert.equal(id, nativeId);
        assert.equal(effect.instance, instance);
        if (index < channel.rack.length && target && target.instance !== channel.rack[index].instance)
          throw Error("effect target changed");
        calls.push(["move", instance, index]);
        const before = snapshotNative();
        const from = channel.rack.findIndex(e => e.instance === instance);
        const [item] = channel.rack.splice(from, 1);
        channel.rack.splice(index, 0, item);
        publish(raw.graph.link_slots, { sortBySlots: false });
        commitNative(before);
      },
      async openBrowser(id) {
        assert.equal(id, nativeId);
        calls.push(["openBrowser"]);
        const before = snapshotNative();
        channel.rack.push({ ...channel.rack.at(-1), instance: 400, effect_uuid: "new-effect" });
        // Audcore appends the new effect without assigning a link_slots entry.
        publish(raw.graph.link_slots, { sortBySlots: false });
        commitNative(before);
      },
      async remove(id, instance) {
        assert.equal(id, nativeId);
        calls.push(["remove", instance]);
        const before = snapshotNative();
        channel.rack = channel.rack.filter(e => e.instance !== instance);
        const slots = { ...raw.graph.link_slots };
        delete slots[instance];
        publish(slots, { sortBySlots: false });
        commitNative(before);
      },
    },
    history: {
      async beginEdit() {
        editing = true;
        pendingBefore = snapshotNative();
      },
      async endEdit() {
        if (editing && pendingBefore) {
          const after = snapshotNative();
          if (JSON.stringify(pendingBefore) !== JSON.stringify(after)) {
            undoStack.push({ before: pendingBefore, after });
            redoStack.length = 0;
          }
        }
        editing = false;
        pendingBefore = null;
      },
      async undo() {
        calls.push(["undo"]);
        const step = undoStack.pop();
        assert.ok(step, "native undo stack empty");
        redoStack.push(step);
        channel.rack = structuredClone(step.before.rack);
        publish(step.before.link_slots, { sortBySlots: false });
      },
      async redo() {
        calls.push(["redo"]);
        const step = redoStack.pop();
        assert.ok(step, "native redo stack empty");
        undoStack.push(step);
        channel.rack = structuredClone(step.after.rack);
        publish(step.after.link_slots, { sortBySlots: false });
      },
    },
  };
  const adapter = createHostAdapter(bridge);
  const store = createHostStore(adapter);
  adapter.currentState = store.getState;
  await store.start();
  project = createProject(store.getState());
  const history = createActionHistory({
    adapter, store, getProject: () => project, commitProject: p => { project = p; },
  });
  const actions = createMixerActions({
    adapter, store, getProject: () => project, getGeneration: () => 0,
    runEdit: history.runEdit,
  });
  store.subscribe(({ before, after }) => {
    const previousProject = project;
    project = reconcileMixer(project, after, before);
    history.recordDerived(previousProject, project);
  });
  t.after(() => {
    actions.dispose();
    history.dispose();
    store.stop();
  });
  const track = () => [...store.getState().channels.values()].find(c => c.identity.id === nativeId);
  const order = () => track().effects.map(e => e.instance);
  const payload = (id = order()[0]) => ({
    kind: "effect", channel: track().id, id, order: JSON.stringify(order()),
    epoch: store.getState().epoch, generation: 0,
  });
  return {
    calls, history, actions, publish,
    get track() { return track(); },
    get order() { return order(); },
    slots: () => project.channels[track().id].fxSlots,
    canDrop: (index, extra = {}) => actions.canDrop(
      payload(),
      { dataset: { channel: track().id, slot: String(index), order: JSON.stringify(order()), ...extra } },
    ),
    drop: (index, { id, ...extra } = {}) => actions.drop(
      payload(id),
      { dataset: { channel: track().id, slot: String(index), order: JSON.stringify(order()), ...extra } },
    ),
    moveDown: () => actions.keyboard(payload(), 1),
    replace: () => actions.selectEffect({ channel: track().id, instance: order()[0] }),
  };
}

test("moving an FX into a gap on a slots-linked channel sends its physical slot and records native undo and redo", async t => {
  const s = await setup(t, true, { slotsLinked: true });
  const [first, ...rest] = s.order;
  await s.drop(0);
  assert.deepEqual(s.slots(), [first, null, ...rest]);
  await s.history.undo();
  assert.deepEqual(s.slots(), [null, ...s.order]);
  await s.history.redo();
  assert.deepEqual(s.slots(), [first, null, ...rest]);
  assert.deepEqual(s.history.getStatus(), { disabled: false, canUndo: true, canRedo: false });
  assert.deepEqual(s.calls, [["moveSlot", s.track.effects[0].identity.instance, 0], ["undo"], ["redo"]]);
});

test("slots-linked channels reject empty drops beyond the linked slot count", async t => {
  const s = await setup(t, true, { slotsLinked: true });
  // linkedSlotCount is 4 (indices 0..3 from native slots 1,2,3).
  assert.equal(s.canDrop(0), true);
  assert.equal(s.canDrop(4), false);
});

test("an unlinked channel with native link_slots never calls moveSlot or throws linked slots unavailable", async t => {
  const s = await setup(t, true, { sparse: true, slotsLinked: false });
  const [first, second, third] = s.order;
  // Initial layout mirrors native Audcore link_slots.
  assert.deepEqual(s.slots(), [null, first, second, third]);

  // Gap-only move stays skin-only with zero bridge calls and round-trips Undo/Redo.
  await s.drop(0);
  assert.deepEqual(s.slots(), [first, null, second, third]);
  assert.deepEqual(s.calls, []);
  await s.history.undo();
  assert.deepEqual(s.slots(), [null, first, second, third]);
  await s.history.redo();
  assert.deepEqual(s.slots(), [first, null, second, third]);

  // Order-changing move uses effect.move (never moveSlot) and preserves skin gaps.
  await s.drop(0, { id: third, insert: "before" });
  assert.deepEqual(s.slots(), [third, first, second, third].slice(0, 3).concat([null]));
  assert.deepEqual(s.calls, [["move", s.track.effects[0].identity.instance, 0]]);
  await s.history.undo();
  assert.deepEqual(s.slots(), [first, null, second, third]);
  await s.history.redo();
  assert.deepEqual(s.slots(), [third, first, second, null]);
  assert.equal(s.history.getStatus().disabled, false);

  // External native link_slots edit still syncs into the skin.
  const [e0, e1, e2] = s.track.effects.map(e => e.identity.instance);
  s.publish({ [e0]: 0, [e1]: 2, [e2]: 4 }, { sortBySlots: true });
  assert.deepEqual(s.slots(), [third, null, first, null, second]);
});

test("a slots-linked host that rejects moveSlot falls back cleanly without suspending history", async t => {
  const s = await setup(t, false, { sparse: true, slotsLinked: true });
  const [first, ...rest] = s.order;
  await s.drop(0);
  assert.equal(s.history.getStatus().disabled, false);
  assert.deepEqual(s.calls, [["moveSlot", s.track.effects[0].identity.instance, 0]]);
  // Slots-linked reconciliation stays aligned with the host state when moveSlot is rejected.
  assert.deepEqual(s.slots(), [null, first, ...rest]);
});

test("keyboard reorder on a slots-linked channel uses the occupied slot's identity and retains the leading gap", async t => {
  const s = await setup(t, true, { slotsLinked: true });
  const [first, second, third] = s.order;
  await s.moveDown();
  assert.deepEqual(s.slots(), [null, second, first, third]);
  await s.history.undo();
  assert.deepEqual(s.slots(), [null, first, second, third]);
  assert.equal(s.history.getStatus().disabled, false);
  assert.deepEqual(s.calls, [["moveSlot", s.track.effects[1].identity.instance, 1], ["undo"]]);
});

test("replacing an FX on a slots-linked channel puts the new instance in the original native slot without target mismatch", async t => {
  const s = await setup(t, true, { slotsLinked: true, peerEffects: 4 });
  const originalOrder = [...s.order];
  const originalRest = originalOrder.slice(1);
  await s.replace();
  assert.deepEqual(s.slots(), [null, "new-effect", ...originalRest]);
  assert.deepEqual(s.history.getStatus(), { disabled: false, canUndo: true, canRedo: false });
  await s.history.undo();
  assert.deepEqual(s.slots(), [null, ...originalOrder]);
  await s.history.redo();
  assert.deepEqual(s.slots(), [null, "new-effect", ...originalRest]);
  assert.deepEqual(s.history.getStatus(), { disabled: false, canUndo: true, canRedo: false });
});

test("replacing an FX on a slots-linked channel with stale link_slots clamps cleanly without effect target changed", async t => {
  const s = await setup(t, true, { slotsLinked: true, peerEffects: 1 });
  const originalOrder = [...s.order];
  const originalRest = originalOrder.slice(1);
  // Clamped to 3 slots (no leading gap because max rack length in group is 3).
  assert.deepEqual(s.slots(), originalOrder);
  await s.replace();
  assert.deepEqual(s.slots(), ["new-effect", ...originalRest]);
  assert.deepEqual(s.history.getStatus(), { disabled: false, canUndo: true, canRedo: false });
  await s.history.undo();
  assert.deepEqual(s.slots(), originalOrder);
  await s.history.redo();
  assert.deepEqual(s.slots(), ["new-effect", ...originalRest]);
});

test("a legacy rack retains skin-only gaps when the native slot API is unavailable", async t => {
  const s = await setup(t, false, { sparse: false, slotsLinked: false });
  const [first, ...rest] = s.order;
  await s.drop(4);
  assert.deepEqual(s.slots(), [null, ...rest, null, first]);
  assert.equal(s.history.getStatus().disabled, false);
  assert.ok(s.calls.some(([method]) => method === "move"));
});
