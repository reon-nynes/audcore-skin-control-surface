import test from "node:test";
import assert from "node:assert/strict";
import { createButton } from "../control-surface/project/model.mjs";
import {
  authorButton as authorOperation,
  removeOperation,
  editOperation,
} from "../control-surface/operations/pairing.mjs";
test("editing an existing boolean row refreshes its generated opposite", () => {
  const button = authorOperation(
    createButton("toggle"),
    "on",
    { kind: "channel.mute", channel: "c", value: true },
    false,
  );
  const project = editOperation(
    { buttons: [button] },
    {
      buttonId: button.id,
      list: "on",
      operationId: button.on[0].id,
      value: false,
    },
  );
  assert.equal(project.buttons[0].on[0].value, false);
  assert.equal(project.buttons[0].off[0].value, true);
});
test("toggle defaults pair absolute boolean and numeric values in either selected list", () => {
  let b = createButton("toggle");
  b = authorOperation(
    b,
    "on",
    { kind: "channel.gain", channel: "c", value: -3 },
    -12,
  );
  assert.equal(b.on[0].value, -3);
  assert.equal(b.off[0].value, -12);
  assert.equal(b.off[0].origin, "generated");
  let off = createButton("toggle");
  off = authorOperation(
    off,
    "off",
    { kind: "channel.gain", channel: "c", value: -18 },
    -6,
  );
  assert.equal(off.off[0].value, -18);
  assert.equal(off.on[0].value, -6);
  off = authorOperation(
    off,
    "off",
    { kind: "channel.mute", channel: "c", value: true },
    false,
  );
  assert.equal(off.on[1].value, false);
});
test("explicit counterparts are protected and disabling pairing leaves lists independent", () => {
  let b = createButton("toggle");
  b = authorOperation(
    b,
    "on",
    { kind: "channel.gain", channel: "c", value: -3 },
    -12,
  );
  b = authorOperation(
    b,
    "off",
    { kind: "channel.gain", channel: "c", value: -20 },
    -3,
  );
  b = authorOperation(
    b,
    "on",
    { kind: "channel.gain", channel: "c", value: -1 },
    -5,
  );
  assert.equal(b.off[0].value, -20);
  assert.equal(b.on.length, 1);
  b.autoGenerateOpposite = false;
  b = authorOperation(
    b,
    "on",
    { kind: "channel.mute", channel: "c", value: true },
    false,
  );
  assert.equal(b.off.length, 1);
});
test("deleting a row removes only its untouched generated partner", () => {
  let b = authorOperation(
    createButton("toggle"),
    "on",
    { kind: "channel.mute", channel: "c", value: true },
    false,
  );
  let p = { buttons: [b] };
  p = removeOperation(p, {
    buttonId: b.id,
    list: "on",
    operationId: b.on[0].id,
  });
  assert.deepEqual(p.buttons[0].off, []);
  b = authorOperation(
    b,
    "off",
    { kind: "channel.mute", channel: "c", value: false },
    true,
  );
  p = removeOperation(
    { buttons: [b] },
    { buttonId: b.id, list: "on", operationId: b.on[0].id },
  );
  assert.equal(p.buttons[0].off.length, 1);
});
test("editing an existing imported property keeps its established numeric counterpart baseline", () => {
  let b = authorOperation(
    createButton("toggle"),
    "on",
    { kind: "channel.gain", channel: "c", value: -3 },
    -12,
  );
  b = JSON.parse(JSON.stringify(b));
  b = authorOperation(
    b,
    "on",
    { kind: "channel.gain", channel: "c", value: -1 },
    -6,
  );
  assert.equal(b.off[0].value, -12);
});
