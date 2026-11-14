import test from "node:test";
import assert from "node:assert/strict";
import {
  packButtons,
  fitPanel,
  snapButtonSpan,
  fitGrid,
} from "../control-surface/panel/layout.mjs";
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
