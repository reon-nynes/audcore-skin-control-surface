import { t } from "../ui/i18n.mjs";
import { packButtons, positionButtons } from "../panel/layout.mjs";

export const buttonsOnPage = (project, id) =>
  project.buttons.filter((b) => b.pageId === id);

export function pageDimensions(project, pageOrId) {
  const page =
    typeof pageOrId === "string"
      ? project.pages?.find((p) => p.id === pageOrId)
      : pageOrId;
  return {
    columns: page?.columns ?? project.panel.columns,
    rows: page?.rows ?? project.panel.rows,
  };
}

export function firstFreeCell(project, pageId, { columnSpan, rowSpan }) {
  const { columns, rows } = pageDimensions(project, pageId);
  const occupied = packButtons(
    buttonsOnPage(project, pageId),
    columns,
  ).placements;
  for (let row = 0; row + rowSpan <= rows; row++) {
    for (let column = 0; column + columnSpan <= columns; column++) {
      if (
        occupied.every(
          (b) =>
            column + columnSpan <= b.column ||
            b.column + b.columnSpan <= column ||
            row + rowSpan <= b.row ||
            b.row + b.rowSpan <= row,
        )
      )
        return { row, column };
    }
  }
  return null;
}

export function placeButton(project, id, patch) {
  const button = project.buttons.find((b) => b.id === id);
  const { rows, columns } = pageDimensions(project, button.pageId);
  const page = buttonsOnPage(project, button.pageId);
  const candidate = { ...button, ...patch };
  const fits =
    (candidate.column ?? 0) + candidate.columnSpan <= columns &&
    (candidate.row ?? 0) + candidate.rowSpan <= rows;
  const moved = positionButtons(page, columns, id, patch);
  if (!fits || packButtons(moved, columns).rowCount > rows)
    throw Error(
      t("No room on page {name}", {
        name: project.pages.find((p) => p.id === button.pageId).name,
      }),
    );
  const byId = new Map(moved.map((b) => [b.id, b]));
  return {
    ...project,
    buttons: project.buttons.map((b) => byId.get(b.id) ?? b),
  };
}

export function moveToPage(project, id, pageId) {
  const button = project.buttons.find((b) => b.id === id);
  if (button.pageId === pageId) return project;
  const cell = firstFreeCell(project, pageId, button);
  if (!cell)
    throw Error(
      t("No room on page {name}", {
        name: project.pages.find((p) => p.id === pageId).name,
      }),
    );
  return {
    ...project,
    buttons: project.buttons.map((b) =>
      b.id === id ? { ...b, pageId, ...cell } : b,
    ),
  };
}

export function addPage(project, template) {
  let number = project.pages.length + 1;
  while (project.pages.some((p) => p.name === String(number))) number++;
  const dims = pageDimensions(project, template);
  const page = {
    id: crypto.randomUUID(),
    name: String(number),
    columns: dims.columns,
    rows: dims.rows,
  };
  return { ...project, pages: [...project.pages, page] };
}

export function migratePages(old) {
  const p = structuredClone(old);
  const columns = Math.max(
    p.panel.columns,
    ...p.buttons.map((b) => b.columnSpan),
  );
  const { placements, rowCount } = packButtons(p.buttons, columns);
  const rows = Math.max(
    p.panel.rows ?? Math.min(32, rowCount || 4),
    ...p.buttons.map((b) => b.rowSpan),
  );
  Object.assign(p.panel, { rows, columns });
  p.version = 2;
  p.pages = [];
  const byId = new Map(p.buttons.map((b) => [b.id, b]));
  const createMigratedPage = () => {
    const number = p.pages.length + 1;
    const id = "page-" + number;
    p.pages.push({ id, name: String(number) });
    return id;
  };
  let pageId = createMigratedPage();
  const hasFirstPageTiles = placements.some((pos) => pos.row + pos.rowSpan <= rows);
  for (const button of p.buttons) {
    delete button.pageId;
    for (const op of button.type === "toggle"
      ? [...button.on, ...button.off]
      : button.actions)
      Object.assign(op, { delayMs: 0, durationMs: 0, curve: "linear" });
  }
  for (const pos of placements.sort(
    (a, b) => a.row - b.row || a.column - b.column,
  )) {
    let cell = { row: pos.row, column: pos.column };
    if (pos.row + pos.rowSpan > rows) {
      if (hasFirstPageTiles && p.pages.length === 1) pageId = createMigratedPage();
      cell = firstFreeCell(p, pageId, pos);
      if (!cell) {
        pageId = createMigratedPage();
        cell = { row: 0, column: 0 };
      }
    }
    Object.assign(byId.get(pos.id), cell, {
      pageId: pos.row + pos.rowSpan <= rows ? p.pages[0].id : pageId,
    });
  }
  return p;
}
