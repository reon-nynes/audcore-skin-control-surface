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
  onSample = () => {},
  onPorts = () => {},
  onDisconnect = () => {},
}) {
  let enabled = new Set();
  try {
    enabled = new Set(JSON.parse(preferences?.getItem(preferenceKey) || "[]"));
  } catch {}
  const sessions = new Map();
  let access,
    pending,
    disposed = false,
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
        enabled: enabled.has(id),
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
    for (const [id, s] of sessions) {
      if (
        !enabled.has(id) ||
        access.inputs.get(id) !== s.port ||
        s.port.state === "disconnected"
      )
        release(id, s);
    }
    const opening = [];
    for (const id of enabled) {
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
    hasEnabled: () => enabled.size > 0,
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
      access?.removeEventListener("statechange", sync);
      for (const [id, s] of sessions) release(id, s);
    },
  };
}
