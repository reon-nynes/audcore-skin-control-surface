import assert from "node:assert/strict";
import test from "node:test";
import * as scheduling from "../control-surface/operations/executor.mjs";
import {
  createButton,
  createProject,
} from "../control-surface/project/model.mjs";
import { state } from "./helpers/host.mjs";
import { createScheduler } from "../control-surface/operations/scheduler.mjs";
import { curveProgress } from "../control-surface/operations/timing.mjs";

function rig(beforeWrite = async () => {}) {
  let ms = 0, wake;
  const values = new Map(), writes = [];
  const scheduler = createScheduler({
    now: () => ms,
    wakeAfter: (_, callback) => {
      wake = callback;
      return () => { wake = undefined; };
    },
    read: op => values.get(op.channel) ?? 0,
    runBatch: (_, run) => run(async (op, owned) => {
      await beforeWrite(op);
      if (!owned()) return;
      values.set(op.channel, op.value);
      writes.push([ms, op.channel, op.value]);
    }),
  });
  return { scheduler, values, writes,
    press: ops => scheduler.start(ops, ms),
    async at(time) {
      ms = time;
      wake?.();
      await new Promise(resolve => setImmediate(resolve));
    },
  };
}
const ramp = (channel, value, durationMs, delayMs = 0) =>
  ({ id: channel, kind: "channel.gain", channel, value, durationMs, delayMs });

test("a delayed replacement snapshots the old fade and leaves other deadlines intact", async () => {
  const r = rig();
  const first = r.press([ramp("music", -20, 200), ramp("voice", -12, 200)]);
  await r.at(0);
  await r.at(50);
  const second = r.press([ramp("music", 0, 100, 50)]);
  await r.at(100);
  assert.equal(r.values.get("music"), -10);
  await r.at(150);
  assert.equal(r.values.get("music"), -5);
  assert.equal(r.values.get("voice"), -9);
  await r.at(200);
  assert.equal(r.values.get("voice"), -12);
  assert.equal(r.values.get("music"), 0);
  assert.equal((await first).superseded, 1);
  assert.equal((await second).applied, 1);
});

test("a slow acknowledgement skips obsolete samples and preserves exact endpoints", async () => {
  const held = Promise.withResolvers();
  const r = rig(() => held.promise);
  const result = r.press([ramp("music", -12, 200)]);
  await r.at(0);
  await r.at(50);
  await r.at(190);
  held.resolve();
  await new Promise(resolve => setImmediate(resolve));
  await r.at(250);
  assert.equal((await result).applied, 1);
  assert.deepEqual(r.writes.map(w => w[2]), [-3, -12]);
});

test("curve shapes have fixed endpoints and distinct quarter-time values", () => {
  for (const [curve, quarter] of Object.entries({
    linear: 0.25, "ease-in": 0.0625, "ease-out": 0.4375, "s-curve": 0.15625,
  })) {
    assert.equal(curveProgress(curve, -1), 0);
    assert.equal(curveProgress(curve, 0.25), quarter);
    assert.equal(curveProgress(curve, 2), 1);
  }
});

test("Music manual takeover cancels its delayed handoff while Voice reaches its endpoint", async () => {
  const host = state(),
    project = createProject(host);
  const [music, voice] = [...host.channels.keys()];
  for (const id of [music, voice]) host.channels.get(id).gainDb = 0;
  const a = createButton(),
    b = createButton();
  const gain = (channel, value, delayMs = 0) => ({
    id: channel,
    kind: "channel.gain",
    channel,
    value,
    delayMs,
    durationMs: 200,
  });
  a.actions = [gain(music, -12), gain(voice, -8)];
  b.actions = [gain(music, 0, 100)];
  project.buttons = [a, b];
  let time = 0,
    wake;
  const executor = scheduling.createExecutor({
    getProject: () => project,
    store: { getState: () => host, subscribe: () => () => {} },
    adapter: {
      capabilities: {},
      execute: async (op) => {
        host.channels.get(op.channel).gainDb = op.value;
      },
    },
    now: () => time,
    wakeAfter: (_ms, cb) => {
      wake = cb;
      return () => {
        wake = undefined;
      };
    },
  });
  const advance = async (ms) => {
    time = ms;
    wake?.();
    await new Promise((r) => setImmediate(r));
  };
  const first = executor.press(a.id);
  await advance(0);
  await advance(100);
  assert.equal(host.channels.get(music).gainDb, -6);
  const second = executor.press(b.id);
  await advance(150);
  executor.takeManual({ kind: "channel.gain", channel: music });
  host.channels.get(music).gainDb = -3;
  await advance(200);
  await Promise.all([first, second]);
  assert.equal(host.channels.get(music).gainDb, -3);
  assert.equal(host.channels.get(voice).gainDb, -8);
  executor.dispose();
});

test("a late native write cannot reverse a manual move on its target", async () => {
  let host=state(), publish, release, entered;
  const project=createProject(host), b=createButton();
  const [channel]=host.channels.keys();
  const op={id:"g",kind:"channel.gain",channel,value:-12,delayMs:1};
  b.actions=[op];project.buttons=[b];
  const started=new Promise(r=>entered=r), held=new Promise(r=>release=r);
  const change=value=>{
    const before=host;
    host=structuredClone(host);
    host.channels.get(channel).gainDb=value;
    publish({before,after:host,reason:"change"});
  };
  const executor=scheduling.createExecutor({getProject:()=>project,
    store:{getState:()=>host,subscribe:f=>{publish=f;return ()=>{}}},
    adapter:{capabilities:{},execute:async operation=>{
      if(operation.value===-12){entered();await held;}
      change(operation.value);
    }}});
  const press=executor.press(b.id);
  await started;
  change(-3);
  release();
  await press;
  assert.equal(host.channels.get(channel).gainDb,-3);
  executor.dispose();
});

test("cancelButton immediately cancels pending long-delay and long-animation ops", async () => {
  const host = state(),
    project = createProject(host);
  const [music] = [...host.channels.keys()];
  host.channels.get(music).gainDb = 0;
  const btn = createButton();
  btn.actions = [
    {
      id: "g1",
      kind: "channel.gain",
      channel: music,
      value: -24,
      delayMs: 5000,
      durationMs: 10000,
    },
  ];
  project.buttons = [btn];
  let time = 0,
    wake;
  const writes = [];
  const executor = scheduling.createExecutor({
    getProject: () => project,
    store: { getState: () => host, subscribe: () => () => {} },
    adapter: {
      capabilities: {},
      execute: async (op) => {
        writes.push([time, op.value]);
        host.channels.get(op.channel).gainDb = op.value;
      },
    },
    now: () => time,
    wakeAfter: (_ms, cb) => {
      wake = cb;
      return () => {
        wake = undefined;
      };
    },
  });
  const advance = async (ms) => {
    time = ms;
    wake?.();
    await new Promise((r) => setImmediate(r));
  };
  const pending = executor.press(btn.id);
  await advance(1000);
  assert.equal(writes.length, 0);
  // Editing the button cancels its pending delayed ramp immediately.
  executor.cancelButton(btn.id);
  const res = await pending;
  assert.equal(res.applied, 0);
  await advance(6000);
  await advance(20000);
  assert.equal(writes.length, 0);
  assert.equal(host.channels.get(music).gainDb, 0);
  executor.dispose();
});

test("long ramps deduplicate negligible intermediate writes while preserving exact endpoints", async () => {
  const r = rig();
  // 1 dB ramp over 10000 ms: 16 ms ticks change gain by 0.0016 dB (< 0.01 dB threshold).
  const done = r.press([ramp("music", -1, 10000)]);
  await r.at(0);
  for (let t = 16; t <= 160; t += 16) await r.at(t);
  // Fewer writes than ticks because tiny sub-0.01 dB steps are coalesced.
  assert.ok(r.writes.length < 10, `expected deduplicated writes, got ${r.writes.length}`);
  await r.at(10000);
  assert.equal((await done).applied, 1);
  assert.equal(r.values.get("music"), -1);
  assert.equal(r.writes.at(-1)[2], -1);
});
