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

const naturalBaseCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});
const naturalExactCollator = new Intl.Collator(undefined, {
  numeric: true,
});

export function compareNatural(a, b) {
  const left = String(a ?? "");
  const right = String(b ?? "");
  return (
    naturalBaseCollator.compare(left, right) ||
    naturalExactCollator.compare(left, right)
  );
}

export function compareMidiInputs(a, b) {
  return compareNatural(a?.name, b?.name) || compareNatural(a?.id, b?.id);
}

const preferenceKey = "audctl.midi.enabledInputIds";
export function createMidiInputs({
  requestAccess,
  preferences,
  listenAll = false,
  timeoutMs = 5000,
  onSample = () => {},
  onPorts = () => {},
  onDisconnect = () => {},
  onTimeout = () => {},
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
    timeoutTimer = null,
    cancelRace = null,
    requestId = 0,
    disabled = false,
    disposed = false,
    learning = false,
    status = "idle",
    error = "";
  function clearTimer() {
    if (timeoutTimer !== null) {
      clearTimeout(timeoutTimer);
      timeoutTimer = null;
    }
  }
  function publish() {
    const ids = new Set([...enabled, ...(access?.inputs.keys() || [])]);
    const inputs = [...ids]
      .map((id) => {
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
      })
      .sort(compareMidiInputs);
    if (!disposed) onPorts({ status, error, inputs, disabled });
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
    if (disposed || disabled || access) return;
    if (pending) return pending;
    const id = ++requestId;
    status = "requesting";
    error = "";
    publish();
    pending = (async () => {
      let timedOut = false;
      const rawPromise = Promise.resolve().then(() =>
        requestAccess({ sysex: false }),
      );
      rawPromise.catch(() => {});
      const race = new Promise((resolve, reject) => {
        cancelRace = () => {
          clearTimer();
          resolve(null);
        };
        if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
          timeoutTimer = setTimeout(() => {
            timeoutTimer = null;
            timedOut = true;
            reject(Error("MIDI devices could not be retrieved"));
          }, timeoutMs);
        }
        rawPromise.then(
          (value) => {
            clearTimer();
            resolve(value);
          },
          (err) => {
            clearTimer();
            reject(err);
          },
        );
      });
      try {
        const result = await race;
        if (disposed || disabled || id !== requestId || !result) return;
        access = result;
        access.addEventListener("statechange", sync);
        status = "ready";
        await sync();
      } catch (e) {
        if (disposed || id !== requestId) return;
        if (timedOut) {
          requestId++;
          disabled = true;
          learning = false;
          status = "timeout";
          error = "MIDI devices could not be retrieved";
          publish();
          onTimeout();
        } else {
          status = "error";
          error = String(e);
          publish();
        }
      } finally {
        cancelRace = null;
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
    isDisabled: () => disabled,
    hasEnabled: () => listenAll || enabled.size > 0,
    isEnabled: (id) => listenAll || enabled.has(id),
    setLearning(active) {
      if (disabled) {
        learning = false;
        return;
      }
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
      requestId++;
      clearTimer();
      cancelRace?.();
      learning = false;
      access?.removeEventListener("statechange", sync);
      for (const [id, s] of sessions) release(id, s);
    },
  };
}
