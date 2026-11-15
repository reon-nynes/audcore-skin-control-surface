import test from "node:test";
import assert from "node:assert/strict";
import { createFileActions } from "../control-surface/ui/files.mjs";
import { createProject } from "../control-surface/project/model.mjs";
test("invalid import preserves current surface and a valid file changes only surface state", async () => {
  const initial = createProject({ channels: new Map() });
  let project = initial,
    replaced = 0;
  const files = createFileActions({
    getProject: () => project,
    replaceProject: (p) => {
      project = p;
      replaced++;
    },
  });
  await assert.rejects(
    files.importFile({
      size: 20,
      name: "bad.audctl",
      text: async () => "{invalid",
    }),
  );
  assert.equal(project, initial);
  const next = { ...initial, name: "Loaded" };
  await files.importFile({
    size: 100,
    name: "loaded.audctl",
    text: async () => JSON.stringify(next),
  });
  assert.equal(replaced, 1);
  assert.equal(project.name, "Loaded");
});
test("export asks the save picker and commits the selected file without a download", async () => {
  const project = createProject({ channels: new Map() }),
    calls = [];
  project.name = "A/B";
  const files = createFileActions({
    getProject: () => project,
    replaceProject() {},
    savePicker: async (options) => {
      calls.push(options.suggestedName);
      return {
        name: "selected.audctl",
        createWritable: async () => ({
          write: async (text) => calls.push(JSON.parse(text).id),
          close: async () => calls.push("close"),
        }),
      };
    },
    onSaved: (name, id) => calls.push([name, id]),
  });
  await files.exportProject();
  assert.deepEqual(calls, [
    "A_B.audctl",
    project.id,
    "close",
    ["selected.audctl", project.id],
  ]);
});
test("save picker cancellation is silent and write failure aborts before reporting", async () => {
  const project = createProject({ channels: new Map() });
  const cancelled = createFileActions({
    getProject: () => project,
    savePicker: async () => {
      throw Object.assign(Error("cancel"), { name: "AbortError" });
    },
  });
  assert.equal(await cancelled.exportProject(), null);
  let aborted = false,
    closed = false;
  const failed = createFileActions({
    getProject: () => project,
    savePicker: async () => ({
      createWritable: async () => ({
        write: async () => {
          throw Error("disk full");
        },
        abort: async () => (aborted = true),
        close: async () => (closed = true),
      }),
    }),
  });
  await assert.rejects(failed.exportProject(), /disk full/);
  assert.equal(aborted, true);
  assert.equal(closed, false);
});
