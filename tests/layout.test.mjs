import test from "node:test";
import assert from "node:assert/strict";
import {
  packButtons,
  fitPanel,
  snapButtonSpan,
  fitGrid,
  positionButtons,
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
