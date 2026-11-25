import test from "node:test";
import assert from "node:assert/strict";
import { state } from "./helpers/host.mjs";
import { createProject } from "../control-surface/project/model.mjs";
import { reconcileMixer } from "../control-surface/mixer/model.mjs";
import { createMixerActions } from "../control-surface/mixer/actions.mjs";
import { normalizeState } from "../control-surface/host/adapter.mjs";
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
    setSendValue: async (target, field, value) => {
      calls.push([field, value]);
      replacement[{ level: "levelDb", enabled: "enabled", tap: "tap" }[field]] =
        value;
    },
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
    ["enabled", false],
    ["level", -18],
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
test("current or existing destination leaves the old send untouched", async () => {
  for (const duplicate of [false, true]) {
    const host = state(),
      c = [...host.channels.values()].find((c) => c.sends.length > 1),
      old = c.sends[0],
      existing = c.sends[duplicate ? 1 : 0];
    let project = reconcileMixer(createProject(host), host),
      writes = [];
    const adapter = {
      openMenu: async () => {
        if (duplicate)
          c.sends.push({
            ...existing,
            discriminator: "duplicate-new",
            index: c.sends.length,
          });
      },
      removeSend: async (t) => {
        writes.push(["remove", t.send]);
        c.sends = c.sends.filter((s) => s.discriminator !== t.send);
      },
      moveSend: async () => writes.push("move"),
      setSendValue: async () => writes.push("set"),
    };
    const actions = createMixerActions({
      store: { getState: () => host, subscribe: () => () => {} },
      adapter,
      getProject: () => project,
      editProject: (f) => (project = f(structuredClone(project))),
      getGeneration: () => 0,
    });
    await actions.selectSend({ channel: c.id, send: old.discriminator }, {});
    assert.ok(c.sends.some((s) => s.discriminator === old.discriminator));
    assert.deepEqual(writes, duplicate ? [["remove", "duplicate-new"]] : []);
    actions.dispose();
  }
});
test("an added unkeyed duplicate does not change the existing send key", () => {
  const base = state().raw,
    r = structuredClone(base),
    c = r.channels[0];
  delete c.sends[0].id;
  const before = normalizeState(r, 1, 1).channels.get(c.chain_uuid).sends[0]
    .discriminator;
  c.sends.push(structuredClone(c.sends[0]));
  const sends = normalizeState(r, 2, 1).channels.get(c.chain_uuid).sends;
  assert.equal(sends[0].discriminator, before);
  assert.notEqual(sends[1].discriminator, before);
});
test("failed or concurrent send replacement preserves original and removes only confirmed addition", async () => {
  for (const failure of [
    "menu-edit",
    "write-edit",
    "write-failure",
    "move-failure",
  ]) {
    const host = state(),
      c = [...host.channels.values()].find((c) => c.sends.length),
      old = c.sends[0];
    old.levelDb = -18;
    old.tap = 1;
    let project = reconcileMixer(createProject(host), host);
    const removed = [];
    const replacement = {
      ...structuredClone(old),
      discriminator: "replacement",
      targetChannelId: "different",
      levelDb: 0,
      enabled: true,
      tap: 2,
      index: c.sends.length,
      identity: {
        ...old.identity,
        id: "replacement",
        dest: { kind: "chain", id: 99 },
      },
    };
    const editOld = () => {
      c.sends = c.sends.map((s) =>
        s.discriminator === old.discriminator
          ? { ...s, levelDb: -4, identity: { ...s.identity, level_db: -4 } }
          : s,
      );
    };
    const adapter = {
      openMenu: async () => {
        c.sends.push(replacement);
        if (failure === "menu-edit") editOld();
      },
      setSendValue: async (t, field, value) => {
        if (failure === "write-failure") throw Error("write rejected");
        if (failure === "write-edit") editOld();
        const s = c.sends.find((s) => s.discriminator === t.send);
        s[{ level: "levelDb", enabled: "enabled", tap: "tap" }[field]] = value;
      },
      moveSend: async () => {
        if (failure === "move-failure") throw Error("move rejected");
      },
      removeSend: async (t) => {
        removed.push(t.send);
        c.sends = c.sends.filter((s) => s.discriminator !== t.send);
      },
    };
    const actions = createMixerActions({
      store: { getState: () => host, subscribe: () => () => {} },
      adapter,
      getProject: () => project,
      editProject: (f) => (project = f(structuredClone(project))),
      getGeneration: () => 0,
    });
    await assert.rejects(
      actions.selectSend({ channel: c.id, send: old.discriminator }, {}),
    );
    assert.deepEqual(removed, ["replacement"], failure);
    assert.ok(
      c.sends.some((s) => s.discriminator === old.discriminator),
      failure,
    );
    if (failure.endsWith("edit"))
      assert.equal(
        c.sends.find((s) => s.discriminator === old.discriminator).levelDb,
        -4,
      );
    actions.dispose();
  }
});
test("failed cleanup silences the confirmed addition and preserves the original", async () => {
  const host = state(),
    c = [...host.channels.values()].find((c) => c.sends.length),
    old = c.sends[0];
  old.levelDb = -12;
  const addition = {
    ...structuredClone(old),
    discriminator: "new",
    targetChannelId: "different",
    levelDb: 0,
    enabled: true,
  };
  let project = reconcileMixer(createProject(host), host);
  const adapter = {
    openMenu: async () => c.sends.push(addition),
    setSendValue: async (t, field, value) => {
      if (field === "level") throw Error("copy failed");
      addition.enabled = value;
    },
    moveSend: async () => {},
    removeSend: async () => {
      throw Error("remove failed");
    },
  };
  const actions = createMixerActions({
    store: { getState: () => host, subscribe: () => () => {} },
    adapter,
    getProject: () => project,
    editProject: (f) => (project = f(structuredClone(project))),
    getGeneration: () => 0,
  });
  await assert.rejects(
    actions.selectSend({ channel: c.id, send: old.discriminator }, {}),
    /cleanup failed/,
  );
  assert.equal(addition.enabled, false);
  assert.ok(c.sends.includes(old));
  actions.dispose();
});

test("replacement retains the old display slot when native removal already compacted neighboring sends", async () => {
  const host = state(),
    channel = [...host.channels.values()].find((c) => c.sends.length),
    old = structuredClone(channel.sends[0]);
  const clone = (id, destination) => ({
    ...structuredClone(old),
    discriminator: id,
    targetChannelId: destination,
    identity: { ...old.identity, id },
  });
  const a = clone("A", "target-A"),
    b = clone("B", "target-B"),
    replacement = clone("new", "target-new");
  channel.sends = [a, old, b];
  let project = reconcileMixer(createProject(host), host);
  project.channels[channel.id].sendSlots = ["A", null, old.discriminator, "B"];
  const publish = () => {
      project = reconcileMixer(project, host);
    },
    store = { getState: () => host, subscribe: () => () => {} };
  const actions = createMixerActions({
    store,
    getProject: () => project,
    editProject: (f) => (project = f(structuredClone(project))),
    getGeneration: () => 0,
    adapter: {
      openMenu: async () => {
        channel.sends.push(replacement);
        publish();
      },
      setSendValue: async (_, field, value) => {
        replacement[
          { enabled: "enabled", level: "levelDb", tap: "tap" }[field]
        ] = value;
        publish();
      },
      moveSend: async (_, index) => {
        channel.sends.splice(channel.sends.indexOf(replacement), 1);
        channel.sends.splice(index, 0, replacement);
        publish();
      },
      removeSend: async ({ send }) => {
        channel.sends = channel.sends.filter((s) => s.discriminator !== send);
        publish();
      },
    },
  });
  await actions.selectSend(
    { channel: channel.id, send: old.discriminator },
    {},
  );
  assert.deepEqual(project.channels[channel.id].sendSlots, [
    "A",
    null,
    "new",
    "B",
  ]);
  actions.dispose();
});

test("selectSend clamps copied positive send level to 0 dB when gainLimit is true", async () => {
  const host = state(),
    c = [...host.channels.values()].find((ch) => ch.sends.length),
    old = c.sends[0];
  host.raw = { ...host.raw, channelControls: { gainLimit: true } };
  old.levelDb = 4.5;
  old.enabled = true;
  old.tap = 2;
  let project = reconcileMixer(createProject(host), host);
  const replacement = {
    ...old,
    discriminator: "new-route",
    targetChannelId: "new-destination",
    levelDb: -12,
    enabled: true,
    tap: 2,
    index: c.sends.length,
  };
  const levelWrites = [];
  const actions = createMixerActions({
    store: { getState: () => host, subscribe: () => () => {} },
    getProject: () => project,
    editProject: (f) => (project = f(structuredClone(project))),
    getGeneration: () => 0,
    adapter: {
      openMenu: async () => {
        c.sends.push(replacement);
        project = reconcileMixer(project, host);
      },
      setSendValue: async (_, field, value) => {
        if (field === "level" && value > 0)
          throw Error("Invalid send level");
        if (field === "level") levelWrites.push(value);
        replacement[
          { enabled: "enabled", level: "levelDb", tap: "tap" }[field]
        ] = value;
      },
      moveSend: async () => {},
      removeSend: async ({ send }) => {
        c.sends = c.sends.filter((s) => s.discriminator !== send);
      },
    },
  });
  await actions.selectSend({ channel: c.id, send: old.discriminator }, {});
  assert.deepEqual(levelWrites, [0]);
  assert.equal(replacement.levelDb, 0);
  actions.dispose();
});
