const NOTE_NAMES = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
];

export function formatMidiNote(number) {
  if (!Number.isInteger(number) || number < 0 || number > 127) return "";
  return `${NOTE_NAMES[number % 12]}${Math.floor(number / 12) - 1}`;
}

export function decodeMidi(portId, bytes) {
  if (bytes?.length !== 3) return null;
  const [status, number, data] = bytes;
  if (![number, data].every((v) => Number.isInteger(v) && v >= 0 && v <= 127))
    return null;
  const type = status >> 4;
  if (![8, 9, 11].includes(type)) return null;
  return {
    source: {
      portId,
      channel: (status & 15) + 1,
      family: type === 11 ? "cc" : "note",
      number,
    },
    value: type === 8 ? 0 : data,
  };
}

const preferenceKey = "audctl.midi.enabledInputIds";
export function createMidiInputs({
  requestAccess,
  preferences,
  listenAll = false,
  onSample = () => {},
  onPorts = () => {},
  onDisconnect = () => {},
}) {
  let enabled = new Set();
  if (!listenAll) {
    try {
      enabled = new Set(JSON.parse(preferences?.getItem(preferenceKey) || "[]"));
    } catch {}
  }
  const sessions = new Map();
  let access,
    pending,
    disposed = false,
    learning = false,
    status = "idle",
    error = "";
  function publish() {
    const ids = new Set([...enabled, ...(access?.inputs.keys() || [])]);
    const inputs = [...ids].map((id) => {
      const port = access?.inputs.get(id),
        session = sessions.get(id);
      return {
        id,
        name: port?.name || id,
        enabled: listenAll ? port?.state !== "disconnected" : enabled.has(id),
        state: port?.state || "disconnected",
        open: !!session?.open,
        error: session?.error || "",
      };
    });
    if (!disposed) onPorts({ status, error, inputs });
  }
  function release(id, session) {
    sessions.delete(id);
    session.port.removeEventListener("midimessage", session.message);
    onDisconnect(id);
    if (session.open) session.port.close().catch(() => {});
  }
  function sync() {
    if (!access || disposed) return;
    const wanted = new Set(enabled);
    if (listenAll || learning) {
      for (const [id, port] of access.inputs) {
        if (port && port.state !== "disconnected") wanted.add(id);
      }
    }
    for (const [id, s] of sessions) {
      if (
        !wanted.has(id) ||
        access.inputs.get(id) !== s.port ||
        s.port.state === "disconnected"
      )
        release(id, s);
    }
    const opening = [];
    for (const id of wanted) {
      const port = access.inputs.get(id);
      if (!port || port.state === "disconnected" || sessions.has(id)) continue;
      const session = {
        port,
        open: false,
        message: (event) => {
          const sample = decodeMidi(id, event.data);
          if (sample && sessions.get(id) === session && session.open)
            onSample(sample);
        },
      };
      sessions.set(id, session);
      opening.push(
        (async () => {
          try {
            await port.open();
            if (sessions.get(id) !== session) {
              if (sessions.get(id)?.port !== port) await port.close();
              return;
            }
            session.open = true;
            port.addEventListener("midimessage", session.message);
          } catch (e) {
            session.error = String(e);
          }
          publish();
        })(),
      );
    }
    publish();
    return Promise.all(opening);
  }
  async function connect() {
    if (disposed || access) return;
    if (pending) return pending;
    status = "requesting";
    error = "";
    publish();
    pending = (async () => {
      try {
        const result = await requestAccess({ sysex: false });
        if (disposed) return;
        access = result;
        access.addEventListener("statechange", sync);
        status = "ready";
        await sync();
      } catch (e) {
        status = "error";
        error = String(e);
        publish();
      }
    })();
    try {
      await pending;
    } finally {
      pending = undefined;
    }
  }
  return {
    connect,
    hasEnabled: () => listenAll || enabled.size > 0,
    isEnabled: (id) => listenAll || enabled.has(id),
    setLearning(active) {
      const next = Boolean(active);
      if (learning === next) return;
      learning = next;
      if (learning && !access) return connect();
      return sync();
    },
    setEnabled(id, value) {
      if (value) enabled.add(id);
      else enabled.delete(id);
      try {
        preferences?.setItem(preferenceKey, JSON.stringify([...enabled]));
      } catch {}
      return sync();
    },
    dispose() {
      disposed = true;
      learning = false;
      access?.removeEventListener("statechange", sync);
      for (const [id, s] of sessions) release(id, s);
    },
  };
}
