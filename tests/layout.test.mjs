import test from "node:test";
import assert from "node:assert/strict";
import {
  packButtons,
  fitPanel,
  snapButtonSpan,
  fitGrid,
  positionButtons,
  minGridBounds,
} from "../control-surface/panel/layout.mjs";
test("explicit grid coordinates retain empty cells and move pushes only colliding tiles", () => {
  const buttons = [
    { id: "a", row: 0, column: 0, columnSpan: 1, rowSpan: 1 },
    { id: "b", row: 0, column: 2, columnSpan: 1, rowSpan: 1 },
    { id: "c", row: 3, column: 1, columnSpan: 1, rowSpan: 1 },
  ];
  assert.deepEqual(
    packButtons(buttons, 3).placements.map((p) => [p.row, p.column]),
    [
      [0, 0],
      [0, 2],
      [3, 1],
    ],
  );
  const moved = positionButtons(buttons, 3, "a", { row: 0, column: 2 });
  assert.deepEqual(
    moved.map((b) => [b.row, b.column]),
    [
      [0, 2],
      [1, 2],
      [3, 1],
    ],
  );
  const resized = positionButtons(moved, 3, "a", { columnSpan: 3, rowSpan: 2 });
  assert.deepEqual(
    resized.map((b) => [b.row, b.column]),
    [
      [0, 0],
      [2, 2],
      [3, 1],
    ],
  );
  assert.equal(packButtons(buttons, 1).placements[1].column, 0);
  assert.equal(buttons[1].column, 2);
});
test("editing a narrow grid preserves unrelated desired positions and spans", () => {
  const buttons = [
    { id: "wide", row: 0, column: 1, columnSpan: 4, rowSpan: 2 },
    { id: "far", row: 4, column: 4, columnSpan: 2, rowSpan: 1 },
    { id: "move", row: 8, column: 0, columnSpan: 1, rowSpan: 1 },
  ];
  const moved = positionButtons(buttons, 2, "move", { row: 9, column: 1 });
  assert.deepEqual(moved[0], buttons[0]);
  assert.deepEqual(moved[1], buttons[1]);
  assert.equal(moved[2].row, 9);
  assert.equal(moved[2].column, 1);
  const widened = packButtons(moved, 6).placements;
  assert.equal(widened[0].columnSpan, 4);
  assert.equal(widened[0].column, 1);
  assert.equal(widened[1].column, 4);
});
test("moving into a temporarily narrowed collision keeps the moved tile at the chosen cell", () => {
  const buttons = [
    { id: "wide", row: 0, column: 0, columnSpan: 2, rowSpan: 1 },
    { id: "far", row: 0, column: 1, columnSpan: 1, rowSpan: 1 },
    { id: "move", row: 3, column: 0, columnSpan: 1, rowSpan: 1 },
  ];
  const moved = positionButtons(buttons, 1, "move", { row: 1, column: 0 }),
    places = packButtons(moved, 1).placements;
  assert.equal(places.find((p) => p.id === "move").row, 1);
  assert.equal(places.find((p) => p.id === "far").row, 2);
});
test("packing preserves desired spans while fitting narrow columns without collisions", () => {
  const buttons = [
    { id: "a", columnSpan: 3, rowSpan: 2 },
    { id: "b", columnSpan: 1, rowSpan: 1 },
    { id: "c", columnSpan: 2, rowSpan: 1 },
  ];
  const { placements: slots } = packButtons(buttons, 2);
  assert.deepEqual(
    slots.map((s) => [s.id, s.column, s.row, s.columnSpan, s.rowSpan]),
    [
      ["a", 0, 0, 2, 2],
      ["b", 0, 2, 1, 1],
      ["c", 0, 3, 2, 1],
    ],
  );
  assert.equal(buttons[0].columnSpan, 3);
});
test("viewport fitting clamps presentation without overwriting saved geometry", () => {
  const p = {
    mode: "floating",
    columns: 3,
    dockWidth: 360,
    floating: { x: 700, y: 500, width: 450, height: 400 },
  };
  const fit = fitPanel(p, { width: 320, height: 180 });
  assert.ok(
    fit.x >= 0 &&
      fit.y >= 0 &&
      fit.x + fit.width <= 320 &&
      fit.y + fit.height <= 180,
  );
  assert.equal(p.floating.width, 450);
  const d = fitPanel({ ...p, mode: "docked" }, { width: 320, height: 180 });
  assert.ok(d.width <= 320);
  const dl = fitPanel({ ...p, mode: "docked-left" }, { width: 320, height: 180 });
  assert.deepEqual(dl, { x: 0, y: 0, width: 320, height: 180 });
  const dlNarrow = fitPanel(
    { ...p, mode: "docked-left", dockWidth: 160 },
    { width: 320, height: 180 },
  );
  assert.deepEqual(dlNarrow, { x: 0, y: 0, width: 160, height: 180 });
  const f = fitPanel({ ...p, mode: "fullscreen" }, { width: 320, height: 180 });
  assert.deepEqual(f, { x: 0, y: 0, width: 320, height: 180 });
});
test("bottom-right resize snaps both axes with bounds and keyboard-equivalent units", () => {
  assert.deepEqual(
    snapButtonSpan(
      { width: 216, height: 182 },
      { cellWidth: 100, cellHeight: 88, gap: 6, columns: 4 },
    ),
    { columnSpan: 2, rowSpan: 2 },
  );
  assert.deepEqual(
    snapButtonSpan(
      { width: 900, height: 0 },
      { cellWidth: 100, cellHeight: 88, gap: 6, columns: 3 },
    ),
    { columnSpan: 3, rowSpan: 1 },
  );
});
test("adaptive height hides icons before allowing necessary text overflow", () => {
  const { placements } = packButtons(
    [
      { id: "a", rowSpan: 1, columnSpan: 1 },
      { id: "b", rowSpan: 1, columnSpan: 1 },
    ],
    1,
  );
  const base = {
    placements,
    textSizes: [
      { id: "a", height: 36 },
      { id: "b", height: 36 },
    ],
    availableWidth: 120,
    editing: false,
  };
  assert.equal(fitGrid({ ...base, availableHeight: 180 }).hideIcons, false);
  assert.equal(fitGrid({ ...base, availableHeight: 110 }).hideIcons, true);
  assert.equal(fitGrid({ ...base, availableHeight: 110 }).overflow, false);
  assert.equal(fitGrid({ ...base, availableHeight: 60 }).overflow, true);
  assert.ok(
    Number.isFinite(fitGrid({ ...base, availableHeight: 0 }).cellHeight),
  );
});
test("fitGrid accounts for scaled icons before reaching the text-only overflow threshold", () => {
  const { placements } = packButtons(
    [{ id: "a", rowSpan: 1, columnSpan: 1 }],
    1,
  );
  const base = {
    placements,
    textSizes: [{ id: "a", height: 36 }],
    editing: false,
    contentScale: 2,
  };
  const scaledIcons = fitGrid({ ...base, availableHeight: 90 });
  assert.equal(scaledIcons.hideIcons, true);
  assert.equal(scaledIcons.overflow, false);
  assert.equal(fitGrid({ ...base, availableHeight: 40 }).overflow, true);
  const roomy = fitGrid({ ...base, availableHeight: 140 });
  assert.equal(roomy.cellHeight, 88);
  assert.equal(roomy.hideIcons, true);
});
test("fitGrid includes toggle state padding and borders in its text minimum", () => {
  const { placements } = packButtons(
    [{ id: "toggle", rowSpan: 1, columnSpan: 1 }],
    1,
  );
  const base = {
    placements,
    textSizes: [{ id: "toggle", height: 9.1, verticalPadding: 28 }],
    contentScale: 0.5,
  };
  const tooShort = fitGrid({ ...base, availableHeight: 36 });
  assert.equal(tooShort.cellHeight, 42);
  assert.equal(tooShort.overflow, true);
  const fitting = fitGrid({ ...base, availableHeight: 42 });
  assert.equal(fitting.cellHeight, 42);
  assert.equal(fitting.overflow, false);
});

test("fitGrid avoids false overflow from fractional row heights", () => {
  const { placements } = packButtons(
    [
      { id: "a", rowSpan: 1, columnSpan: 1 },
      { id: "b", rowSpan: 1, columnSpan: 1 },
      { id: "c", rowSpan: 1, columnSpan: 1 },
    ],
    1,
  );
  const textSizes = placements.map((p) => ({ id: p.id, height: 14 }));
  for (const availableHeight of [103, 143, 173, 191, 205]) {
    const fit = fitGrid({ placements, availableHeight, textSizes });
    assert.equal(
      fit.overflow,
      false,
      `height ${availableHeight} must not falsely overflow`,
    );
    assert.ok(fit.cellHeight * 3 + 12 <= availableHeight);
  }
});

test("minGridBounds returns lowest valid rows and columns covering occupied cells", () => {
  const buttons = [
    { id: "a", row: 0, column: 0, columnSpan: 1, rowSpan: 1 },
    { id: "b", row: 1, column: 2, columnSpan: 2, rowSpan: 2 },
  ];
  assert.deepEqual(minGridBounds(buttons, 4), {
    minColumns: 4,
    minRows: 3,
  });
  // Empty grid allows reducing down to 1x1
  assert.deepEqual(minGridBounds([], 3), {
    minColumns: 1,
    minRows: 1,
  });
  // Unpositioned buttons use their packed placements
  assert.deepEqual(
    minGridBounds(
      [
        { id: "x", columnSpan: 2, rowSpan: 1 },
        { id: "y", columnSpan: 1, rowSpan: 2 },
      ],
      3,
    ),
    { minColumns: 3, minRows: 2 },
  );
});

test("fitGrid auto-resizes cellHeight to fill configured rows across availableHeight", () => {
  const { placements } = packButtons(
    [{ id: "a", row: 0, column: 0, columnSpan: 1, rowSpan: 1 }],
    3,
  );
  const textSizes = [{ id: "a", height: 18 }];
  // Tall panel with 2 rows expands cells beyond 88px to fill availableHeight
  const tall = fitGrid({
    placements,
    availableHeight: 406,
    textSizes,
    rows: 2,
  });
  assert.equal(tall.cellHeight, 200);
  assert.equal(tall.overflow, false);
  // 4 rows in 418px -> (418 - 18) / 4 = 100px per row
  const four = fitGrid({
    placements,
    availableHeight: 418,
    textSizes,
    rows: 4,
  });
  assert.equal(four.cellHeight, 100);
  assert.equal(four.overflow, false);
  // Empty grid with configured rows still computes auto-resized row height
  const empty = fitGrid({
    placements: [],
    availableHeight: 418,
    textSizes: [],
    rows: 4,
  });
  assert.equal(empty.cellHeight, 100);
  assert.equal(empty.overflow, false);
});
