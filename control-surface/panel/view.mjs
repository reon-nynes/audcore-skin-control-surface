import {
  addPage,
  buttonsOnPage,
  firstFreeCell,
  pageDimensions,
  placeButton,
} from "../project/pages.mjs";
import { buttonIcons } from "../ui/button-icons.mjs";
import { t, getLanguage } from "../ui/i18n.mjs";
import { el, icon, iconButton, surfaceScale } from "../ui/dom.mjs";
import { createDropdown, hasOpenDropdown } from "../ui/dropdown.mjs";
import { bringFloatingToFront } from "../editor/view.mjs";
import {
  choosePanelHeaderLayout,
  createDragPageTurner,
  packButtons,
  fitPanel,
  minGridBounds,
  snapButtonSpan,
  panelViewport,
} from "./layout.mjs";
import { windowDragHandler } from "../ui/window-drag.mjs";

function contrastText(hex) {
  const rgb = [1, 3, 5]
    .map((start) => parseInt(hex.slice(start, start + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722 > 0.179
    ? "#0b1116"
    : "#ffffff";
}

export function mountPanel(
  root,
  {
    store,
    getProject,
    editProject,
    executor,
    adapter,
    onEditButton,
    onAddButton,
    onDeleteButton = () => {},
    getPage,
    selectPage,
    onLayout = () => {},
    getRecoveries = () => [],
    onGeometryChange = () => {},
    onError = () => {},
    isEditing = () => false,
    setEditing = () => {},
    isZenMode = () => false,
    getMode = () => getProject().panel.mode,
    getGeneration = () => 0,
  },
) {
  let body,
    canvas,
    grid,
    headerEl,
    headerControlsEl,
    headerSpacerEl,
    headerRightEl,
    navigationEl,
    pagerEl,
    pagerLabelEl,
    pagerLabelFull = "",
    pagerLabelCompact = "",
    dimsEl,
    modeGroupEl,
    compactModeBtnEl,
    compactMenuBtnEl,
    editBtnEl,
    recoveryBtnEl,
    gridToggleBtnEl,
    scaleSelectEl,
    closeBtnEl,
    measuredWidths = null,
    headerLayout = null,
    compactPopoverKind = null,
    compactPopoverAnchor = null,
    gesture,
    frame,
    disposed = false,
    rendered,
    lastMode,
    gap = 6,
    cellWidth = 80,
    cellHeight = 88,
    suppressClickUntil = 0;
  const keyNodes = new Map();
  const area = root.parentElement;
  const appRoot = document.querySelector("#app") || document.body;
  const compactPopover = el("div", {
    class: "panel-compact-popover",
    role: "dialog",
    hidden: true,
  });
  appRoot.append(compactPopover);
  const closeCompactPopover = () => {
    if (!compactPopoverKind && compactPopover.hidden) return;
    compactPopoverAnchor?.setAttribute("aria-expanded", "false");
    compactPopoverAnchor?.classList.remove("is-open");
    compactPopoverKind = null;
    compactPopoverAnchor = null;
    compactPopover.hidden = true;
    compactPopover.replaceChildren();
  };
  const positionCompactPopover = () => {
    if (compactPopover.hidden || !compactPopoverAnchor?.isConnected) return;
    const appRect = appRoot.getBoundingClientRect();
    const scale = appRect.width / (appRoot.offsetWidth || 1) || 1;
    const tRect = compactPopoverAnchor.getBoundingClientRect();
    const left = (tRect.left - appRect.left) / scale;
    const bottom = (tRect.bottom - appRect.top) / scale;
    const viewW = appRoot.clientWidth;
    const viewH = appRoot.clientHeight;
    const margin = 8;
    const popW = compactPopover.offsetWidth;
    const popH = compactPopover.offsetHeight;
    compactPopover.style.left = `${Math.round(Math.max(margin, Math.min(viewW - popW - margin, left)))}px`;
    compactPopover.style.top = `${Math.round(Math.max(margin, Math.min(viewH - popH - margin, bottom + 4)))}px`;
  };
  const onDocPointerDown = (event) => {
    if (!compactPopoverKind) return;
    if (
      compactPopover.contains(event.target) ||
      event.target.closest?.(".ui-dropdown-menu") ||
      compactPopoverAnchor?.contains(event.target)
    )
      return;
    closeCompactPopover();
  };
  const onDocKeyDown = (event) => {
    if (
      event.key === "Escape" &&
      compactPopoverKind &&
      !hasOpenDropdown(compactPopover)
    ) {
      const anchor = compactPopoverAnchor;
      closeCompactPopover();
      anchor?.focus();
    }
  };
  document.addEventListener("pointerdown", onDocPointerDown, true);
  document.addEventListener("keydown", onDocKeyDown);
  const swallowDragClick = (event) => {
    if (performance.now() < suppressClickUntil) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };
  root.addEventListener("click", swallowDragClick, true);
  const bringPanelFront = () => {
    const mode = getMode();
    if (mode === "fullscreen" || mode === "floating") bringFloatingToFront(root);
  };
  root.addEventListener("pointerdown", bringPanelFront, true);
  root.onpointerdown = windowDragHandler(
    adapter,
    ".surface-panel,.panel-body,.button-grid,.panel-header,.panel-title,.panel-controls,.page-nav",
    onError,
    (event) =>
      getMode() === "floating"
        ? move(event, "move")
        : adapter.window.startDrag(),
  );
  const viewport = () =>
    panelViewport({ width: area.clientWidth, height: area.clientHeight });
  function changePanel(update) {
    editProject((p) => ({ ...p, panel: { ...p.panel, ...update } }));
  }
  function move(e, kind, button) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const p = getProject(),
      generation = getGeneration(),
      mode = getMode(),
      panel = { ...p.panel, mode },
      view = viewport(),
      rect = fitPanel(panel, view),
      start = { x: e.clientX, y: e.clientY },
      page = getPage(),
      pageId = page.id,
      dims = pageDimensions(p, page),
      pointerScale = surfaceScale(root);
    gesture = { kind, pageId };
    if (kind === "button" || kind === "tile") grid?.classList.add("dragging");
    const initialCell = { cellWidth, cellHeight };
    const isTile = kind === "tile";
    const target = isTile ? root : e.currentTarget;
    target.setPointerCapture(e.pointerId);
    let result,
      rejected,
      currentPageId = pageId,
      workingProject = isTile ? structuredClone(p) : p,
      dragged = false,
      switchedPages = false;
    const createdPageIds = new Set();
    const draggedButton = isTile
      ? p.buttons.find((b) => b.id === button.id) || button
      : button;
    let tileGhost = null;
    if (isTile) {
      const ghostParts = [];
      if (draggedButton.emojiId && buttonIcons[draggedButton.emojiId]) {
        ghostParts.push(
          el("span", {
            text: buttonIcons[draggedButton.emojiId],
            "aria-hidden": "true",
          }),
        );
      }
      ghostParts.push(
        el("span", { text: draggedButton.text || t("Button") }),
      );
      tileGhost = el(
        "div",
        { class: "tile-drag-ghost", hidden: true, "aria-hidden": "true" },
        ghostParts,
      );
      document.body.append(tileGhost);
    }
    const projectWithoutButton = () => ({
      ...workingProject,
      buttons: workingProject.buttons.filter((b) => b.id !== button.id),
    });
    const projectWithButtonOn = (targetPageId, cellOverride = null) => ({
      ...workingProject,
      buttons: workingProject.buttons.map((b) =>
        b.id === button.id
          ? { ...b, pageId: targetPageId, ...(cellOverride || {}) }
          : b,
      ),
    });
    const applyHoverHighlight = (step) => {
      root
        .querySelector('[data-page-step="prev"]')
        ?.classList.toggle("drag-hover", step === "prev");
      root
        .querySelector('[data-page-step="next"]')
        ?.classList.toggle("drag-hover", step === "next");
    };
    const canStep = (step) => {
      const idx = workingProject.pages.findIndex(
        (item) => item.id === currentPageId,
      );
      if (idx < 0) return false;
      if (step === "prev") return idx > 0;
      if (step === "next") {
        if (workingProject.pages[idx + 1]) return true;
        return isEditing() && !createdPageIds.has(currentPageId);
      }
      return false;
    };
    const hitPageStep = (clientX, clientY) => {
      for (const step of ["prev", "next"]) {
        const btn = root.querySelector(`[data-page-step="${step}"]`);
        if (!btn || btn.disabled || !canStep(step)) continue;
        const r = btn.getBoundingClientRect();
        if (
          clientX >= r.left &&
          clientX <= r.right &&
          clientY >= r.top &&
          clientY <= r.bottom
        )
          return step;
      }
      return null;
    };
    const placeFallbackOnPage = (targetPageId) => {
      if (targetPageId === pageId) {
        result = workingProject;
        rejected = undefined;
        return;
      }
      const cell = firstFreeCell(
        projectWithoutButton(),
        targetPageId,
        draggedButton,
      );
      if (cell) {
        result = projectWithButtonOn(targetPageId, cell);
        rejected = undefined;
      } else {
        result = undefined;
        rejected = Error(
          t("No room on page {name}", {
            name:
              workingProject.pages.find((pg) => pg.id === targetPageId)?.name ??
              "",
          }),
        );
      }
    };
    const switchDragPage = (step) => {
      const idx = workingProject.pages.findIndex(
        (item) => item.id === currentPageId,
      );
      if (idx < 0) return false;
      let nextPageId;
      if (step === "prev") {
        if (idx <= 0) return false;
        nextPageId = workingProject.pages[idx - 1].id;
      } else if (step === "next") {
        if (workingProject.pages[idx + 1]) {
          nextPageId = workingProject.pages[idx + 1].id;
        } else if (canStep("next")) {
          const added = addPage(workingProject, workingProject.pages[idx]);
          const newPage = added.pages.at(-1);
          workingProject = added;
          createdPageIds.add(newPage.id);
          nextPageId = newPage.id;
        } else {
          return false;
        }
      } else {
        return false;
      }
      currentPageId = nextPageId;
      switchedPages = true;
      gesture.pageId = currentPageId;
      placeFallbackOnPage(currentPageId);
      render({
        project: result ?? projectWithoutButton(),
        pageId: currentPageId,
        draggingTileId: button.id,
      });
      grid?.classList.add("dragging");
      applyHoverHighlight(canStep(step) ? step : null);
      return true;
    };
    const pageTurner = isTile
      ? createDragPageTurner({
          onSwitch: switchDragPage,
          canContinue: canStep,
        })
      : null;
    const preview = (patch) => {
      try {
        result = placeButton(p, button.id, patch);
        rejected = undefined;
      } catch (error) {
        rejected = error;
        result = undefined;
      }
      layoutGrid((result ?? p).buttons.filter((b) => b.pageId === pageId));
    };
    const onDragKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        end({ type: "pointercancel" });
      }
    };
    if (isTile) window.addEventListener("keydown", onDragKeyDown, true);
    const moving = (ev) => {
      const dx = (ev.clientX - start.x) / pointerScale,
        dy = (ev.clientY - start.y) / pointerScale;
      if (kind === "dock") {
        const delta = mode === "docked-left" ? dx : -dx;
        result = {
          dockWidth: Math.round(
            Math.max(120, Math.min(view.width, rect.width + delta)),
          ),
        };
        root.style.width = `${result.dockWidth}px`;
        root.style.left =
          mode === "docked-left"
            ? "0px"
            : `${view.width - result.dockWidth}px`;
        area.style.setProperty("--dock-width", `${result.dockWidth}px`);
      }
      if (kind === "move") {
        result = {
          floating: {
            ...p.panel.floating,
            ...rect,
            x: Math.round(
              Math.max(0, Math.min(view.width - rect.width, rect.x + dx)),
            ),
            y: Math.round(
              Math.max(0, Math.min(view.height - rect.height, rect.y + dy)),
            ),
          },
        };
        root.style.left = `${result.floating.x}px`;
        root.style.top = `${result.floating.y}px`;
      }
      if (kind === "panel") {
        const corner = button?.corner || "se";
        const rightEdge = rect.x + rect.width;
        const bottomEdge = rect.y + rect.height;
        let x = rect.x,
          y = rect.y,
          width = rect.width,
          height = rect.height;
        if (corner.includes("e")) {
          width = Math.round(
            Math.max(120, Math.min(view.width - rect.x, rect.width + dx)),
          );
        } else {
          x = Math.round(
            Math.max(0, Math.min(rightEdge - 120, rect.x + dx)),
          );
          width = Math.round(rightEdge - x);
        }
        if (corner.includes("s")) {
          height = Math.round(
            Math.max(100, Math.min(view.height - rect.y, rect.height + dy)),
          );
        } else {
          y = Math.round(
            Math.max(0, Math.min(bottomEdge - 100, rect.y + dy)),
          );
          height = Math.round(bottomEdge - y);
        }
        result = {
          floating: {
            ...p.panel.floating,
            ...rect,
            x,
            y,
            width,
            height,
          },
        };
        root.style.left = `${x}px`;
        root.style.top = `${y}px`;
        root.style.width = `${width}px`;
        root.style.height = `${height}px`;
      }
      if (kind === "button") {
        const corner = button.corner || "se";
        if (corner === "se") {
          const size = snapButtonSpan(
            { width: button.width + dx, height: button.height + dy },
            {
              ...initialCell,
              gap,
              columns: dims.columns,
            },
          );
          preview(size);
        } else {
          const stepX = initialCell.cellWidth + gap;
          const stepY = initialCell.cellHeight + gap;
          const dCols = Math.round(dx / stepX);
          const dRows = Math.round(dy / stepY);
          const origLeft = button.column,
            origRight = button.column + button.columnSpan,
            origTop = button.row,
            origBottom = button.row + button.rowSpan;
          const left = corner.includes("w")
            ? Math.max(0, Math.min(origRight - 1, origLeft + dCols))
            : origLeft;
          const right = corner.includes("e")
            ? Math.max(left + 1, Math.min(dims.columns, origRight + dCols))
            : origRight;
          const top = corner.includes("n")
            ? Math.max(0, Math.min(origBottom - 1, origTop + dRows))
            : origTop;
          const bottom = corner.includes("s")
            ? Math.max(top + 1, Math.min(dims.rows, origBottom + dRows))
            : origBottom;
          preview({
            column: left,
            row: top,
            columnSpan: right - left,
            rowSpan: bottom - top,
          });
        }
      }
      if (kind === "tile") {
        if (!dragged && Math.hypot(dx, dy) < 4) return;
        if (!dragged) {
          dragged = true;
          keyNodes.get(button.id)?.classList.add("is-dragging");
        }
        const hoveredStep = hitPageStep(ev.clientX, ev.clientY);
        applyHoverHighlight(hoveredStep);
        pageTurner?.hover(hoveredStep);
        const bodyRect = body?.getBoundingClientRect();
        const overBody =
          bodyRect &&
          ev.clientX >= bodyRect.left &&
          ev.clientX <= bodyRect.right &&
          ev.clientY >= bodyRect.top &&
          ev.clientY <= bodyRect.bottom;
        if (tileGhost) {
          tileGhost.style.left = `${ev.clientX + 12}px`;
          tileGhost.style.top = `${ev.clientY + 12}px`;
          tileGhost.hidden = Boolean(overBody && !hoveredStep && !rejected);
        }
        if (hoveredStep) return;
        if (!switchedPages && currentPageId === pageId) {
          preview({
            column: Math.max(
              0,
              Math.min(
                dims.columns - button.columnSpan,
                button.column + Math.round(dx / (initialCell.cellWidth + gap)),
              ),
            ),
            row: Math.max(
              0,
              Math.min(
                4095,
                button.row +
                  Math.round(
                    (dy + body.scrollTop - button.scrollTop) /
                      (initialCell.cellHeight + gap),
                  ),
              ),
            ),
          });
        } else if (overBody && grid) {
          const curDims = pageDimensions(workingProject, currentPageId);
          const gRect = grid.getBoundingClientRect();
          const scale = surfaceScale(root);
          const pad = parseFloat(grid.style.padding) || 0;
          const relX = (ev.clientX - gRect.left) / scale - pad;
          const relY = (ev.clientY - gRect.top) / scale - pad;
          const col = Math.max(
            0,
            Math.min(
              curDims.columns - draggedButton.columnSpan,
              Math.round(
                relX / Math.max(1, cellWidth + gap) -
                  draggedButton.columnSpan / 2,
              ),
            ),
          );
          const row = Math.max(
            0,
            Math.min(
              curDims.rows - draggedButton.rowSpan,
              Math.round(
                relY / Math.max(1, cellHeight + gap) -
                  draggedButton.rowSpan / 2,
              ),
            ),
          );
          try {
            const candidate = placeButton(
              projectWithButtonOn(currentPageId),
              button.id,
              { column: col, row },
            );
            result = candidate;
            rejected = undefined;
            if (!keyNodes.has(button.id)) {
              render({
                project: result,
                pageId: currentPageId,
                draggingTileId: button.id,
              });
              grid?.classList.add("dragging");
            } else {
              layoutGrid(
                result.buttons.filter((b) => b.pageId === currentPageId),
                result,
                currentPageId,
              );
            }
            if (tileGhost) tileGhost.hidden = true;
          } catch (error) {
            rejected = error;
            if (tileGhost) tileGhost.hidden = false;
          }
        }
      }
      if (kind !== "button" && kind !== "tile") {
        syncHeaderLayout();
        layoutGrid();
      }
      if (kind === "move" || kind === "panel") onGeometryChange();
    };
    const end = (event) => {
      target.removeEventListener("pointermove", moving);
      target.removeEventListener("pointerup", end);
      target.removeEventListener("pointercancel", end);
      target.removeEventListener("lostpointercapture", end);
      if (isTile) window.removeEventListener("keydown", onDragKeyDown, true);
      pageTurner?.stop();
      applyHoverHighlight(null);
      tileGhost?.remove();
      gesture = undefined;
      grid?.classList.remove("dragging");
      rendered = undefined;
      if (target.hasPointerCapture(e.pointerId))
        target.releasePointerCapture(e.pointerId);
      if (isTile && dragged) suppressClickUntil = performance.now() + 250;
      if (event.type === "pointerup" && rejected && !result) onError(rejected);
      if (
        kind === "tile" &&
        !dragged &&
        !result &&
        !rejected &&
        pageId === getPage().id &&
        event.type === "pointerup" &&
        generation === getGeneration() &&
        p.id === getProject().id
      )
        onEditButton(button.id);
      if (
        result &&
        event.type === "pointerup" &&
        (isTile || pageId === getPage().id) &&
        generation === getGeneration() &&
        p.id === getProject().id
      ) {
        if (kind === "button" || kind === "tile") {
          const targetPageId = isTile ? currentPageId : pageId;
          const createdPage =
            isTile && createdPageIds.has(targetPageId)
              ? workingProject.pages.find((pg) => pg.id === targetPageId)
              : null;
          const positions = new Map(
            result.buttons
              .filter((b) => b.pageId === targetPageId)
              .map((b) => [b.id, b]),
          );
          editProject((cur) => {
            const pages =
              createdPage && !cur.pages.some((pg) => pg.id === createdPage.id)
                ? [...cur.pages, createdPage]
                : cur.pages;
            return {
              ...cur,
              pages,
              buttons: cur.buttons.map((b) => {
                const place = positions.get(b.id);
                if (!place) return b;
                if (b.id === button.id || b.pageId === targetPageId) {
                  return {
                    ...b,
                    pageId: targetPageId,
                    row: place.row,
                    column: place.column,
                    rowSpan: place.rowSpan,
                    columnSpan: place.columnSpan,
                  };
                }
                return b;
              }),
            };
          });
          if (isTile && targetPageId !== getPage().id) {
            selectPage(targetPageId);
          }
        } else changePanel(result);
      }
      render();
    };
    gesture.cancel = () => end({ type: "pointercancel" });
    target.addEventListener("lostpointercapture", end, { once: true });
    target.addEventListener("pointermove", moving);
    target.addEventListener("pointerup", end, { once: true });
    target.addEventListener("pointercancel", end, { once: true });
  }
  const PANEL_MODES = [
    ["floating", "float", "Float panel"],
    ["docked-left", "dockLeft", "Dock left"],
    ["docked", "dock", "Dock right"],
    ["fullscreen", "full", "Fill window"],
  ];
  function buildCompactPopoverContent(kind) {
    const p = getProject();
    const mode = getMode();
    const page = getPage();
    const dims = pageDimensions(p, page);
    const editingNow = isEditing();
    const showGrid = Boolean(p.panel.showGrid);
    const currentScale = p.panel.scale ?? 1;
    const recoveryCount = getRecoveries().length;
    compactPopover.replaceChildren();
    if (kind === "mode") {
      compactPopover.setAttribute("aria-label", t("Panel mode"));
      for (const [m, glyph, label] of PANEL_MODES) {
        compactPopover.append(
          el(
            "button",
            {
              type: "button",
              class: `panel-compact-item${mode === m ? " selected" : ""}`,
              "data-compact-mode": m,
              "aria-pressed": mode === m,
              onClick: () => {
                closeCompactPopover();
                changePanel({ mode: m });
              },
            },
            [icon(glyph), el("span", { text: t(label) })],
          ),
        );
      }
      return;
    }
    compactPopover.setAttribute("aria-label", t("Panel options"));
    const modeRow = el("div", { class: "panel-compact-modes", role: "group" });
    for (const [m, glyph, label] of PANEL_MODES) {
      modeRow.append(
        iconButton(
          glyph,
          t(label),
          () => {
            closeCompactPopover();
            changePanel({ mode: m });
          },
          {
            class: `icon-button${mode === m ? " selected" : ""}`,
            "data-compact-mode": m,
            "aria-pressed": mode === m,
          },
        ),
      );
    }
    const gridRow = el(
      "button",
      {
        type: "button",
        class: `panel-compact-item${showGrid ? " selected" : ""}`,
        "data-compact-grid": "true",
        "aria-pressed": showGrid,
        onClick: () => {
          changePanel({ showGrid: !showGrid });
          if (compactPopoverKind === "options")
            buildCompactPopoverContent("options");
        },
      },
      [icon("chart-treemap"), el("span", { text: t("Gridlines") })],
    );
    const scaleOptions = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, currentScale]
      .filter((v, i, a) => a.indexOf(v) === i)
      .sort((a, b) => a - b);
    const scaleRow = el("div", { class: "panel-compact-field" }, [
      el("span", { text: t("Scale") }),
      createDropdown({
        label: t("Surface scale (%)"),
        title: t("Surface scale (%)"),
        className: "panel-scale-select",
        options: scaleOptions.map((v) => [String(v), `${Math.round(v * 100)}%`]),
        value: String(currentScale),
        onChange: (v) => changePanel({ scale: Number(v) }),
      }),
    ]);
    compactPopover.append(modeRow, gridRow, scaleRow);
    if (editingNow) {
      const makeDim = (key, label, value) => {
        const node = createDropdown({
          label: t(label),
          title: t(label),
          className: "page-dim-select",
          options: Array.from({ length: 32 }, (_, i) => [
            String(i + 1),
            String(i + 1),
          ]),
          value: String(value),
          onChange: (v) => {
            const latest = getProject();
            const currentPage = latest.pages.find((item) => item.id === page.id);
            if (!currentPage) return;
            const curDims = pageDimensions(latest, currentPage);
            const nextVal = Number(v);
            const pageButtons = buttonsOnPage(latest, page.id);
            const bounds = minGridBounds(pageButtons, curDims.columns);
            const minAllowed =
              key === "columns"
                ? Math.max(
                    1,
                    bounds.minColumns,
                    ...pageButtons.map((b) => b.columnSpan || 1),
                  )
                : Math.max(1, bounds.minRows);
            const clampedVal = Math.max(nextVal, minAllowed);
            node.value = String(clampedVal);
            if (clampedVal === curDims[key] && currentPage[key] === clampedVal)
              return;
            editProject((proj) => ({
              ...proj,
              pages: proj.pages.map((item) =>
                item.id === page.id
                  ? {
                      ...item,
                      columns: curDims.columns,
                      rows: curDims.rows,
                      [key]: clampedVal,
                    }
                  : item,
              ),
            }));
          },
        });
        return node;
      };
      compactPopover.append(
        el("div", { class: "panel-compact-field" }, [
          el("span", { text: t("Grid") }),
          el("div", { class: "page-nav-grid" }, [
            makeDim("columns", "Page columns", dims.columns),
            el("span", { class: "page-dim-sep", text: "×", "aria-hidden": "true" }),
            makeDim("rows", "Page rows", dims.rows),
          ]),
        ]),
      );
    }
    if (recoveryCount > 0) {
      compactPopover.append(
        el(
          "button",
          {
            type: "button",
            class: "panel-compact-item",
            onClick: () => {
              closeCompactPopover();
              onLayout();
            },
          },
          [icon("settings"), el("span", { text: t("Recovery available in Layout") })],
        ),
      );
    }
  }
  function toggleCompactPopover(kind, anchor) {
    if (compactPopoverKind === kind && compactPopoverAnchor === anchor) {
      closeCompactPopover();
      return;
    }
    closeCompactPopover();
    compactPopoverKind = kind;
    compactPopoverAnchor = anchor;
    buildCompactPopoverContent(kind);
    compactPopover.hidden = false;
    anchor.setAttribute("aria-expanded", "true");
    anchor.classList.add("is-open");
    positionCompactPopover();
  }
  function syncHeaderLayout() {
    if (
      !headerEl ||
      !headerControlsEl ||
      !headerRightEl ||
      !navigationEl ||
      !pagerEl ||
      !measuredWidths
    )
      return;
    const headerStyle = getComputedStyle(headerEl);
    const padX =
      (parseFloat(headerStyle.paddingLeft) || 0) +
      (parseFloat(headerStyle.paddingRight) || 0);
    const availableWidth = headerEl.clientWidth - padX;
    const leftBaseWidth =
      measuredWidths.modeGroup +
      (measuredWidths.editBtn > 0 ? 4 + measuredWidths.editBtn : 0);
    const nextLayout = choosePanelHeaderLayout({
      availableWidth,
      leftBaseWidth,
      dimsWidth: measuredWidths.dims,
      pagerWidth: measuredWidths.pager,
      rightWidth: measuredWidths.right,
      compactModeWidth: 44,
      editWidth: measuredWidths.editBtn,
      gap: 8,
      spacerWidth: 20,
    });
    if (pagerLabelEl) {
      const wantCompactLabel =
        nextLayout === "two-row-compact-menu" && availableWidth < 175;
      pagerLabelEl.textContent = wantCompactLabel
        ? pagerLabelCompact
        : pagerLabelFull;
    }
    if (nextLayout === headerLayout) {
      if (compactPopoverKind) positionCompactPopover();
      return;
    }
    if (
      (compactPopoverKind === "mode" && nextLayout !== "two-row-compact-mode") ||
      (compactPopoverKind === "options" && nextLayout !== "two-row-compact-menu")
    ) {
      closeCompactPopover();
    }
    headerLayout = nextLayout;
    headerEl.dataset.layout = nextLayout;
    const fullRightNodes = [
      recoveryBtnEl,
      gridToggleBtnEl,
      scaleSelectEl,
      closeBtnEl,
    ].filter(Boolean);
    if (nextLayout === "single-centered" || nextLayout === "single-flow") {
      navigationEl.hidden = true;
      navigationEl.replaceChildren();
      headerControlsEl.replaceChildren(
        modeGroupEl,
        ...(editBtnEl ? [editBtnEl] : []),
        ...(dimsEl ? [dimsEl] : []),
      );
      headerRightEl.replaceChildren(...fullRightNodes);
      headerEl.replaceChildren(
        headerControlsEl,
        headerSpacerEl,
        pagerEl,
        headerRightEl,
      );
    } else if (nextLayout === "two-row-top-dims") {
      navigationEl.hidden = false;
      navigationEl.classList.add("pager-only");
      headerControlsEl.replaceChildren(
        modeGroupEl,
        ...(editBtnEl ? [editBtnEl] : []),
        ...(dimsEl ? [dimsEl] : []),
      );
      headerRightEl.replaceChildren(...fullRightNodes);
      headerEl.replaceChildren(headerControlsEl, headerRightEl);
      navigationEl.replaceChildren(pagerEl);
    } else if (nextLayout === "two-row-bottom-dims") {
      navigationEl.hidden = false;
      navigationEl.classList.remove("pager-only");
      headerControlsEl.replaceChildren(
        modeGroupEl,
        ...(editBtnEl ? [editBtnEl] : []),
      );
      headerRightEl.replaceChildren(...fullRightNodes);
      headerEl.replaceChildren(headerControlsEl, headerRightEl);
      navigationEl.replaceChildren(pagerEl, ...(dimsEl ? [dimsEl] : []));
    } else if (nextLayout === "two-row-compact-mode") {
      navigationEl.hidden = false;
      navigationEl.classList.toggle("pager-only", !dimsEl);
      headerControlsEl.replaceChildren(
        compactModeBtnEl,
        ...(editBtnEl ? [editBtnEl] : []),
      );
      headerRightEl.replaceChildren(...fullRightNodes);
      headerEl.replaceChildren(headerControlsEl, headerRightEl);
      navigationEl.replaceChildren(pagerEl, ...(dimsEl ? [dimsEl] : []));
    } else {
      navigationEl.hidden = false;
      navigationEl.classList.add("pager-only");
      headerControlsEl.replaceChildren(
        ...(editBtnEl ? [editBtnEl] : []),
        compactMenuBtnEl,
      );
      headerRightEl.replaceChildren(closeBtnEl);
      headerEl.replaceChildren(headerControlsEl, headerRightEl);
      navigationEl.replaceChildren(pagerEl);
    }
    if (compactPopoverKind) positionCompactPopover();
  }
  function layoutGrid(
    buttons = buttonsOnPage(getProject(), getPage().id),
    projectOverride = null,
    pageIdOverride = null,
  ) {
    if (!grid || !body) return;
    const p = projectOverride ?? getProject();
    const pageObj =
      (pageIdOverride && p.pages.find((item) => item.id === pageIdOverride)) ||
      getPage();
    const { columns, rows } = pageDimensions(p, pageObj);
    const scale = p.panel.scale ?? 1;
    const { placements } = packButtons(buttons, columns);
    const width = body.clientWidth,
      height = body.clientHeight;
    const padding = Math.min(10, width / 16, height / 16);
    gap = Math.min(
      6,
      (width - 2 * padding) / (2 * columns),
      (height - 2 * padding) / (2 * rows),
    );
    cellWidth = (width - 2 * padding - (columns - 1) * gap) / columns;
    cellHeight = (height - 2 * padding - (rows - 1) * gap) / rows;
    Object.assign(grid.style, {
      padding: padding + "px",
      gap: gap + "px",
      gridTemplateRows: "repeat(" + rows + ", minmax(0,1fr))",
      gridTemplateColumns: "repeat(" + columns + ", minmax(0,1fr))",
    });
    grid.style.setProperty("--grid-pad", padding + "px");
    grid.style.setProperty("--grid-gap", gap + "px");
    grid.style.setProperty("--grid-cell-width", cellWidth + gap + "px");
    grid.style.setProperty("--grid-cell-height", cellHeight + gap + "px");
    grid.style.setProperty("--button-content-scale", scale);
    grid.classList.toggle("editing", isEditing());
    grid.classList.toggle("show-gridlines", Boolean(p.panel.showGrid));
    grid.classList.toggle("hide-icons", cellHeight < 30 * scale);
    for (const place of placements) {
      const node = keyNodes.get(place.id);
      if (node) {
        Object.assign(node.style, {
          gridColumn: place.column + 1 + " / span " + place.columnSpan,
          gridRow: place.row + 1 + " / span " + place.rowSpan,
        });
        const tileW =
          place.columnSpan * cellWidth + (place.columnSpan - 1) * gap;
        const tileH =
          place.rowSpan * cellHeight + (place.rowSpan - 1) * gap;
        node.classList.toggle("show-state-label", tileW >= 82 && tileH >= 54);
      }
    }
  }
  function render(override = null) {
    if (!override) {
      if (gesture && gesture.kind !== "tile" && gesture.pageId !== getPage().id)
        return gesture.cancel();
      if (
        disposed ||
        gesture ||
        hasOpenDropdown(root) ||
        hasOpenDropdown(compactPopover)
      )
        return;
    } else if (disposed) {
      return;
    }
    const p = override?.project ?? getProject(),
      mode = getMode(),
      panel = { ...p.panel, mode },
      view = viewport(),
      rect = fitPanel(panel, view);
    const page =
        (override?.pageId &&
          p.pages.find((item) => item.id === override.pageId)) ||
        getPage(),
      dims = pageDimensions(p, page),
      buttons = buttonsOnPage(p, page.id),
      recoveryCount = getRecoveries().length;
    const signature = JSON.stringify([
      p.id,
      getGeneration(),
      p.panel,
      mode,
      view,
      page,
      p.pages.length,
      buttons,
      isEditing(),
      Boolean(isZenMode()),
      getLanguage(),
      surfaceScale(root),
      recoveryCount,
      override?.draggingTileId ?? null,
    ]);
    if (!override && rendered === signature) return;
    rendered = override ? undefined : signature;
    area.dataset.panelMode = p.panel.visible === false ? "hidden" : mode;
    root.hidden = p.panel.visible === false;
    area.style.setProperty("--dock-width", `${rect.width}px`);
    root.className = `surface-panel ${mode}`;
    if (mode === "fullscreen" && lastMode !== "fullscreen") {
      bringFloatingToFront(root);
    } else if (mode !== "fullscreen" && mode !== "floating") {
      root.style.zIndex = "";
    }
    lastMode = mode;
    Object.assign(root.style, {
      left: `${rect.x}px`,
      top: `${rect.y}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      transform: "",
    });
    root.style.removeProperty("--ui-scale");
    root.replaceChildren();
    const header = el("header", { class: "panel-header" }),
      headerControls = el("div", { class: "panel-controls" }),
      headerSpacer = el("span", {
        class: "panel-header-spacer",
        "aria-hidden": "true",
      });
    const modeGroup = el("div", { class: "panel-mode-group", role: "group" });
    for (const [m, name, label] of PANEL_MODES)
      modeGroup.append(
        iconButton(name, t(label), () => changePanel({ mode: m }), {
          "aria-pressed": mode === m,
          "data-panel-mode-btn": m,
          class: `icon-button${mode === m ? " selected" : ""}`,
        }),
      );
    const activeModeMeta =
      PANEL_MODES.find(([m]) => m === mode) || PANEL_MODES[2];
    const compactModeBtn = el(
      "button",
      {
        type: "button",
        class: "icon-button panel-mode-dropdown",
        title: t("Panel mode"),
        "aria-label": t("Panel mode"),
        "aria-haspopup": "dialog",
        "aria-expanded": compactPopoverKind === "mode" ? "true" : "false",
        onClick: () => toggleCompactPopover("mode", compactModeBtn),
      },
      [
        icon(activeModeMeta[1]),
        el("span", { class: "panel-compact-caret", text: "▾", "aria-hidden": "true" }),
      ],
    );
    const compactMenuBtn = iconButton(
      "more",
      t("Panel options"),
      () => toggleCompactPopover("options", compactMenuBtn),
      {
        class: "icon-button panel-more-btn",
        "aria-haspopup": "dialog",
        "aria-expanded": compactPopoverKind === "options" ? "true" : "false",
      },
    );
    headerControls.append(modeGroup);
    const editBtn = !isZenMode()
      ? iconButton("edit", t("Edit surface"), () => setEditing(!isEditing()), {
          class: `icon-button panel-edit${isEditing() ? " selected" : ""}`,
          "aria-pressed": isEditing(),
        })
      : null;
    if (editBtn) headerControls.append(editBtn);
    const showGrid = Boolean(p.panel.showGrid);
    const gridToggleBtn = iconButton(
      "chart-treemap",
      t("Toggle gridlines"),
      () => changePanel({ showGrid: !showGrid }),
      {
        class: `icon-button panel-grid-toggle${showGrid ? " selected" : ""}`,
        "aria-pressed": showGrid,
      },
    );
    const currentScale = p.panel.scale ?? 1;
    const scaleOptions = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, currentScale]
      .filter((v, i, a) => a.indexOf(v) === i)
      .sort((a, b) => a - b);
    const scaleSelect = createDropdown({
      label: t("Surface scale (%)"),
      title: t("Surface scale (%)"),
      className: "panel-scale-select",
      options: scaleOptions.map((v) => [String(v), `${Math.round(v * 100)}%`]),
      value: String(currentScale),
      onChange: (v) => changePanel({ scale: Number(v) }),
    });
    const recoveryBtn =
      recoveryCount > 0
        ? iconButton(
            "settings",
            t("Recovery available in Layout"),
            () => onLayout(),
            { class: "icon-button panel-layout has-recovery" },
          )
        : null;
    const closeBtn = iconButton(
      "close",
      t("Close control surface panel"),
      () => changePanel({ visible: false }),
      { class: "icon-button panel-close" },
    );

    const headerRight = el("div", { class: "panel-header-right" }, [
      recoveryBtn,
      gridToggleBtn,
      scaleSelect,
      closeBtn,
    ]);

    body = el("div", { class: "panel-body" });
    canvas = el("div", { class: "panel-canvas" });
    grid = el("div", { class: "button-grid" });
    canvas.append(grid);
    body.append(canvas);
    const { placements } = packButtons(buttons, dims.columns);
    keyNodes.clear();
    for (const b of buttons) {
      const place = placements.find((x) => x.id === b.id),
        wrap = el("div", {
          class: `key-wrap${override?.draggingTileId === b.id ? " is-dragging" : ""}`,
          "data-key": b.id,
        });
      Object.assign(wrap.style, {
        gridColumn: `${place.column + 1} / span ${place.columnSpan}`,
        gridRow: `${place.row + 1} / span ${place.rowSpan}`,
      });
      const isToggle = b.type === "toggle";
      const keyClasses = ["surface-key"];
      if (isToggle) keyClasses.push("is-toggle", b.state ? "is-on" : "is-off");
      if (b.color) keyClasses.push("has-color");
      if (b.display === "icon" && (b.emojiId || (b.icon && p.assets[b.icon])))
        keyClasses.push("icon-only");
      const key = el("button", {
        type: "button",
        class: keyClasses.join(" "),
        title: b.text || t("Button"),
        "aria-label": b.text || t("Button"),
        "data-midi-kind": "surface.button",
        "aria-pressed": isToggle ? b.state : undefined,
        onClick: () => {
          if (isEditing()) onEditButton(b.id);
          else executor.press(b.id).catch(() => {});
        },
        onContextmenu: (e) => {
          e.preventDefault();
          if (!isZenMode()) onEditButton(b.id);
        },
      });
      if (isEditing()) {
        key.onpointerdown = (e) => {
          if (e.button !== 0) return;
          move(e, "tile", { ...place, scrollTop: body.scrollTop });
        };
        key.onkeydown = (e) => {
          if (
            !e.altKey ||
            !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)
          )
            return;
          e.preventDefault();
          editProject((cur) => {
            const curDims = pageDimensions(cur, b.pageId);
            return placeButton(cur, b.id, {
              row: Math.max(
                0,
                place.row +
                  (e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0),
              ),
              column: Math.max(
                0,
                Math.min(
                  curDims.columns - place.columnSpan,
                  place.column +
                    (e.key === "ArrowRight"
                      ? 1
                      : e.key === "ArrowLeft"
                        ? -1
                        : 0),
                ),
              ),
            });
          });
        };
      }
      if (b.color) {
        key.style.setProperty("--key-color", b.color);
        key.style.setProperty("--key-contrast", contrastText(b.color));
      }
      if (b.emojiId && b.display !== "text")
        key.append(
          el("span", {
            class: "key-icon key-emoji",
            text: buttonIcons[b.emojiId],
            "aria-hidden": "true",
          }),
        );
      else if (b.icon && p.assets[b.icon] && b.display !== "text")
        key.append(
          el("img", {
            class: "key-icon",
            src: `data:image/png;base64,${p.assets[b.icon].data}`,
            alt: "",
            draggable: false,
            onError: (e) => {
              e.currentTarget.remove();
              key.classList.remove("icon-only");
            },
          }),
        );
      if (isToggle)
        key.append(
          el(
            "span",
            {
              class: `key-state${b.state ? " on" : ""}`,
              "aria-hidden": "true",
            },
            [
              el("span", {
                class: "key-state-label",
                text: b.state ? "ON" : "OFF",
              }),
              el("i", { class: "key-light" }),
            ],
          ),
        );
      key.append(
        el("span", { class: "key-text", text: b.text || t("Button") }),
      );
      wrap.append(key);
      if (isEditing()) {
        const startCornerResize = (corner) => (e) => {
          const bounds = wrap.getBoundingClientRect();
          move(e, "button", {
            ...place,
            corner,
            width: bounds.width / surfaceScale(root),
            height: bounds.height / surfaceScale(root),
          });
        };
        const delBtn = iconButton(
          "trash",
          t("Delete button"),
          (e) => {
            e.stopPropagation();
            e.preventDefault();
            onDeleteButton(b.id);
          },
          { class: "icon-button key-delete danger-icon-btn" },
        );
        delBtn.onpointerdown = (e) => {
          e.stopPropagation();
        };
        wrap.append(delBtn);

        for (const corner of ["nw", "ne", "sw"]) {
          const handle = el("div", {
            class: `key-resize-corner ${corner}`,
            role: "separator",
            "aria-label": t("Resize button"),
          });
          handle.onpointerdown = startCornerResize(corner);
          wrap.append(handle);
        }

        const resize = el(
          "button",
          {
            type: "button",
            class: "key-resize",
            title: t("Resize button"),
            "aria-label": t("Resize {name}. Arrow keys change cells.", {
              name: b.text,
            }),
          },
          icon("resize"),
        );
        resize.onpointerdown = startCornerResize("se");
        resize.onkeydown = (e) => {
          if (
            !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)
          )
            return;
          e.preventDefault();
          editProject((cur) => {
            const curDims = pageDimensions(cur, b.pageId);
            return placeButton(cur, b.id, {
              columnSpan: Math.max(
                1,
                Math.min(
                  curDims.columns,
                  b.columnSpan +
                    (e.key === "ArrowRight"
                      ? 1
                      : e.key === "ArrowLeft"
                        ? -1
                        : 0),
                ),
              ),
              rowSpan: Math.max(
                1,
                Math.min(
                  curDims.rows,
                  b.rowSpan +
                    (e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0),
                ),
              ),
            });
          });
        };
        wrap.append(resize);
      }
      grid.append(wrap);
      keyNodes.set(b.id, wrap);
    }
    if (isEditing()) {
      const occupied = new Set();
      for (const place of placements) {
        for (let r = place.row; r < place.row + place.rowSpan; r++) {
          for (let c = place.column; c < place.column + place.columnSpan; c++) {
            occupied.add(`${c},${r}`);
          }
        }
      }
      for (let r = 0; r < dims.rows; r++) {
        for (let c = 0; c < dims.columns; c++) {
          if (occupied.has(`${c},${r}`)) continue;
          const cellBtn = el(
            "button",
            {
              type: "button",
              class: "empty-cell",
              "data-col": c,
              "data-row": r,
              title: t("Add button here"),
              "aria-label": t("Add button here"),
              onClick: () => onAddButton({ row: r, column: c }),
            },
            icon("plus"),
          );
          Object.assign(cellBtn.style, {
            gridColumn: `${c + 1} / span 1`,
            gridRow: `${r + 1} / span 1`,
          });
          grid.append(cellBtn);
        }
      }
    }
    const index = p.pages.findIndex((item) => item.id === page.id);
    const editingNow = isEditing();
    const prevBtn = el(
      "button",
      {
        type: "button",
        class: "page-step-btn",
        "data-page-step": "prev",
        "aria-label": t("Previous page"),
        title: t("Previous page"),
        disabled: !p.pages[index - 1],
        onClick: () => {
          if (p.pages[index - 1]) selectPage(p.pages[index - 1].id);
        },
      },
      icon("chevronLeft"),
    );
    const hasNext = Boolean(p.pages[index + 1]);
    const nextBtn = el(
      "button",
      {
        type: "button",
        class: `page-step-btn${!hasNext && editingNow ? " creates-page" : ""}`,
        "data-page-step": "next",
        "aria-label": t(!hasNext && editingNow ? "Add page" : "Next page"),
        title: t(!hasNext && editingNow ? "Add page" : "Next page"),
        disabled: !hasNext && !editingNow,
        onClick: () => {
          if (hasNext) {
            selectPage(p.pages[index + 1].id);
          } else if (editingNow) {
            const next = addPage(getProject(), page);
            editProject(() => next);
            selectPage(next.pages.at(-1).id);
          }
        },
      },
      icon(!hasNext && editingNow ? "plus" : "chevronRight"),
    );
    const deletePageBtn =
      editingNow && p.pages.length > 1 && buttons.length === 0
        ? iconButton(
            "trash",
            t("Remove page"),
            () => {
              const cur = getProject();
              const idx = cur.pages.findIndex((item) => item.id === page.id);
              const fallback =
                cur.pages[idx - 1] || cur.pages[idx + 1] || cur.pages[0];
              editProject((proj) => ({
                ...proj,
                pages: proj.pages.filter((item) => item.id !== page.id),
              }));
              if (fallback) selectPage(fallback.id);
            },
            { class: "icon-button page-delete-btn danger-icon-btn" },
          )
        : null;

    const dimSelect = (key, label, value) => {
      const node = createDropdown({
        label: t(label),
        title: t(label),
        className: "page-dim-select",
        options: Array.from({ length: 32 }, (_, i) => [
          String(i + 1),
          String(i + 1),
        ]),
        value: String(value),
        onChange: (v) => {
          const latest = getProject();
          const currentPage = latest.pages.find((item) => item.id === page.id);
          if (!currentPage) return;
          const curDims = pageDimensions(latest, currentPage);
          const nextVal = Number(v);
          const pageButtons = buttonsOnPage(latest, page.id);
          const bounds = minGridBounds(pageButtons, curDims.columns);
          const minAllowed =
            key === "columns"
              ? Math.max(
                  1,
                  bounds.minColumns,
                  ...pageButtons.map((b) => b.columnSpan || 1),
                )
              : Math.max(1, bounds.minRows);
          const clampedVal = Math.max(nextVal, minAllowed);
          node.value = String(clampedVal);
          if (clampedVal === curDims[key] && currentPage[key] === clampedVal)
            return;
          editProject((proj) => ({
            ...proj,
            pages: proj.pages.map((item) =>
              item.id === page.id
                ? {
                    ...item,
                    columns: curDims.columns,
                    rows: curDims.rows,
                    [key]: clampedVal,
                  }
                : item,
            ),
          }));
        },
      });
      return node;
    };

    pagerLabelFull = t("Page {current}/{total}", {
      current: index + 1,
      total: p.pages.length,
    });
    pagerLabelCompact = `${index + 1}/${p.pages.length}`;
    const pagerLabel = el("span", {
      class: "page-nav-label",
      text: pagerLabelFull,
      title: page.name,
    });
    const pager = el(
      "div",
      { class: "page-nav-pager", role: "navigation", "aria-label": t("Pages") },
      [prevBtn, pagerLabel, nextBtn, deletePageBtn],
    );
    const dimsGroup = editingNow
      ? el("div", { class: "page-nav-grid" }, [
          dimSelect("columns", "Page columns", dims.columns),
          el("span", { class: "page-dim-sep", text: "×", "aria-hidden": "true" }),
          dimSelect("rows", "Page rows", dims.rows),
        ])
      : null;
    if (dimsGroup) headerControls.append(dimsGroup);
    header.append(headerControls, headerSpacer, pager, headerRight);
    const navigation = el("nav", {
      class: "page-nav",
      "aria-label": t("Pages"),
      hidden: true,
    });
    headerEl = header;
    headerControlsEl = headerControls;
    headerSpacerEl = headerSpacer;
    headerRightEl = headerRight;
    navigationEl = navigation;
    pagerEl = pager;
    pagerLabelEl = pagerLabel;
    dimsEl = dimsGroup;
    modeGroupEl = modeGroup;
    compactModeBtnEl = compactModeBtn;
    compactMenuBtnEl = compactMenuBtn;
    editBtnEl = editBtn;
    recoveryBtnEl = recoveryBtn;
    gridToggleBtnEl = gridToggleBtn;
    scaleSelectEl = scaleSelect;
    closeBtnEl = closeBtn;
    headerLayout = null;
    root.append(header, navigation, body);
    // Measure intrinsic widths once while all header controls are mounted, reserving
    // delete-page button space in edit mode so switching pages never jumps rows.
    measuredWidths = {
      modeGroup: modeGroupEl.offsetWidth || 129,
      editBtn: editBtnEl ? (editBtnEl.offsetWidth || 32) + 4 : 0,
      dims: dimsEl ? dimsEl.offsetWidth || 106 : 0,
      pager:
        (pagerEl.offsetWidth || 120) +
        (editingNow && !deletePageBtn ? 31 : 0),
      right: headerRightEl.offsetWidth || 140,
    };
    if (mode === "docked" || mode === "docked-left") {
      const divider = el("div", {
        class: "dock-divider",
        role: "separator",
        tabIndex: 0,
        "aria-label": t("Panel width"),
        "aria-orientation": "vertical",
        "aria-valuemin": 120,
        "aria-valuemax": view.width,
        "aria-valuenow": Math.round(rect.width),
      });
      divider.onpointerdown = (e) => move(e, "dock");
      divider.onkeydown = (e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          const step =
            mode === "docked-left"
              ? e.key === "ArrowRight"
                ? 10
                : -10
              : e.key === "ArrowLeft"
                ? 10
                : -10;
          changePanel({
            dockWidth: Math.max(
              120,
              Math.min(view.width, p.panel.dockWidth + step),
            ),
          });
        }
      };
      root.append(divider);
    }
    if (mode === "floating") {
      for (const corner of ["nw", "ne", "sw", "se"]) {
        const handle = el("div", {
          class: `panel-resize ${corner}`,
          role: "separator",
          "aria-label": t("Resize floating panel"),
        });
        handle.onpointerdown = (e) => move(e, "panel", { corner });
        root.append(handle);
      }
    }
    syncHeaderLayout();
    if (compactPopoverKind) {
      compactPopoverAnchor =
        compactPopoverKind === "mode" ? compactModeBtnEl : compactMenuBtnEl;
      if (compactPopoverAnchor?.isConnected) {
        buildCompactPopoverContent(compactPopoverKind);
        compactPopoverAnchor.setAttribute("aria-expanded", "true");
        compactPopoverAnchor.classList.add("is-open");
        positionCompactPopover();
      } else {
        closeCompactPopover();
      }
    }
    layoutGrid(buttons, p, page.id);
  }
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!gesture) render();
    });
  });
  observer.observe(area);
  return {
    render,
    pageChanged() {
      gesture?.cancel();
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      closeCompactPopover();
      compactPopover.remove();
      document.removeEventListener("pointerdown", onDocPointerDown, true);
      document.removeEventListener("keydown", onDocKeyDown);
      root.removeEventListener("click", swallowDragClick, true);
      root.removeEventListener("pointerdown", bringPanelFront, true);
      root.replaceChildren();
    },
  };
}
