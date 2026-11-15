import test from "node:test";
import assert from "node:assert/strict";
import { createHostAdapter } from "../control-surface/host/adapter.mjs";
import { state } from "./helpers/host.mjs";
import {
  getOperationDefinitions,
  resolveOperation,
  diffRecordable,
  operationKey,
} from "../control-surface/operations/catalog.mjs";
test("catalog excludes structural and unverified operations", () => {
  const kinds = getOperationDefinitions({ primary: false, input: false }).map(
    (d) => d.kind,
  );
  for (const k of [
    "transport.playing",
    "channel.mute",
    "channel.hidden",
    "channel.gain",
    "send.tap",
    "effect.wet",
  ])
    assert.ok(kinds.includes(k));
  for (const k of [
    "effect.remove",
    "channel.input",
    "effect.primary",
    "effect.resetPrimary",
  ])
    assert.ok(!kinds.includes(k));
});
test("UUID resolution rejects same-name replacements and stale send routes", () => {
  const s = state(),
    c = [...s.channels.values()][1],
    e = c.effects[0];
  const op = {
    id: "x",
    kind: "effect.bypass",
    channel: c.id,
    instance: e.instance,
    value: true,
  };
  assert.equal(resolveOperation(op, s).effect, e);
  e.instance = "replacement";
  assert.throws(() => resolveOperation(op, s), /effect/i);
  const send = {
    id: "s",
    kind: "send.level",
    channel: c.id,
    sendDiscriminator: c.sends[0].discriminator,
    sendTarget: c.sends[0].targetChannelId,
    value: -6,
  };
  assert.equal(resolveOperation(send, s).send.index, 0);
  send.sendTarget = "wrong";
  assert.throws(() => resolveOperation(send, s), /send/i);
  assert.notEqual(
    operationKey(send),
    operationKey({ ...send, sendDiscriminator: "other" }),
  );
});
test("absolute diffs observe native changes but exclude added structures", () => {
  const before = state(),
    after = state(),
    c = [...after.channels.values()][1];
  c.gainDb = -3;
  c.effects[0].bypass = true;
  c.effects.push({ instance: "new", bypass: true, wet: 1, primaries: [] });
  const changes = diffRecordable(before, after, getOperationDefinitions({}));
  assert.deepEqual(
    changes.map((c) => [c.kind, c.before, c.after]),
    [
      ["channel.gain", 0, -3],
      ["effect.bypass", false, true],
    ],
  );
});
test("adapter sends verified fresh effect and channel identities", async () => {
  const calls = [];
  const s = state(),
    c = [...s.channels.values()][1];
  const op = {
    id: "x",
    kind: "effect.bypass",
    channel: c.id,
    instance: c.effects[0].instance,
    value: true,
  };
  const adapter = createHostAdapter({
    effect: { setBypass: async (...args) => calls.push(args) },
  });
  await adapter.execute(op, resolveOperation(op, s));
  assert.equal(calls[0][0], 1);
  assert.equal(calls[0][1], 2);
  assert.equal(calls[0][3].channel.chain_uuid, c.id);
  assert.equal(calls[0][3].effect_uuid, c.effects[0].instance);
});

test("hidden operation resolves its current native channel before writing visibility", async () => {
  const s = state(),
    c = [...s.channels.values()][1],
    calls = [];
  const adapter = createHostAdapter({
    channel: { setHidden: async (...args) => calls.push(args) },
  });
  const op = { id: "hide", kind: "channel.hidden", channel: c.id, value: true };
  await adapter.execute(op, resolveOperation(op, s));
  assert.equal(calls[0][0], c.identity.id);
  assert.equal(calls[0][1], true);
  assert.equal(calls[0][2].chain_uuid, c.id);
});
