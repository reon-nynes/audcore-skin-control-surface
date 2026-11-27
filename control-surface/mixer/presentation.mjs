export const SPACER_WIDTHS = [1 / 6, 1 / 5, 1 / 4, 1 / 3, 1 / 2, 1];
export function fxDelay(channel, raw) {
  const rate = raw.audio?.sampleRate;
  if (channel.fxBypass || !(rate > 0)) return null;
  const samples = channel.effects.reduce((sum, e) => {
    const value = raw.effectInfo?.[e.identity.instance]?.latencySamples;
    return (
      sum +
      (!e.bypass && !e.offline && Number.isFinite(value) && value > 0
        ? value
        : 0)
    );
  }, 0);
  if (!samples) return null;
  const milliseconds = (samples * 1000) / rate;
  return {
    milliseconds,
    text: `${Number(milliseconds.toFixed(1)) || "<0.1"}ms`,
    high: milliseconds >= 10,
    ignored: channel.identity?.ignore_latency === true,
  };
}
const itemKey = (item) =>
  item.kind === "channel"
    ? `channel:${item.channel.id}`
    : `spacer:${item.spacer.id}`;
export function planMixerItemDrop(
  project,
  state,
  payload,
  beforeKey,
  targetAlignRight,
) {
  const items = mixerItems(project, state),
    keys = items.map(itemKey),
    source =
      payload.kind === "track"
        ? `channel:${payload.channel}`
        : `spacer:${payload.id}`;
  if (!keys.includes(source) || (beforeKey && !keys.includes(beforeKey)))
    throw Error("Mixer item is missing");
  const next = [...keys];
  if (beforeKey !== source) {
    next.splice(next.indexOf(source), 1);
    next.splice(beforeKey ? next.indexOf(beforeKey) : next.length, 0, source);
  }
  const sourceItem = items.find((item) => itemKey(item) === source),
    targetItem = items.find((item) => itemKey(item) === beforeKey),
    resolvedAlignRight =
      targetAlignRight ?? !!(targetItem || items.at(-1))?.alignRight,
    alignmentChanged =
      payload.kind === "spacer" && sourceItem.alignRight !== resolvedAlignRight;
  if (JSON.stringify(keys) === JSON.stringify(next) && !alignmentChanged)
    return {
      order: [...state.channels.keys()],
      spacers: structuredClone(project.mixer?.spacers || []),
    };
  if (payload.kind === "track") {
    let right = false;
    for (const key of next) {
      const item = items.find((i) => itemKey(i) === key);
      if (item.alignRight) right = true;
      else if (right)
        throw Error("Choose a position in the same alignment group");
    }
  }
  const followingChannel = (list, key) =>
    list
      .slice(list.indexOf(key) + 1)
      .find((k) => k.startsWith("channel:"))
      ?.slice(8) || null;
  let order = [...state.channels.keys()];
  if (
    payload.kind === "track" &&
    JSON.stringify(keys.filter((k) => k.startsWith("channel:"))) !==
      JSON.stringify(next.filter((k) => k.startsWith("channel:")))
  ) {
    const right = state.channels.get(payload.channel).alignRight,
      sameGroup = (key) =>
        key.startsWith("channel:") &&
        state.channels.get(key.slice(8)).alignRight === right,
      following = next
        .slice(next.indexOf(source) + 1)
        .find(sameGroup)
        ?.slice(8),
      group = order.filter(
        (id) =>
          state.channels.get(id).alignRight === right && id !== payload.channel,
      );
    group.splice(
      following ? group.indexOf(following) : group.length,
      0,
      payload.channel,
    );
    let position = 0;
    order = order.map((id) =>
      state.channels.get(id).alignRight === right ? group[position++] : id,
    );
  }
  const spacers = next
    .filter((k) => k.startsWith("spacer:"))
    .map((key) => {
      const spacer = project.mixer.spacers.find(
          (s) => `spacer:${s.id}` === key,
        ),
        after = followingChannel(next, key),
        before = followingChannel(keys, key);
      return {
        ...spacer,
        alignRight: items.find((i) => itemKey(i) === key).alignRight,
        ...(source === key
          ? {
              alignRight: resolvedAlignRight,
            }
          : {}),
        beforeChannel:
          source === key
            ? beforeKey?.startsWith("spacer:")
              ? project.mixer.spacers.find(
                  (s) => `spacer:${s.id}` === beforeKey,
                ).beforeChannel
              : beforeKey?.slice(8) || null
            : after !== before
              ? after
              : spacer.beforeChannel,
      };
    });
  // A retained hidden anchor can cross a moved visible track. Keep each gap
  // within its new visible neighbors and keep anchors monotonic inside a group.
  for (const right of [false, true]) {
    const group = order.filter(
        (id) => state.channels.get(id).alignRight === right,
      ),
      sequence = next.filter((key) =>
        key.startsWith("channel:")
          ? state.channels.get(key.slice(8)).alignRight === right
          : spacers.find((s) => `spacer:${s.id}` === key).alignRight === right,
      );
    let ceiling = group.length;
    for (let i = sequence.length - 1; i >= 0; i--) {
      const key = sequence[i];
      if (key.startsWith("channel:")) {
        ceiling = group.indexOf(key.slice(8));
        continue;
      }
      const spacer = spacers.find((s) => `spacer:${s.id}` === key),
        previous = sequence
          .slice(0, i)
          .reverse()
          .find((k) => k.startsWith("channel:")),
        floor = previous ? group.indexOf(previous.slice(8)) + 1 : 0,
        existing = group.indexOf(spacer.beforeChannel),
        rank = existing < 0 ? group.length : existing,
        clipped = Math.max(floor, Math.min(ceiling, rank));
      if (clipped !== rank) spacer.beforeChannel = group[clipped] || null;
      ceiling = clipped;
    }
  }
  for (const spacer of spacers) {
    const anchor = state.channels.get(spacer.beforeChannel);
    if (anchor && !!anchor.alignRight !== spacer.alignRight)
      spacer.beforeChannel = null;
  }
  return { order, spacers };
}
export function formatSendLevel(value) {
  if (!Number.isFinite(value)) throw Error("Invalid send level");
  const text = value.toFixed(1);
  return Number(text) === 0 ? "0.0" : text;
}
export function linkGroups(channel) {
  const g = channel?.identity?.mute_group;
  return g !== null && g !== undefined && String(g) !== "" ? [String(g)] : [];
}
// Build 4405 applies these links inside the host setter. A skin write can
// reach hidden peers as well as strips currently visible in the mixer.
export function hasLinkedPeer(state, channelId, field, effectId) {
  const channel = state.channels.get(channelId);
  if (!channel) return false;
  if (field === "recording") {
    const group = channel.identity.recording_group;
    return !!group && [...state.channels.values()].some(
      peer => peer !== channel && peer.identity.recording_group === group,
    );
  }
  const groups = state.raw.graph?.link_groups;
  const groupFor = ({ identity }) => {
    const group = identity.mute_group;
    const config = groups?.[group];
    const enabled = field === "mute" ? config?.mute !== false : config?.[field] === true;
    return group && enabled ? group : identity.link_group;
  };
  const group = groupFor(channel);
  if (!group) return false;
  const slot = field === "slots" ? channel.nativeFxSlots?.indexOf(effectId) : undefined;
  // Unmuting A1 can mute A2 even if A1 has only one member.
  const exclusive = field === "mute" && channel.muted && /^[A-Z]\d+$/.test(group);
  return [...state.channels.values()].some(peer => {
    if (peer === channel) return false;
    const other = groupFor(peer);
    if (other === group) return !(slot >= 0 && peer.slotsLinked) || !!peer.nativeFxSlots?.[slot];
    return exclusive && /^[A-Z]\d+$/.test(other) && other[0] === group[0];
  });
}
export function tapMarker(tap) {
  if (tap === 0) return "I";
  if (tap === 1) return "E";
  return "";
}
export function recordingGroup(channel) {
  const g = channel?.identity?.recording_group;
  return g !== null && g !== undefined && String(g) !== "" ? String(g) : null;
}
const SHORT_MODS = {
  ctrl: "C",
  control: "C",
  shift: "S",
  alt: "A",
  win: "W",
  windows: "W",
  meta: "W",
  cmd: "⌘",
};
export function channelShortcut(channel) {
  const raw = channel?.identity?.mute_shortcut;
  if (typeof raw !== "string" || !raw.trim()) return null;
  const parts = raw
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean);
  if (!parts.length) return null;
  if (parts.length === 1) return { raw: raw.trim(), modifiers: "", key: parts[0] };
  const key = parts.at(-1);
  const mods = parts.slice(0, -1);
  const modifiers =
    mods.length === 1
      ? mods[0]
      : mods.map((m) => SHORT_MODS[m.toLowerCase()] || m[0]).join("+");
  return { raw: raw.trim(), modifiers, key };
}
export function insertTrackSpacer(project, state, selectedChannelId, spacer) {
  const spacers = [...(project.mixer?.spacers || [])];
  const items = mixerItems(project, state);
  const index = items.findIndex(item => item.channel?.id === selectedChannelId && item.kind === "channel");
  const selected = items[index];
  const alignRight = selected?.alignRight ?? false;
  const next = alignRight ? selected : selected && items[index + 1];
  const neighbor = next?.alignRight === alignRight ? next : null;
  const beforeChannel = neighbor?.channel?.id ?? neighbor?.spacer?.beforeChannel ?? null;
  const position = neighbor?.spacer ? spacers.indexOf(neighbor.spacer) : spacers.length;
  spacers.splice(position, 0, { ...spacer, alignRight, beforeChannel });
  return spacers;
}

export function mixerItems(project, state) {
  const result = [];
  for (const alignRight of [false, true]) {
    const pending = new Map(
      (project.mixer?.spacers || [])
        .filter(
          (s) =>
            (s.alignRight ??
              !!state.channels.get(s.beforeChannel)?.alignRight) === alignRight,
        )
        .map((s) => [s.id, s]),
    );
    const append = (spacer) =>
      result.push({
        kind: "spacer",
        spacer,
        width: 110 * spacer.fraction,
        alignRight,
      });
    for (const channel of state.channels.values()) {
      if (!!channel.alignRight !== alignRight) continue;
      for (const [id, spacer] of pending)
        if (spacer.beforeChannel === channel.id) {
          append(spacer);
          pending.delete(id);
        }
      if (!channel.hidden)
        result.push({ kind: "channel", channel, alignRight });
    }
    for (const spacer of pending.values()) append(spacer);
  }
  return result;
}
