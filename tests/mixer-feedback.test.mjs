import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  readEvent,
  createHostAdapter,
  normalizeState,
} from "../control-surface/host/adapter.mjs";
import {
  getOperationDefinitions,
  resolveOperation,
} from "../control-surface/operations/catalog.mjs";
import { smoothRms } from "../control-surface/mixer/meters.mjs";
test("RMS rise and fall are independent of frame cadence", () => {
  for (const [from, to, ms, expected] of [[0, 1, 10, 1 - Math.exp(-1)], [1, 0, 350, Math.exp(-1)]]) {
    assert.ok(Math.abs(smoothRms(from, to, ms) - expected) < 1e-9);
    assert.ok(Math.abs(smoothRms(smoothRms(from, to, ms / 2), to, ms / 2) - expected) < 1e-9);
  }
});
const raw = JSON.parse(
  fs.readFileSync(
    new URL("./fixtures/host/live-snapshot.json", import.meta.url),
  ),
).state;
test("primary clear removes cached metadata without treating it as a broken state stream", () => {
  const state = structuredClone(raw);
  state.primary["2"] = { id: 0, normalized: 0.5 };
  assert.equal(
    readEvent(
      { type: "primary", instance: 2, parameter: null, revision: 100 },
      state,
    ).primary["2"],
    undefined,
  );
});
test("Audcore 4405 delta events (channel rack/color, effect_batch, graph_patch, structure) decode without triggering resync", () => {
  const state = structuredClone(raw);
  const c0 = state.channels[0];
  const toggledRack = structuredClone(c0.rack);
  toggledRack[0].offline = !toggledRack[0].offline;

  const afterRack = readEvent(
    {
      type: "channel",
      id: c0.id,
      field: "rack",
      graphField: "rack",
      value: toggledRack,
      revision: 101,
    },
    state,
  );
  assert.equal(afterRack.channels[0].rack[0].offline, toggledRack[0].offline);
  assert.equal(afterRack.graph.chains[0].rack[0].offline, toggledRack[0].offline);

  const afterColor = readEvent(
    {
      type: "channel",
      id: c0.id,
      field: "color",
      graphField: "color",
      value: 2,
      displayColor: "#ff8800",
      revision: 102,
    },
    afterRack,
  );
  assert.equal(afterColor.channels[0].displayColor, "#ff8800");
  assert.equal(afterColor.graph.chains[0].color, 2);

  const batchRack = structuredClone(afterColor.channels[0].rack);
  batchRack[0].offline = !batchRack[0].offline;
  const afterBatch = readEvent(
    {
      type: "effect_batch",
      changes: [{ id: c0.id, rack: batchRack }],
      revision: 103,
    },
    afterColor,
  );
  assert.equal(afterBatch.channels[0].rack[0].offline, batchRack[0].offline);
  assert.equal(afterBatch.graph.chains[0].rack[0].offline, batchRack[0].offline);

  const afterGraphPatch = readEvent(
    {
      type: "graph_patch",
      changes: { link_slots: { [batchRack[0].instance]: 2 } },
      revision: 104,
    },
    afterBatch,
  );
  assert.equal(afterGraphPatch.graph.link_slots[batchRack[0].instance], 2);

  const afterStructure = readEvent(
    {
      type: "structure",
      channels: afterGraphPatch.channels.slice(0, 2),
      chains: afterGraphPatch.graph.chains.slice(0, 2),
      revision: 105,
    },
    afterGraphPatch,
  );
  assert.equal(afterStructure.channels.length, 2);
  assert.equal(afterStructure.graph.chains.length, 2);
});
test("send authoring and direct controls use the measured native -60 to +6 dB bounds", () => {
  const d = getOperationDefinitions().find((d) => d.kind === "send.level");
  assert.equal(d.min, -60);
  assert.equal(d.max, 6);
  const state = normalizeState(raw, 1, 1),
    c = [...state.channels.values()].find((c) => c.sends.length),
    s = c.sends[0],
    adapter = createHostAdapter({
      channel: {
        setSendLevel: () => {
          throw Error("must not send invalid value");
        },
      },
    });
  adapter.currentState = () => state;
  assert.throws(
    () =>
      adapter.setSendValue(
        { channel: c.id, send: s.discriminator },
        "level",
        6.1,
      ),
    /Invalid send level/,
  );
  assert.throws(
    () =>
      adapter.setSendValue(
        { channel: c.id, send: s.discriminator },
        "level",
        -60.1,
      ),
    /Invalid send level/,
  );
  assert.throws(
    () =>
      resolveOperation(
        {
          id: "bad",
          kind: "send.level",
          channel: c.id,
          sendTarget: s.targetChannelId,
          sendDiscriminator: s.discriminator,
          value: 12,
        },
        state,
      ),
    /range/,
  );
});
