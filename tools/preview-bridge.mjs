// Development only. Never packaged with the skin. Uses captured host messages.
export async function bootPreview() {
  const snapshot = await (await fetch("/fixtures/resync.json")).json();
  let raw = structuredClone(snapshot.state),
    revision = snapshot.revision,
    listener,
    meterListener,
    meterOptions = null;
  // Existing native projects can be previewed with ?nativeLinks. Start routine mixer QA unlinked.
  if (!new URLSearchParams(location.search).has("nativeLinks")) {
    raw.graph.link_groups = {};
    for (const channel of [...raw.channels,...(raw.graph.chains ?? [])]) {
      channel.mute_group = null;
      channel.link_group = null;
    }
  }
  const calls = [],
    notifications = new Set();
  let past = [],
    future = [],
    editStart,
    editDepth = 0,
    effectMenuAction;
  const historyState = () =>
    structuredClone({
      channels: raw.channels,
      graph: raw.graph,
      primary: raw.primary,
    });
  const checkpoint = () => {
    if (!editDepth) {
      past.push(historyState());
      future = [];
    }
  };
  const documentData = new Map(
    JSON.parse(sessionStorage.getItem("preview.document.storage") || "[]"),
  );
  const persistDocument = () =>
    sessionStorage.setItem(
      "preview.document.storage",
      JSON.stringify([...documentData]),
    );
  const documentStorage = {
    get: async (key) => structuredClone(documentData.get(key) ?? null),
    set: async (key, value) => {
      const candidate = new Map(documentData);
      candidate.set(key, value);
      if (
        new TextEncoder().encode(JSON.stringify(Object.fromEntries(candidate)))
          .length >
        1024 * 1024
      )
        throw Error("Native project storage limit exceeded");
      documentData.set(key, structuredClone(value));
      persistDocument();
    },
    remove: async (key) => {
      documentData.delete(key);
      persistDocument();
    },
    keys: async () => [...documentData.keys()],
  };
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
      if (c[field] !== value) checkpoint();
      const linkedGain = field === "gainDb" && raw.graph?.link_groups?.[c.mute_group]?.gain;
      const members = linkedGain ? raw.channels.filter(row => row.mute_group === c.mute_group) : [c];
      for (const member of members) {
        member[field] = value;
        member[graphField] = value;
        emit("channel", { id: member.id, field, graphField, value });
      }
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
        for (const c of raw.channels)
          if (c.chain_uuid === null) c.chain_uuid = crypto.randomUUID();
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
    recording: {
      async revealSaved(token) {
        calls.push({ method: "recording.revealSaved", token });
      },
    },
    channel: {},
    effect: {},
    history: {
      async beginEdit() {
        calls.push({ method: "history.beginEdit" });
        if (!editDepth++) editStart = historyState();
      },
      async endEdit() {
        calls.push({ method: "history.endEdit" });
        if (
          editDepth &&
          !--editDepth &&
          JSON.stringify(editStart) !== JSON.stringify(historyState())
        ) {
          past.push(editStart);
          future = [];
        }
      },
      async undo() {
        calls.push({ method: "history.undo" });
        if (past.length) {
          future.push(historyState());
          const changes = past.pop();
          Object.assign(raw, structuredClone(changes));
          emit("patch", { changes });
        }
      },
      async redo() {
        calls.push({ method: "history.redo" });
        if (future.length) {
          past.push(historyState());
          const changes = future.pop();
          Object.assign(raw, structuredClone(changes));
          emit("patch", { changes });
        }
      },
    },
    document: {
      storage: documentStorage,
      async save() {
        calls.push({ method: "document.save" });
      },
      async open() {
        calls.push({ method: "document.open" });
      },
      async new() {
        documentData.clear();
        persistDocument();
        raw.document = { name: "Untitled" };
        calls.push({ method: "document.new" });
        emit("snapshot", { state: structuredClone(raw), documentLoaded: true });
      },
    },
    performance: {
      async open() {
        calls.push({ method: "performance.open" });
      },
    },
    notifications: {
      subscribe: (f) => (notifications.add(f), () => notifications.delete(f)),
    },
    meters: {
      subscribe: (f, options = {}) => {
        meterListener = f;
        meterOptions = structuredClone(options);
        return () => {
          meterListener = undefined;
        };
      },
      async setLoudness(enabled) {
        meterOptions = { ...(meterOptions || {}), loudness: !!enabled };
      },
    },
    settings: { async open() {} },
    appearance: {
      async setTheme(theme) {
        calls.push({ method: "appearance.setTheme", value: theme });
        raw.appearance = { ...raw.appearance, theme };
        emit("change", {
          key: "appearance",
          value: structuredClone(raw.appearance),
        });
      },
      async setScale(scale) {
        raw.appearance = { ...raw.appearance, scale };
        emit("change", {
          key: "appearance",
          value: structuredClone(raw.appearance),
        });
      },
    },
    window: (() => {
      let simulatedBounds = null;
      return {
        requiresStartup: () => false,
        async startDrag() {
          calls.push({ method: "window.startDrag" });
        },
        async minimize() {},
        async toggleMaximize() {},
        async close() {
          calls.push({ method: "window.close" });
        },
        async getBounds() {
          return {
            x: simulatedBounds?.x ?? 100,
            y: simulatedBounds?.y ?? 100,
            width: simulatedBounds?.width ?? innerWidth,
            height: simulatedBounds?.height ?? innerHeight,
            dpi: 96,
          };
        },
        async setBounds(next) {
          calls.push({ method: "window.setBounds", bounds: structuredClone(next) });
          simulatedBounds = {
            x: next.x ?? simulatedBounds?.x ?? 100,
            y: next.y ?? simulatedBounds?.y ?? 100,
            width: next.width ?? simulatedBounds?.width ?? innerWidth,
            height: next.height ?? simulatedBounds?.height ?? innerHeight,
          };
        },
        async getDisplays() {
          return [
            {
              bounds: { x: 0, y: 0, width: 1920, height: 1080 },
              workArea: { x: 0, y: 0, width: 1920, height: 1040 },
              dpi: 96,
            },
          ];
        },
      };
    })(),
    menu: {},
  };
  for (const [method, field, graph] of [
    ["setMute", "muted", "mute"],
    ["setHidden", "hidden", "hidden"],
    ["setGain", "gainDb", "gain_db"],
    ["setPhase", "phase"],
    ["setRecording", "recording"],
    ["setFxBypass", "fxBypass", "fx_bypass"],
    ["setName", "name"],
  ])
    bridge.channel[method] = channelSet(`channel.${method}`, field, graph);
  for (const [method, field] of [
    ["setSolo", "solo"],
    ["setSoloSafe", "solo_safe"],
  ])
    bridge.channel[method] = async (id, value, expected) => {
      const c = channel(id);
      if (expected.chain_uuid !== c.chain_uuid)
        throw Error("Channel identity changed");
      calls.push({ method: `channel.${method}`, id, value });
      c[field] = value;
      emit("channel_batch", {
        changes: [{ id, fields: { [field]: value } }],
      });
    };
  for (const [method, field] of [
    ["setSendLevel", "level_db"],
    ["setSendEnabled", "enabled"],
    ["setSendTap", "tap"],
  ])
    bridge.channel[method] = async (id, index, value, expected) => {
      const c = channel(id),
        s = c.sends[index];
      if (s.id !== expected.id) throw Error("Send identity changed");
      if (s[field] !== value) checkpoint();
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
    ["setOffline", "offline"],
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
      if (e[field] !== value) checkpoint();
      e[field] = value;
      calls.push({ method: `effect.${method}`, id, instance, value });
      emit("patch", { changes: { channels: structuredClone(raw.channels) } });
    };
  bridge.effect.openEditor = async () => {
    calls.push({ method: "effect.openEditor" });
  };
  bridge.effect.remove = async (id, instance) => {
    const c = channel(id),
      index = c.rack.findIndex((e) => e.instance === instance);
    if (index < 0) throw Error("Effect is missing");
    checkpoint();
    c.rack.splice(index, 1);
    calls.push({ method: "effect.remove", id, instance });
    emit("patch", { changes: { channels: structuredClone(raw.channels) } });
  };
  bridge.channel.removeSend = async (id, index) => {
    checkpoint();
    channel(id).sends.splice(index, 1);
    calls.push({ method: "channel.removeSend", id, index });
    emit("patch", { changes: { channels: structuredClone(raw.channels) } });
  };
  bridge.channel.addSend = async (id, targetId, expectedChannel) => {
    const c = channel(id);
    if (expectedChannel && expectedChannel.chain_uuid !== c.chain_uuid)
      throw Error("Channel identity changed");
    if (typeof targetId !== "string") throw Error("invalid target");
    let dest, destChannelId;
    if (targetId.startsWith("chain:")) {
      const num = Number(targetId.slice(6));
      if (!Number.isSafeInteger(num)) throw Error("invalid target");
      const target = channel(num);
      dest = { kind: "chain", id: target.id };
      destChannelId = target.id;
      if (c.sends.some((s) => s.dest.kind === "chain" && s.dest.id === num))
        throw Error("duplicate send");
    } else if (targetId.startsWith("sidechain:")) {
      const inst = Number(targetId.slice(10));
      if (!Number.isSafeInteger(inst)) throw Error("invalid target");
      let owner, fx;
      for (const ch of raw.channels) {
        const found = ch.rack.find((e) => e.instance === inst);
        if (found) {
          owner = ch;
          fx = found;
          break;
        }
      }
      if (!owner || !fx || fx.offline) throw Error("target unavailable");
      const hasSc =
        raw.effectInfo?.[inst]?.hasSidechain ??
        fx.latency_cache?.has_sidechain ??
        false;
      if (!hasSc) throw Error("target unavailable");
      dest = { kind: "sidechain", instance: inst };
      destChannelId = owner.id;
      if (
        c.sends.some(
          (s) => s.dest.kind === "sidechain" && s.dest.instance === inst,
        )
      )
        throw Error("duplicate send");
    } else throw Error("invalid target");

    // Cycle check: reject if destChannelId can already reach id.
    const owners = new Map();
    for (const ch of raw.channels)
      for (const e of ch.rack) owners.set(e.instance, ch.id);
    const seen = new Set([destChannelId]);
    const queue = [destChannelId];
    while (queue.length) {
      const cur = queue.shift();
      if (cur === id) throw Error("feedback loop");
      for (const s of channel(cur).sends) {
        const nextId =
          s.dest.kind === "chain"
            ? s.dest.id
            : s.dest.kind === "sidechain"
              ? owners.get(s.dest.instance)
              : undefined;
        if (nextId !== undefined && !seen.has(nextId)) {
          seen.add(nextId);
          queue.push(nextId);
        }
      }
    }

    checkpoint();
    c.sends.push({
      dest,
      enabled: true,
      id: crypto.randomUUID(),
      level_db: 0,
      tap: 2,
    });
    calls.push({ method: "channel.addSend", id, targetId });
    emit("patch", { changes: { channels: structuredClone(raw.channels) } });
  };
  bridge.effect.openBrowser = async (id) => {
    calls.push({ method: "effect.openBrowser", id });
  };
  bridge.channel.setOrder = async (ids, expected) => {
    checkpoint();
    calls.push({ method: "channel.setOrder", ids, expected });
    raw.channels = ids.map((id) => channel(id));
    emit("patch", { changes: { channels: structuredClone(raw.channels) } });
  };
  bridge.channel.moveSend = async (id, from, to) => {
    checkpoint();
    const c = channel(id);
    c.sends.splice(to, 0, c.sends.splice(from, 1)[0]);
    calls.push({ method: "channel.moveSend", id, from, to });
    emit("patch", { changes: { channels: structuredClone(raw.channels) } });
  };
  bridge.effect.move = async (id, instance, index) => {
    checkpoint();
    const c = channel(id),
      from = c.rack.findIndex((e) => e.instance === instance);
    c.rack.splice(index, 0, c.rack.splice(from, 1)[0]);
    calls.push({ method: "effect.move", id, instance, index });
    emit("patch", { changes: { channels: structuredClone(raw.channels) } });
  };
  bridge.effect.copyTo = async (id, instance, target, index) => {
    checkpoint();
    const e = structuredClone(
      channel(id).rack.find((e) => e.instance === instance),
    );
    e.instance =
      Math.max(...raw.channels.flatMap((c) => c.rack.map((e) => e.instance))) +
      1;
    e.effect_uuid = crypto.randomUUID();
    channel(target).rack.splice(index, 0, e);
    calls.push({ method: "effect.copyTo", id, instance, target, index });
    emit("patch", { changes: { channels: structuredClone(raw.channels) } });
  };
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
    "ChannelSettings",
    "Send",
    "SendPrimary",
    "AddSend",
    "Link",
    "LinkSettings",
    "Solo",
  ])
    bridge.menu[`open${kind}`] = async (...args) => {
      calls.push({ method: `menu.open${kind}`, args });
    };
  bridge.menu.openEffect = async (id, instance, rect, identity) => {
    calls.push({
      method: "menu.openEffect",
      args: [id, instance, rect, identity],
    });
    const action = effectMenuAction;
    effectMenuAction = undefined;
    if (action) {
      const effect = channel(id).rack.find((e) => e.instance === instance);
      checkpoint();
      if (action === "bypass") effect.bypass = !effect.bypass;
      else effect.offline = action === "offline";
      emit("patch", { changes: { channels: structuredClone(raw.channels) } });
    }
    return null;
  };
  window.audcore = bridge;
  // Legacy export QA stand-in. Main project files always use native document commands.
  window.showSaveFilePicker = async (options) => ({
    name: options.suggestedName,
    createWritable: async () => {
      let text;
      return {
        write: async (value) => (text = value),
        close: async () => {
          const url = URL.createObjectURL(
              new Blob([text], { type: "application/json" }),
            ),
            a = document.createElement("a");
          a.href = url;
          a.download = options.suggestedName;
          document.body.append(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 30000);
        },
        abort: async () => {},
      };
    },
  });
  window.previewHost = {
    calls,
    get meterOptions() {
      return structuredClone(meterOptions);
    },
    chooseEffectMenu(action) {
      effectMenuAction = action;
    },
    openDocument(entries, name = "Untitled", channels) {
      documentData.clear();
      for (const [key, value] of entries)
        documentData.set(key, structuredClone(value));
      persistDocument();
      raw.document = { name };
      if (channels) raw.channels = structuredClone(channels);
      past = [];
      future = [];
      emit("snapshot", { state: structuredClone(raw), documentLoaded: true });
    },
    notify(event) {
      for (const f of notifications) f(event);
    },
    patch(changes) {
      Object.assign(raw, structuredClone(changes));
      emit("patch", { changes: structuredClone(changes) });
    },
    meters(frame) {
      meterListener?.(frame);
    },
    setChannelControls(patch) {
      raw.channelControls = { ...(raw.channelControls || {}), ...patch };
      if (raw.channelControls.gainLimit === true) {
        const capChannels = (chs) => {
          let changed = false;
          for (const ch of chs || []) {
            if (ch.gainDb > 0) {
              ch.gainDb = 0;
              ch.gain_db = 0;
              changed = true;
            }
            for (const s of ch.sends || []) {
              if (s.level_db > 0) {
                s.level_db = 0;
                changed = true;
              }
            }
          }
          return changed;
        };
        for (const snap of [...past, ...future]) capChannels(snap.channels);
        if (capChannels(raw.channels)) {
          emit("patch", {
            changes: {
              channelControls: structuredClone(raw.channelControls),
              channels: structuredClone(raw.channels),
            },
          });
          return;
        }
      }
      emit("change", {
        key: "channelControls",
        value: structuredClone(raw.channelControls),
      });
    },
    setChannelField(id, fields) {
      const c = channel(id);
      Object.assign(c, structuredClone(fields));
      emit("channel_batch", {
        changes: [{ id, fields: structuredClone(fields) }],
      });
    },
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
