import test from "node:test";
import assert from "node:assert/strict";
import {
  effectSlotNumber,
  effectDropdownOptions,
} from "../control-surface/ui/action-label.mjs";

test("effectSlotNumber resolves 1-based FX position from project fxSlots, nativeFxSlots, or rack fallback", () => {
  const state = {
    channels: new Map([
      [
        "ch1",
        {
          id: "ch1",
          effects: [
            { instance: "fx-a", name: "Denoise" },
            { instance: "fx-b", name: "De-esser" },
          ],
          nativeFxSlots: ["fx-a", null, "fx-b"],
        },
      ],
    ]),
  };
  // Project fxSlots with an intentional empty slot at index 1 -> fx-b is at slot 3
  const project = {
    channels: {
      ch1: { fxSlots: ["fx-a", null, "fx-b"] },
    },
  };
  assert.equal(effectSlotNumber(project, state, "ch1", "fx-a"), 1);
  assert.equal(effectSlotNumber(project, state, "ch1", "fx-b"), 3);
  assert.equal(effectSlotNumber(project, state, "ch1", "missing"), 0);

  // Project sparse slot override (empty slot 0 -> fx-a at slot 2, fx-b at slot 4)
  const sparseProject = {
    channels: {
      ch1: { fxSlots: [null, "fx-a", null, "fx-b"] },
    },
  };
  assert.equal(effectSlotNumber(sparseProject, state, "ch1", "fx-a"), 2);
  assert.equal(effectSlotNumber(sparseProject, state, "ch1", "fx-b"), 4);

  // Fallback to nativeFxSlots when project has no entry
  assert.equal(effectSlotNumber({ channels: {} }, state, "ch1", "fx-b"), 3);

  // Fallback to effects array index when nativeFxSlots is absent
  const rackOnlyState = {
    channels: new Map([
      [
        "ch2",
        {
          id: "ch2",
          effects: [
            { instance: "e1", name: "EQ" },
            { instance: "e2", name: "Comp" },
          ],
        },
      ],
    ]),
  };
  assert.equal(effectSlotNumber({ channels: {} }, rackOnlyState, "ch2", "e1"), 1);
  assert.equal(effectSlotNumber({ channels: {} }, rackOnlyState, "ch2", "e2"), 2);
});

test("effectDropdownOptions attaches 1-based slot badges matching FX list positions", () => {
  const ch = {
    id: "ch1",
    effects: [
      { instance: "fx-a", name: "Denoise" },
      { instance: "fx-b", name: "De-esser" },
    ],
  };
  const state = { channels: new Map([["ch1", ch]]) };
  const project = {
    channels: {
      ch1: { fxSlots: [null, "fx-a", null, "fx-b"] },
    },
  };
  assert.deepEqual(effectDropdownOptions(project, state, ch), [
    { value: "fx-a", label: "Denoise", badge: "2" },
    { value: "fx-b", label: "De-esser", badge: "4" },
  ]);
});
