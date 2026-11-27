import assert from "node:assert/strict";
import test from "node:test";
import * as scheduling from "../control-surface/operations/executor.mjs";
import {
  createButton,
  createProject,
} from "../control-surface/project/model.mjs";
import { state } from "./helpers/host.mjs";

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
