export function panelViewport(area, hostScale, scale = 1) {
  const pixelScale = 0.75 * scale,
    relativeScale = pixelScale / hostScale;
  return {
    width: area.width / relativeScale,
    height: area.height / relativeScale,
    relativeScale,
    pixelScale,
  };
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
export function fitGrid({
  placements,
  availableHeight,
  textSizes,
  editing = false,
  preferredHeight = 88,
}) {
  const rows = Math.max(0, ...placements.map((p) => p.row + p.rowSpan));
  if (!rows)
    return { cellHeight: preferredHeight, hideIcons: false, overflow: false };
  const sizes = new Map(textSizes.map((t) => [t.id, t.height]));
  let textMin = 28,
    iconMin = 56;
  for (const p of placements) {
    const text = sizes.get(p.id) || 18;
    const padding = editing ? 20 : 12;
    textMin = Math.max(
      textMin,
      Math.ceil((text + padding - (p.rowSpan - 1) * 6) / p.rowSpan),
    );
    iconMin = Math.max(
      iconMin,
      Math.ceil((text + padding + 30 - (p.rowSpan - 1) * 6) / p.rowSpan),
    );
  }
  const available = Math.max(0, (availableHeight - (rows - 1) * 6) / rows),
    hideIcons = available < iconMin;
  const minimum = hideIcons ? textMin : iconMin,
    cellHeight = Math.max(minimum, Math.min(preferredHeight, available));
  return {
    cellHeight,
    hideIcons,
    overflow: cellHeight * rows + (rows - 1) * 6 > availableHeight,
  };
}
