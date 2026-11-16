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
test("visual-only track movement cannot move a hidden native track", () => {
  const host = state(),
    p = createProject(host),
    ids = [...host.channels.keys()];
  host.channels.get(ids[1]).hidden = true;
  p.mixer = {
    fxRatio: 0.72,
    spacers: [
      { id: "S1", fraction: 0.5, beforeChannel: ids[2] },
      { id: "S2", fraction: 0.25, beforeChannel: ids[2] },
    ],
  };
  const plan = presentation.planMixerItemDrop(
    p,
    host,
    { kind: "track", channel: ids[0] },
    "spacer:S2",
  );
  assert.deepEqual(plan.order, ids);
});
test("spacer insertion before hidden-anchored spacer matches the rendered result", () => {
  const host = state(),
    p = createProject(host),
    ids = [...host.channels.keys()];
  host.channels.get(ids[1]).hidden = true;
  p.mixer = {
    fxRatio: 0.72,
    spacers: [
      { id: "S1", fraction: 0.5, beforeChannel: ids[1] },
      { id: "S2", fraction: 0.25, beforeChannel: ids[2] },
    ],
  };
  const plan = presentation.planMixerItemDrop(
    p,
    host,
    { kind: "spacer", id: "S2" },
    "spacer:S1",
  );
  p.mixer.spacers = plan.spacers;
  assert.deepEqual(
    presentation
      .mixerItems(p, host)
      .slice(0, 4)
      .map((i) => (i.kind === "spacer" ? i.spacer.id : i.channel.id)),
    [ids[0], "S2", "S1", ids[2]],
  );
});
test("a moved visible track cannot leave its following spacers before its hidden predecessors", () => {
  const host = state(),
    p = createProject(host),
    ids = [...host.channels.keys()];
  host.channels.get(ids[1]).hidden = true;
  p.mixer = {
    fxRatio: 0.72,
    spacers: [{ id: "S1", fraction: 0.5, beforeChannel: ids[1] }],
  };
  const plan = presentation.planMixerItemDrop(
    p,
    host,
    { kind: "track", channel: ids[3] },
    "spacer:S1",
  );
  p.mixer.spacers = plan.spacers;
  host.channels = new Map(plan.order.map((id) => [id, host.channels.get(id)]));
  assert.deepEqual(
    presentation
      .mixerItems(p, host)
      .slice(0, 4)
      .map((i) => (i.kind === "spacer" ? i.spacer.id : i.channel.id)),
    [ids[0], ids[3], "S1", ids[2]],
  );
});
test("every mixed-item boundary realizes its cue across hidden, missing and shared anchors", () => {
  const host = state(),
    p = createProject(host),
    ids = [...host.channels.keys()];
  host.channels.get(ids[1]).hidden = true;
  host.channels.get(ids[4]).hidden = true;
  p.mixer = {
    fxRatio: 0.72,
    spacers: [
      { id: "S1", fraction: 0.5, beforeChannel: ids[1] },
      { id: "S2", fraction: 0.25, beforeChannel: ids[2] },
      { id: "S3", fraction: 1, beforeChannel: ids[4] },
      { id: "S4", fraction: 1 / 6, beforeChannel: "missing-track" },
      { id: "S5", fraction: 1 / 3, beforeChannel: null },
    ],
  };
  const keys = () =>
      presentation
        .mixerItems(p, host)
        .map((i) =>
          i.kind === "channel"
            ? `channel:${i.channel.id}`
            : `spacer:${i.spacer.id}`,
        ),
    original = keys(),
    before = JSON.stringify(p);
  for (const source of original)
    for (const target of [...original, null]) {
      const payload = source.startsWith("channel:")
          ? { kind: "track", channel: source.slice(8) }
          : { kind: "spacer", id: source.slice(7) },
        expected = [...original];
      if (target !== source) {
        expected.splice(expected.indexOf(source), 1);
        expected.splice(
          target ? expected.indexOf(target) : expected.length,
          0,
          source,
        );
      }
      const items = presentation.mixerItems(p, host),
        groups = new Map(
          items.map((i) => [
            i.kind === "channel"
              ? `channel:${i.channel.id}`
              : `spacer:${i.spacer.id}`,
            i.alignRight,
          ]),
        );
      let hasRight = false,
        invalid = false;
      for (const key of expected) {
        if (groups.get(key)) hasRight = true;
        else if (hasRight) invalid = true;
      }
      if (payload.kind === "track" && invalid) {
        assert.throws(
          () => presentation.planMixerItemDrop(p, host, payload, target),
          /alignment/,
        );
        continue;
      }
      const plan = presentation.planMixerItemDrop(p, host, payload, target);
      const project = structuredClone(p);
      project.mixer.spacers = plan.spacers;
      const nextHost = {
        ...host,
        channels: new Map(plan.order.map((id) => [id, host.channels.get(id)])),
      };
      const actual = presentation
        .mixerItems(project, nextHost)
        .map((i) =>
          i.kind === "channel"
            ? `channel:${i.channel.id}`
            : `spacer:${i.spacer.id}`,
        );
      assert.deepEqual(actual, expected, `${source} before ${target}`);
      assert.equal(JSON.stringify(p), before);
    }
});
test("interleaved native alignment order realizes group-local track and spacer drops", () => {
  const host = state(),
    p = createProject(host),
    channels = [...host.channels.values()];
  const [A, B, C, D] = channels.slice(0, 4);
  A.alignRight = true;
  for (const c of [B, C, D]) c.alignRight = false;
  host.channels = new Map([A, B, C, D].map((c) => [c.id, c]));
  p.mixer = {
    fxRatio: 0.72,
    spacers: [
      { id: "S1", fraction: 0.5, beforeChannel: B.id, alignRight: false },
      { id: "S3", fraction: 0.5, beforeChannel: null, alignRight: false },
    ],
  };
  const keys = (project, state) =>
    presentation
      .mixerItems(project, state)
      .map((i) => (i.kind === "channel" ? i.channel.id : i.spacer.id));
  for (const target of ["spacer:S3", `channel:${A.id}`]) {
    const plan = presentation.planMixerItemDrop(
        p,
        host,
        { kind: "track", channel: B.id },
        target,
      ),
      next = structuredClone(p);
    next.mixer.spacers = plan.spacers;
    assert.deepEqual(
      keys(next, {
        ...host,
        channels: new Map(plan.order.map((id) => [id, host.channels.get(id)])),
      }),
      target === "spacer:S3"
        ? ["S1", C.id, D.id, B.id, "S3", A.id]
        : ["S1", C.id, D.id, "S3", B.id, A.id],
    );
  }
  const plan = presentation.planMixerItemDrop(
      p,
      host,
      { kind: "spacer", id: "S1" },
      `channel:${A.id}`,
    ),
    next = structuredClone(p);
  next.mixer.spacers = plan.spacers;
  assert.deepEqual(keys(next, host), [B.id, C.id, D.id, "S3", "S1", A.id]);
});
