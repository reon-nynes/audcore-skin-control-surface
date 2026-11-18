import test from "node:test";
import assert from "node:assert/strict";
import { state } from "./helpers/host.mjs";
import { createProject } from "../control-surface/project/model.mjs";
import { reconcileMixer } from "../control-surface/mixer/model.mjs";
import { createMixerActions } from "../control-surface/mixer/actions.mjs";

function fixture(pick, { gaps = true } = {}) {
  const host = state(),
    channel = [...host.channels.values()].find((c) => c.effects.length >= 3),
    original = structuredClone(channel.effects[1]),
    originalOrder = channel.effects.map((effect) => effect.instance),
    first = originalOrder[0],
    third = originalOrder[2],
    originalSlots = gaps
      ? [first, null, original.instance, third, null]
      : [...originalOrder];
  let project = reconcileMixer(createProject(host), host);
  project.channels[channel.id].fxSlots = [...originalSlots];
  const listeners = new Set(),
    publish = () => {
      project = reconcileMixer(project, host);
      const snapshot = { ready: host.ready, epoch: host.epoch };
      for (const listener of listeners)
        listener({ before: snapshot, after: snapshot });
    },
    store = {
      getState: () => host,
      subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)),
    },
    calls = [],
    removed = [],
    adapter = {
      addEffect: async (id) => {
        calls.push(["add", id]);
        await pick?.({ channel, original, publish, calls });
      },
      moveEffect: async ({ channel: id, instance }, index) => {
        calls.push(["move", id, instance, index]);
        const from = channel.effects.findIndex((effect) => effect.instance === instance);
        const [effect] = channel.effects.splice(from, 1);
        channel.effects.splice(index, 0, effect);
        publish();
      },
      removeEffect: async ({ channel: id, instance }) => {
        calls.push(["remove", id, instance]);
        removed.push(instance);
        channel.effects = channel.effects.filter((effect) => effect.instance !== instance);
        publish();
      },
    },
    actions = createMixerActions({
      store,
      adapter,
      getProject: () => project,
      editProject: (edit) => (project = edit(structuredClone(project))),
      getGeneration: () => 0,
    });
  return { actions, calls, channel, host, original, originalOrder, originalSlots, project: () => project, removed };
}

function replacementOf(effect, suffix) {
  const replacement = structuredClone(effect);
  replacement.instance = `replacement-${suffix}`;
  replacement.identity.effect_uuid = replacement.instance;
  replacement.identity.instance = 100 + suffix.length;
  return replacement;
}

test("selectEffect replaces the chosen effect at its original rack index and display slot", async () => {
  const h = fixture(async ({ channel, original, publish }) => {
      channel.effects.push(replacementOf(original, "same-plugin"));
      publish();
    }),
    oldIndex = h.originalOrder.indexOf(h.original.instance),
    replacement = "replacement-same-plugin";
  await h.actions.selectEffect({ channel: h.channel.id, instance: h.original.instance });
  assert.deepEqual(h.removed, [h.original.instance]);
  assert.deepEqual(
    h.calls.filter(([kind]) => kind !== "add").map(([kind, , instance, index]) =>
      kind === "move" ? [kind, instance, index] : [kind, instance],
    ),
    [
      ["move", replacement, oldIndex],
      ["remove", h.original.instance],
    ],
  );
  assert.deepEqual(
    h.channel.effects.map((effect) => effect.instance),
    [h.originalOrder[0], replacement, h.originalOrder[2]],
  );
  assert.deepEqual(h.project().channels[h.channel.id].fxSlots, [
    h.originalSlots[0],
    null,
    replacement,
    h.originalSlots[3],
    null,
  ]);
  h.actions.dispose();
});

test("replacement without existing gaps keeps the original compact display layout", async () => {
  const h = fixture(
      async ({ channel, original, publish }) => {
        channel.effects.push(replacementOf(original, "compact"));
        publish();
      },
      { gaps: false },
    ),
    replacement = "replacement-compact";
  await h.actions.selectEffect({ channel: h.channel.id, instance: h.original.instance });
  assert.deepEqual(h.project().channels[h.channel.id].fxSlots, [
    h.originalOrder[0],
    replacement,
    h.originalOrder[2],
  ]);
  h.actions.dispose();
});

test("cancelled, ambiguous, or stale FX selection preserves the original effect", async () => {
  for (const scenario of ["cancel", "ambiguous", "stale"]) {
    let created = [];
    const h = fixture(async ({ channel, original, publish }) => {
      if (scenario === "cancel") return;
      if (scenario === "stale") {
        const liveOriginal = channel.effects.find(
          (effect) => effect.instance === original.instance,
        );
        liveOriginal.bypass = !liveOriginal.bypass;
      }
      created = [replacementOf(original, "one")];
      if (scenario === "ambiguous") created.push(replacementOf(original, "two"));
      channel.effects.push(...created);
      publish();
    });
    if (scenario === "ambiguous")
      await assert.rejects(
        h.actions.selectEffect({ channel: h.channel.id, instance: h.original.instance }),
        /Multiple effects changed/,
      );
    else if (scenario === "stale")
      await assert.rejects(
        h.actions.selectEffect({ channel: h.channel.id, instance: h.original.instance }),
        /Original effect changed/,
      );
    else await h.actions.selectEffect({ channel: h.channel.id, instance: h.original.instance });
    assert.ok(
      h.channel.effects.some((effect) => effect.instance === h.original.instance),
      scenario,
    );
    assert.ok(!h.removed.includes(h.original.instance), scenario);
    if (scenario === "cancel") assert.deepEqual(h.removed, []);
    if (scenario === "ambiguous") assert.deepEqual(h.removed, []);
    if (scenario === "stale") {
      assert.equal(h.channel.effects.find((effect) => effect.instance === h.original.instance).bypass, true);
      assert.deepEqual(h.removed, [created[0].instance]);
    }
    h.actions.dispose();
  }
});
