import test from "node:test";
import assert from "node:assert/strict";
import {
  planSlotDrop,
  reconcileMixer,
} from "../control-surface/mixer/model.mjs";
import {
  mixerItems,
  formatSendLevel,
  SPACER_WIDTHS,
  linkGroups,
  recordingGroup,
} from "../control-surface/mixer/presentation.mjs";
import { createProject } from "../control-surface/project/model.mjs";
import { validateProject } from "../control-surface/project/codec.mjs";
import { state } from "./helpers/host.mjs";
test("occupied insertion pushes only toward its next gap and keeps the vacated slot", () => {
  assert.deepEqual(
    planSlotDrop(["A", "B", "C"], "A", 1, ["A", "B", "C"], { insert: "after" }),
    { slots: [null, "B", "A", "C"], index: 1 },
  );
  assert.deepEqual(
    planSlotDrop(["A", null, "B", "C"], "C", 0, ["A", "B", "C"], {
      insert: "before",
    }),
    { slots: ["C", "A", "B", null], index: 0 },
  );
});
test("visibility follows host state on reconciliation and import, never saved overrides", () => {
  const host = state(),
    p = createProject(host),
    c = [...host.channels.values()][0];
  c.hidden = true;
  p.channels[c.id].visible = true;
  assert.equal(reconcileMixer(p, host).channels[c.id].visible, false);
  c.hidden = false;
  assert.equal(reconcileMixer(p, host).channels[c.id].visible, true);
});
test("surface spacers use exact fractions and remain anchored even when their track is hidden", () => {
  const host = state(),
    p = createProject(host),
    ids = [...host.channels.keys()];
  host.channels.get(ids[1]).hidden = true;
  p.mixer = {
    fxRatio: 0.72,
    spacers: [{ id: "gap", fraction: 1 / 6, beforeChannel: ids[1] }],
  };
  assert.ok(SPACER_WIDTHS.includes(1 / 6));
  const items = mixerItems(p, host);
  assert.equal(items[1].kind, "spacer");
  assert.equal(items[1].width, 110 / 6);
  assert.ok(
    !items.some((i) => i.kind === "channel" && i.channel.id === ids[1]),
  );
  assert.doesNotThrow(() => validateProject(p));
  p.mixer.spacers[0].fraction = 0.7;
  assert.throws(() => validateProject(p), /spacer/i);
});
test("send values and native group labels are presented without float tails", () => {
  assert.equal(formatSendLevel(3.299999952), "3.3");
  assert.equal(formatSendLevel(3), "3.0");
  assert.equal(formatSendLevel(-0.01), "0.0");
  assert.deepEqual(
    linkGroups({ identity: { mute_group: "A1", recording_group: "B" } }),
    ["A1"],
  );
  assert.equal(
    recordingGroup({ identity: { mute_group: "A1", recording_group: "B" } }),
    "B",
  );
  assert.equal(recordingGroup({ identity: { mute_group: "A1" } }), null);
  assert.equal(recordingGroup({ identity: { recording_group: "" } }), null);
});
