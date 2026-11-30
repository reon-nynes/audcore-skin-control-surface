// Match Audcore's built-in console effect-chain and uncompensated route delays.
// Unknown effectInfo entries contribute zero until the host publishes them.

export function isRouteBridge(effect) {
  const alias = effect?.identity?.alias ?? effect?.alias ?? "";
  const match = /^@wdm-(?:play|rec)-(\+?\d+)$/.exec(alias);
  return !!match && Number(match[1]) <= 255;
}

export function resolveSampleRate(raw) {
  const audioRate = raw?.audio?.sampleRate;
  if (Number.isFinite(audioRate) && audioRate > 0) return audioRate;
  const graphRate = raw?.graph?.sample_rate;
  if (Number.isFinite(graphRate) && graphRate > 0) return graphRate;
  return 48000;
}

export function keepBypassLatency(raw) {
  return raw?.latencyPolicy?.keepBypassLatency !== false;
}

export function effectLatencySamples(effect, raw, channelFxBypass = false) {
  if (!effect || effect.offline) return 0;
  if (
    !keepBypassLatency(raw) &&
    !isRouteBridge(effect) &&
    (effect.bypass || channelFxBypass)
  ) {
    return 0;
  }
  const instance = effect.identity?.instance ?? effect.instance;
  const samples = raw?.effectInfo?.[instance]?.latencySamples;
  return Number.isFinite(samples) && samples > 0 ? samples : 0;
}

export function effectLatencyMs(effect, raw, channelFxBypass = false) {
  const samples = effectLatencySamples(effect, raw, channelFxBypass);
  if (!samples) return 0;
  return (samples * 1000) / resolveSampleRate(raw);
}

export function hasHighEffectDelay(effect, raw, channelFxBypass = false) {
  return effectLatencyMs(effect, raw, channelFxBypass) >= 10;
}

export function formatLatencyMs(value) {
  return value >= 10 ? value.toFixed(0) : value.toFixed(1);
}

function mergeRackEffects(chain, normalized) {
  if (!normalized) return chain.rack ?? [];
  const byInstance = new Map(
    (normalized.effects ?? []).map((e) => [e.identity?.instance, e]),
  );
  const rawRack = chain.rack ?? [];
  if (!rawRack.length) return normalized.effects ?? [];
  const merged = rawRack.map((slot) => byInstance.get(slot.instance) ?? slot);
  for (const e of normalized.effects ?? []) {
    const inst = e.identity?.instance;
    if (!rawRack.some((slot) => slot.instance === inst)) merged.push(e);
  }
  return merged;
}

export function createLatencyCalculator(raw, channels = null) {
  const normalizedById = new Map();
  if (channels) {
    const list = channels instanceof Map ? channels.values() : channels;
    for (const c of list) {
      if (c?.identity?.id !== undefined) normalizedById.set(c.identity.id, c);
    }
  }
  const graphChains = new Map(
    (raw?.graph?.chains ?? []).map((chain) => [chain.id, chain]),
  );
  const rawChannels = new Map(
    (raw?.channels ?? []).map((chain) => [chain.id, chain]),
  );
  const ids = new Set([
    ...graphChains.keys(),
    ...rawChannels.keys(),
    ...normalizedById.keys(),
  ]);
  const byId = new Map();
  const racks = new Map();
  for (const id of ids) {
    const g = graphChains.get(id);
    const c = rawChannels.get(id);
    const n = normalizedById.get(id);
    const merged = { ...g, ...c };
    const fxBypass =
      n?.fxBypass !== undefined
        ? Boolean(n.fxBypass)
        : Boolean(c?.fxBypass ?? c?.fx_bypass ?? g?.fx_bypass ?? g?.fxBypass);
    const ignoreLatency =
      n?.identity?.ignore_latency !== undefined
        ? Boolean(n.identity.ignore_latency)
        : Boolean(c?.ignore_latency ?? g?.ignore_latency);
    const effects = mergeRackEffects(merged, n);
    const rackSamples = effects.reduce(
      (sum, effect) => sum + effectLatencySamples(effect, raw, fxBypass),
      0,
    );
    byId.set(id, {
      id,
      inputs: merged.inputs,
      virtual_input: merged.virtual_input,
      sends: merged.sends ?? [],
      ignore_latency: ignoreLatency,
    });
    racks.set(id, rackSamples);
  }

  const incoming = new Map();
  for (const source of byId.values()) {
    for (const send of source.sends) {
      if (send.enabled === false || send.dest?.kind !== "chain") continue;
      const entries = incoming.get(send.dest.id) ?? [];
      entries.push([source.id, send.tap]);
      incoming.set(send.dest.id, entries);
    }
  }

  const routes = new Map();
  function route(channelId, visiting) {
    if (visiting.has(channelId)) return [0, 0, true];
    if (routes.has(channelId)) return routes.get(channelId);
    const channel = byId.get(channelId);
    if (!channel) return [0, 0, false];
    visiting.add(channelId);
    const taps =
      channel.inputs?.length || channel.virtual_input != null ? [0] : [];
    let cyclic = false;
    for (const [source, tap] of incoming.get(channelId) ?? []) {
      const [upstream, , cycle] = route(source, visiting);
      cyclic ||= cycle;
      taps.push(upstream + (tap === 0 ? 0 : (racks.get(source) ?? 0)));
    }
    visiting.delete(channelId);
    const maximum = taps.length ? taps.reduce((a, b) => Math.max(a, b)) : 0;
    const minimum = taps.length ? taps.reduce((a, b) => Math.min(a, b)) : 0;
    const result = [maximum, taps.length > 1 ? maximum - minimum : 0, cyclic];
    // Cyclic results depend on which upstream node was visited first; caching
    // them would let one channel's traversal change another channel's value.
    if (!cyclic) routes.set(channelId, result);
    return result;
  }

  const rate = resolveSampleRate(raw);
  const pdcEnabled = Boolean(raw?.graph?.pdc);

  return (idOrChannel) => {
    const id =
      typeof idOrChannel === "number" ? idOrChannel : idOrChannel?.identity?.id;
    let rackSamples;
    let ignored;
    let mismatchSamples = 0;
    if (id !== undefined && byId.has(id)) {
      rackSamples = racks.get(id) ?? 0;
      ignored = byId.get(id).ignore_latency;
      mismatchSamples = pdcEnabled ? 0 : route(id, new Set())[1];
    } else if (idOrChannel && typeof idOrChannel === "object") {
      const fxBypass = Boolean(idOrChannel.fxBypass);
      rackSamples = (idOrChannel.effects ?? []).reduce(
        (sum, effect) => sum + effectLatencySamples(effect, raw, fxBypass),
        0,
      );
      ignored = Boolean(idOrChannel.identity?.ignore_latency);
    } else {
      return null;
    }

    const milliseconds = (rackSamples * 1000) / rate;
    const totalStr = formatLatencyMs(milliseconds);
    const text = Number(totalStr) > 0 ? `${totalStr}ms` : "";
    const mismatchMilliseconds = (mismatchSamples * 1000) / rate;
    const mismatchStr = formatLatencyMs(mismatchMilliseconds);
    const mismatch = Number(mismatchStr) >= 1 ? `⚠${mismatchStr}` : "";
    if (!text && !mismatch) return null;
    return {
      milliseconds,
      text,
      mismatchMilliseconds,
      mismatch,
      high: Number(totalStr) >= 10,
      ignored,
    };
  };
}

export function fxDelay(channel, raw) {
  if (!channel) return null;
  return createLatencyCalculator(raw, [channel])(channel);
}
