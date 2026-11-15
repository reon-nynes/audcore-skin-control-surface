import test from "node:test";
import assert from "node:assert/strict";
import { state } from "./helpers/host.mjs";
import { createProject } from "../control-surface/project/model.mjs";
import { validateProject } from "../control-surface/project/codec.mjs";
import * as presentation from "../control-surface/mixer/presentation.mjs";
import * as layout from "../control-surface/panel/layout.mjs";

test("FX delay uses active samples and colors the exact ten millisecond boundary", () => {
  const host = state(),
    c = [...host.channels.values()][1];
  host.raw.audio = { sampleRate: 44100 };
  host.raw.effectInfo = {};
  for (const [i, e] of c.effects.entries()) {
    e.bypass = false;
    e.offline = false;
    host.raw.effectInfo[e.identity.instance] = {
      latencySamples: i === 0 ? 441 : 0,
    };
  }
  c.fxBypass = false;
  assert.deepEqual(presentation.fxDelay(c, host.raw), {
    milliseconds: 10,
    text: "10ms",
    high: true,
  });
  host.raw.effectInfo[c.effects[0].identity.instance].latencySamples = 22;
  assert.equal(presentation.fxDelay(c, host.raw).text, "0.5ms");
  c.effects[0].bypass = true;
  assert.equal(presentation.fxDelay(c, host.raw), null);
});
test("mixed item insertion preserves spacers between the intended tracks", () => {
  const host = state(),
    p = createProject(host),
    ids = [...host.channels.keys()];
  p.mixer = {
    fxRatio: 0.72,
    spacers: [{ id: "S", fraction: 0.5, beforeChannel: ids[1] }],
  };
  let plan = presentation.planMixerItemDrop(
    p,
    host,
    { kind: "spacer", id: "S" },
    `channel:${ids[2]}`,
  );
  assert.deepEqual(plan.order, ids);
  assert.equal(plan.spacers[0].beforeChannel, ids[2]);
  plan = presentation.planMixerItemDrop(
    p,
    host,
    { kind: "track", channel: ids[2] },
    "spacer:S",
  );
  assert.deepEqual(plan.order.slice(0, 3), [ids[0], ids[2], ids[1]]);
  assert.equal(plan.spacers[0].beforeChannel, ids[1]);
  const unchanged = presentation.planMixerItemDrop(
    p,
    host,
    { kind: "track", channel: ids[0] },
    `channel:${ids[0]}`,
  );
  assert.deepEqual(unchanged.order, ids);
});
test("independent panel scale is portable and has a physical viewport independent of host scale", () => {
  const p = createProject(state());
  p.panel.scale = 1.25;
  assert.doesNotThrow(() => validateProject(p));
  const a = layout.panelViewport({ width: 1000, height: 600 }, 0.75, 1.25);
  const b = layout.panelViewport({ width: 500, height: 300 }, 1.5, 1.25);
  assert.equal(a.width, b.width);
  assert.equal(a.height, b.height);
  assert.equal(a.pixelScale, b.pixelScale);
  assert.equal(a.width, 800);
  assert.equal(a.height, 480);
  p.panel.scale = 0;
  assert.throws(() => validateProject(p), /panel/i);
  delete p.panel.scale;
  assert.doesNotThrow(() => validateProject(p));
});
test("no-op mixed boundaries preserve hidden anchors and saved spacer array order", () => {
  const host = state(),
    p = createProject(host),
    ids = [...host.channels.keys()];
  host.channels.get(ids[1]).hidden = true;
  p.mixer = {
    fxRatio: 0.72,
    spacers: [
      { id: "later", fraction: 1, beforeChannel: ids[4] },
      { id: "hidden", fraction: 0.25, beforeChannel: ids[1] },
    ],
  };
  assert.deepEqual(
    presentation.planMixerItemDrop(
      p,
      host,
      { kind: "spacer", id: "hidden" },
      "spacer:hidden",
    ).spacers,
    p.mixer.spacers,
  );
});
test("moving a track between two spacers can change only the surface order", () => {
  const host = state(),
    p = createProject(host),
    ids = [...host.channels.keys()];
  p.mixer = {
    fxRatio: 0.72,
    spacers: [
      { id: "S1", fraction: 0.5, beforeChannel: ids[1] },
      { id: "S2", fraction: 0.25, beforeChannel: ids[1] },
    ],
  };
  const plan = presentation.planMixerItemDrop(
    p,
    host,
    { kind: "track", channel: ids[0] },
    "spacer:S2",
  );
  assert.deepEqual(plan.order, ids);
  assert.deepEqual(
    plan.spacers.map((s) => s.beforeChannel),
    [ids[0], ids[1]],
  );
});
