import test from "node:test";
import assert from "node:assert/strict";
import { state } from "./helpers/host.mjs";
import { createProject } from "../control-surface/project/model.mjs";
import { createMixerActions } from "../control-surface/mixer/actions.mjs";
import { reconcileMixer } from "../control-surface/mixer/model.mjs";
import { normalizeState } from "../control-surface/host/adapter.mjs";
import { validateProject } from "../control-surface/project/codec.mjs";

test("main-mix picker patch without an effect UUID never invalidates saved slots", () => {
  const before = state(),
    raw = structuredClone(before.raw);
  const channel = raw.channels.find((c) => c.purpose === "mix");
  const project = createProject(before);
  project.channels[channel.chain_uuid].fxSlots.push(null, null);
  const slots = [...project.channels[channel.chain_uuid].fxSlots];
  const { effect_uuid, ...provisional } = channel.rack[0];
  channel.rack.push({ ...provisional, instance: 999 });
  const pending = normalizeState(raw, before.revision + 1, before.epoch);
  const interim = reconcileMixer(project, pending);
  assert.deepEqual(interim.channels[channel.chain_uuid].fxSlots, slots);
  assert.doesNotThrow(() => validateProject(interim));
  channel.rack.at(-1).effect_uuid = "selected";
  const confirmed = normalizeState(raw, before.revision + 2, before.epoch);
  const next = reconcileMixer(interim, confirmed);
  assert.ok(next.channels[channel.chain_uuid].fxSlots.includes("selected"));
  assert.doesNotThrow(() => validateProject(next));
});
function harness(kind = "effect") {
  const host = state(),
    c = [...host.channels.values()].find((c) =>
      kind === "effect" ? c.effects.length > 1 : c.sends.length > 1,
    ),
    effect = kind === "effect",
    key = effect ? "fxSlots" : "sendSlots",
    ids = () =>
      effect
        ? c.effects.map((e) => e.instance)
        : c.sends.map((s) => s.discriminator),
    before = ids();
  let p = reconcileMixer(createProject(host), host),
    generation = 0,
    disturb = false,
    commits = 0,
    add = async () => {
      const item = structuredClone((effect ? c.effects : c.sends)[0]);
      if (effect) {
        item.instance = "new";
        c.effects.push(item);
      } else {
        item.discriminator = "new";
        c.sends.push(item);
      }
      p = reconcileMixer(p, host);
    },
    moves = [];
  p.channels[c.id][key] = effect
    ? [before[0], before[1], null, ...before.slice(2)]
    : [...before.slice(0, -2), null, ...before.slice(-2)];
  const original = structuredClone(p.channels[c.id][key]);
  const actions = createMixerActions({
    store: { getState: () => host, subscribe: () => () => {} },
    getProject: () => p,
    editProject: (f) => {
      commits++;
      p = f(structuredClone(p));
    },
    getGeneration: () => generation,
    adapter: {
      addEffect: () => add(),
      openMenu: () => add(),
      moveEffect: async (_, to) => {
        moves.push(to);
        c.effects.splice(to, 0, c.effects.pop());
        if (disturb)
          [c.effects[0], c.effects[2]] = [c.effects[2], c.effects[0]];
        p = reconcileMixer(p, host);
      },
      moveSend: async (_, to) => {
        moves.push(to);
        c.sends.splice(to, 0, c.sends.pop());
        if (disturb) [c.sends[0], c.sends[2]] = [c.sends[2], c.sends[0]];
        p = reconcileMixer(p, host);
      },
    },
  });
  return {
    actions,
    original,
    key,
    before,
    c,
    moves,
    get: () => p,
    commits: () => commits,
    disturb: () => (disturb = true),
    payload: {
      kind,
      channel: c.id,
      slot: effect ? 1 : original.length - 2,
      order: JSON.stringify(before),
      generation,
      epoch: host.epoch,
    },
    cancel: () => (add = async () => {}),
    stale: () =>
      (add = async () => {
        generation++;
      }),
  };
}
test("seam FX insertion pushes touching slots down to gap and native chain gets selected index", async () => {
  const h = harness();
  await h.actions.insert(h.payload, {});
  assert.deepEqual(h.get().channels[h.c.id][h.key], [
    h.before[0],
    "new",
    h.before[1],
    ...h.before.slice(2),
  ]);
  assert.deepEqual(h.moves, [1]);
});
test("send seam insertion mirrors upward and preserves next gap", async () => {
  const h = harness("send");
  await h.actions.insert(h.payload, {});
  assert.deepEqual(h.get().channels[h.c.id][h.key].slice(-3), [
    h.before.at(-2),
    "new",
    h.before.at(-1),
  ]);
});
test("selector cancellation is no-op and stale document cannot commit seam placement", async () => {
  const h = harness();
  h.cancel();
  await h.actions.insert(h.payload, {});
  assert.deepEqual(h.get().channels[h.c.id][h.key], h.original);
  h.stale();
  await assert.rejects(h.actions.insert(h.payload, {}), /state changed/);
  assert.deepEqual(h.get().channels[h.c.id][h.key], h.original);
});
test("concurrent native reordering during seam move cannot commit a stale slot plan", async () => {
  for (const kind of ["effect", "send"]) {
    const h = harness(kind);
    h.disturb();
    await assert.rejects(h.actions.insert(h.payload, {}), /order changed/);
    assert.equal(h.commits(), 0);
  }
});
