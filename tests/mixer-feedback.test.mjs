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
