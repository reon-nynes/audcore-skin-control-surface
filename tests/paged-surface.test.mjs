import test from "node:test";
import assert from "node:assert/strict";
import { createProject, createButton } from "../control-surface/project/model.mjs";
import { parseProject, serializeProject } from "../control-surface/project/codec.mjs";

test("legacy sparse overflow migrates whole buttons into reachable pages with instant timings", () => {
  const old = createProject({ channels: new Map() });
  old.version = 1;
  delete old.pages;
  old.panel.rows = 2;
  old.buttons = [0, 65535].map(row => ({ ...createButton(), row, column: 0, rowSpan: 3 }));
  old.buttons[1].actions.push({id:"gain",kind:"channel.gain",channel:"music",value:-6});
  const migrated = parseProject(JSON.stringify(old));
  assert.equal(migrated.version, 2);
  assert.equal(migrated.panel.rows, 3);
  assert.equal(migrated.pages.length, 2);
  assert.notEqual(migrated.buttons[0].pageId, migrated.buttons[1].pageId);
  assert.equal(migrated.buttons[1].actions[0].durationMs, 0);
  assert.deepEqual(parseProject(serializeProject(migrated)), migrated);
  migrated.buttons[1].pageId = "missing";
  assert.throws(() => serializeProject(migrated), /page/i);
});
