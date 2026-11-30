export const MIN_LOWER_HEIGHT = 132;
export const MIN_COMPACT_LOWER_HEIGHT = 96;
export const MIN_ROUTING_HEIGHT = 64;
export const DEFAULT_LOWER_HEIGHT = 290;
export const MAX_LOWER_HEIGHT = 10000;

export function resolveStripVerticalLayout({
  viewportHeight = 0,
  desiredLowerHeight = DEFAULT_LOWER_HEIGHT,
  hasInput = true,
  showRouting = true,
} = {}) {
  const chromeHeight = (hasInput ? 34 : 0) + 34 + (showRouting ? 5 : 0);
  const minStripHeight = chromeHeight + MIN_COMPACT_LOWER_HEIGHT;
  const hasViewport = Number.isFinite(viewportHeight) && viewportHeight > 0;
  const compactHeight = hasViewport && viewportHeight < minStripHeight;
  const stripHeight = hasViewport
    ? Math.max(minStripHeight, viewportHeight)
    : Math.max(
        270,
        chromeHeight +
          MIN_LOWER_HEIGHT +
          (showRouting ? MIN_ROUTING_HEIGHT : 0),
      );
  const availableLowerHeight = Math.max(
    MIN_COMPACT_LOWER_HEIGHT,
    Math.min(MAX_LOWER_HEIGHT, Math.round(stripHeight - chromeHeight)),
  );
  if (!showRouting) {
    return {
      chromeHeight,
      minStripHeight,
      stripHeight,
      compactHeight,
      minLowerHeight: Math.min(MIN_LOWER_HEIGHT, availableLowerHeight),
      maxLowerHeight: availableLowerHeight,
      effectiveLowerHeight: availableLowerHeight,
      routingHeight: 0,
    };
  }
  const minLowerHeight = Math.min(MIN_LOWER_HEIGHT, availableLowerHeight);
  const maxLowerHeight = Math.max(
    minLowerHeight,
    Math.min(
      MAX_LOWER_HEIGHT,
      Math.round(stripHeight - chromeHeight - MIN_ROUTING_HEIGHT),
    ),
  );
  const effectiveLowerHeight = Math.round(
    Math.max(minLowerHeight, Math.min(maxLowerHeight, desiredLowerHeight)),
  );
  const routingHeight = Math.max(
    0,
    stripHeight - chromeHeight - effectiveLowerHeight,
  );
  return {
    chromeHeight,
    minStripHeight,
    stripHeight,
    compactHeight,
    minLowerHeight,
    maxLowerHeight,
    effectiveLowerHeight,
    routingHeight,
  };
}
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

export const CONTROL_VISIBILITY_KEYS = [
  "input",
  "fx",
  "send",
  "solo",
  "phase",
  "link",
  "shortcut",
  "rec",
  "statusBar",
];

export const DEFAULT_CONTROL_VISIBILITY = {
  input: true,
  fx: true,
  send: true,
  solo: true,
  phase: true,
  link: true,
  shortcut: true,
  rec: true,
  statusBar: true,
};

export const DEFAULT_ZEN_CONTROL_VISIBILITY = {
  input: false,
  fx: false,
  send: false,
  solo: true,
  phase: false,
  link: false,
  shortcut: true,
  rec: true,
  statusBar: false,
};

export function defaultNormalControlVisibility(raw) {
  if (!raw?.channelControls || typeof raw.channelControls !== "object") {
    return { ...DEFAULT_CONTROL_VISIBILITY };
  }
  const base = resolveChannelControls(raw);
  return {
    input: base.input,
    fx: base.effects || base.fx,
    send: base.sends,
    solo: base.solo,
    phase: base.phase,
    link: true,
    shortcut: true,
    rec: base.recording,
    statusBar: true,
  };
}

export function resolveControlVisibility(
  overrides,
  { zenMode = false, raw = null } = {},
) {
  const defaults = zenMode
    ? DEFAULT_ZEN_CONTROL_VISIBILITY
    : defaultNormalControlVisibility(raw);
  const out = { ...defaults };
  if (overrides && typeof overrides === "object") {
    for (const key of CONTROL_VISIBILITY_KEYS) {
      if (typeof overrides[key] === "boolean") out[key] = overrides[key];
    }
  }
  return out;
}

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

export function resolveEffectiveChannelControls(
  raw,
  { zenMode = false, controls = null, zenControls = null } = {},
) {
  const base = resolveChannelControls(raw);
  const vis = resolveControlVisibility(zenMode ? zenControls : controls, {
    zenMode,
    raw,
  });
  return {
    input: vis.input,
    effects: vis.fx,
    sends: vis.send,
    fx: vis.fx,
    solo: vis.solo,
    phase: vis.phase,
    link: vis.link,
    shortcut: vis.shortcut,
    recording: vis.rec,
    statusBar: vis.statusBar,
    gainLimit: base.gainLimit,
    faderMaxDb: base.faderMaxDb,
    sendMaxDb: base.sendMaxDb,
  };
}

export function clampOperationValue(op, state) {
  if (!op) return op;
  if (
    (op.kind === "effect.primary" || op.kind === "effect.wet") &&
    Number.isFinite(op.value)
  ) {
    const clamped = Math.max(0, Math.min(1, op.value));
    if (clamped !== op.value) return { ...op, value: clamped };
    return op;
  }
  if (state?.raw?.channelControls?.gainLimit !== true) return op;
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
    const key = enabledKeys[start - 1];
    // Two shortcut text lines (37px); enlarged solo & phase (36px); enlarged link & fx (34px).
    const height =
      key === "shortcut"
        ? 37
        : key === "solo" || key === "phase"
          ? 36
          : key === "link" || key === "fx"
            ? 34
            : buttonHeight;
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
  if (!(span > 0)) return [{ db: minDb, label: "-∞", fraction: 0 }];
  const h = Math.max(1, Number.isFinite(railHeight) ? railHeight : 200);
  const step = h / (span / 6) >= 16 ? 6 : h / (span / 12) >= 16 ? 12 : 24;
  const ticks = [];
  for (let db = maxDb; db > minDb + step * 0.5; db -= step) {
    ticks.push({
      db,
      label: db > 0 ? `+${db}` : String(db === 0 ? 0 : db),
      fraction: (db - minDb) / span,
    });
  }
  ticks.push({ db: minDb, label: "-∞", fraction: 0 });
  return ticks;
}

export { effectLatencyMs, hasHighEffectDelay } from "./latency.mjs";
