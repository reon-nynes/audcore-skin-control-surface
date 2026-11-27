import test from "node:test";
import assert from "node:assert/strict";
import {
  createProject,
  createButton,
} from "../control-surface/project/model.mjs";
import {
  parseProject,
  serializeProject,
} from "../control-surface/project/codec.mjs";

test("legacy sparse overflow migrates whole buttons into reachable pages with instant timings", () => {
  const old = createProject({ channels: new Map() });
  old.version = 1;
  delete old.pages;
  old.panel.rows = 2;
  old.buttons = [0, 65535].map((row) => ({
    ...createButton(),
    row,
    column: 0,
    rowSpan: 3,
  }));
  old.buttons[1].actions.push({
    id: "gain",
    kind: "channel.gain",
    channel: "music",
    value: -6,
  });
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

test("v2 imports reject tiles outside their page and missing row counts", () => {
  const p = createProject({ channels: new Map() });
  p.buttons = [{ ...createButton(), row: p.panel.rows, column: 0 }];
  assert.throws(() => parseProject(JSON.stringify(p)), /page/i);
  p.buttons = [];
  delete p.panel.rows;
  assert.throws(() => parseProject(JSON.stringify(p)), /row|dimension/i);
});

import * as pages from "../control-surface/project/pages.mjs";
test("moving a tile or changing its span only affects its page and cannot create extra rows", () => {
  const p = createProject({ channels: new Map() });
  p.panel.rows = 2;
  p.pages.push({ id: "two", name: "2" });
  const first = { ...createButton(), column: 0, row: 0 };
  const other = { ...createButton("normal", "two"), column: 0, row: 0 };
  p.buttons = [first, other];
  assert.equal(typeof pages.placeButton, "function");
  const next = pages.placeButton(p, first.id, { row: 1 });
  assert.deepEqual(next.buttons[1], other);
  assert.equal(next.buttons[0].row, 1);
  assert.throws(
    () => pages.placeButton(next, first.id, { rowSpan: 2 }),
    /page/i,
  );
});

import { authorButton } from "../control-surface/operations/pairing.mjs";
test("new gain ramps in 200ms and re-recording preserves explicit zero and paired timing", () => {
  const gain = { id: "op", kind: "channel.gain", channel: "music", value: -6 };
  const b = authorButton(createButton("toggle"), "on", gain, 0);
  assert.equal(b.on[0].durationMs, 200);
  assert.equal(b.off[0].curve, "linear");
  const instant = authorButton(
    b,
    "on",
    { ...gain, durationMs: 0, delayMs: 500 },
    0,
  );
  const again = authorButton(instant, "on", { ...gain, value: -8 }, 0);
  assert.equal(again.on[0].durationMs, 0);
  assert.equal(again.off[0].delayMs, 500);
  assert.equal(
    authorButton(
      b,
      "on",
      { id: "switch", kind: "channel.mute", channel: "music", value: true },
      false,
    ).on[1].durationMs,
    0,
  );
});
