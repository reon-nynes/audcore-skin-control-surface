import test from "node:test";
import assert from "node:assert/strict";
import {
  compareMidiInputs,
  createMidiInputs,
  decodeMidi,
  formatMidiNote,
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

test("learning mode temporarily opens un-enabled connected ports and closes them when learning ends", async () => {
  const p1 = new Port("p1"),
    p2 = new Port("p2");
  const access = Object.assign(new EventTarget(), {
    inputs: new Map([
      ["p1", p1],
      ["p2", p2],
    ]),
  });
  const samples = [];
  const service = createMidiInputs({
    requestAccess: async () => access,
    onSample: (s) => samples.push(s),
  });
  await service.connect();
  p1.send();
  assert.equal(samples.length, 0);
  await service.setLearning(true);
  p1.send();
  assert.equal(samples.length, 1);
  // Auto-enable p1, leave p2 un-enabled
  await service.setEnabled("p1", true);
  await service.setLearning(false);
  assert.equal(p1.connection, "open");
  assert.equal(p2.connection, "closed");
  p1.send();
  p2.send();
  assert.equal(samples.length, 2);
  service.dispose();
});

test("formatMidiNote uses sharps and middle C as C4", () => {
  assert.equal(formatMidiNote(60), "C4");
  assert.equal(formatMidiNote(61), "C#4");
  assert.equal(formatMidiNote(63), "D#4");
  assert.equal(formatMidiNote(66), "F#4");
  assert.equal(formatMidiNote(68), "G#4");
  assert.equal(formatMidiNote(70), "A#4");
  assert.equal(formatMidiNote(69), "A4");
  assert.equal(formatMidiNote(0), "C-1");
  assert.equal(formatMidiNote(127), "G9");
  assert.equal(formatMidiNote(-1), "");
  assert.equal(formatMidiNote(128), "");
});

test("listenAll automatically opens all connected MIDI inputs for mappings and learn", async () => {
  const p1 = new Port("p1"),
    p2 = new Port("p2");
  const access = Object.assign(new EventTarget(), {
    inputs: new Map([
      ["p1", p1],
      ["p2", p2],
    ]),
  });
  const samples = [];
  const service = createMidiInputs({
    requestAccess: async () => access,
    listenAll: true,
    onSample: (s) => samples.push(s),
  });
  await service.connect();
  assert.equal(p1.connection, "open");
  assert.equal(p2.connection, "open");
  p1.send();
  p2.send();
  assert.equal(samples.length, 2);
  service.dispose();
});

test("hanging requestAccess cancels after timeoutMs, disables MIDI, ignores late resolution, and invokes onTimeout", async () => {
  let resolveLate;
  let attempts = 0;
  let timedOutCount = 0;
  let lastPorts;
  const samples = [];
  const service = createMidiInputs({
    requestAccess: () => {
      attempts++;
      return new Promise((resolve) => {
        resolveLate = resolve;
      });
    },
    listenAll: true,
    timeoutMs: 30,
    onPorts: (p) => (lastPorts = p),
    onSample: (s) => samples.push(s),
    onTimeout: () => timedOutCount++,
  });

  await service.connect();
  assert.equal(attempts, 1);
  assert.equal(timedOutCount, 1);
  assert.equal(service.isDisabled(), true);
  assert.equal(lastPorts.status, "timeout");
  assert.equal(lastPorts.disabled, true);

  // Subsequent connect() or setLearning(true) must not re-request MIDI access
  await service.connect();
  await service.setLearning(true);
  assert.equal(attempts, 1);

  // Late resolution after timeout must be completely ignored
  const p1 = new Port("p1");
  const access = Object.assign(new EventTarget(), {
    inputs: new Map([["p1", p1]]),
  });
  resolveLate(access);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(p1.connection, "closed");
  assert.equal(lastPorts.status, "timeout");
  p1.send();
  assert.equal(samples.length, 0);

  service.dispose();
});

test("dispose cancels pending MIDI request timeout without invoking onTimeout", async () => {
  let timedOutCount = 0;
  const service = createMidiInputs({
    requestAccess: () => new Promise(() => {}),
    timeoutMs: 25,
    onTimeout: () => timedOutCount++,
  });
  const pending = service.connect();
  service.dispose();
  await new Promise((r) => setTimeout(r, 45));
  await pending;
  assert.equal(timedOutCount, 0);
});

test("MIDI devices are published in natural sorted order by name then id", async () => {
  const makePort = (id, name) => Object.assign(new Port(id), { name });
  const rawPorts = [
    makePort("id-10", "loopMIDI Port 10"),
    makePort("id-2", "loopMIDI Port 2"),
    makePort("id-1", "loopMIDI Port 1"),
    makePort("id-nk", "nanoKONTROL2"),
    makePort("id-apc", "APC40 mkII"),
    makePort("id-dup-10", "USB MIDI"),
    makePort("id-dup-2", "USB MIDI"),
  ];
  const access = Object.assign(new EventTarget(), {
    inputs: new Map(rawPorts.map((p) => [p.id, p])),
  });
  let lastPorts;
  const service = createMidiInputs({
    requestAccess: async () => access,
    listenAll: true,
    onPorts: (p) => (lastPorts = p),
  });
  await service.connect();
  assert.deepEqual(
    lastPorts.inputs.map((p) => [p.name, p.id]),
    [
      ["APC40 mkII", "id-apc"],
      ["loopMIDI Port 1", "id-1"],
      ["loopMIDI Port 2", "id-2"],
      ["loopMIDI Port 10", "id-10"],
      ["nanoKONTROL2", "id-nk"],
      ["USB MIDI", "id-dup-2"],
      ["USB MIDI", "id-dup-10"],
    ],
  );
  assert.ok(
    compareMidiInputs(
      { id: "a", name: "MIDIIN2 (USB)" },
      { id: "b", name: "MIDIIN10 (USB)" },
    ) < 0,
  );
  service.dispose();
});
