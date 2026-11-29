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
    getMode = () => getProject().panel.mode,
    getGeneration = () => 0,
  },
) {
  let body,
    canvas,
    grid,
    gesture,
    frame,
    disposed = false,
    rendered,
    lastMode,
    gap = 6,
    cellWidth = 80,
    cellHeight = 88;
  const keyNodes = new Map();
  const area = root.parentElement;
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
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    let result, rejected;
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
        if (Math.hypot(dx, dy) < 4 && !result) return;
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
      }
      if (kind !== "button" && kind !== "tile") layoutGrid();
      if (kind === "move" || kind === "panel") onGeometryChange();
    };
    const end = (event) => {
      target.removeEventListener("pointermove", moving);
      target.removeEventListener("pointerup", end);
      target.removeEventListener("pointercancel", end);
      target.removeEventListener("lostpointercapture", end);
      gesture = undefined;
      grid?.classList.remove("dragging");
      rendered = undefined;
      if (target.hasPointerCapture(e.pointerId))
        target.releasePointerCapture(e.pointerId);
      if (event.type === "pointerup" && rejected) onError(rejected);
      if (
        kind === "tile" &&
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
        pageId === getPage().id &&
        generation === getGeneration() &&
        p.id === getProject().id
      ) {
        if (kind === "button" || kind === "tile") {
          const positions = new Map(
            result.buttons
              .filter((b) => b.pageId === pageId)
              .map((b) => [b.id, b]),
          );
          editProject((cur) => ({
            ...cur,
            buttons: cur.buttons.map((b) => {
              const place = positions.get(b.id);
              return place && b.pageId === pageId
                ? {
                    ...b,
                    row: place.row,
                    column: place.column,
                    rowSpan: place.rowSpan,
                    columnSpan: place.columnSpan,
                  }
                : b;
            }),
          }));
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
  function layoutGrid(buttons = buttonsOnPage(getProject(), getPage().id)) {
    if (!grid || !body) return;
    const p = getProject();
    const { columns, rows } = pageDimensions(p, getPage());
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
    grid.style.setProperty("--grid-cell-width", cellWidth + gap + "px");
    grid.style.setProperty("--grid-cell-height", cellHeight + gap + "px");
    grid.style.setProperty("--button-content-scale", scale);
    grid.classList.toggle("editing", isEditing());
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
  function render() {
    if (gesture && gesture.pageId !== getPage().id) return gesture.cancel();
    if (disposed || gesture || hasOpenDropdown(root)) return;
    const p = getProject(),
      mode = getMode(),
      panel = { ...p.panel, mode },
      view = viewport(),
      rect = fitPanel(panel, view);
    const page = getPage(),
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
      getLanguage(),
      surfaceScale(root),
      recoveryCount,
    ]);
    if (rendered === signature) return;
    rendered = signature;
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
      headerControls = el("div", { class: "panel-controls" });
    header.append(headerControls);
    const modeGroup = el("div", { class: "panel-mode-group", role: "group" });
    for (const [m, name, label] of [
      ["floating", "float", t("Float panel")],
      ["docked-left", "dockLeft", t("Dock left")],
      ["docked", "dock", t("Dock right")],
      ["fullscreen", "full", t("Fill window")],
    ])
      modeGroup.append(
        iconButton(name, label, () => changePanel({ mode: m }), {
          "aria-pressed": mode === m,
          "data-panel-mode-btn": m,
          class: `icon-button${mode === m ? " selected" : ""}`,
        }),
      );
    headerControls.append(
      modeGroup,
      iconButton("edit", t("Edit surface"), () => setEditing(!isEditing()), {
        class: `icon-button panel-edit${isEditing() ? " selected" : ""}`,
        "aria-pressed": isEditing(),
      }),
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

    const headerRight = el("div", { class: "panel-header-right" }, [
      recoveryCount > 0
        ? iconButton(
            "settings",
            t("Recovery available in Layout"),
            () => onLayout(),
            { class: "icon-button panel-layout has-recovery" },
          )
        : null,
      scaleSelect,
      iconButton(
        "close",
        t("Close control surface panel"),
        () => changePanel({ visible: false }),
        { class: "icon-button panel-close" },
      ),
    ]);
    header.append(headerRight);

    body = el("div", { class: "panel-body" });
    canvas = el("div", { class: "panel-canvas" });
    grid = el("div", { class: "button-grid" });
    canvas.append(grid);
    body.append(canvas);
    const { placements } = packButtons(buttons, dims.columns);
    keyNodes.clear();
    for (const b of buttons) {
      const place = placements.find((x) => x.id === b.id),
        wrap = el("div", { class: "key-wrap", "data-key": b.id });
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
          onEditButton(b.id);
        },
      });
      if (isEditing()) {
        key.onpointerdown = (e) => {
          if (e.button !== 0) return;
          move(e, "tile", { ...place, scrollTop: body.scrollTop });
          const swallow = (event) => {
            if (gesture?.kind === "tile") return;
            event.preventDefault();
            event.stopImmediatePropagation();
          };
          const sx = e.clientX,
            sy = e.clientY;
          key.addEventListener(
            "pointerup",
            (ev) => {
              if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 4)
                key.addEventListener("click", swallow, {
                  once: true,
                  capture: true,
                });
            },
            { once: true },
          );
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
    } else if (!buttons.length) {
      grid.append(
        el(
          "button",
          {
            type: "button",
            class: "empty-add",
            onClick: () => onAddButton(),
          },
          [icon("plus"), el("span", { text: t("Add button") })],
        ),
      );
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

    const navigation = el(
      "nav",
      { class: "page-nav", "aria-label": t("Pages") },
      [
        el("div", { class: "page-nav-pager" }, [
          prevBtn,
          el("span", {
            class: "page-nav-label",
            text: t("Page {current}/{total}", {
              current: index + 1,
              total: p.pages.length,
            }),
            title: page.name,
          }),
          nextBtn,
          deletePageBtn,
        ]),
        el("div", { class: "page-nav-grid" }, [
          dimSelect("columns", "Page columns", dims.columns),
          el("span", { class: "page-dim-sep", text: "×", "aria-hidden": "true" }),
          dimSelect("rows", "Page rows", dims.rows),
        ]),
      ],
    );
    root.append(header, navigation, body);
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
    layoutGrid();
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
      root.removeEventListener("pointerdown", bringPanelFront, true);
      root.replaceChildren();
    },
  };
}
