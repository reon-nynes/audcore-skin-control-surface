import test from "node:test";
import assert from "node:assert/strict";
import { state } from "./helpers/host.mjs";
import { createProject } from "../control-surface/project/model.mjs";
import { reconcileMixer } from "../control-surface/mixer/model.mjs";
import { createMixerActions } from "../control-surface/mixer/actions.mjs";
test("selecting a different send replaces the old route, preserving absolute level, enable, tap and slot", async () => {
  const host = state(),
    c = [...host.channels.values()].find((c) => c.sends.length),
    old = c.sends[0];
  old.levelDb = -18;
  old.enabled = false;
  old.tap = 1;
  let project = reconcileMixer(createProject(host), host);
  const listeners = new Set(),
    calls = [],
    store = {
      getState: () => host,
      subscribe: (f) => (listeners.add(f), () => listeners.delete(f)),
    };
  const replacement = {
    ...old,
    discriminator: "new-route",
    targetChannelId: "new-destination",
    levelDb: 0,
    enabled: true,
    tap: 2,
    index: c.sends.length,
  };
  const adapter = {
    openMenu: async (kind) => {
      calls.push(kind);
      c.sends.push(replacement);
      project = reconcileMixer(project, host);
    },
    setSendValue: async (target, field, value) => calls.push([field, value]),
    moveSend: async (target, index) => calls.push(["move", index]),
    removeSend: async (target) => {
      calls.push(["remove", target.send]);
      c.sends = c.sends.filter((s) => s.discriminator !== target.send);
    },
  };
  const actions = createMixerActions({
    store,
    adapter,
    getProject: () => project,
    editProject: (f) => (project = f(structuredClone(project))),
    getGeneration: () => 0,
  });
  await actions.selectSend({ channel: c.id, send: old.discriminator }, {});
  assert.deepEqual(calls, [
    "AddSend",
    ["level", -18],
    ["enabled", false],
    ["tap", 1],
    ["move", old.index],
    ["remove", old.discriminator],
  ]);
  assert.equal(project.channels[c.id].sendSlots[0], "new-route");
  assert.equal(
    project.channels[c.id].sendSlots.filter((id) => id === "new-route").length,
    1,
  );
  actions.dispose();
});
