import { clampOperationValue } from "../mixer/strip-layout.mjs";

/** Decode only message shapes captured from the supplied host. Raw identities never enter .audctl. */
export function readEvent(event, previous) {
  if (!Number.isSafeInteger(event?.revision))
    throw Error("Invalid host revision");
  if (event.type === "snapshot") {
    if (!Array.isArray(event.state?.channels))
      throw Error("Invalid host snapshot");
    return structuredClone(event.state);
  }
  const raw = structuredClone(previous);
  if (
    event.type === "change" &&
    typeof event.key === "string" &&
    !["__proto__", "prototype", "constructor"].includes(event.key)
  )
    raw[event.key] = structuredClone(event.value);
  else if (
    event.type === "patch" &&
    event.changes &&
    !Array.isArray(event.changes)
  ) {
    for (const [key, value] of Object.entries(event.changes)) {
      if (["__proto__", "constructor", "prototype"].includes(key))
        throw Error("Invalid patch");
      raw[key] = structuredClone(value);
    }
  } else if (event.type === "graph_patch") {
    const changes = event.changes;
    if (
      !raw.graph ||
      typeof raw.graph !== "object" ||
      Array.isArray(raw.graph) ||
      !changes ||
      typeof changes !== "object" ||
      Array.isArray(changes) ||
      !Object.keys(changes).length ||
      Object.keys(changes).some(
        (key) => !["link_groups", "link_slots"].includes(key),
      )
    )
      throw Error("Invalid graph patch");
    raw.graph = { ...raw.graph, ...structuredClone(changes) };
  } else if (event.type === "effect_batch") {
    const seen = new Set();
    if (
      !Array.isArray(event.changes) ||
      !event.changes.length ||
      event.changes.some((change) => {
        if (
          !change ||
          !Number.isSafeInteger(change.id) ||
          seen.has(change.id) ||
          !raw.channels.some((c) => c.id === change.id) ||
          !Array.isArray(change.rack)
        )
          return true;
        seen.add(change.id);
        return false;
      })
    )
      throw Error("Invalid effect batch");
    for (const change of event.changes) {
      const rack = structuredClone(change.rack);
      const channel = raw.channels.find((c) => c.id === change.id);
      channel.rack = rack;
      const chain = raw.graph?.chains?.find((c) => c.id === change.id);
      if (chain) chain.rack = structuredClone(rack);
    }
  } else if (event.type === "structure") {
    if (
      !Array.isArray(event.channels) ||
      !Array.isArray(event.chains) ||
      !raw.graph ||
      typeof raw.graph !== "object" ||
      Array.isArray(raw.graph)
    )
      throw Error("Invalid structure event");
    raw.channels = structuredClone(event.channels);
    raw.graph = { ...raw.graph, chains: structuredClone(event.chains) };
  } else if (event.type === "channel" || event.type === "channel_batch") {
    const changes =
      event.type === "channel"
        ? [event]
        : event.changes?.flatMap((c) =>
            Object.entries(c.fields || {}).map(([field, value]) => ({
              id: c.id,
              field,
              value,
            })),
          );
    if (!Array.isArray(changes)) throw Error("Unsupported channel batch");
    const forbidden = new Set(["id", "__proto__", "prototype", "constructor"]);
    for (const change of changes) {
      const channel = raw.channels.find((c) => c.id === change.id);
      if (
        !channel ||
        typeof change.field !== "string" ||
        !change.field ||
        forbidden.has(change.field) ||
        (change.graphField !== undefined &&
          (typeof change.graphField !== "string" ||
            !change.graphField ||
            forbidden.has(change.graphField))) ||
        ![
          "muted",
          "gainDb",
          "name",
          "phase",
          "fxBypass",
          "fx_bypass",
          "bypass",
          "ignore_latency",
          "solo",
          "solo_safe",
          "recording",
          "recording_stopping",
          "recording_tap",
          "mute_group",
          "mute_shortcut",
          "recording_group",
          "hidden",
          "align_right",
          "inputs",
          "virtual_input",
          "sends",
          "rack",
          "channel_mode",
          "color",
          "icon",
          "purpose",
          "chain_uuid",
          "source_uuid",
        ].includes(change.field)
      )
        throw Error("Unsupported channel change");
      if (change.field === "rack" && !Array.isArray(change.value))
        throw Error("Invalid channel rack");
      const value = structuredClone(change.value);
      channel[change.field] = value;
      if (change.field === "fx_bypass") channel.fxBypass = Boolean(value);
      else if (change.field === "fxBypass") channel.fx_bypass = Boolean(value);
      if (change.displayColor !== undefined) {
        channel.displayColor = change.displayColor;
      } else if (change.graphField === "color" || change.field === "color") {
        delete channel.displayColor;
      }
      if (change.graphField) {
        channel[change.graphField] = structuredClone(value);
        const chain = raw.graph?.chains?.find((c) => c.id === change.id);
        if (chain) chain[change.graphField] = structuredClone(value);
      }
    }
  } else if (event.type === "order") {
    const ids = event.ids;
    if (
      !Array.isArray(ids) ||
      ids.length !== raw.channels.length ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => !raw.channels.some((c) => c.id === id))
    )
      throw Error("Invalid channel order");
    raw.channels = ids.map((id) => raw.channels.find((c) => c.id === id));
    if (
      raw.graph?.chains &&
      ids.every((id) => raw.graph.chains.some((c) => c.id === id))
    )
      raw.graph.chains = ids.map((id) =>
        raw.graph.chains.find((c) => c.id === id),
      );
  } else if (
    event.type === "primary" &&
    Number.isSafeInteger(event.instance) &&
    event.parameter === null
  ) {
    if (raw.primary) delete raw.primary[event.instance];
  } else if (
    event.type === "primary" &&
    Number.isSafeInteger(event.instance) &&
    event.parameter &&
    Number.isSafeInteger(event.parameter.id) &&
    Number.isFinite(event.parameter.normalized)
  ) {
    if (
      !raw.channels.some((c) =>
        c.rack.some((e) => e.instance === event.instance),
      )
    )
      throw Error("Primary effect identity is missing");
    const parameter = structuredClone(event.parameter);
    parameter.normalized = Math.max(0, Math.min(1, parameter.normalized));
    raw.primary = {
      ...raw.primary,
      [event.instance]: parameter,
    };
  } else throw Error(`Unverified host event: ${event.type}`);
  if (!Array.isArray(raw.channels)) throw Error("Invalid channel list");
  const old = new Map(
    previous.channels.flatMap((c) =>
      c.rack.map((e) => [e.instance, e.effect_uuid]),
    ),
  );
  const current = new Map(
    raw.channels.flatMap((c) =>
      c.rack.map((e) => [e.instance, e.effect_uuid]),
    ),
  );
  const pruneStale = (map) => {
    if (!map || typeof map !== "object") return;
    for (const instance of Object.keys(map))
      if (
        !current.has(Number(instance)) ||
        old.get(Number(instance)) !== current.get(Number(instance))
      )
        delete map[instance];
  };
  if (!(event.type === "change" && event.key === "primary") && !(event.type === "patch" && Object.hasOwn(event.changes, "primary")))
    pruneStale(raw.primary);
  if (!(event.type === "change" && event.key === "missingEffects") && !(event.type === "patch" && Object.hasOwn(event.changes, "missingEffects")))
    pruneStale(raw.missingEffects);
  if (!(event.type === "change" && event.key === "effectInfo") && !(event.type === "patch" && Object.hasOwn(event.changes, "effectInfo")))
    pruneStale(raw.effectInfo);
  return raw;
}

function readLinkedFxSlots(rack, positions, slotCount) {
  const count = Math.max(rack.length, slotCount);
  const slots = Array(count).fill(null);
  let next = 0;
  for (let i = 0; i < rack.length; i++) {
    const raw = positions?.[rack[i].instance];
    const desired =
      Number.isInteger(raw) && raw >= 0 && raw < 128 ? raw : next;
    const maxSlot = count - (rack.length - i);
    const slot = Math.max(next, Math.min(desired, maxSlot));
    slots[slot] = rack[i].effect_uuid;
    next = slot + 1;
  }
  while (slots.at(-1) === null) slots.pop();
  return slots;
}

function readFxSlots(rack, positions) {
  const slots = [];
  const occupied = new Map();
  for (const effect of rack) {
    const index = positions?.[effect.instance];
    if (Number.isInteger(index) && index >= 0 && index < 128 && !slots[index]) {
      slots[index] = effect.effect_uuid;
      occupied.set(effect.effect_uuid, index);
    }
  }
  if (!slots.length) return;
  let next = 0;
  for (const { effect_uuid: id } of rack) {
    if (occupied.has(id)) {
      next = Math.max(next, occupied.get(id) + 1);
      continue;
    }
    while (slots[next]) next++;
    const index = next < 128 ? next : slots.findIndex((slot) => !slot);
    if (index < 0) break;
    slots[index] = id;
    next = index + 1;
  }
  // Keep display order consistent with the authoritative rack processing order.
  let cursor = 0;
  return Array.from(slots, (id) =>
    id ? (rack[cursor++]?.effect_uuid ?? null) : null,
  );
}

function readFxSlotPositions(rack, positions) {
  if (!positions || typeof positions !== "object") return;
  const map = new Map();
  for (const effect of rack) {
    const index = positions[effect.instance];
    if (Number.isInteger(index) && index >= 0 && index < 128)
      map.set(effect.effect_uuid, index);
  }
  return map.size ? map : undefined;
}

/** @typedef {{revision:number,epoch:number,ready:boolean,playing:boolean,channels:Map,display:object,raw:object}} HostState */
export function normalizeState(raw, revision, epoch) {
  const channels = new Map();
  const effectsByInstance = new Map();
  const linkGroups = raw.graph?.link_groups;
  const slotLinkMaxEffects = new Map();
  const validEffectId = (id) =>
    typeof id === "string" &&
    id.length > 0 &&
    id.length <= 256 &&
    !["__proto__", "prototype", "constructor"].includes(id);
  for (const c of raw.channels) {
    if (c.mute_group && linkGroups?.[c.mute_group]?.slots === true) {
      const prevMax = slotLinkMaxEffects.get(c.mute_group) || 0;
      if (c.rack.length > prevMax)
        slotLinkMaxEffects.set(c.mute_group, c.rack.length);
    }
    for (const e of c.rack) {
      if (effectsByInstance.has(e.instance))
        effectsByInstance.set(e.instance, null);
      else effectsByInstance.set(e.instance, e);
    }
  }
  for (const c of raw.channels) {
    if (c.chain_uuid === null || c.chain_uuid === undefined) {
      const error = Error("Waiting for new channel identity");
      error.transient = true;
      throw error;
    }
    if (
      typeof c.chain_uuid !== "string" ||
      !c.chain_uuid ||
      channels.has(c.chain_uuid)
    )
      throw Error("Ambiguous channel identity");
    const id = c.chain_uuid;
    const uuids = new Set();
    const rack = c.rack.filter((e) => {
      if (!validEffectId(e.effect_uuid) || uuids.has(e.effect_uuid))
        return false;
      uuids.add(e.effect_uuid);
      return true;
    });
    const slotsLinked = Boolean(
      c.mute_group && linkGroups?.[c.mute_group]?.slots === true,
    );
    const linkedSlotCount = slotsLinked
      ? slotLinkMaxEffects.get(c.mute_group) || 0
      : undefined;
    const nativeFxSlots = slotsLinked
      ? readLinkedFxSlots(rack, raw.graph?.link_slots, linkedSlotCount)
      : readFxSlots(rack, raw.graph?.link_slots);
    const nativeFxSlotPositions = readFxSlotPositions(
      rack,
      raw.graph?.link_slots,
    );
    channels.set(id, {
      id,
      name:
        raw.channelLabels?.[c.id] || c.name || c.purpose || `Channel ${c.id}`,
      hidden: !!c.hidden,
      displayColor: c.displayColor || "#8b949c",
      icon: c.icon || "",
      input: c.inputs,
      inputLabel: raw.inputLabels?.[c.id] || "",
      muted: !!c.muted,
      solo: !!c.solo,
      soloSafe: !!c.solo_safe,
      gainDb: c.gainDb ?? c.gain_db ?? 0,
      recording: !!c.recording,
      recordingStopping: !!c.recording_stopping,
      phase: c.phase ?? 0,
      fxBypass: !!(c.fxBypass ?? c.fx_bypass),
      alignRight: !!c.align_right,
      identity: c,
      effectIdentityPending: rack.length !== c.rack.length,
      slotsLinked,
      linkedSlotCount,
      nativeFxSlots,
      nativeFxSlotPositions,
      effects: rack.map((e) => ({
        instance: e.effect_uuid,
        name: raw.effectLabels?.[e.instance] || e.alias || e.name,
        bypass: !!e.bypass,
        offline: !!e.offline,
        wet: Number.isFinite(e.wet) ? Math.max(0, Math.min(1, e.wet)) : 1,
        primaries:
          raw.primary?.[e.instance] &&
          Number.isSafeInteger(raw.primary[e.instance].id) &&
          Number.isFinite(raw.primary[e.instance].normalized)
            ? [
                {
                  id: String(raw.primary[e.instance].id),
                  name: raw.primary[e.instance].label,
                  normalized: Math.max(0, Math.min(1, raw.primary[e.instance].normalized)),
                  defaultNormalized: raw.primary[e.instance].default_normalized,
                  metadata: raw.primary[e.instance],
                },
              ]
            : [],
        identity: { channel: c, ...e },
      })),
      sends: c.sends.map((s, index) => {
        const target = raw.channels.find(
          (t) => s.dest.kind === "chain" && t.id === s.dest.id,
        )?.chain_uuid;
        const targetEffect =
          s.dest.kind === "sidechain"
            ? effectsByInstance.get(s.dest.instance)
            : null;
        const effect = targetEffect?.effect_uuid;
        const destination =
            target ??
            (s.dest.kind === "sidechain"
              ? `sidechain:${effect || s.dest.instance}`
              : s.dest.kind === "chain"
                ? `channel-pending:${s.dest.id}`
                : `output:${s.dest.pair ?? ""}`),
          fallbackDiscriminator = `unkeyed:${destination}`,
          duplicateOrdinal = c.sends
            .slice(0, index)
            .filter(
              (other) => JSON.stringify(other.dest) === JSON.stringify(s.dest),
            ).length,
          fallback = duplicateOrdinal
            ? `${fallbackDiscriminator}:duplicate:${duplicateOrdinal}`
            : fallbackDiscriminator;
        return {
          targetChannelId:
            target ??
            (s.dest.kind === "sidechain"
              ? `sidechain:${effect || "missing"}`
              : `output:${s.dest.pair ?? ""}`),
          replayable:
            typeof s.id === "string" && !!s.id && (!!target || !!effect),
          label: target
            ? null
            : s.dest.kind === "sidechain"
              ? raw.effectLabels?.[s.dest.instance] || targetEffect?.alias || targetEffect?.name || raw.sidechainLabels?.[s.dest.instance] || "Missing sidechain"
              : raw.outputLabels?.[s.dest.pair]?.stereo || "Output",
          discriminator: typeof s.id === "string" && s.id ? s.id : fallback,
          fallbackDiscriminator: fallback,
          index,
          levelDb: s.level_db,
          enabled: s.enabled,
          tap: s.tap,
          identity: s,
        };
      }),
    });
  }
  return {
    revision,
    epoch,
    ready: true,
    playing: !!raw.transport?.playing,
    channels,
    display: raw.display || {},
    raw,
  };
}

export function createHostAdapter(bridge) {
  return {
    subscribe: (f) => bridge.state.subscribe(f),
    resync: () => bridge.state.resync(),
    readEvent,
    normalize: normalizeState,
    window: bridge.window || {},
    bridge,
    capabilities: {
      primary: typeof bridge.effect?.setPrimary === "function",
      effectSlots: typeof bridge.effect?.moveSlot === "function",
      effectOffline: typeof bridge.effect?.setOffline === "function",
      input: false,
      methods: Object.fromEntries(
        Object.entries(bridge)
          .filter(([, v]) => v && typeof v === "object")
          .map(([k, v]) => [k, Object.keys(v)]),
      ),
    },
    subscribeMeters: (f, loudness) =>
      bridge.meters?.subscribe(f, { loudness }) || (() => {}),
    subscribeNotifications: (f) =>
      bridge.notifications?.subscribe((event) =>
        f({ ...event, type: event.type ?? event.level }),
      ) || (() => {}),
    beginEdit: () => bridge.history.beginEdit(),
    endEdit: () => bridge.history.endEdit(),
    channelTarget(id) {
      const state = this.currentState();
      if (!state.ready) throw Error("Waiting for audcore state");
      const c = state.channels.get(id);
      if (!c) throw Error("Channel is missing");
      return c;
    },
    setHidden(id, hidden) {
      const c = this.channelTarget(id);
      return bridge.channel.setHidden(c.identity.id, hidden, c.identity);
    },
    setSendValue({ channel, send, destination, routeContext }, field, value) {
      const c = this.channelTarget(channel),
        s = c.sends.find((s) => s.discriminator === send);
      if (
        !s ||
        (destination !== undefined && s.targetChannelId !== destination)
      )
        throw Error("Send is missing or its route changed");
      if (
        routeContext !== undefined &&
        routeContext !==
          JSON.stringify([
            this.currentState().raw?.graph?.backend,
            this.currentState().raw?.graph?.output_device,
            this.currentState().raw?.outputLabels,
          ])
      )
        throw Error("Send is missing or its route changed");
      if (field !== "level" && field !== "enabled" && field !== "tap")
        throw Error("Invalid send control");
      const sendMax =
        this.currentState().raw?.channelControls?.gainLimit === true ? 0 : 6;
      if (
        field === "level" &&
        (!Number.isFinite(value) || value < -60 || value > sendMax)
      )
        throw Error("Invalid send level");
      if (field === "enabled" && typeof value !== "boolean")
        throw Error("Invalid send state");
      if (
        field === "tap" &&
        (!Number.isInteger(value) || value < 0 || value > 2)
      )
        throw Error("Invalid send tap");
      return bridge.channel[
        field === "level"
          ? "setSendLevel"
          : field === "tap"
            ? "setSendTap"
            : "setSendEnabled"
      ](c.identity.id, s.index, value, s.identity);
    },
    reorderTracks(ids) {
      const state = this.currentState();
      if (!state.ready) throw Error("Waiting for audcore state");
      const channels = [...state.channels.values()];
      if (
        ids.length !== channels.length ||
        new Set(ids).size !== ids.length ||
        ids.some((id) => !state.channels.has(id))
      )
        throw Error("Track order changed");
      return bridge.channel.setOrder(
        ids.map((id) => state.channels.get(id).identity.id),
        channels.map((c) => [
          c.identity.id,
          { chain_uuid: c.id, source_uuid: c.identity.source_uuid },
          c.hidden,
          c.alignRight,
        ]),
      );
    },
    removeEffect({ channel, instance }) {
      const c = this.channelTarget(channel),
        e = c.effects.find((e) => e.instance === instance);
      if (!e) throw Error("Effect is missing");
      return bridge.effect.remove(
        c.identity.id,
        e.identity.instance,
        e.identity,
      );
    },
    moveEffect({ channel, instance }, index) {
      const c = this.channelTarget(channel),
        e = c.effects.find((e) => e.instance === instance);
      if (
        !e ||
        !Number.isInteger(index) ||
        index < 0 ||
        index >= c.effects.length
      )
        throw Error("Effect is missing");
      return bridge.effect.move(
        c.identity.id,
        e.identity.instance,
        index,
        e.identity,
        c.effects[index]?.identity,
      );
    },
    moveEffectSlot({ channel, instance }, index) {
      const c = this.channelTarget(channel);
      const e = c.effects.find((effect) => effect.instance === instance);
      if (!e || !Number.isInteger(index) || index < 0 || index >= 128)
        throw Error("Invalid effect slot");
      if (!this.capabilities.effectSlots) throw Error("Linked slots unavailable");
      const slots = c.nativeFxSlots ?? c.effects.map((effect) => effect.instance);
      const occupant = c.effects.find((effect) => effect.instance === slots[index]);
      return bridge.effect.moveSlot(
        c.identity.id,
        e.identity.instance,
        index,
        e.identity,
        occupant ? occupant.identity : null,
      );
    },
    copyEffect({ channel, instance }, target, index) {
      const c = this.channelTarget(channel),
        e = c.effects.find((e) => e.instance === instance),
        dest = this.channelTarget(target);
      if (
        !e ||
        !Number.isInteger(index) ||
        index < 0 ||
        index > dest.effects.length
      )
        throw Error("Effect is missing");
      return bridge.effect.copyTo(
        c.identity.id,
        e.identity.instance,
        dest.identity.id,
        index,
        e.identity,
        dest.identity,
        dest.identity.rack,
      );
    },
    moveSend({ channel, send }, index) {
      const c = this.channelTarget(channel),
        s = c.sends.find((s) => s.discriminator === send);
      if (
        !s ||
        !Number.isInteger(index) ||
        index < 0 ||
        index >= c.sends.length
      )
        throw Error("Send is missing");
      return bridge.channel.moveSend(
        c.identity.id,
        s.index,
        index,
        c.identity.sends,
        c.identity,
      );
    },
    removeSend({ channel, send, destination }) {
      const c = this.channelTarget(channel),
        s = c.sends.find((s) => s.discriminator === send);
      if (!s || s.targetChannelId !== destination)
        throw Error("Send is missing or its route changed");
      return bridge.channel.removeSend(c.identity.id, s.index, s.identity);
    },
    addSend(channel, target) {
      const c = this.channelTarget(channel);
      if (target?.kind === "chain") {
        const dest = this.channelTarget(target.channelId);
        return bridge.channel.addSend(
          c.identity.id,
          `chain:${dest.identity.id}`,
          c.identity,
        );
      }
      if (target?.kind === "sidechain") {
        const dest = this.channelTarget(target.channelId);
        const e = dest.effects.find(
          (effect) => effect.identity.instance === target.effectInstance,
        );
        if (!e) throw Error("Effect is missing");
        return bridge.channel.addSend(
          c.identity.id,
          `sidechain:${e.identity.instance}`,
          c.identity,
        );
      }
      throw Error("Invalid send target");
    },
    addEffect(channel) {
      const c = this.channelTarget(channel);
      return bridge.effect.openBrowser(c.identity.id, c.identity);
    },
    openEffectEditor({ channel, instance }) {
      if (!this.currentState().ready) throw Error("Waiting for audcore state");
      const c = this.currentState().channels.get(channel),
        e = c?.effects.find((e) => e.instance === instance);
      if (!c || !e) throw Error("Effect is missing");
      return bridge.effect.openEditor(
        c.identity.id,
        e.identity.instance,
        e.identity,
      );
    },
    openMenu(kind, { target, anchor }) {
      const state = this.currentState();
      if (!state.ready) throw Error("Waiting for audcore state");
      const c = state.channels.get(
        typeof target === "string" ? target : target?.channel || target?.id,
      );
      const rect = {
        x: anchor.x,
        y: anchor.y,
        width: anchor.width,
        height: anchor.height,
      };
      if (["System", "Transport", "AddChannel", "ChannelList"].includes(kind))
        return bridge.menu[`open${kind}`](rect);
      if (!c) throw Error("Channel is missing");
      if (kind === "ChannelSettings")
        return bridge.menu.openChannelSettings(c.identity.id, c.identity);
      if (kind === "Effect") {
        const e = c.effects.find((e) => e.instance === target.instance);
        if (!e) throw Error("Effect is missing");
        return bridge.menu.openEffect(
          c.identity.id,
          e.identity.instance,
          rect,
          e.identity,
        );
      }
      if (kind === "Send" || kind === "SendPrimary") {
        const s = c.sends.find((s) => s.discriminator === target.send);
        if (!s) throw Error("Send is missing");
        return bridge.menu[`open${kind}`](
          c.identity.id,
          s.index,
          rect,
          s.identity,
        );
      }
      return bridge.menu[`open${kind}`](c.identity.id, rect, c.identity);
    },
    async execute(op, target) {
      const state = this.currentState?.();
      if (state && !state.ready)
        throw Error("Waiting for audcore state");
      const effective = clampOperationValue(op, state);
      const { channel, effect, send } = target;
      const c = channel?.identity;
      if (effective.kind === "transport.playing")
        return bridge.transport.setPlaying(effective.value);
      const channelMethods = {
        "channel.mute": "setMute",
        "channel.hidden": "setHidden",
        "channel.solo": "setSolo",
        "channel.soloSafe": "setSoloSafe",
        "channel.gain": "setGain",
        "channel.recording": "setRecording",
        "channel.phase": "setPhase",
        "channel.fxBypass": "setFxBypass",
        "channel.name": "setName",
      };
      if (channelMethods[effective.kind])
        return bridge.channel[channelMethods[effective.kind]](
          c.id,
          effective.value,
          c,
        );
      const sendMethods = {
        "send.level": "setSendLevel",
        "send.enabled": "setSendEnabled",
        "send.tap": "setSendTap",
      };
      if (sendMethods[effective.kind])
        return bridge.channel[sendMethods[effective.kind]](
          c.id,
          send.index,
          effective.value,
          send.identity,
        );
      const effectMethods = {
        "effect.bypass": "setBypass",
        "effect.offline": "setOffline",
        "effect.wet": "setWet",
      };
      if (effective.kind === "effect.primary")
        return bridge.effect.setPrimary(
          c.id,
          effect.identity.instance,
          Number(effective.parameter),
          effective.value,
          effect.identity,
        );
      if (effectMethods[effective.kind])
        return bridge.effect[effectMethods[effective.kind]](
          c.id,
          effect.identity.instance,
          effective.value,
          effect.identity,
        );
      throw Error(`Operation unavailable: ${effective.kind}`);
    },
  };
}

export function hasNativeMixerLinks(state) {
  if (!state?.ready) return false;
  return [...state.channels.values()].some(({identity}) => Boolean(identity?.mute_group || identity?.link_group));
}
