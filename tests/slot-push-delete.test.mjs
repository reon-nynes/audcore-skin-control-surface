import test from "node:test";
import assert from "node:assert/strict";
import * as model from "../control-surface/mixer/model.mjs";
import { createHostAdapter } from "../control-surface/host/adapter.mjs";
import { state } from "./helpers/host.mjs";

test("FX adjacent top insertion shifts only the touching run to the next gap", () => {
  assert.deepEqual(
    model.planSlotDrop(
      ["A", "B", "C", null, "D"],
      "A",
      1,
      ["A", "B", "C", "D"],
      { insert: "before" },
    ),
    { slots: [null, "A", "B", "C", "D"], index: null },
  );
  assert.deepEqual(
    model.planSlotDrop(["A", null, "B", "C"], "C", 0, ["A", "B", "C"], {
      insert: "before",
    }),
    { slots: ["C", "A", "B", null], index: 0 },
  );
  assert.deepEqual(
    model.planSlotDrop(["A", "B"], "A", 0, ["A", "B"], { insert: "after" }),
    { slots: ["A", "B"], index: null },
  );
});
test("send adjacent bottom insertion mirrors FX and stops at the preceding gap", () => {
  assert.deepEqual(
    model.planSlotDrop(
      ["D", null, "C", "B", "A"],
      "A",
      3,
      ["D", "C", "B", "A"],
      { insert: "after", direction: -1 },
    ),
    { slots: ["D", "C", "B", "A", null], index: null },
  );
  assert.deepEqual(
    model.planSlotDrop(["B", "A"], "A", 1, ["B", "A"], {
      insert: "before",
      direction: -1,
    }),
    { slots: ["B", "A"], index: null },
  );
});
test("deleting closes the touching run without crossing intentional gaps", () => {
  assert.deepEqual(model.removeDisplaySlot(["A", "B", "C", null, "D"], "A"), [
    "B",
    "C",
    null,
    null,
    "D",
  ]);
  assert.deepEqual(
    model.removeDisplaySlot(["D", null, "C", "B", "A"], "A", -1),
    ["D", null, null, "C", "B"],
  );
  assert.deepEqual(model.removeDisplaySlot(["A", null, "B"], "gone"), [
    "A",
    null,
    "B",
  ]);
});
test("bounded insertion rejects an exhausted push direction without changing slots", () => {
  const slots = Array.from({ length: 128 }, (_, i) => String(i));
  const before = [...slots];
  assert.throws(
    () => model.planSlotDrop(slots, "0", 127, slots, { insert: "before" }),
    /slots/i,
  );
  assert.deepEqual(slots, before);
});
test("native FX deletion freshly resolves and guards the exact effect identity", async () => {
  const host = state(),
    c = [...host.channels.values()].find((c) => c.effects.length),
    e = c.effects[0],
    calls = [];
  const adapter = createHostAdapter({
    effect: { remove: (...args) => calls.push(args) },
  });
  adapter.currentState = () => host;
  await adapter.removeEffect({ channel: c.id, instance: e.instance });
  assert.deepEqual(calls, [[c.identity.id, e.identity.instance, e.identity]]);
  c.effects = [];
  assert.throws(
    () => adapter.removeEffect({ channel: c.id, instance: e.instance }),
    /missing/i,
  );
});
import { createMixerActions } from "../control-surface/mixer/actions.mjs";
import { createProject } from "../control-surface/project/model.mjs";

test("failed or stale native deletion cannot compact the current project", async () => {
  for (const stale of [false, true]) {
    const host = state(),
      channel = [...host.channels.values()].find((c) => c.effects.length),
      effect = channel.effects[0],
      listeners = new Set();
    let generation = 0,
      commits = 0,
      release;
    const waiting = new Promise((r) => (release = r)),
      project = createProject(host),
      before = structuredClone(project);
    const actions = createMixerActions({
      store: {
        getState: () => host,
        subscribe: (f) => (listeners.add(f), () => listeners.delete(f)),
      },
      adapter: {
        removeEffect: async () => {
          await waiting;
          if (!stale) throw Error("native failure");
        },
      },
      getProject: () => project,
      editProject: () => commits++,
      getGeneration: () => generation,
    });
    const removal = actions.remove({
      kind: "effect",
      channel: channel.id,
      id: effect.instance,
      epoch: host.epoch,
      generation,
    });
    if (stale) generation++;
    release();
    await assert.rejects(removal, stale ? /state changed/ : /native failure/);
    assert.equal(commits, 0);
    assert.deepEqual(project, before);
    actions.dispose();
  }
});

test("native removals and redo compact dead display rows without crossing gaps", () => {
  const host = {
    channels: new Map([
      [
        "c",
        {
          hidden: false,
          effects: [{ instance: "B" }, { instance: "C" }],
          sends: [{ discriminator: "S1" }, { discriminator: "S2" }],
        },
      ],
    ]),
  };
  const p = createProject(host);
  p.channels.c.fxSlots = ["A", "B", null, "C"];
  p.channels.c.sendSlots = ["S1", null, "S2", "deleted"];
  const next = model.reconcileMixer(p, host);
  assert.deepEqual(next.channels.c.fxSlots, ["B", null, null, "C"]);
  assert.deepEqual(next.channels.c.sendSlots, ["S1", null, null, "S2"]);
});

test("delete undo redo preserves unrelated FX and mirrored send gaps", () => {
  const c = {
      hidden: false,
      effects: ["A", "B", "C"].map((instance) => ({ instance })),
      sends: ["S1", "S2", "S3"].map((discriminator) => ({ discriminator })),
    },
    host = { channels: new Map([["c", c]]) };
  let p = createProject(host);
  p.channels.c.fxSlots = ["A", null, "B", "C"];
  p.channels.c.sendSlots = ["S1", "S2", null, "S3"];
  const initial = structuredClone(p);
  c.effects = [{ instance: "A" }, { instance: "C" }];
  c.sends = [{ discriminator: "S1" }, { discriminator: "S3" }];
  p = model.reconcileMixer(p, host);
  const deleted = structuredClone(p);
  c.effects = ["A", "B", "C"].map((instance) => ({ instance }));
  c.sends = ["S1", "S2", "S3"].map((discriminator) => ({ discriminator }));
  p = model.reconcileMixer(p, host);
  assert.deepEqual(p.channels.c.fxSlots, initial.channels.c.fxSlots);
  assert.deepEqual(p.channels.c.sendSlots, initial.channels.c.sendSlots);
  c.effects = [{ instance: "A" }, { instance: "C" }];
  c.sends = [{ discriminator: "S1" }, { discriminator: "S3" }];
  p = model.reconcileMixer(p, host);
  assert.deepEqual(p.channels.c.fxSlots, deleted.channels.c.fxSlots);
  assert.deepEqual(p.channels.c.sendSlots, deleted.channels.c.sendSlots);
});
