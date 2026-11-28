import test from "node:test";
import assert from "node:assert/strict";
import {
  createMidiInputs,
  decodeMidi,
} from "../control-surface/midi/inputs.mjs";

test("decode absolute controls and both forms of note release", () => {
  assert.deepEqual(decodeMidi("p", [0xb1, 7, 64]), {
    source: { portId: "p", channel: 2, family: "cc", number: 7 },
    value: 64,
  });
  assert.deepEqual(
    decodeMidi("p", [0x80, 7, 89]),
    decodeMidi("p", [0x90, 7, 0]),
  );
  for (const bytes of [
    [0xfe],
    [0xf8],
    [0xb0, 7],
    [0xe0, 0, 80],
    [0xb0, 128, 1],
  ])
    assert.equal(decodeMidi("p", bytes), null);
});
class Port extends EventTarget {
  constructor(id) {
    super();
    Object.assign(this, {
      id,
      name: "Fader",
      state: "connected",
      connection: "closed",
    });
  }
  async open() {
    this.connection = "open";
    return this;
  }
  async close() {
    this.connection = "closed";
  }
  send() {
    this.dispatchEvent(
      Object.assign(new Event("midimessage"), { data: [176, 7, 64] }),
    );
  }
}
test("input preferences bind by ID and late open cannot reactivate a disabled input", async () => {
  const access = Object.assign(new EventTarget(), { inputs: new Map() });
  const samples = [],
    disconnected = [];
  let ports;
  const service = createMidiInputs({
    requestAccess: async () => access,
    onPorts: (s) => (ports = s),
    onSample: (s) => samples.push(s),
    onDisconnect: (id) => disconnected.push(id),
  });
  await service.connect();
  assert.deepEqual(ports.inputs, []);
  const p = new Port("p");
  access.inputs.set("p", p);
  access.dispatchEvent(new Event("statechange"));
  let release;
  p.open = () => new Promise((resolve) => (release = resolve));
  const pending = service.setEnabled("p", true);
  await Promise.resolve();
  const disabling = service.setEnabled("p", false);
  release(p);
  await Promise.all([pending, disabling]);
  p.send();
  assert.equal(samples.length, 0);
  p.open = Port.prototype.open;
  await service.setEnabled("p", true);
  access.dispatchEvent(new Event("statechange"));
  p.send();
  assert.equal(samples.length, 1);
  p.state = "disconnected";
  access.dispatchEvent(new Event("statechange"));
  const other = new Port("other");
  access.inputs.set("other", other);
  access.dispatchEvent(new Event("statechange"));
  other.send();
  p.send();
  assert.equal(samples.length, 1);
  p.state = "connected";
  access.dispatchEvent(new Event("statechange"));
  await new Promise((r) => setTimeout(r, 0));
  p.send();
  assert.equal(samples.length, 2);
  assert.ok(disconnected.includes("p"));
  service.dispose();
  p.send();
  assert.equal(samples.length, 2);
});
test("denial is visible and can be retried", async () => {
  let state,
    attempts = 0;
  const s = createMidiInputs({
    requestAccess: async () => {
      if (!attempts++) throw new DOMException("permission", "NotAllowedError");
      return Object.assign(new EventTarget(), { inputs: new Map() });
    },
    onPorts: (v) => (state = v),
  });
  await s.connect();
  assert.match(state.error, /NotAllowedError/);
  await s.connect();
  assert.equal(state.status, "ready");
  s.dispose();
});
