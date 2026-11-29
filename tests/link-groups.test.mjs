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
