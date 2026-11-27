import {packButtons} from "../panel/layout.mjs";

export const buttonsOnPage = (project, id) => project.buttons.filter(b => b.pageId === id);

export function firstFreeCell(project, pageId, {columnSpan, rowSpan}) {
  const {columns, rows} = project.panel;
  const occupied = packButtons(buttonsOnPage(project, pageId), columns).placements;
  for (let row = 0; row + rowSpan <= rows; row++) {
    for (let column = 0; column + columnSpan <= columns; column++) {
      if (occupied.every(b => column + columnSpan <= b.column || b.column + b.columnSpan <= column ||
          row + rowSpan <= b.row || b.row + b.rowSpan <= row)) return {row, column};
    }
  }
  return null;
}

export function migratePages(old) {
  const p = structuredClone(old);
  const columns = Math.max(p.panel.columns, ...p.buttons.map(b => b.columnSpan));
  const {placements, rowCount} = packButtons(p.buttons, columns);
  const rows = Math.max(p.panel.rows ?? Math.min(32, rowCount || 4), ...p.buttons.map(b => b.rowSpan));
  Object.assign(p.panel, {rows, columns});
  p.version = 2;
  p.pages = [];
  const byId = new Map(p.buttons.map(b => [b.id, b]));
  const addPage = () => {
    const number = p.pages.length + 1;
    const id = "page-" + number;
    p.pages.push({id, name: String(number)});
    return id;
  };
  let pageId = addPage();
  for (const button of p.buttons) {
    delete button.pageId;
    for (const op of button.type === "toggle" ? [...button.on, ...button.off] : button.actions)
      Object.assign(op, {delayMs: 0, durationMs: 0, curve: "linear"});
  }
  for (const pos of placements.sort((a,b) => a.row-b.row || a.column-b.column)) {
    let cell = {row: pos.row, column: pos.column};
    if (pos.row + pos.rowSpan > rows) {
      if (p.pages.length === 1) pageId = addPage();
      cell = firstFreeCell(p, pageId, pos);
      if (!cell) {
        pageId = addPage();
        cell = {row:0, column:0};
      }
    }
    Object.assign(byId.get(pos.id), cell, {pageId:pos.row + pos.rowSpan <= rows ? p.pages[0].id : pageId});
  }
  return p;
}
