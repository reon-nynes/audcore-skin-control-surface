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
  for (const [from, to, ms, expected] of [[0, 1, 100, 1 - Math.exp(-1)], [1, 0, 350, Math.exp(-1)]]) {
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
