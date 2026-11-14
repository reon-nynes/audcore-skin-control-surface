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
