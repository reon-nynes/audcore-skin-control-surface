import test from "node:test";
import assert from "node:assert/strict";
import { state } from "./helpers/host.mjs";
import { createExecutor } from "../control-surface/operations/executor.mjs";
import {
  createProject,
  createButton,
} from "../control-surface/project/model.mjs";
function setup(type = "normal") {
  let host = state(),
    project = createProject(host),
    listener;
  const calls = [],
    errors = [],
    groups = [];
  const b = createButton(type);
  const c = [...host.channels.values()][1];
  const op = { id: "x", kind: "channel.mute", channel: c.id, value: true };
  if (type === "toggle") {
    b.on = [op];
    b.off = [{ ...op, id: "y", value: false }];
  } else b.actions = [op];
  project.buttons = [b];
  let execute = async (op, target) =>
    calls.push([op.value, target.channel?.identity.id]);
  const executor = createExecutor({
    adapter: {
      capabilities: {},
      execute: (...args) => execute(...args),
      beginEdit: async () => groups.push("begin"),
      endEdit: async () => groups.push("end"),
    },
    store: {
      getState: () => host,
      subscribe: (f) => ((listener = f), () => {}),
    },
    getProject: () => project,
    commitProject: (p) => (project = p),
    onError: (e) => errors.push(e),
  });
  return {
    executor,
    b,
    c,
    calls,
    groups,
    errors,
    project: () => project,
    host,
    execute: (f) => (execute = f),
    replaceHost: () => {
      const before = host;
      host = { ...host, epoch: 2 };
      listener({ before, after: host, reason: "snapshot" });
    },
  };
}
test("repeated normal presses all run and toggles alternate in queue order", async () => {
  const s = setup();
  await Promise.all([s.executor.press(s.b.id), s.executor.press(s.b.id)]);
  assert.deepEqual(s.calls, [
    [true, 1],
    [true, 1],
  ]);
  const t = setup("toggle");
  await Promise.all([t.executor.press(t.b.id), t.executor.press(t.b.id)]);
  assert.deepEqual(t.calls, [
    [true, 1],
    [false, 1],
  ]);
  assert.equal(t.project().buttons[0].state, false);
});
test("press bundles all operations and closes native group even after failure", async () => {
  const s = setup("toggle");
  s.b.on.push({ ...s.b.on[0], id: "second", value: false });
  await s.executor.press(s.b.id);
  assert.deepEqual(s.groups, ["begin", "end"]);
  s.execute(async () => {
    throw Error("rejected");
  });
  await assert.rejects(s.executor.press(s.b.id));
  assert.deepEqual(s.groups, ["begin", "end", "begin", "end"]);
});
test("missing later target fails preflight before any operation", async () => {
  const s = setup();
  s.b.actions.push({
    id: "bad",
    kind: "effect.bypass",
    channel: s.c.id,
    instance: "missing",
    value: true,
  });
  await assert.rejects(s.executor.press(s.b.id), /effect/i);
  assert.equal(s.calls.length, 0);
});
test("mid-list failure reports applied prefix and never commits toggle latch", async () => {
  const s = setup("toggle");
  s.b.on.push({ ...s.b.on[0], id: "second", value: false });
  let n = 0;
  s.execute(async () => {
    if (++n === 2) throw Error("native failed");
  });
  await assert.rejects(
    s.executor.press(s.b.id),
    (e) => e.applied === 1 && e.total === 2,
  );
  assert.equal(s.project().buttons[0].state, false);
});
test("epoch changes cancel queued presses and prevent latch after an in-flight call", async () => {
  const s = setup("toggle");
  let release;
  s.execute(() => new Promise((r) => (release = r)));
  const one = s.executor.press(s.b.id),
    two = s.executor.press(s.b.id);
  await new Promise((r) => setImmediate(r));
  s.replaceHost();
  release();
  const results = await Promise.allSettled([one, two]);
  assert.ok(results.every((r) => r.status === "rejected"));
  assert.equal(s.project().buttons[0].state, false);
});
test("reapplying an explicit group side executes rows without advancing the surface toggle",async()=>{
  const s=setup("toggle");
  const group={...s.b,id:"link",members:[s.c.id],state:true};
  s.project().linkGroups.push(group);
  await s.executor.activateLink(group.id,"on");
  await s.executor.activateLink(group.id,"on");
  await s.executor.press(s.b.id);
  assert.deepEqual(s.calls.map(([value])=>value),[true,true,true]);
  await s.executor.activateLink(group.id,"off");
  assert.equal(s.project().buttons[0].state,true);
  assert.equal(s.project().linkGroups[0].state,false);
});
test("cancel fences a host write waiting inside a history edit",async()=>{
 const s=setup("toggle");
 const p=s.project();p.linkGroups=[{...s.b,id:"group"}];
 let release,entered;const pending=new Promise(r=>entered=r);let calls=0;
 const ex=createExecutor({adapter:{capabilities:{}},store:{getState:()=>s.host,subscribe:()=>()=>{}},getProject:()=>p,commitProject(){},
   actionHistory:{runEdit:run=>run({operation:async(op,owned)=>{entered();await new Promise(r=>release=r);if(owned())calls++;},project(){}})}});
 const playing=ex.activateLink("group","on");await pending;ex.cancel("Native mixer links");release();
 await assert.rejects(playing);assert.equal(calls,0);ex.dispose();
});
test("an older immediate activation cannot replace a newer timed latch",async()=>{
 const s=setup("toggle"), group={...s.b,id:"group",off:s.b.off.map(row=>({...row,delayMs:25}))};
 s.project().linkGroups.push(group);
 let started,release;const entered=new Promise(resolve=>{started=resolve;});
 s.execute(async op=>{if(op.value){started();await new Promise(resolve=>release=resolve);}});
 const first=s.executor.activateLink(group.id,"on");await entered;
 const second=s.executor.activateLink(group.id,"off");release();await Promise.all([first,second]);
 assert.equal(s.project().linkGroups[0].state,false);
});
