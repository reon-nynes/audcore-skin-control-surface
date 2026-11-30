import {
  DEFAULT_LOWER_HEIGHT,
  resolveStripVerticalLayout,
} from "../mixer/strip-layout.mjs";

export const MIN_ZEN_WINDOW_HEIGHT = 160;
export const TOOLBAR_HEIGHT_APP = 52;
export const FOOTER_HEIGHT_APP = 24;
export const INPUT_HEIGHT_APP = 34;
export const LOWER_DIVIDER_HEIGHT_APP = 5;
export const DEFAULT_ROUTING_RESTORE_APP = 200;

function dpiScaleOf(bounds, fallbackDpi = 96) {
  const dpi =
    Number.isFinite(bounds?.dpi) && bounds.dpi > 0
      ? bounds.dpi
      : Number.isFinite(fallbackDpi) && fallbackDpi > 0
        ? fallbackDpi
        : 96;
  return dpi / 96;
}

export function findDisplayForWindow(bounds, displays, fallbackDpi = 96) {
  if (!Array.isArray(displays) || !displays.length) return null;
  if (!Number.isFinite(bounds?.x) || !Number.isFinite(bounds?.y)) {
    return displays[0];
  }
  const dpiScale = dpiScaleOf(bounds, fallbackDpi);
  const physW = Math.max(1, (bounds.width || 0) * dpiScale);
  const physH = Math.max(1, (bounds.height || 0) * dpiScale);
  const cx = bounds.x + physW / 2;
  const cy = bounds.y + physH / 2;
  for (const display of displays) {
    const rect = display?.bounds || display?.workArea;
    if (
      rect &&
      cx >= rect.x &&
      cx <= rect.x + rect.width &&
      cy >= rect.y &&
      cy <= rect.y + rect.height
    ) {
      return display;
    }
  }
  let best = displays[0];
  let bestArea = -1;
  for (const display of displays) {
    const rect = display?.workArea || display?.bounds;
    if (!rect) continue;
    const ox = Math.max(
      0,
      Math.min(bounds.x + physW, rect.x + rect.width) -
        Math.max(bounds.x, rect.x),
    );
    const oy = Math.max(
      0,
      Math.min(bounds.y + physH, rect.y + rect.height) -
        Math.max(bounds.y, rect.y),
    );
    const area = ox * oy;
    if (area > bestArea) {
      bestArea = area;
      best = display;
    }
  }
  return best;
}

function clampWindowToDisplay(
  rect,
  display,
  dpiScale,
  minHeight = MIN_ZEN_WINDOW_HEIGHT,
) {
  const work = display?.workArea || display?.bounds;
  if (
    !work ||
    !Number.isFinite(work.x) ||
    !Number.isFinite(work.y) ||
    !Number.isFinite(work.width) ||
    !Number.isFinite(work.height)
  ) {
    return rect;
  }
  const maxLogicalHeight = Math.floor(work.height / dpiScale);
  const height =
    maxLogicalHeight >= minHeight
      ? Math.min(rect.height, maxLogicalHeight)
      : rect.height;
  const physHeight = Math.round(height * dpiScale);
  let y = rect.y;
  if (Number.isFinite(y)) {
    if (y + physHeight > work.y + work.height) {
      y = work.y + work.height - physHeight;
    }
    if (y < work.y) {
      y = work.y;
    }
    y = Math.round(y);
  }
  return {
    ...rect,
    ...(y !== undefined ? { y } : {}),
    height: Math.round(height),
  };
}

export function measureZenDeltas({
  bounds,
  scale = 0.75,
  controls,
  zenControls = null,
  desiredLowerHeight = DEFAULT_LOWER_HEIGHT,
  measured = null,
}) {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 0.75;
  const hasInput = controls?.input !== false;
  const showRouting =
    controls?.effects !== false || controls?.sends !== false;
  const hasStatusBar = controls?.statusBar !== false;
  const zenHasInput = zenControls?.input === true;
  const zenShowRouting =
    zenControls?.effects === true || zenControls?.sends === true;
  const zenHasStatusBar = zenControls?.statusBar === true;
  const removeInput = hasInput && !zenHasInput;
  const removeRouting = showRouting && !zenShowRouting;
  const removeStatusBar = hasStatusBar && !zenHasStatusBar;
  const toolbarApp =
    Number.isFinite(measured?.toolbarHeightApp) && measured.toolbarHeightApp > 0
      ? measured.toolbarHeightApp
      : TOOLBAR_HEIGHT_APP;
  const measuredFooterApp =
    Number.isFinite(measured?.footerHeightApp) && measured.footerHeightApp > 0
      ? measured.footerHeightApp
      : FOOTER_HEIGHT_APP;
  const bottomDeltaApp = removeStatusBar ? measuredFooterApp : 0;
  let fullTopApp;
  if (
    Number.isFinite(measured?.lowerTopInMixerApp) &&
    measured.lowerTopInMixerApp >= 0
  ) {
    fullTopApp = measured.lowerTopInMixerApp;
  } else {
    const mixerHeightApp =
      Number.isFinite(measured?.mixerHeightApp) && measured.mixerHeightApp > 0
        ? measured.mixerHeightApp
        : Math.max(
            0,
            (bounds?.height || 0) / safeScale -
              toolbarApp -
              (hasStatusBar ? measuredFooterApp : 0),
          );
    const layout = resolveStripVerticalLayout({
      viewportHeight: mixerHeightApp,
      desiredLowerHeight,
      hasInput,
      showRouting,
    });
    fullTopApp =
      (hasInput ? INPUT_HEIGHT_APP : 0) +
      (showRouting ? layout.routingHeight + LOWER_DIVIDER_HEIGHT_APP : 0);
  }
  const routingWithDividerApp = Math.max(
    0,
    fullTopApp - (hasInput ? INPUT_HEIGHT_APP : 0),
  );
  const topDeltaApp =
    (removeInput ? INPUT_HEIGHT_APP : 0) +
    (removeRouting ? routingWithDividerApp : 0);
  return {
    topDeltaApp,
    bottomDeltaApp,
    hasInput,
    showRouting,
    removeInput,
    removeRouting,
    removeStatusBar,
    routingWithDividerApp,
  };
}

export function computeEnterZenBounds({
  bounds,
  displays = [],
  scale = 0.75,
  controls,
  zenControls = null,
  desiredLowerHeight = DEFAULT_LOWER_HEIGHT,
  measured = null,
  fallbackDpi = 96,
  minHeight = MIN_ZEN_WINDOW_HEIGHT,
}) {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 0.75;
  const deltas = measureZenDeltas({
    bounds,
    scale: safeScale,
    controls,
    zenControls,
    desiredLowerHeight,
    measured,
  });
  if (!bounds || !Number.isFinite(bounds.height) || bounds.height <= 0) {
    return { nextBounds: null, restore: deltas };
  }
  const dpiScale = dpiScaleOf(bounds, fallbackDpi);
  const topDeltaLogical = deltas.topDeltaApp * safeScale;
  const bottomDeltaLogical = deltas.bottomDeltaApp * safeScale;
  const totalShrinkLogical = topDeltaLogical + bottomDeltaLogical;
  const targetHeight = Math.round(
    Math.max(
      minHeight,
      Math.min(bounds.height, bounds.height - totalShrinkLogical),
    ),
  );
  const actualShrinkLogical = Math.max(0, bounds.height - targetHeight);
  let appliedTopLogical;
  let appliedBottomLogical;
  if (actualShrinkLogical >= totalShrinkLogical) {
    appliedTopLogical = topDeltaLogical;
    appliedBottomLogical = bottomDeltaLogical;
  } else {
    appliedBottomLogical = Math.min(bottomDeltaLogical, actualShrinkLogical);
    appliedTopLogical = Math.max(0, actualShrinkLogical - appliedBottomLogical);
  }
  const candidate = {
    ...(Number.isFinite(bounds.x) ? { x: Math.round(bounds.x) } : {}),
    ...(Number.isFinite(bounds.y)
      ? { y: Math.round(bounds.y + appliedTopLogical * dpiScale) }
      : {}),
    ...(Number.isFinite(bounds.width)
      ? { width: Math.round(bounds.width) }
      : {}),
    height: targetHeight,
  };
  const display = findDisplayForWindow(bounds, displays, fallbackDpi);
  const nextBounds = clampWindowToDisplay(
    candidate,
    display,
    dpiScale,
    minHeight,
  );
  const effectiveTopLogical =
    Number.isFinite(bounds.y) && Number.isFinite(nextBounds.y)
      ? Math.max(0, (nextBounds.y - bounds.y) / dpiScale)
      : appliedTopLogical;
  const effectiveShrinkLogical = Math.max(0, bounds.height - nextBounds.height);
  const effectiveBottomLogical = Math.max(
    0,
    effectiveShrinkLogical - effectiveTopLogical,
  );
  return {
    nextBounds,
    restore: {
      ...deltas,
      topDeltaApp: effectiveTopLogical / safeScale,
      bottomDeltaApp: effectiveBottomLogical / safeScale,
    },
  };
}

export function computeExitZenBounds({
  bounds,
  displays = [],
  scale = 0.75,
  controls,
  zenControls = null,
  restore = null,
  fallbackDpi = 96,
  minHeight = MIN_ZEN_WINDOW_HEIGHT,
}) {
  if (!bounds || !Number.isFinite(bounds.height) || bounds.height <= 0) {
    return { nextBounds: null };
  }
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 0.75;
  const dpiScale = dpiScaleOf(bounds, fallbackDpi);
  const curHasInput = controls?.input !== false;
  const curShowRouting =
    controls?.effects !== false || controls?.sends !== false;
  const curHasStatusBar = controls?.statusBar !== false;
  const zenHasInput = zenControls?.input === true;
  const zenShowRouting =
    zenControls?.effects === true || zenControls?.sends === true;
  const zenHasStatusBar = zenControls?.statusBar === true;
  const addInput = curHasInput && !zenHasInput;
  const addRouting = curShowRouting && !zenShowRouting;
  const addStatusBar = curHasStatusBar && !zenHasStatusBar;
  const prevRemovedInput = restore?.removeInput ?? restore?.hasInput;
  const prevRemovedRouting = restore?.removeRouting ?? restore?.showRouting;
  let expandTopApp;
  if (
    restore &&
    Number.isFinite(restore.topDeltaApp) &&
    addInput === prevRemovedInput &&
    addRouting === prevRemovedRouting
  ) {
    expandTopApp = Math.max(0, restore.topDeltaApp);
  } else {
    const inputApp = addInput ? INPUT_HEIGHT_APP : 0;
    const routingApp = addRouting
      ? Number.isFinite(restore?.routingWithDividerApp) &&
        restore.routingWithDividerApp > 0
        ? restore.routingWithDividerApp
        : DEFAULT_ROUTING_RESTORE_APP
      : 0;
    expandTopApp = inputApp + routingApp;
  }
  const expandBottomApp = addStatusBar
    ? Number.isFinite(restore?.bottomDeltaApp) && restore.bottomDeltaApp > 0
      ? restore.bottomDeltaApp
      : FOOTER_HEIGHT_APP
    : 0;
  const expandTopLogical = expandTopApp * safeScale;
  const expandBottomLogical = expandBottomApp * safeScale;
  const targetHeight = Math.round(
    Math.max(
      minHeight,
      bounds.height + expandTopLogical + expandBottomLogical,
    ),
  );
  const candidate = {
    ...(Number.isFinite(bounds.x) ? { x: Math.round(bounds.x) } : {}),
    ...(Number.isFinite(bounds.y)
      ? { y: Math.round(bounds.y - expandTopLogical * dpiScale) }
      : {}),
    ...(Number.isFinite(bounds.width)
      ? { width: Math.round(bounds.width) }
      : {}),
    height: targetHeight,
  };
  const display = findDisplayForWindow(bounds, displays, fallbackDpi);
  const nextBounds = clampWindowToDisplay(
    candidate,
    display,
    dpiScale,
    minHeight,
  );
  return { nextBounds };
}
