import test from "node:test";
import assert from "node:assert/strict";
import {
  startSurface,
  createResourceScope,
} from "../control-surface/host/startup.mjs";
test("startup presents only after the actual render frame and cleans up once", async () => {
  const calls = [];
  let release;
  const frame = new Promise((r) => (release = r));
  let ready = false,
    notify;
  const store = {
    start: async () => {
      ready = true;
      notify?.({ after: { ready: true } });
    },
    getState: () => ({ ready }),
    subscribe: (f) => ((notify = f), () => calls.push("unlisten")),
    stop: () => calls.push("stop"),
  };
  const adapter = {
    window: {
      requiresStartup: () => true,
      showUnderCover: () => calls.push("cover"),
      presentFrame: () => calls.push("present"),
      startupFailed: () => calls.push("failed"),
    },
  };
  const pending = startSurface({
    adapter,
    store,
    renderFirstFrame: () => frame,
  });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls, ["cover"]);
  release();
  const stop = await pending;
  assert.ok(calls.includes("present"));
  stop();
  stop();
  assert.equal(calls.filter((x) => x === "stop").length, 1);
});
test("startup failure reports native cover failure and releases store", async () => {
  let failed = 0,
    stopped = 0;
  await assert.rejects(
    startSurface({
      adapter: {
        window: {
          requiresStartup: () => true,
          showUnderCover() {},
          startupFailed() {
            failed++;
          },
        },
      },
      store: {
        start: async () => {
          throw Error("bridge");
        },
        stop() {
          stopped++;
        },
      },
      renderFirstFrame: async () => {},
    }),
    /bridge/,
  );
  assert.equal(failed, 1);
  assert.equal(stopped, 1);
});
test("resource cleanup awaits asynchronous meter disposers and closes late subscriptions", async () => {
  let stopped = 0;
  const resources = createResourceScope();
  await resources.add(Promise.resolve(() => stopped++));
  resources.dispose();
  resources.dispose();
  await resources.add(Promise.resolve(() => stopped++));
  assert.equal(stopped, 2);
});
