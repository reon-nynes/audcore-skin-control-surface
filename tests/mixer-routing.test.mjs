import test from "node:test";
import assert from "node:assert/strict";
import { state } from "./helpers/host.mjs";
import {
  sendLevelFillFraction,
  effectAcceptsSidechain,
  connectedSidechainInstances,
  canAddSendRoute,
  resolveHoverConnections,
} from "../control-surface/mixer/routing.mjs";

test("sendLevelFillFraction maps -60..0 dB linearly and clamps outside", () => {
  assert.equal(sendLevelFillFraction(-Infinity), 0);
  assert.equal(sendLevelFillFraction(-80), 0);
  assert.equal(sendLevelFillFraction(-60), 0);
  assert.equal(sendLevelFillFraction(-30), 0.5);
  assert.equal(sendLevelFillFraction(-15), 0.75);
  assert.equal(sendLevelFillFraction(0), 1);
  assert.equal(sendLevelFillFraction(6), 1);
  assert.equal(sendLevelFillFraction(Number.NaN), 0);
});

test("effectAcceptsSidechain and connectedSidechainInstances read effectInfo, latency_cache, and enabled sends", () => {
  const host = state();
  const music = [...host.channels.values()].find((c) => c.identity.id === 0);
  const mic = [...host.channels.values()].find((c) => c.identity.id === 1);
  const singing = [...host.channels.values()].find((c) => c.identity.id === 3);
  assert.equal(effectAcceptsSidechain(music.effects[0], host.raw), true);
  assert.equal(effectAcceptsSidechain(mic.effects[0], host.raw), false);
  assert.equal(connectedSidechainInstances(host).has(1), true);
  assert.equal(connectedSidechainInstances(host).has(2), false);

  const scSend = singing.sends.find((s) => s.identity.dest.kind === "sidechain");
  scSend.enabled = false;
  assert.equal(connectedSidechainInstances(host).has(1), false);
});

test("canAddSendRoute rejects self, duplicates, offline/non-sidechain FX, and direct/transitive/disabled/sidechain cycles", () => {
  const host = state();
  const byNum = (n) =>
    [...host.channels.values()].find((c) => c.identity.id === n);
  const music = byNum(0),
    mic = byNum(1),
    chat = byNum(2),
    singing = byNum(3),
    reverb = byNum(4),
    mix = byNum(6),
    output = byNum(7);

  // Self-send & self-sidechain rejected
  assert.equal(
    canAddSendRoute(host, music.id, { kind: "chain", channelId: music.id }),
    false,
  );
  assert.equal(
    canAddSendRoute(host, music.id, {
      kind: "sidechain",
      channelId: music.id,
      effectInstance: 1,
    }),
    false,
  );
  // Existing duplicate chain & sidechain rejected
  assert.equal(
    canAddSendRoute(host, music.id, { kind: "chain", channelId: mix.id }),
    false,
  );
  assert.equal(
    canAddSendRoute(host, singing.id, {
      kind: "sidechain",
      channelId: music.id,
      effectInstance: 1,
    }),
    false,
  );
  // Non-sidechain FX and offline sidechain FX rejected
  assert.equal(
    canAddSendRoute(host, chat.id, {
      kind: "sidechain",
      channelId: mic.id,
      effectInstance: 2,
    }),
    false,
  );
  music.effects[0].offline = true;
  assert.equal(
    canAddSendRoute(host, chat.id, {
      kind: "sidechain",
      channelId: music.id,
      effectInstance: 1,
    }),
    false,
  );
  music.effects[0].offline = false;

  // Valid chain & sidechain accepted
  assert.equal(
    canAddSendRoute(host, chat.id, { kind: "chain", channelId: reverb.id }),
    true,
  );
  assert.equal(
    canAddSendRoute(host, chat.id, {
      kind: "sidechain",
      channelId: music.id,
      effectInstance: 1,
    }),
    true,
  );

  // Direct and transitive chain cycles rejected: mic(1) -> singing(3) -> reverb(4) -> wet(5) -> mix(6) -> output(7)
  assert.equal(
    canAddSendRoute(host, singing.id, { kind: "chain", channelId: mic.id }),
    false,
  );
  assert.equal(
    canAddSendRoute(host, output.id, { kind: "chain", channelId: mic.id }),
    false,
  );

  // Sidechain-induced cycle rejected: singing(3) --sidechain--> music(0), so music(0) -> singing(3) or music(0) -> mic(1) must be rejected
  assert.equal(
    canAddSendRoute(host, music.id, { kind: "chain", channelId: singing.id }),
    false,
  );
  assert.equal(
    canAddSendRoute(host, music.id, { kind: "chain", channelId: mic.id }),
    false,
  );

  // Disabled send still counts for static feedback-loop rejection
  const scSend = singing.sends.find((s) => s.identity.dest.kind === "sidechain");
  scSend.enabled = false;
  assert.equal(
    canAddSendRoute(host, music.id, { kind: "chain", channelId: singing.id }),
    false,
  );
});

test("resolveHoverConnections returns send-to-input, send-to-sidechain, and skips output sends and hidden channels", () => {
  const host = state();
  const byNum = (n) =>
    [...host.channels.values()].find((c) => c.identity.id === n);
  const music = byNum(0),
    singing = byNum(3),
    wet = byNum(5),
    monitor = byNum(8);

  // Hover chain send
  const chainConns = resolveHoverConnections(host, {
    kind: "send",
    channelId: music.id,
    sendId: music.sends[0].discriminator,
  });
  assert.equal(chainConns.length, 1);
  assert.equal(chainConns[0].targetKind, "input");
  assert.equal(chainConns[0].targetChannelId, byNum(6).id);
  assert.equal(chainConns[0].color, music.displayColor);

  // Hover output send -> empty
  assert.deepEqual(
    resolveHoverConnections(host, {
      kind: "send",
      channelId: monitor.id,
      sendId: monitor.sends[0].discriminator,
    }),
    [],
  );

  // Hover input receiving multiple sends (wet <- chat(2), singing(3), reverb(4))
  const inputConns = resolveHoverConnections(host, {
    kind: "input",
    channelId: wet.id,
  });
  assert.equal(inputConns.length, 3);
  assert.ok(
    inputConns.every(
      (c) => c.targetKind === "input" && c.targetChannelId === wet.id,
    ),
  );

  // Hover sidechain FX (music.YI instance 1 <- singing(3))
  const fxConns = resolveHoverConnections(host, {
    kind: "effect",
    channelId: music.id,
    effectInstance: 1,
  });
  assert.equal(fxConns.length, 1);
  assert.equal(fxConns[0].sourceChannelId, singing.id);
  assert.equal(fxConns[0].targetKind, "effect");
  assert.equal(fxConns[0].targetEffectInstance, 1);
});
