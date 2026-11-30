import test from "node:test";
import assert from "node:assert/strict";
import {createProject} from "../control-surface/project/model.mjs";
import {parseProject,serializeProject,validateProject} from "../control-surface/project/codec.mjs";
import * as links from "../control-surface/project/link-groups.mjs";

const project = () => createProject({channels:new Map()});
const mute = (channel,value) => ({kind:"channel.mute",channel,value,id:crypto.randomUUID()});
test("legacy projects acquire empty groups and group rows round trip with stable targets", () => {
  const p = project();
  delete p.linkGroups;
  assert.deepEqual(parseProject(JSON.stringify(p)).linkGroups, []);
  const g = links.createLinkGroup("A");
  g.on.push(mute("A",true));
  p.linkGroups=[g];
  assert.deepEqual(parseProject(serializeProject(p)),p);
  const g2 = links.createLinkGroup("A");
  g2.on.push(mute("A", false));
  const multi = { ...p, linkGroups: [g, g2] };
  validateProject(multi);
  assert.equal(links.groupsForChannel(multi, "A").length, 2);
  for(const invalid of [
    {...p,linkGroups:[{...g,members:["A","A"]}]},
    {...p,linkGroups:[{...g,on:[mute("B",false)]}]},
    {...p,linkGroups:[{...g,on:[mute("A",true),mute("A",false)]}]},
    {...p,linkGroups:[{...g,on:[{...mute("A",true),kind:"channel.recording"}]}]}
  ]) assert.throws(()=>validateProject(invalid));
});
test("inverse merge preserves timing, members and last side and rejects stale proposals",()=>{
  const p=project(), ab=links.createLinkGroup("A"), cd=links.createLinkGroup("C");
  ab.members.push("B"); cd.members.push("D"); cd.off.push({...mute("C",false),delayMs:210}); cd.on.push(mute("C",true));
  p.linkGroups=[ab,cd];
  const proposal=links.planMemberAdd(p,ab.id,"C",{side:"on",operation:mute("C",false)});
  assert.equal(proposal.orientation,"swap");
  const next=links.applyMemberAdd(p,proposal,{});
  assert.deepEqual(links.groupForChannel(next,"D").on,cd.off);
  assert.deepEqual(next.linkGroups[0].members,["A","B","C","D"]);
  assert.equal(p.linkGroups.length,2);
  assert.throws(()=>links.applyMemberAdd(next,proposal,{}));
  assert.deepEqual(links.removeMember(next,ab.id,"C").linkGroups[0].on,[]);
  assert.equal(links.deleteGroup(next,ab.id).linkGroups.length,0);
});
test("native compatibility ignores recording groups and checks hidden mixer assignments",async()=>{
  const {hasNativeMixerLinks}=await import("../control-surface/host/adapter.mjs");
  const state=(group,identity)=>({ready:true,raw:{graph:{link_groups:group,link_slots:{1:2}}},channels:new Map([["A",{hidden:true,identity}]])});
  assert.equal(hasNativeMixerLinks(state({}, {recording_group:"R"})),false);
  assert.equal(hasNativeMixerLinks(state({A2:{mute:true,gain:true,fx:true,slots:true,solo:true}}, {recording_group:"R"})),false);
  for(const field of ["link_group","mute_group"]) assert.equal(hasNativeMixerLinks(state({}, {[field]:"A1"})),true);
});
test("only paired direct switches select a side",()=>{
  const g=links.createLinkGroup("A"); g.on=[mute("A",false)]; g.off=[mute("A",true)];
  assert.equal(links.matchLinkSide(g,mute("A",true),"switch"),"off");
  assert.equal(links.matchLinkSide(g,mute("A",false),"continuous"),undefined);
  g.off=[];assert.equal(links.matchLinkSide(g,mute("A",false),"switch"),undefined);
});
test("paint runs On On Off On as three ordered group activations and retains ordinary edits", async()=>{
  const {createMixerDispatcher}=await import("../control-surface/mixer/link-dispatch.mjs");
  const p=project(),g=links.createLinkGroup("A");p.linkGroups.push(g);
  g.on=[mute("A",true)];g.off=[mute("A",false)];
  const log=[];
  const dispatch=createMixerDispatcher({getProject:()=>p,activate:(id,side)=>log.push(side),capturing:()=>false});
  const stroke=new Map();
  for(const [channel,value] of [["A",true],["A",true],["B",true],["A",false],["A",true]]) {
    const result=dispatch(mute(channel,value),"switch",stroke);
    if (!result) log.push("direct"); else await result.run();
  }
  assert.deepEqual(log,["on","direct","off","on"]);
});
test("duplicate transport rows require an explicit choice and preserve the incoming timing",()=>{
  const p=project(), a=links.createLinkGroup("A"), b=links.createLinkGroup("B");
  const op={id:"same",kind:"transport.playing",value:true};
  a.on=[op]; b.on=[{...op,delayMs:200}]; p.linkGroups=[a,b];
  const proposal=links.planMemberAdd(p,a.id,"B");
  assert.throws(()=>links.applyMemberAdd(p,proposal));
  const [conflict]=links.mergeConflicts(proposal,"same");
  assert.throws(()=>links.applyMemberAdd(p,proposal,{orientation:"same"}));
  const merged=links.applyMemberAdd(p,proposal,{orientation:"same",rows:{[conflict.key]:"incoming"}});
  assert.equal(merged.linkGroups[0].on.length,1);
  assert.equal(merged.linkGroups[0].on[0].delayMs,200);
  validateProject(merged);
});

test("two-position phase and same-strip effect UUIDs match independently of slot order",()=>{
 const group=links.createLinkGroup("A");
 const fx=(instance,value)=>({id:crypto.randomUUID(),kind:"effect.bypass",channel:"A",instance,value});
 const phase=value=>({...mute("A",false),kind:"channel.phase",value});
 group.on=[fx("left",true),fx("right",false),phase(180)];group.off=[fx("left",false),fx("right",true),phase(0)];
 assert.equal(links.matchLinkSide(group,phase(180),"phase"),"on");
 assert.equal(links.matchLinkSide(group,phase(180),"continuous"),undefined);
 assert.equal(links.matchLinkSide(group,fx("left",true),"switch"),"on");
 assert.equal(links.matchLinkSide(group,fx("right",true),"switch"),"off");
 assert.equal(links.matchLinkSide(group,fx("replacement",true),"switch"),undefined);
});

test("a single channel can belong to multiple link groups and dispatch triggers every matching group", async () => {
  const { createMixerDispatcher } = await import("../control-surface/mixer/link-dispatch.mjs");
  const p = project();
  const g1 = links.createLinkGroup("A");
  g1.members.push("B");
  g1.on = [mute("A", true), mute("B", true)];
  g1.off = [mute("A", false), mute("B", false)];
  const g2 = links.createLinkGroup("A");
  g2.members.push("C");
  g2.on = [mute("A", true), mute("C", false)];
  g2.off = [mute("A", false), mute("C", true)];
  p.linkGroups = [g1, g2];
  validateProject(p);
  const triggered = [];
  const dispatch = createMixerDispatcher({
    getProject: () => p,
    activate: (id, side) => triggered.push([id, side]),
    capturing: () => false,
  });
  const result = dispatch(mute("A", true), "switch", new Map());
  assert.ok(result);
  await result.run();
  assert.deepEqual(triggered, [
    [g1.id, "on"],
    [g2.id, "on"],
  ]);
});

test("syncGroupMembers automatically tracks involved channels and falls back when empty", () => {
  let g = links.createLinkGroup("A");
  g.on = [mute("A", true), mute("B", false)];
  g.off = [mute("A", false), mute("B", true)];
  g = links.syncGroupMembers(g, "A");
  assert.deepEqual(g.members, ["A", "B"]);
  // Removing B's actions automatically removes B from members
  g.on = [mute("A", true)];
  g.off = [mute("A", false)];
  g = links.syncGroupMembers(g, "A");
  assert.deepEqual(g.members, ["A"]);
  // Removing all actions keeps fallback channel so schema stays valid
  g.on = [];
  g.off = [];
  g = links.syncGroupMembers(g, "A");
  assert.deepEqual(g.members, ["A"]);
});

test("relative link groups serialize, validate 2-decimal multipliers, and stop all members at any boundary", () => {
  const p = project();
  const rel = links.createLinkGroup("A", "relative");
  rel.members = ["A", "B", "C"];
  rel.targets = [
    { id: crypto.randomUUID(), kind: "channel.gain", channel: "A", multiplier: 1 },
    { id: crypto.randomUUID(), kind: "channel.gain", channel: "B", multiplier: 0.5 },
    { id: crypto.randomUUID(), kind: "channel.gain", channel: "C", multiplier: -1 },
  ];
  p.linkGroups = [rel];
  assert.deepEqual(parseProject(serializeProject(p)), p);

  // 2-decimal multipliers validate; >2 decimal places or invalid kinds are rejected
  const twoDec = structuredClone(p);
  twoDec.linkGroups[0].targets[1].multiplier = 0.25;
  twoDec.linkGroups[0].targets[2].multiplier = -1.33;
  validateProject(twoDec);
  for (const invalid of [
    {
      ...p,
      linkGroups: [
        {
          ...rel,
          targets: [{ id: "bad", kind: "channel.mute", channel: "A", multiplier: 1 }],
        },
      ],
    },
    {
      ...p,
      linkGroups: [
        {
          ...rel,
          targets: [{ id: "bad", kind: "channel.gain", channel: "A", multiplier: Number.NaN }],
        },
      ],
    },
    {
      ...p,
      linkGroups: [
        {
          ...rel,
          targets: [{ id: "bad", kind: "channel.gain", channel: "A", multiplier: 0.125 }],
        },
      ],
    },
  ]) {
    assert.throws(() => validateProject(invalid));
  }

  const hostState = (gainA, gainB, gainC, gainLimit = false) => ({
    ready: true,
    raw: { channelControls: { gainLimit } },
    channels: new Map([
      ["A", { id: "A", gainDb: gainA, effects: [], sends: [] }],
      ["B", { id: "B", gainDb: gainB, effects: [], sends: [] }],
      ["C", { id: "C", gainDb: gainC, effects: [], sends: [] }],
    ]),
  });

  // Moving A by +4 dB moves B by +2 dB (0.5x) and C by -4 dB (-1x).
  const tracked = new Map();
  const step1 = links.computeRelativeLinkStep(
    p,
    { kind: "channel.gain", channel: "A", value: -6 },
    -10,
    -6,
    hostState(-10, -20, -10),
    tracked,
  );
  assert.equal(step1.sourceValue, -6);
  assert.equal(step1.blocked, false);
  assert.deepEqual(
    step1.updates.map((u) => [u.op.channel, u.value]),
    [
      ["B", -18],
      ["C", -14],
    ],
  );

  // Consecutive delta uses tracked values even before host echoes B/C.
  const step2 = links.computeRelativeLinkStep(
    p,
    { kind: "channel.gain", channel: "A", value: -4 },
    -6,
    -4,
    hostState(-6, -20, -10),
    tracked,
  );
  assert.equal(step2.sourceValue, -4);
  assert.deepEqual(
    step2.updates.map((u) => [u.op.channel, u.value]),
    [
      ["B", -17],
      ["C", -16],
    ],
  );

  // Moving B (0.5x) by +2 dB moves A (1x) by +4 dB and C (-1x) by -4 dB.
  const fromB = links.computeRelativeLinkStep(
    p,
    { kind: "channel.gain", channel: "B", value: -18 },
    -20,
    -18,
    hostState(-10, -20, -10),
  );
  assert.equal(fromB.sourceValue, -18);
  assert.deepEqual(
    fromB.updates.map((u) => [u.op.channel, u.value]),
    [
      ["A", -6],
      ["C", -14],
    ],
  );

  // Group boundary stop: when B (-1 dB, 0.5x) hits 0 dB gainLimit after +2 dB on A,
  // A stops at -8 dB (not 0 dB), B stops at 0 dB, and C stops at -57 dB!
  const stopped = links.computeRelativeLinkStep(
    p,
    { kind: "channel.gain", channel: "A", value: 0 },
    -10,
    0,
    hostState(-10, -1, -55, true),
  );
  assert.equal(stopped.blocked, true);
  assert.equal(stopped.sourceValue, -8);
  assert.deepEqual(
    stopped.updates.map((u) => [u.op.channel, u.value]),
    [
      ["B", 0],
      ["C", -57],
    ],
  );

  // Trying to push A further up when B is already at 0 dB stops everyone completely!
  const halted = links.computeRelativeLinkStep(
    p,
    { kind: "channel.gain", channel: "A", value: -5 },
    -8,
    -5,
    hostState(-8, 0, -57, true),
  );
  assert.equal(halted.blocked, true);
  assert.equal(halted.sourceValue, -8);
  assert.deepEqual(halted.updates, []);
});

test("Ctrl bypass and global link-break disable both toggle and relative link dispatch", async () => {
  const { createMixerDispatcher, createRelativeLinkDispatcher } = await import(
    "../control-surface/mixer/link-dispatch.mjs"
  );
  const p = project();
  const toggleGroup = links.createLinkGroup("A");
  toggleGroup.members = ["A", "B"];
  toggleGroup.on = [mute("A", true), mute("B", true)];
  toggleGroup.off = [mute("A", false), mute("B", false)];
  const relGroup = links.createLinkGroup("A", "relative");
  relGroup.members = ["A", "B"];
  relGroup.targets = [
    { id: "ga", kind: "channel.gain", channel: "A", multiplier: 1 },
    { id: "gb", kind: "channel.gain", channel: "B", multiplier: 1 },
  ];
  p.linkGroups = [toggleGroup, relGroup];

  let disabled = false;
  const triggered = [];
  const state = {
    ready: true,
    raw: {},
    channels: new Map([
      ["A", { id: "A", gainDb: -10, effects: [], sends: [] }],
      ["B", { id: "B", gainDb: -12, effects: [], sends: [] }],
    ]),
  };
  const dispatch = createMixerDispatcher({
    getProject: () => p,
    activate: (id, side) => triggered.push([id, side]),
    capturing: () => false,
    disabled: () => disabled,
  });
  const dispatchRel = createRelativeLinkDispatcher({
    getProject: () => p,
    getState: () => state,
    capturing: () => false,
    disabled: () => disabled,
  });

  // Normal dispatch fires both toggle and relative links
  await dispatch(mute("A", true), "switch")?.run();
  assert.equal(triggered.length, 1);
  assert.equal(
    dispatchRel({ kind: "channel.gain", channel: "A", value: -8 }, -10, -8).updates.length,
    1,
  );

  // Ctrl bypass skips both
  assert.equal(dispatch(mute("A", false), "switch", undefined, { bypassLink: true }), undefined);
  assert.deepEqual(
    dispatchRel({ kind: "channel.gain", channel: "A", value: -6 }, -8, -6, { bypassLink: true }).updates,
    [],
  );

  // Global link-break disables both
  disabled = true;
  assert.equal(dispatch(mute("A", false), "switch"), undefined);
  assert.deepEqual(
    dispatchRel({ kind: "channel.gain", channel: "A", value: -6 }, -8, -6).updates,
    [],
  );
});

test("external link follower propagates plugin parameter deltas, suppresses echoes, and honors link-break", async () => {
  const { createExternalLinkFollower } = await import(
    "../control-surface/mixer/link-dispatch.mjs"
  );
  const p = project();
  const rel = links.createLinkGroup("A", "relative");
  rel.members = ["A", "B"];
  rel.targets = [
    { id: "p1", kind: "effect.primary", channel: "A", instance: "fxA", parameter: "cutoff", multiplier: 1 },
    { id: "p2", kind: "effect.primary", channel: "B", instance: "fxB", parameter: "cutoff", multiplier: 0.5 },
  ];
  p.linkGroups = [rel];

  const makeState = (vA, vB, rev = 1) => ({
    ready: true,
    epoch: 1,
    revision: rev,
    raw: {},
    channels: new Map([
      [
        "A",
        {
          id: "A",
          identity: { name: "A" },
          gainDb: 0,
          effects: [{ instance: "fxA", wet: 1, primaries: [{ id: "cutoff", name: "Cutoff", normalized: vA }] }],
          sends: [],
        },
      ],
      [
        "B",
        {
          id: "B",
          identity: { name: "B" },
          gainDb: 0,
          effects: [{ instance: "fxB", wet: 1, primaries: [{ id: "cutoff", name: "Cutoff", normalized: vB }] }],
          sends: [],
        },
      ],
    ]),
  });

  let state = makeState(0.4, 0.2, 1);
  let listener;
  let disabled = false;
  let owned = false;
  const executed = [];
  const follower = createExternalLinkFollower({
    store: {
      getState: () => state,
      subscribe: (fn) => ((listener = fn), () => {}),
    },
    adapter: {
      capabilities: { primary: true },
      execute: async (op) => {
        executed.push([op.channel, op.value]);
      },
    },
    getProject: () => p,
    disabled: () => disabled,
    isOwnedChange: () => owned,
  });

  const emit = (vA, vB) => {
    const before = state;
    state = makeState(vA, vB, state.revision + 1);
    listener({ before, after: state, reason: "change" });
  };

  // External plugin knob move on A (+0.2) propagates +0.1 (0.5x) to B -> 0.3
  emit(0.6, 0.2);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(executed, [["B", 0.3]]);

  // Echo of B=0.3 from host must NOT trigger a reverse write back to A
  emit(0.6, 0.3);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(executed, [["B", 0.3]]);

  // When global link-break is active, moving A inside plugin does NOT move B
  disabled = true;
  emit(0.8, 0.3);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(executed, [["B", 0.3]]);

  // Owned changes (e.g., Undo/Redo or mixer UI) are ignored by external follower
  disabled = false;
  owned = true;
  emit(0.5, 0.3);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(executed, [["B", 0.3]]);

  follower.dispose();
});

test("relative link groups scale across dB and normalized 0..1 units symmetrically and skip offline effects", () => {
  const p = project();
  const rel = links.createLinkGroup("A", "relative");
  rel.members = ["A", "B"];
  rel.targets = [
    { id: "ga", kind: "channel.gain", channel: "A", multiplier: 1 },
    { id: "gb", kind: "channel.gain", channel: "B", multiplier: 1 },
    { id: "px", kind: "effect.primary", channel: "B", instance: "fxB", parameter: "p1", multiplier: 2 },
  ];
  p.linkGroups = [rel];

  const makeState = (gainA, gainB, norm, { gainLimit = false, offline = false } = {}) => ({
    ready: true,
    raw: { channelControls: { gainLimit } },
    channels: new Map([
      ["A", { id: "A", gainDb: gainA, effects: [], sends: [] }],
      [
        "B",
        {
          id: "B",
          gainDb: gainB,
          effects: [
            {
              instance: "fxB",
              offline,
              wet: 1,
              primaries: [{ id: "p1", name: "Suppression", normalized: norm }],
            },
          ],
          sends: [],
        },
      ],
    ]),
  });

  // Moving A gain by +6 dB (out of 72 dB span) moves B gain by +6 dB (same dB unit)
  // and moves fxB primary (multiplier 2x) by (6 / 72) * 2 = +1/6 (~0.166667), NOT +12!
  const stepUp = links.computeRelativeLinkStep(
    p,
    { kind: "channel.gain", channel: "A", value: -4 },
    -10,
    -4,
    makeState(-10, -10, 0.3),
  );
  assert.equal(stepUp.blocked, false);
  assert.equal(stepUp.sourceValue, -4);
  const bGain = stepUp.updates.find((u) => u.op.kind === "channel.gain");
  const bFx = stepUp.updates.find((u) => u.op.kind === "effect.primary");
  assert.equal(bGain?.value, -4);
  assert.ok(Math.abs(bFx.value - (0.3 + 1 / 6)) < 1e-5, `expected ~0.466667, got ${bFx?.value}`);

  // Inverse: moving fxB primary back by -1/6 moves both gains back by -6 dB
  const stepBack = links.computeRelativeLinkStep(
    p,
    { kind: "effect.primary", channel: "B", instance: "fxB", parameter: "p1", value: 0.3 },
    0.3 + 1 / 6,
    0.3,
    makeState(-4, -4, 0.3 + 1 / 6),
  );
  assert.equal(stepBack.blocked, false);
  assert.ok(Math.abs(stepBack.updates.find((u) => u.op.channel === "A").value - -10) < 1e-4);
  assert.ok(Math.abs(stepBack.updates.find((u) => u.op.channel === "B").value - -10) < 1e-4);

  // Offline effect must be skipped so it neither blocks nor emits failing writes
  const offlineStep = links.computeRelativeLinkStep(
    p,
    { kind: "channel.gain", channel: "A", value: 0 },
    -10,
    0,
    makeState(-10, -10, 1.0, { offline: true }),
  );
  assert.equal(offlineStep.blocked, false);
  assert.equal(offlineStep.sourceValue, 0);
  assert.deepEqual(
    offlineStep.updates.map((u) => [u.op.kind, u.value]),
    [["channel.gain", 0]],
  );
});

test("external link follower keeps propagating rapid moves under actionHistory.runUntracked and suppresses quantized/intermediate echoes", async () => {
  const { createExternalLinkFollower } = await import(
    "../control-surface/mixer/link-dispatch.mjs"
  );
  const { createActionHistory } = await import(
    "../control-surface/operations/history.mjs"
  );

  const p = project();
  const rel = links.createLinkGroup("A", "relative");
  rel.members = ["A", "B"];
  rel.targets = [
    { id: "p1", kind: "effect.primary", channel: "A", instance: "fxA", parameter: "cutoff", multiplier: 1 },
    { id: "p2", kind: "effect.primary", channel: "B", instance: "fxB", parameter: "cutoff", multiplier: 1 },
  ];
  p.linkGroups = [rel];

  const makeState = (vA, vB, rev = 1) => ({
    ready: true,
    epoch: 1,
    revision: rev,
    raw: {},
    channels: new Map([
      [
        "A",
        {
          id: "A",
          identity: { id: 1, chain_uuid: "A", name: "A", channel_mode: 2, inputs: [] },
          gainDb: 0,
          muted: false,
          solo: false,
          soloSafe: false,
          hidden: false,
          phase: 0,
          fxBypass: false,
          alignRight: false,
          effects: [
            {
              instance: "fxA",
              bypass: false,
              offline: false,
              wet: 1,
              identity: { instance: 10 },
              primaries: [{ id: "cutoff", name: "Cutoff", normalized: vA, metadata: { step: 0.01, minimum: 0, maximum: 1 } }],
            },
          ],
          sends: [],
        },
      ],
      [
        "B",
        {
          id: "B",
          identity: { id: 2, chain_uuid: "B", name: "B", channel_mode: 2, inputs: [] },
          gainDb: 0,
          muted: false,
          solo: false,
          soloSafe: false,
          hidden: false,
          phase: 0,
          fxBypass: false,
          alignRight: false,
          effects: [
            {
              instance: "fxB",
              bypass: false,
              offline: false,
              wet: 1,
              identity: { instance: 20 },
              primaries: [{ id: "cutoff", name: "Cutoff", normalized: vB, metadata: { step: 0.01, minimum: 0, maximum: 1 } }],
            },
          ],
          sends: [],
        },
      ],
    ]),
  });

  let state = makeState(0.2, 0.1, 1);
  const listeners = new Set();
  const store = {
    getState: () => state,
    subscribe: (fn) => (listeners.add(fn), () => listeners.delete(fn)),
  };
  const emit = (vA, vB, hostEvent = { type: "primary" }) => {
    const before = state;
    state = makeState(vA, vB, state.revision + 1);
    for (const fn of [...listeners]) fn({ before, after: state, reason: "change", hostEvent });
  };

  const writes = [];
  const adapter = {
    capabilities: { primary: true },
    bridge: { history: { undo: async () => {}, redo: async () => {} } },
    beginEdit: async () => {},
    endEdit: async () => {},
    execute: async (op) => {
      writes.push([op.channel, op.value]);
      // Simulate async host broadcast arriving 15ms later, quantized to 0.01 step!
      const quantized = Math.round(op.value * 100) / 100;
      setTimeout(() => {
        if (op.channel === "B") emit(state.channels.get("A").effects[0].primaries[0].normalized, quantized);
        else emit(quantized, state.channels.get("B").effects[0].primaries[0].normalized);
      }, 15);
    },
  };

  const history = createActionHistory({
    adapter,
    store,
    getProject: () => p,
    commitProject: () => {},
  });

  const follower = createExternalLinkFollower({
    store,
    adapter,
    getProject: () => p,
    runWrite: history.runUntracked,
    isOwnedChange: history.isOwnedChange,
  });

  // Simulate rapid continuous drag on plugin A while B's async writes are in flight!
  emit(0.243, 0.1);
  await new Promise((r) => setTimeout(r, 4));
  emit(0.312, state.channels.get("B").effects[0].primaries[0].normalized);
  await new Promise((r) => setTimeout(r, 4));
  emit(0.456, state.channels.get("B").effects[0].primaries[0].normalized);
  await new Promise((r) => setTimeout(r, 4));
  emit(0.604, state.channels.get("B").effects[0].primaries[0].normalized);

  // Wait for async writes and echoes to settle
  await new Promise((r) => setTimeout(r, 80));

  // B must track the full +0.404 delta (from 0.10 to ~0.50), NOT stall after the first tiny step!
  const finalB = state.channels.get("B").effects[0].primaries[0].normalized;
  assert.ok(Math.abs(finalB - 0.5) <= 0.02, `expected B near 0.50, got ${finalB} (writes=${JSON.stringify(writes)})`);

  // Quantized echoes from B must NEVER feed back and write to A!
  assert.deepEqual(
    writes.filter(([ch]) => ch === "A"),
    [],
    `unexpected feedback writes back to A: ${JSON.stringify(writes)}`,
  );

  // After settling, user dragging B down by -0.10 must immediately drive A down by -0.10!
  const aBefore = state.channels.get("A").effects[0].primaries[0].normalized;
  emit(aBefore, finalB - 0.1);
  await new Promise((r) => setTimeout(r, 40));
  const aAfter = state.channels.get("A").effects[0].primaries[0].normalized;
  assert.ok(Math.abs(aAfter - (aBefore - 0.1)) <= 0.02, `expected A to follow B down to ${aBefore - 0.1}, got ${aAfter}`);

  // Suppressing a mixer-initiated peer write prevents late post-gesture broadcasts from bouncing back
  const writesBefore = writes.length;
  follower.suppressEcho(
    { kind: "effect.primary", channel: "B", instance: "fxB", parameter: "cutoff", value: 0.48 },
    state.channels.get("B").effects[0].primaries[0].normalized,
  );
  emit(state.channels.get("A").effects[0].primaries[0].normalized, 0.48);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(writes.length, writesBefore, "suppressed post-gesture peer broadcast must not bounce back");

  follower.dispose();
  history.dispose();
});

test("late peer effect.primary broadcast during a mixer fader gesture does not kill liveEdit or suspend history", async () => {
  const { createActionHistory } = await import(
    "../control-surface/operations/history.mjs"
  );

  const p = project();
  const makeState = (gainA, primaryB, rev = 1) => ({
    ready: true,
    epoch: 1,
    revision: rev,
    raw: {},
    channels: new Map([
      [
        "A",
        {
          id: "A",
          identity: { id: 1, chain_uuid: "A", name: "A", channel_mode: 2, inputs: [] },
          gainDb: gainA,
          muted: false,
          solo: false,
          soloSafe: false,
          hidden: false,
          phase: 0,
          fxBypass: false,
          alignRight: false,
          effects: [],
          sends: [],
        },
      ],
      [
        "B",
        {
          id: "B",
          identity: { id: 2, chain_uuid: "B", name: "B", channel_mode: 2, inputs: [] },
          gainDb: 0,
          muted: false,
          solo: false,
          soloSafe: false,
          hidden: false,
          phase: 0,
          fxBypass: false,
          alignRight: false,
          effects: [
            {
              instance: "fxB",
              bypass: false,
              offline: false,
              wet: 1,
              identity: { instance: 20 },
              primaries: [{ id: "p1", name: "P1", normalized: primaryB, metadata: { step: 0.01, minimum: 0, maximum: 1 } }],
            },
          ],
          sends: [],
        },
      ],
    ]),
  });

  let state = makeState(-10, 0.3, 1);
  const listeners = new Set();
  const store = {
    getState: () => state,
    subscribe: (fn) => (listeners.add(fn), () => listeners.delete(fn)),
  };
  const emit = (gainA, primaryB, hostEvent) => {
    const before = state;
    state = makeState(gainA, primaryB, state.revision + 1);
    for (const fn of [...listeners]) fn({ before, after: state, reason: "change", hostEvent });
  };

  let primaryCalls = 0;
  let releaseGain2;
  const gain2Ready = new Promise((r) => (releaseGain2 = r));
  const executedGains = [];
  const adapter = {
    capabilities: { primary: true },
    bridge: { history: { undo: async () => {}, redo: async () => {} } },
    beginEdit: async () => {},
    endEdit: async () => {},
    execute: async (op) => {
      if (op.kind === "effect.primary") {
        primaryCalls++;
        // First emit an initial quantized value, then a second settled broadcast 20ms later
        // while the gesture has moved on to the next channel.gain write!
        setTimeout(() => emit(state.channels.get("A").gainDb, op.value - 0.005, { type: "primary" }), 2);
        setTimeout(() => emit(state.channels.get("A").gainDb, op.value, { type: "primary" }), 25);
        return;
      }
      if (op.kind === "channel.gain") {
        executedGains.push(op.value);
        if (executedGains.length === 2) {
          // Hold confirmation of gain #2 until AFTER the late primary broadcast fires
          await gain2Ready;
        }
        emit(op.value, state.channels.get("B").effects[0].primaries[0].normalized, { type: "channel", field: "gainDb" });
      }
    },
  };

  const history = createActionHistory({
    adapter,
    store,
    getProject: () => p,
    commitProject: () => {},
  });

  const gesture = history.beginGesture();
  gesture.write((edit) => edit.operation({ id: "mixer", kind: "channel.gain", channel: "A", value: -9 }), "gain:A");
  gesture.write(
    (edit) => edit.operation({ id: "link", kind: "effect.primary", channel: "B", instance: "fxB", parameter: "p1", value: 0.35 }),
    "rel:fxB",
  );
  // Wait for gain #1 and primary #1 (first echo) to finish, then queue gain #2
  await new Promise((r) => setTimeout(r, 12));
  gesture.write((edit) => edit.operation({ id: "mixer", kind: "channel.gain", channel: "A", value: -8 }), "gain:A");
  // Wait past the 25ms late primary broadcast, then release gain #2
  await new Promise((r) => setTimeout(r, 30));
  releaseGain2();
  await new Promise((r) => setTimeout(r, 10));
  // Queue gain #3 to prove the gesture stayed alive!
  gesture.write((edit) => edit.operation({ id: "mixer", kind: "channel.gain", channel: "A", value: -7 }), "gain:A");
  await gesture.finish();

  assert.equal(history.getStatus().disabled, false, "history must not suspend on late in-gesture primary broadcast");
  assert.deepEqual(executedGains, [-9, -8, -7], "gesture must stay alive for subsequent gain writes");
  assert.equal(primaryCalls, 1);

  history.dispose();
});

test("disabled link groups round-trip and are skipped by state and value link matching", () => {
  const p = project();
  const stateGroup = links.createLinkGroup("A");
  stateGroup.members = ["A", "B"];
  stateGroup.enabled = false;
  stateGroup.on = [mute("A", true), mute("B", true)];
  stateGroup.off = [mute("A", false), mute("B", false)];

  const valueGroup = links.createLinkGroup("A", "relative");
  valueGroup.members = ["A", "B"];
  valueGroup.enabled = false;
  valueGroup.targets = [
    { id: crypto.randomUUID(), kind: "channel.gain", channel: "A", multiplier: 1 },
    { id: crypto.randomUUID(), kind: "channel.gain", channel: "B", multiplier: 1 },
  ];

  p.linkGroups = [stateGroup, valueGroup];
  assert.deepEqual(parseProject(serializeProject(p)), p);
  assert.throws(() =>
    validateProject({ ...p, linkGroups: [{ ...stateGroup, enabled: "no" }] }),
  );

  // Disabled state link is not matched.
  assert.equal(
    links.matchLinkSide(
      stateGroup,
      { kind: "channel.mute", channel: "A", value: true },
      "switch",
    ),
    undefined,
  );
  // Disabled value link yields no relative follow-up operations.
  const hostState = {
    ready: true,
    channels: new Map([
      ["A", { id: "A", identity: { id: 1, name: "A" }, gainDb: -6, effects: [], sends: [] }],
      ["B", { id: "B", identity: { id: 2, name: "B" }, gainDb: -6, effects: [], sends: [] }],
    ]),
  };
  assert.deepEqual(
    links.computeRelativeLinkStep(
      p,
      { kind: "channel.gain", channel: "A" },
      -12,
      -6,
      hostState,
    ).updates,
    [],
  );

  // Re-enabling restores matching for both state and value link groups.
  delete stateGroup.enabled;
  delete valueGroup.enabled;
  assert.equal(
    links.matchLinkSide(
      stateGroup,
      { kind: "channel.mute", channel: "A", value: true },
      "switch",
    ),
    "on",
  );
  assert.equal(
    links.computeRelativeLinkStep(
      p,
      { kind: "channel.gain", channel: "A" },
      -12,
      -6,
      hostState,
    ).updates.length,
    1,
  );
});
