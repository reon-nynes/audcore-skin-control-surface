export function panelViewport(area) {
  return { width: area.width, height: area.height };
}
export function packButtons(buttons, columns, priority) {
  columns = Math.max(1, Math.floor(columns));
  const occupied = new Set(),
    placements = [];
  const ordered = [...buttons].sort(
    (a, b) =>
      Number(b.id === priority) - Number(a.id === priority) ||
      Number(b.row !== undefined) - Number(a.row !== undefined),
  );
  for (const button of ordered) {
    const width = Math.min(columns, button.columnSpan),
      height = button.rowSpan;
    let row = button.row ?? 0,
      column = Math.min(button.column ?? 0, columns - width);
    const fixed = button.row !== undefined;
    search: for (; ; row++)
      for (
        let x0 = fixed ? column : 0;
        x0 <= (fixed ? column : columns - width);
        x0++
      ) {
        column = x0;
        let free = true;
        cells: for (let y = row; y < row + height; y++)
          for (let x = column; x < column + width; x++)
            if (occupied.has(`${x},${y}`)) {
              free = false;
              break cells;
            }
        if (free) break search;
      }
    for (let y = row; y < row + height; y++)
      for (let x = column; x < column + width; x++) occupied.add(`${x},${y}`);
    placements.push({
      id: button.id,
      row,
      column,
      columnSpan: width,
      rowSpan: height,
    });
  }
  return {
    placements: buttons.map((b) => placements.find((p) => p.id === b.id)),
    rowCount: Math.max(0, ...placements.map((p) => p.row + p.rowSpan)),
  };
}
export function positionButtons(buttons, columns, id, patch) {
  const current = packButtons(buttons, columns).placements;
  const desired = buttons.map((b) => ({
    ...b,
    row: b.row ?? current.find((p) => p.id === b.id).row,
    column: b.column ?? current.find((p) => p.id === b.id).column,
    ...(b.id === id ? patch : {}),
  }));
  const fitted = packButtons(desired, columns, id).placements;
  return buttons.map((b) => {
    const before = current.find((p) => p.id === b.id),
      after = fitted.find((p) => p.id === b.id);
    return b.id === id
      ? { ...b, ...patch, row: after.row, column: after.column }
      : {
          ...b,
          row: after.row > before.row ? after.row : (b.row ?? before.row),
          column: b.column ?? before.column,
        };
  });
}
export function clampFloating(desiredRect, clientRect) {
  const width = Math.max(0, Math.min(desiredRect.width, clientRect.width)),
    height = Math.max(0, Math.min(desiredRect.height, clientRect.height));
  return {
    x: Math.max(0, Math.min(desiredRect.x, clientRect.width - width)),
    y: Math.max(0, Math.min(desiredRect.y, clientRect.height - height)),
    width,
    height,
  };
}
export function fitPanel(panel, clientRect) {
  if (panel.mode === "fullscreen") return { x: 0, y: 0, ...clientRect };
  if (panel.mode === "docked-left") {
    const width = Math.min(panel.dockWidth, clientRect.width);
    return {
      x: 0,
      y: 0,
      width,
      height: clientRect.height,
    };
  }
  if (panel.mode === "docked") {
    const width = Math.min(panel.dockWidth, clientRect.width);
    return {
      x: clientRect.width - width,
      y: 0,
      width,
      height: clientRect.height,
    };
  }
  return clampFloating(panel.floating, clientRect);
}
export function snapButtonSpan(
  size,
  { cellWidth, cellHeight, gap = 6, columns },
) {
  return {
    columnSpan: Math.max(
      1,
      Math.min(columns, Math.round((size.width + gap) / (cellWidth + gap))),
    ),
    rowSpan: Math.max(
      1,
      Math.min(32, Math.round((size.height + gap) / (cellHeight + gap))),
    ),
  };
}
export function resizeButton({
  button,
  startPointer,
  currentPointer,
  cellSize,
  columns,
}) {
  return snapButtonSpan(
    {
      width:
        button.columnSpan * cellSize.width +
        (button.columnSpan - 1) * 6 +
        currentPointer.x -
        startPointer.x,
      height:
        button.rowSpan * cellSize.height +
        (button.rowSpan - 1) * 6 +
        currentPointer.y -
        startPointer.y,
    },
    { cellWidth: cellSize.width, cellHeight: cellSize.height, columns },
  );
}
export function minGridBounds(buttons, columns) {
  if (!buttons?.length) return { minColumns: 1, minRows: 1 };
  const { placements } = packButtons(buttons, columns);
  let minColumns = 1,
    minRows = 1;
  for (const p of placements) {
    minColumns = Math.max(minColumns, p.column + p.columnSpan);
    minRows = Math.max(minRows, p.row + p.rowSpan);
  }
  return { minColumns, minRows };
}
export function fitGrid({
  placements,
  availableHeight,
  textSizes,
  contentScale = 1,
  editing = false,
  preferredHeight = 88,
  rows: configuredRows,
}) {
  const packedRows = Math.max(0, ...placements.map((p) => p.row + p.rowSpan));
  const fixedRows =
    Number.isInteger(configuredRows) && configuredRows > 0
      ? Math.max(configuredRows, packedRows)
      : 0;
  const rows = fixedRows || packedRows;
  if (!rows)
    return { cellHeight: preferredHeight, hideIcons: false, overflow: false };
  const sizes = new Map((textSizes || []).map((t) => [t.id, t]));
  let textMin = 28,
    iconMin = 26 + 30 * contentScale;
  for (const p of placements) {
    const metrics = sizes.get(p.id),
      text = metrics?.height || 18,
      padding = metrics?.verticalPadding ?? (editing ? 20 : 12),
      border = 4,
      rowGap = (p.rowSpan - 1) * 6;
    textMin = Math.max(
      textMin,
      Math.ceil((text + padding + border - rowGap) / p.rowSpan),
    );
    iconMin = Math.max(
      iconMin,
      Math.ceil(
        (text + padding + border + 25 * contentScale + 6 - rowGap) /
          p.rowSpan,
      ),
    );
  }
  const available = Math.max(
      0,
      Math.floor((availableHeight - (rows - 1) * 6) / rows),
    ),
    cellHeight = fixedRows
      ? Math.max(textMin, available)
      : Math.max(textMin, Math.min(preferredHeight, available)),
    hideIcons = cellHeight < iconMin;
  return {
    cellHeight,
    hideIcons,
    overflow: cellHeight * rows + (rows - 1) * 6 > availableHeight,
  };
}

export const DRAG_PAGE_INITIAL_DELAY_MS = 200;
export const DRAG_PAGE_DEBOUNCE_DELAY_MS = 600;

export function createDragPageTurner({
  onSwitch,
  canContinue = () => true,
  initialDelayMs = DRAG_PAGE_INITIAL_DELAY_MS,
  debounceDelayMs = DRAG_PAGE_DEBOUNCE_DELAY_MS,
  now = () => performance.now(),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
}) {
  let hovered = null;
  let timer = null;
  let lastSwitchAt = -Infinity;

  const clear = () => {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  };

  const schedule = (step, delay) => {
    clear();
    timer = setTimer(() => {
      timer = null;
      if (hovered !== step) return;
      const switched = onSwitch(step);
      if (switched) {
        lastSwitchAt = now();
        if (hovered === step && canContinue(step)) {
          schedule(step, debounceDelayMs);
        }
      }
    }, delay);
  };

  return {
    hover(step) {
      const next = step || null;
      if (next === hovered) return;
      clear();
      hovered = next;
      if (!hovered) return;
      const sinceLast = now() - lastSwitchAt;
      const delay =
        sinceLast >= debounceDelayMs
          ? initialDelayMs
          : Math.max(initialDelayMs, debounceDelayMs - sinceLast);
      schedule(hovered, delay);
    },
    get hovered() {
      return hovered;
    },
    stop() {
      clear();
      hovered = null;
    },
  };
}

export function choosePanelHeaderLayout({
  availableWidth,
  leftBaseWidth,
  dimsWidth = 0,
  leftWidth,
  pagerWidth,
  rightWidth,
  compactModeWidth = 44,
  editWidth = 0,
  gap = 8,
  spacerWidth = 20,
}) {
  if (!Number.isFinite(availableWidth) || availableWidth <= 0) {
    return "two-row-top-dims";
  }
  const hasDims = Number.isFinite(dimsWidth) && dimsWidth > 0;
  const baseLeft = Number.isFinite(leftBaseWidth)
    ? leftBaseWidth
    : (leftWidth ?? 0);
  const fullLeft = Number.isFinite(leftBaseWidth)
    ? baseLeft + (hasDims ? 4 + dimsWidth : 0)
    : (leftWidth ?? 0);

  // 1. Single row, pager dead center
  if (2 * Math.max(fullLeft, rightWidth) + pagerWidth + 2 * gap <= availableWidth) {
    return "single-centered";
  }
  // 2. Single row, flow with spacer after edit/dims
  if (fullLeft + spacerWidth + pagerWidth + gap + rightWidth <= availableWidth) {
    return "single-flow";
  }
  // 3. Two rows, keep cols x rows on Row 1 next to edit; pager centered on Row 2
  if (fullLeft + gap + rightWidth <= availableWidth && pagerWidth <= availableWidth) {
    return "two-row-top-dims";
  }
  // 4. Two rows, drop cols x rows to Row 2 alongside pager (edit mode only)
  if (
    hasDims &&
    baseLeft + gap + rightWidth <= availableWidth &&
    pagerWidth + gap + dimsWidth <= availableWidth
  ) {
    return "two-row-bottom-dims";
  }
  // 5a. Two rows, collapse 4-button mode group into a compact mode dropdown on Row 1
  const compactLeft = compactModeWidth + (editWidth > 0 ? 4 + editWidth : 0);
  const row2Fits = hasDims
    ? pagerWidth + gap + dimsWidth <= availableWidth
    : pagerWidth <= availableWidth;
  if (compactLeft + gap + rightWidth <= availableWidth && row2Fits) {
    return "two-row-compact-mode";
  }
  // 5b. Extreme narrow: compact overflow options menu on Row 1, clean pager on Row 2
  return "two-row-compact-menu";
}
