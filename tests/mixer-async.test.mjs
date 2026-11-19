import test from "node:test";
import assert from "node:assert/strict";
import { state } from "./helpers/host.mjs";
import { createProject } from "../control-surface/project/model.mjs";
import {
  reconcileMixer,
  planSlotDrop,
  reorderTracks,
} from "../control-surface/mixer/model.mjs";
import { createMixerActions } from "../control-surface/mixer/actions.mjs";
const defer = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};
function harness() {
  let current = state(),
    project = reconcileMixer(createProject(current), current),
    generation = 0,
    commits = 0;
  const listeners = new Set();
  const store = {
    getState: () => current,
    subscribe: (f) => (listeners.add(f), () => listeners.delete(f)),
  };
  const publish = (next) => {
    const before = current;
    current = next;
    project = reconcileMixer(project, next);
    for (const f of listeners) f({ before, after: current, reason: "change" });
  };
  const channels = [...current.channels.values()],
    source = channels.find((c) => c.effects.length > 1),
    target = channels.find((c) => c.id !== source.id),
    effect = source.effects[0],
    waiting = defer();
  const actions = createMixerActions({
    store,
    adapter: {
      removeEffect: async ({ channel, instance }) => {
        const c = current.channels.get(channel);
        c.effects = c.effects.filter((e) => e.instance !== instance);
        publish({ ...current });
      },
      copyEffect: () => waiting.promise,
      moveEffect: () => waiting.promise,
    },
    getProject: () => project,
    editProject: (f) => {
      commits++;
      project = f(structuredClone(project));
    },
    getGeneration: () => generation,
  });
  const payload = {
    kind: "effect",
    channel: source.id,
    id: effect.instance,
    epoch: current.epoch,
    generation,
    order: JSON.stringify(source.effects.map((e) => e.instance)),
  };
  const destination = {
    dataset: {
      channel: target.id,
      slot: 3,
      order: JSON.stringify(target.effects.map((e) => e.instance)),
    },
  };
  return {
    store,
    source,
    target,
    effect,
    payload,
    destination,
    waiting,
    actions,
    publish,
    get: () => ({ state: current, project, commits }),
    setGeneration: (v) => (generation = v),
  };
}
test("deferred FX copy cannot commit through a replacement snapshot with matching UUIDs", async () => {
  const h = harness(),
    run = h.actions.drop(h.payload, h.destination);
  h.publish({ ...h.get().state, epoch: h.get().state.epoch + 1 });
  h.waiting.resolve();
  await assert.rejects(run, /state changed/);
  assert.equal(h.get().commits, 0);
  h.actions.dispose();
});
test("deferred FX move lease also expires across a temporary resync gap", async () => {
  const h = harness(),
    c = h.source;
  const target = {
    dataset: { channel: c.id, slot: 4, order: h.payload.order },
  };
  const run = h.actions.drop(h.payload, target);
  h.publish({ ...h.get().state, ready: false });
  h.publish({ ...h.get().state, ready: true });
  h.waiting.resolve();
  await assert.rejects(run, /state changed/);
  assert.equal(h.get().commits, 0);
  h.actions.dispose();
});
test("copy observer does not choose a concurrent unrelated addition and preserves it", async () => {
  const h = harness(),
    clone = (id, identity) => ({
      ...h.effect,
      instance: id,
      identity: { ...h.effect.identity, ...identity, effect_uuid: id },
    });
  const other = clone("other", { path: "unrelated", fuid: "other" }),
    copy = clone("copied", {});
  const run = h.actions.drop(h.payload, h.destination);
  h.target.effects.push(other);
  h.publish({ ...h.get().state });
  h.waiting.resolve();
  await Promise.resolve();
  h.target.effects.push(copy);
  h.publish({ ...h.get().state });
  await run;
  assert.equal(h.get().project.channels[h.target.id].fxSlots[3], "copied");
  assert.ok(h.get().project.channels[h.target.id].fxSlots.includes("other"));
  h.actions.dispose();
});
test("two indistinguishable new copies are rejected rather than guessed", async () => {
  const h = harness(),
    run = h.actions.drop(h.payload, h.destination);
  for (const id of ["copy1", "copy2"])
    h.target.effects.push({
      ...h.effect,
      instance: id,
      identity: { ...h.effect.identity, effect_uuid: id },
    });
  h.publish({ ...h.get().state });
  h.waiting.resolve();
  await assert.rejects(run, /ambiguous/i);
  assert.equal(h.get().commits, 0);
  h.actions.dispose();
});
test("occupied FX rows use insertion semantics and tracks use explicit edges", () => {
  assert.deepEqual(
    planSlotDrop(["A", "B"], "A", 1, ["A", "B"], { insert: "after" }),
    { slots: [null, "B", "A"], index: 1 },
  );
  assert.deepEqual(reorderTracks(["A", "B", "C"], "A", "B", "before"), [
    "A",
    "B",
    "C",
  ]);
  assert.deepEqual(reorderTracks(["A", "B", "C"], "C", "A", "after"), [
    "A",
    "C",
    "B",
  ]);
});

test("a pending copy cannot reintroduce a concurrently Alt-deleted target FX", async () => {
  const h = harness(),
    victim = h.target.effects[0],
    order = h.target.effects.map((e) => e.instance);
  const run = h.actions.drop(h.payload, {
    dataset: {
      channel: h.target.id,
      slot: 0,
      insert: "before",
      order: JSON.stringify(order),
    },
  });
  await h.actions.remove({
    kind: "effect",
    channel: h.target.id,
    id: victim.instance,
    epoch: h.get().state.epoch,
    generation: 0,
  });
  const copy = {
    ...h.effect,
    instance: "copied-after-delete",
    identity: { ...h.effect.identity, effect_uuid: "copied-after-delete" },
  };
  h.target.effects.unshift(copy);
  h.publish({ ...h.get().state });
  h.waiting.resolve();
  await run;
  const slots = h.get().project.channels[h.target.id].fxSlots;
  assert.ok(slots.includes(copy.instance));
  assert.ok(!slots.includes(victim.instance));
  h.actions.dispose();
});

test("keyboard FX reorder does not swap back slots already reconciled from Audcore", async () => {
  const h = harness(),
    channel = h.source.id;
  const next = structuredClone(h.get().state);
  const effects = next.channels.get(channel).effects;
  const run = h.actions.keyboard(h.payload, 1);
  [effects[0], effects[1]] = [effects[1], effects[0]];
  h.publish(next);
  h.waiting.resolve();
  await run;
  assert.deepEqual(
    h.get().project.channels[channel].fxSlots,
    effects.map((e) => e.instance),
  );
  h.actions.dispose();
});
