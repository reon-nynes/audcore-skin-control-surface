import test from "node:test";
import assert from "node:assert/strict";
import { state } from "./helpers/host.mjs";
import { createHostAdapter } from "../control-surface/host/adapter.mjs";
import { createProject } from "../control-surface/project/model.mjs";
import { reconcileMixer } from "../control-surface/mixer/model.mjs";
import { createMixerActions } from "../control-surface/mixer/actions.mjs";
import { resolveSendCreateHover } from "../control-surface/mixer/drag.mjs";
import { channelShortcut } from "../control-surface/mixer/presentation.mjs";
import {
  sendLevelFillFraction,
  effectAcceptsSidechain,
  connectedSidechainInstances,
  receivingSidechainInstances,
  connectedSignalChainChannels,
  canAddSendRoute,
  resolveHoverConnections,
  buildRoutingGeometry,
  fallbackInputRect,
} from "../control-surface/mixer/routing.mjs";

test("tap positions share a marker and leave the default unlabeled", async () => {
  const { tapMarker } = await import("../control-surface/mixer/presentation.mjs");
  assert.deepEqual([0, 1, 2, undefined].map(tapMarker), ["I", "E", "", ""]);
});

test("sendLevelFillFraction maps -60..0 dB linearly and clamps outside", () => {
  assert.equal(sendLevelFillFraction(-Infinity), 0);
  assert.equal(sendLevelFillFraction(-80), 0);
  assert.equal(sendLevelFillFraction(-60), 0);
  assert.equal(sendLevelFillFraction(-30), 0.5);
  assert.equal(sendLevelFillFraction(-15), 0.75);
  assert.equal(sendLevelFillFraction(0), 1);
  assert.equal(sendLevelFillFraction(0, 6), 60 / 66);
  assert.equal(sendLevelFillFraction(3, 6), 63 / 66);
  assert.equal(sendLevelFillFraction(6, 6), 1);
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

  // Hover input receiving multiple sends (wet <- chat(2, muted), singing(3), reverb(4))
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
  const chatConn = inputConns.find((c) => c.sourceChannelId === byNum(2).id);
  const singingConn = inputConns.find((c) => c.sourceChannelId === singing.id);
  assert.equal(chatConn.enabled, false, "muted source track must render dashed/disabled");
  assert.equal(singingConn.enabled, true, "unmuted source track with enabled send stays active");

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

test("buildRoutingGeometry selects adaptive edges, enforces horizontal end derivatives, and merges fan-in caps per side", () => {
  const rect = (x, y, w = 100, h = 24) => ({
    left: x,
    right: x + w,
    top: y,
    bottom: y + h,
  });
  const dst = rect(300, 40, 100, 34);

  // Two sends from the left (different colors) + one send from the right -> 3 stems, 2 caps (1 left merged, 1 right)
  const geom = buildRoutingGeometry(
    [
      {
        id: "a",
        srcRect: rect(40, 300),
        dstRect: dst,
        targetKey: "input:dst",
        color: "#38b9ec",
        enabled: true,
      },
      {
        id: "b",
        srcRect: rect(160, 340),
        dstRect: dst,
        targetKey: "input:dst",
        color: "#f3ad50",
        enabled: true,
      },
      {
        id: "c",
        srcRect: rect(520, 300),
        dstRect: dst,
        targetKey: "input:dst",
        color: "#a879e8",
        enabled: false,
      },
    ],
    { scale: 1 },
  );

  assert.equal(geom.stems.length, 3);
  assert.equal(geom.caps.length, 2);

  for (const stem of geom.stems) {
    assert.equal(stem.cy1, stem.y1, "start tangent must be strictly horizontal");
    assert.equal(stem.cy2, stem.y2, "end tangent must be strictly horizontal");
  }

  const leftStems = geom.stems.filter((s) => s.arrivalSide === "left");
  const rightStems = geom.stems.filter((s) => s.arrivalSide === "right");
  assert.equal(leftStems.length, 2);
  assert.equal(rightStems.length, 1);
  assert.equal(leftStems[0].x1, 140); // exited right edge
  assert.equal(rightStems[0].x1, 520); // exited left edge

  const leftCap = geom.caps.find((c) => c.arrivalSide === "left");
  const rightCap = geom.caps.find((c) => c.arrivalSide === "right");
  assert.equal(leftCap.tipX, 300);
  assert.equal(leftCap.color, "var(--accent)"); // mixed source colors -> accent
  assert.equal(leftStems[0].x2, leftCap.baseX);
  assert.equal(leftStems[1].x2, leftCap.baseX);
  assert.equal(leftStems[0].y2, leftCap.tipY);
  assert.equal(leftStems[1].y2, leftCap.tipY);
  assert.equal(rightCap.tipX, 400);
  assert.equal(rightCap.color, "#a879e8"); // single source color -> track color
  assert.equal(rightCap.enabled, false);
});

test("buildRoutingGeometry handles same-column route with horizontal tangents and single-color fan-in cap", () => {
  const rect = (x, y, w = 100, h = 24) => ({
    left: x,
    right: x + w,
    top: y,
    bottom: y + h,
  });
  const dst = rect(200, 80, 100, 30);
  const geom = buildRoutingGeometry(
    [
      {
        id: "selfCol",
        srcRect: rect(200, 360),
        dstRect: dst,
        targetKey: "fx:1",
        color: "#33d69a",
        enabled: true,
      },
    ],
    { scale: 1 },
  );
  assert.equal(geom.stems.length, 1);
  assert.equal(geom.caps.length, 1);
  const [stem] = geom.stems;
  assert.equal(stem.cy1, stem.y1);
  assert.equal(stem.cy2, stem.y2);
  assert.ok(Number.isFinite(stem.cx1) && Number.isFinite(stem.cx2));
  assert.equal(geom.caps[0].color, "#33d69a");
});

test("adapter.addSend formats chain:<id> and sidechain:<instance> with expected channel identity", async () => {
  const host = state();
  const byNum = (n) =>
    [...host.channels.values()].find((c) => c.identity.id === n);
  const chat = byNum(2),
    reverb = byNum(4),
    music = byNum(0);
  const calls = [];
  const adapter = createHostAdapter({
    channel: { addSend: (...args) => calls.push(args) },
  });
  adapter.currentState = () => host;

  await adapter.addSend(chat.id, { kind: "chain", channelId: reverb.id });
  await adapter.addSend(chat.id, {
    kind: "sidechain",
    channelId: music.id,
    effectInstance: 1,
  });

  assert.deepEqual(calls[0], [
    chat.identity.id,
    `chain:${reverb.identity.id}`,
    chat.identity,
  ]);
  assert.deepEqual(calls[1], [chat.identity.id, "sidechain:1", chat.identity]);
  assert.throws(
    () =>
      adapter.addSend(chat.id, {
        kind: "sidechain",
        channelId: music.id,
        effectInstance: 999,
      }),
    /Effect is missing/,
  );
});

test("actions.createSend adds send, moves to exact seam/slot with directional push, and updates project slots", async () => {
  const host = state();
  const byNum = (n) =>
    [...host.channels.values()].find((c) => c.identity.id === n);
  const singing = byNum(3),
    chat = byNum(2);
  let project = reconcileMixer(createProject(host), host);
  // Existing sends on singing: [reverb(4), wet(5), sidechain:1]
  // Insert at slot 1 (leading=1 -> after first send, pushing first send upward)
  const beforeOrder = singing.sends.map((s) => s.discriminator);
  const calls = [];
  const addedSend = {
    targetChannelId: chat.id,
    replayable: true,
    label: null,
    discriminator: "created-send-id",
    fallbackDiscriminator: `unkeyed:${chat.id}`,
    index: singing.sends.length,
    levelDb: 0,
    enabled: true,
    tap: 2,
    identity: {
      dest: { kind: "chain", id: 2 },
      enabled: true,
      id: "created-send-id",
      level_db: 0,
      tap: 2,
    },
  };
  const adapter = {
    addSend: async (channelId, target) => {
      calls.push(["addSend", channelId, target]);
      singing.sends.push(addedSend);
      project = reconcileMixer(project, host);
    },
    moveSend: async (target, index) => {
      calls.push(["moveSend", target, index]);
      const from = singing.sends.findIndex(
        (s) => s.discriminator === target.send,
      );
      singing.sends.splice(index, 0, singing.sends.splice(from, 1)[0]);
      singing.sends.forEach((s, i) => (s.index = i));
      project = reconcileMixer(project, host);
    },
  };
  const actions = createMixerActions({
    store: { getState: () => host, subscribe: () => () => {} },
    adapter,
    getProject: () => project,
    editProject: (fn) => (project = fn(structuredClone(project))),
    getGeneration: () => 0,
  });

  await actions.createSend(
    {
      kind: "send-create",
      channel: singing.id,
      slot: 1,
      leading: 1,
      order: JSON.stringify(beforeOrder),
      epoch: host.epoch,
      generation: 0,
    },
    { kind: "chain", channelId: chat.id },
  );

  assert.equal(calls[0][0], "addSend");
  assert.equal(calls[1][0], "moveSend");
  assert.equal(calls[1][2], 1);
  assert.equal(project.channels[singing.id].sendSlots[1], "created-send-id");
  actions.dispose();
});

test("resolveSendCreateHover highlights accepting track outside fx-list and strictly highlights accepting sidechain FX inside fx-list", () => {
  // Outside fx-list on accepting track -> track highlight + chain drop
  assert.deepEqual(
    resolveSendCreateHover({
      stripChannelId: "ch-b",
      overFxList: false,
      fxCandidates: [],
      hoveredFxInstance: null,
      canAccept: (t) => t.kind === "chain" && t.channelId === "ch-b",
    }),
    {
      mode: "track",
      highlights: [{ kind: "track", channelId: "ch-b", active: true }],
      drop: { kind: "chain", channelId: "ch-b" },
    },
  );

  // Inside fx-list with 2 accepting sidechain FX, pointer over empty fx-list space -> both highlighted, drop undefined
  assert.deepEqual(
    resolveSendCreateHover({
      stripChannelId: "ch-b",
      overFxList: true,
      fxCandidates: [1, 2, 3],
      hoveredFxInstance: null,
      canAccept: (t) =>
        t.kind === "sidechain" && [1, 3].includes(t.effectInstance),
    }),
    {
      mode: "fx",
      highlights: [
        { kind: "fx", channelId: "ch-b", effectInstance: 1, active: false },
        { kind: "fx", channelId: "ch-b", effectInstance: 3, active: false },
      ],
      drop: undefined,
    },
  );

  // Inside fx-list hovering accepting FX 3 -> both highlighted, FX 3 active, drop targets FX 3
  assert.deepEqual(
    resolveSendCreateHover({
      stripChannelId: "ch-b",
      overFxList: true,
      fxCandidates: [1, 2, 3],
      hoveredFxInstance: 3,
      canAccept: (t) =>
        t.kind === "sidechain" && [1, 3].includes(t.effectInstance),
    }),
    {
      mode: "fx",
      highlights: [
        { kind: "fx", channelId: "ch-b", effectInstance: 1, active: false },
        { kind: "fx", channelId: "ch-b", effectInstance: 3, active: true },
      ],
      drop: { kind: "sidechain", channelId: "ch-b", effectInstance: 3 },
    },
  );

  // Inside fx-list with ZERO accepting sidechain FX -> falls back to track chain send when track accepts
  assert.deepEqual(
    resolveSendCreateHover({
      stripChannelId: "ch-b",
      overFxList: true,
      fxCandidates: [2],
      hoveredFxInstance: 2,
      canAccept: (t) => t.kind === "chain",
    }),
    {
      mode: "track",
      highlights: [{ kind: "track", channelId: "ch-b", active: true }],
      drop: { kind: "chain", channelId: "ch-b" },
    },
  );

  // Inside fx-list with ZERO accepting sidechain FX and non-accepting track -> none
  assert.deepEqual(
    resolveSendCreateHover({
      stripChannelId: "ch-b",
      overFxList: true,
      fxCandidates: [2],
      hoveredFxInstance: 2,
      canAccept: () => false,
    }),
    { mode: "none", highlights: [], drop: undefined },
  );
});

test("receivingSidechainInstances includes instances with any incoming sidechain send and connectedSignalChainChannels traces upstream and downstream", () => {
  const host = state();
  const byNum = (n) =>
    [...host.channels.values()].find((c) => c.identity.id === n);
  const music = byNum(0),
    mic = byNum(1),
    singing = byNum(3),
    mix = byNum(6),
    output = byNum(7);

  // YI (instance 1) has an incoming sidechain send from singing(3) even if disabled
  assert.equal(receivingSidechainInstances(host).has(1), true);
  assert.equal(receivingSidechainInstances(host).has(2), false);
  const scSend = singing.sends.find((s) => s.identity.dest.kind === "sidechain");
  scSend.enabled = false;
  assert.equal(receivingSidechainInstances(host).has(1), true);
  assert.equal(connectedSidechainInstances(host).has(1), false);

  // Removing the sidechain send removes it from receivingSidechainInstances
  singing.sends = singing.sends.filter((s) => s !== scSend);
  assert.equal(receivingSidechainInstances(host).has(1), false);

  // Isolate music(0) -> mix(6) -> output(7) vs an unrelated standalone channel
  const standalone = { ...structuredClone(music), id: "standalone-ch", sends: [] };
  host.channels.set(standalone.id, standalone);
  const chainFromMix = connectedSignalChainChannels(host, mix.id);
  assert.equal(chainFromMix.has(music.id), true); // upstream of mix
  assert.equal(chainFromMix.has(mic.id), true); // upstream via wet -> mix
  assert.equal(chainFromMix.has(output.id), true); // downstream of mix
  assert.equal(chainFromMix.has(standalone.id), false); // disconnected channel stays untouched
});

test("channelShortcut parses single keys, single modifier combos, and multi-modifier combos compactly", () => {
  assert.equal(channelShortcut({ identity: { mute_shortcut: null } }), null);
  assert.equal(channelShortcut({ identity: { mute_shortcut: "   " } }), null);
  assert.deepEqual(channelShortcut({ identity: { mute_shortcut: "F5" } }), {
    raw: "F5",
    modifiers: "",
    key: "F5",
  });
  assert.deepEqual(channelShortcut({ identity: { mute_shortcut: "Ctrl+B" } }), {
    raw: "Ctrl+B",
    modifiers: "Ctrl",
    key: "B",
  });
  assert.deepEqual(channelShortcut({ identity: { mute_shortcut: "Ctrl + Shift + K" } }), {
    raw: "Ctrl + Shift + K",
    modifiers: "C+S",
    key: "K",
  });
});

test("fallbackInputRect anchors hidden-input chain-send arrows to the top 28px of the destination strip", () => {
  assert.deepEqual(
    fallbackInputRect({
      left: 100,
      right: 174,
      top: 40,
      bottom: 540,
      width: 74,
      height: 500,
    }),
    {
      left: 100,
      right: 174,
      top: 40,
      bottom: 68,
      width: 74,
      height: 28,
    },
  );
  assert.deepEqual(
    fallbackInputRect({
      left: 10,
      right: 84,
      top: 5,
      bottom: 20,
      width: 74,
      height: 15,
    }),
    {
      left: 10,
      right: 84,
      top: 5,
      bottom: 20,
      width: 74,
      height: 15,
    },
  );
});
