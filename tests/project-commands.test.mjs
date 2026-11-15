import test from "node:test";
import assert from "node:assert/strict";
import * as commands from "../control-surface/project/commands.mjs";
test("save flushes embedded data before native save; open and new load afterward", async () => {
  const calls = [],
    api = commands.createProjectCommands({
      document: {
        save: async () => calls.push("save"),
        open: async () => calls.push("open"),
        new: async () => calls.push("new"),
      },
      flush: async () => calls.push("flush"),
      load: async () => calls.push("load"),
    });
  await api.run("save");
  await api.run("open");
  await api.run("new");
  assert.deepEqual(calls, [
    "flush",
    "save",
    "flush",
    "open",
    "load",
    "flush",
    "new",
    "load",
  ]);
});
test("a failed native open never loads another surface and repeated requests share one operation", async () => {
  let finish,
    count = 0;
  const api = commands.createProjectCommands({
    document: {
      open: () => {
        count++;
        return new Promise((r, j) => (finish = j));
      },
    },
    flush: async () => {},
    load: async () => {
      throw Error("must not load");
    },
  });
  const first = api.run("open"),
    second = api.run("open");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(count, 1);
  finish(Error("cancel"));
  await assert.rejects(first, /cancel/);
  await assert.rejects(second, /cancel/);
});
