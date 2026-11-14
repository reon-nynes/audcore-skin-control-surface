// Development only. Never packaged with the skin. Uses captured host messages.
export async function bootPreview() {
  const snapshot = await (await fetch("/fixtures/resync.json")).json();
  let raw = structuredClone(snapshot.state),
    revision = snapshot.revision,
    listener;
  const calls = [],
    notifications = new Set();
  const emit = (type, payload) =>
    listener?.({ type, revision: ++revision, ...payload });
  const channel = (id) => {
    const c = raw.channels.find((c) => c.id === id);
    if (!c) throw Error("Channel is missing");
    return c;
  };
  const channelSet =
    (method, field, graphField = field) =>
    (id, value, expected) => {
      const c = channel(id);
      if (expected.chain_uuid !== c.chain_uuid)
        throw Error("Channel identity changed");
      calls.push({ method, id, value });
      c[field] = value;
      c[graphField] = value;
      emit("channel", { id, field, graphField, value });
      return Promise.resolve();
    };
  const bridge = {
    i18n: {
      getLanguage: () => raw.i18n?.language || "en",
      async setLanguage(language) {
        raw.i18n = { language, messages: {} };
        emit("change", { key: "i18n", value: structuredClone(raw.i18n) });
      },
    },
    state: {
      async subscribe(f) {
        if (listener) throw Error("Only one state subscription");
        listener = f;
        f({
          type: "snapshot",
          revision: ++revision,
          state: structuredClone(raw),
        });
        return () => (listener = undefined);
      },
      async resync() {
        emit("snapshot", { state: structuredClone(raw) });
      },
    },
    transport: {
      async setPlaying(value) {
        calls.push({ method: "transport.setPlaying", value });
        raw.transport.playing = value;
        emit("change", { key: "transport", value: { playing: value } });
      },
    },
    channel: {},
    effect: {},
    history: { async beginEdit() {}, async endEdit() {} },
    notifications: {
      subscribe: (f) => (notifications.add(f), () => notifications.delete(f)),
    },
    meters: { subscribe: () => () => {} },
    settings: { async open() {} },
    appearance: {
      async setScale(scale) {
        raw.appearance = { ...raw.appearance, scale };
        emit("change", {
          key: "appearance",
          value: structuredClone(raw.appearance),
        });
      },
    },
    window: {
      requiresStartup: () => false,
      async startDrag() {
        calls.push({ method: "window.startDrag" });
      },
      async minimize() {},
      async toggleMaximize() {},
      async close() {},
      async getBounds() {
        return { width: innerWidth, height: innerHeight };
      },
    },
    menu: {},
  };
  for (const [method, field, graph] of [
    ["setMute", "muted", "mute"],
    ["setGain", "gainDb", "gain_db"],
    ["setSolo", "solo"],
    ["setSoloSafe", "solo_safe"],
    ["setPhase", "phase"],
    ["setRecording", "recording"],
    ["setFxBypass", "fxBypass", "fx_bypass"],
    ["setName", "name"],
  ])
    bridge.channel[method] = channelSet(`channel.${method}`, field, graph);
  for (const [method, field] of [
    ["setSendLevel", "level_db"],
    ["setSendEnabled", "enabled"],
    ["setSendTap", "tap"],
  ])
    bridge.channel[method] = async (id, index, value, expected) => {
      const c = channel(id),
        s = c.sends[index];
      if (s.id !== expected.id) throw Error("Send identity changed");
      s[field] = value;
      calls.push({ method: `channel.${method}`, id, index, value });
      emit("channel", {
        id,
        field: "sends",
        graphField: "sends",
        value: structuredClone(c.sends),
      });
    };
  for (const [method, field] of [
    ["setBypass", "bypass"],
    ["setWet", "wet"],
  ])
    bridge.effect[method] = async (id, instance, value, expected) => {
      const c = channel(id),
        e = c.rack.find((e) => e.instance === instance);
      if (
        e.effect_uuid !== expected.effect_uuid ||
        c.chain_uuid !== expected.channel.chain_uuid
      )
        throw Error("Effect identity changed");
      e[field] = value;
      calls.push({ method: `effect.${method}`, id, instance, value });
      emit("patch", { changes: { channels: structuredClone(raw.channels) } });
    };
  bridge.effect.openEditor = async () => {};
  for (const kind of [
    "System",
    "Transport",
    "AddChannel",
    "ChannelList",
    "Input",
    "InputContext",
    "Shortcut",
    "Recording",
    "Channel",
    "Effect",
    "Send",
    "SendPrimary",
  ])
    bridge.menu[`open${kind}`] = async () => {};
  window.audcore = bridge;
  window.previewHost = {
    calls,
    getState: () => structuredClone(raw),
    change(id, field, value) {
      const map = {
        gainDb: "setGain",
        muted: "setMute",
        solo: "setSolo",
        solo_safe: "setSoloSafe",
        fxBypass: "setFxBypass",
        name: "setName",
      };
      if (!map[field]) throw Error("Unmapped simulated control");
      return bridge.channel[map[field]](id, value, channel(id));
    },
    snapshot() {
      return bridge.state.resync();
    },
  };
  document.title = "Audcore Control Surface — Preview";
}
