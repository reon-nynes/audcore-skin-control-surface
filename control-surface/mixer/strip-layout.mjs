export const MIN_LOWER_HEIGHT = 132;
export const DEFAULT_LOWER_HEIGHT = 290;
export const MAX_LOWER_HEIGHT = 10000;
export const TOOL_ORDER = [
  "fx",
  "solo",
  "phase",
  "link",
  "shortcut",
  "record",
];
export const DEFAULT_TOOL_METRICS = {
  topOffset: 56,
  bottomReserved: 52,
  buttonHeight: 26,
  gap: 3,
};

export function resolveChannelControls(raw) {
  const cc = raw?.channelControls || {};
  const gainLimit = cc.gainLimit === true;
  return {
    input: cc.input !== false,
    effects: cc.effects !== false,
    sends: cc.sends !== false,
    fx: cc.fx === true,
    solo: cc.solo === true,
    phase: cc.phase !== false,
    recording: cc.recording !== false,
    gainLimit,
    faderMaxDb: gainLimit ? 0 : 12,
    sendMaxDb: gainLimit ? 0 : 6,
  };
}

export function clampOperationValue(op, state) {
  if (!op || state?.raw?.channelControls?.gainLimit !== true) return op;
  if (
    (op.kind === "channel.gain" || op.kind === "send.level") &&
    Number.isFinite(op.value) &&
    op.value > 0
  ) {
    return { ...op, value: 0 };
  }
  return op;
}

export function visibleToolButtons(
  enabledKeys,
  availableHeight,
  metrics = DEFAULT_TOOL_METRICS,
) {
  const {
    topOffset = DEFAULT_TOOL_METRICS.topOffset,
    bottomReserved = DEFAULT_TOOL_METRICS.bottomReserved,
    buttonHeight = DEFAULT_TOOL_METRICS.buttonHeight,
    gap = DEFAULT_TOOL_METRICS.gap,
  } = metrics || {};
  const budget = Math.max(
    0,
    (Number.isFinite(availableHeight) ? availableHeight : 0) -
      topOffset -
      bottomReserved,
  );
  let remaining = budget;
  let start = enabledKeys.length;
  while (start > 0) {
    // Two shortcut text lines (33px) plus 2px padding above and below.
    const height = enabledKeys[start - 1] === "shortcut" ? 37 : buttonHeight;
    if (remaining < height) break;
    remaining -= height + gap;
    start--;
  }
  return enabledKeys.slice(start);
}

export function faderScaleTicks({
  minDb = -60,
  maxDb = 12,
  railHeight = 200,
} = {}) {
  const span = maxDb - minDb;
  if (!(span > 0)) return [{ db: minDb, label: "∞", fraction: 0 }];
  const h = Math.max(1, Number.isFinite(railHeight) ? railHeight : 200);
  const step = h / (span / 6) >= 16 ? 6 : h / (span / 12) >= 16 ? 12 : 24;
  const ticks = [];
  for (let db = maxDb; db > minDb + step * 0.5; db -= step) {
    ticks.push({
      db,
      label: String(Math.abs(db)),
      fraction: (db - minDb) / span,
    });
  }
  ticks.push({ db: minDb, label: "∞", fraction: 0 });
  return ticks;
}

export function effectLatencyMs(effect, raw) {
  if (!effect || effect.bypass || effect.offline) return 0;
  const sampleRate = raw?.audio?.sampleRate;
  if (!(sampleRate > 0)) return 0;
  const samples = raw?.effectInfo?.[effect.identity?.instance]?.latencySamples;
  if (!Number.isFinite(samples) || samples <= 0) return 0;
  return (samples * 1000) / sampleRate;
}

export function hasHighEffectDelay(effect, raw) {
  return effectLatencyMs(effect, raw) >= 10;
}
