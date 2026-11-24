/** Pure routing-graph helpers, send-level fill, arrow geometry, and hover SVG overlay. */

export function sendLevelFillFraction(levelDb) {
  if (!Number.isFinite(levelDb)) return 0;
  return Math.max(0, Math.min(1, (levelDb + 60) / 60));
}

export function effectAcceptsSidechain(effect, raw) {
  if (!effect?.identity) return false;
  const info = raw?.effectInfo?.[effect.identity.instance];
  if (typeof info?.hasSidechain === "boolean") return info.hasSidechain;
  if (typeof effect.identity.latency_cache?.has_sidechain === "boolean")
    return effect.identity.latency_cache.has_sidechain;
  return false;
}

export function connectedSidechainInstances(state) {
  const connected = new Set();
  if (!state?.channels) return connected;
  for (const channel of state.channels.values()) {
    for (const send of channel.sends || []) {
      if (send.enabled && send.identity?.dest?.kind === "sidechain") {
        const instance = send.identity.dest.instance;
        if (Number.isSafeInteger(instance)) connected.add(instance);
      }
    }
  }
  return connected;
}

function buildEffectOwners(state) {
  const owners = new Map();
  for (const channel of state.channels.values()) {
    for (const effect of channel.effects || []) {
      const instance = effect.identity?.instance;
      if (Number.isSafeInteger(instance)) owners.set(instance, channel.id);
    }
  }
  return owners;
}

function isReachable(state, fromChannelId, goalChannelId, owners) {
  if (fromChannelId === goalChannelId) return true;
  const adj = new Map();
  for (const channel of state.channels.values()) {
    const next = new Set();
    for (const send of channel.sends || []) {
      const dest = send.identity?.dest;
      if (dest?.kind === "chain" && state.channels.has(send.targetChannelId)) {
        next.add(send.targetChannelId);
      } else if (dest?.kind === "sidechain") {
        const owner = owners.get(dest.instance);
        if (owner) next.add(owner);
      }
    }
    adj.set(channel.id, next);
  }
  const visited = new Set([fromChannelId]);
  const queue = [fromChannelId];
  while (queue.length) {
    const current = queue.shift();
    for (const neighbor of adj.get(current) || []) {
      if (neighbor === goalChannelId) return true;
      if (!visited.has(neighbor)) {
        visited.add(neighbor);
        queue.push(neighbor);
      }
    }
  }
  return false;
}

export function canAddSendRoute(state, sourceChannelId, target) {
  if (!state?.ready || !sourceChannelId || !target) return false;
  const source = state.channels.get(sourceChannelId);
  const destination = state.channels.get(target.channelId);
  if (!source || !destination) return false;
  if (target.channelId === sourceChannelId) return false;
  if (target.kind === "chain") {
    if (
      (source.sends || []).some(
        (s) =>
          s.identity?.dest?.kind === "chain" &&
          s.targetChannelId === target.channelId,
      )
    )
      return false;
  } else if (target.kind === "sidechain") {
    const effect = (destination.effects || []).find(
      (e) => e.identity?.instance === target.effectInstance,
    );
    if (
      !effect ||
      effect.offline ||
      !effectAcceptsSidechain(effect, state.raw)
    )
      return false;
    if (
      (source.sends || []).some(
        (s) =>
          s.identity?.dest?.kind === "sidechain" &&
          s.identity.dest.instance === target.effectInstance,
      )
    )
      return false;
  } else {
    return false;
  }
  const owners = buildEffectOwners(state);
  return !isReachable(state, target.channelId, sourceChannelId, owners);
}

export function resolveHoverConnections(state, hover) {
  if (!state?.ready || !hover) return [];
  const owners = buildEffectOwners(state);
  const result = [];
  if (hover.kind === "send") {
    const source = state.channels.get(hover.channelId);
    if (!source || source.hidden) return [];
    const send = (source.sends || []).find(
      (s) => s.discriminator === hover.sendId,
    );
    const dest = send?.identity?.dest;
    if (!send || !dest) return [];
    if (dest.kind === "chain") {
      const target = state.channels.get(send.targetChannelId);
      if (!target || target.hidden) return [];
      result.push({
        sourceChannelId: source.id,
        sendId: send.discriminator,
        targetKind: "input",
        targetChannelId: target.id,
        color: source.displayColor,
        enabled: Boolean(send.enabled),
      });
    } else if (dest.kind === "sidechain") {
      const targetId = owners.get(dest.instance);
      const target = targetId ? state.channels.get(targetId) : null;
      if (!target || target.hidden) return [];
      result.push({
        sourceChannelId: source.id,
        sendId: send.discriminator,
        targetKind: "effect",
        targetChannelId: target.id,
        targetEffectInstance: dest.instance,
        color: source.displayColor,
        enabled: Boolean(send.enabled),
      });
    }
    return result;
  }
  if (hover.kind === "input") {
    const target = state.channels.get(hover.channelId);
    if (!target || target.hidden) return [];
    for (const source of state.channels.values()) {
      if (source.hidden) continue;
      for (const send of source.sends || []) {
        if (
          send.identity?.dest?.kind === "chain" &&
          send.targetChannelId === target.id
        ) {
          result.push({
            sourceChannelId: source.id,
            sendId: send.discriminator,
            targetKind: "input",
            targetChannelId: target.id,
            color: source.displayColor,
            enabled: Boolean(send.enabled),
          });
        }
      }
    }
    return result;
  }
  if (hover.kind === "effect") {
    const target = state.channels.get(hover.channelId);
    if (!target || target.hidden) return [];
    for (const source of state.channels.values()) {
      if (source.hidden) continue;
      for (const send of source.sends || []) {
        if (
          send.identity?.dest?.kind === "sidechain" &&
          send.identity.dest.instance === hover.effectInstance
        ) {
          result.push({
            sourceChannelId: source.id,
            sendId: send.discriminator,
            targetKind: "effect",
            targetChannelId: target.id,
            targetEffectInstance: hover.effectInstance,
            color: source.displayColor,
            enabled: Boolean(send.enabled),
          });
        }
      }
    }
  }
  return result;
}
