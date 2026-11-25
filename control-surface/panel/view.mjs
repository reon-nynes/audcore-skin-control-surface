import { t } from "../ui/i18n.mjs";
import { el, icon, iconButton, surfaceScale } from "../ui/dom.mjs";
import {
  packButtons,
  fitPanel,
  fitGrid,
  snapButtonSpan,
  panelViewport,
  positionButtons,
} from "./layout.mjs";
import { windowDragHandler } from "../ui/window-drag.mjs";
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
    onLayout = () => {},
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
    cellWidth = 80,
    cellHeight = 88;
  const keyNodes = new Map();
  const area = root.parentElement;
  root.onpointerdown = windowDragHandler(
    adapter,
    ".surface-panel,.panel-body,.button-grid,.panel-header,.panel-title,.panel-controls",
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
      panel = { ...p.panel, mode: getMode() },
      view = viewport(),
      rect = fitPanel(panel, view),
      start = { x: e.clientX, y: e.clientY },
      internalScale = p.panel.scale ?? 1,
      pointerScale = surfaceScale(root);
    gesture = { kind, rect, button, start };
    const initialCell = { cellWidth, cellHeight };
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    let result;
    const moving = (ev) => {
      const dx = (ev.clientX - start.x) / pointerScale,
        dy = (ev.clientY - start.y) / pointerScale;
      if (kind === "dock") {
        result = {
          dockWidth: Math.round(
            Math.max(120, Math.min(view.width, rect.width - dx)),
          ),
        };
        root.style.width = `${result.dockWidth}px`;
        root.style.left = `${view.width - result.dockWidth}px`;
        area.style.setProperty(
          "--dock-width",
          `${result.dockWidth}px`,
        );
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
        result = {
          floating: {
            ...p.panel.floating,
            ...rect,
            width: Math.round(
              Math.max(120, Math.min(view.width - rect.x, rect.width + dx)),
            ),
            height: Math.round(
              Math.max(100, Math.min(view.height - rect.y, rect.height + dy)),
            ),
          },
        };
        root.style.width = `${result.floating.width}px`;
        root.style.height = `${result.floating.height}px`;
      }
      if (kind === "button") {
        const size = snapButtonSpan(
          { width: button.width + dx, height: button.height + dy },
          {
            ...initialCell,
            gap: 6,
            columns: p.panel.columns,
          },
        );
        result = {
          buttons: positionButtons(p.buttons, p.panel.columns, button.id, size),
        };
        layoutGrid(result.buttons, true);
      }
      if (kind === "tile") {
        if (Math.hypot(dx, dy) < 4 && !result) return;
        result = {
          buttons: positionButtons(p.buttons, p.panel.columns, button.id, {
            column: Math.max(
              0,
              Math.min(
                p.panel.columns - button.columnSpan,
                button.column + Math.round(dx / (initialCell.cellWidth + 6)),
              ),
            ),
            row: Math.max(
              0,
              Math.min(
                4095,
                button.row +
                  Math.round(
                    (dy + body.scrollTop - button.scrollTop) /
                      (initialCell.cellHeight + 6),
                  ),
              ),
            ),
          }),
        };
        layoutGrid(result.buttons, true);
      }
      if (kind !== "button" && kind !== "tile") layoutGrid();
      if (kind === "move" || kind === "panel") onGeometryChange();
    };
    const end = (event) => {
      target.removeEventListener("pointermove", moving);
      target.removeEventListener("pointerup", end);
      target.removeEventListener("pointercancel", end);
      gesture = undefined;
      if (
        kind === "tile" &&
        !result &&
        event.type === "pointerup" &&
        generation === getGeneration() &&
        p.id === getProject().id
      )
        onEditButton(button.id);
      if (
        result &&
        event.type !== "pointercancel" &&
        generation === getGeneration() &&
        p.id === getProject().id
      ) {
        if (kind === "button" || kind === "tile") {
          const { rowCount: nextRows } = packButtons(
            result.buttons,
            p.panel.columns,
          );
          editProject((cur) => ({
            ...cur,
            panel:
              cur.panel.rows !== undefined && nextRows > cur.panel.rows
                ? { ...cur.panel, rows: Math.min(32, nextRows) }
                : cur.panel,
            buttons: result.buttons,
          }));
        } else changePanel(result);
      }
      render();
    };
    target.addEventListener("pointermove", moving);
    target.addEventListener("pointerup", end, { once: true });
    target.addEventListener("pointercancel", end, { once: true });
  }
  function layoutGrid(buttons = getProject().buttons, keepCellHeight = false) {
    if (!body || !canvas || !grid) return;
    const savedScrollTop = body.scrollTop;
    body.classList.remove("has-overflow");
    const p = getProject(),
      { placements, rowCount } = packButtons(buttons, p.panel.columns),
      internalScale = p.panel.scale ?? 1,
      scale = surfaceScale(root),
      bodyRect = body.getBoundingClientRect(),
      bodyWidth =
        bodyRect.width > 0
          ? Math.floor(bodyRect.width / scale)
          : body.clientWidth,
      bodyHeight =
        bodyRect.height > 0
          ? Math.floor(bodyRect.height / scale)
          : body.clientHeight;
    for (const place of placements) {
      const node = keyNodes.get(place.id);
      if (node)
        Object.assign(node.style, {
          gridColumn: `${place.column + 1} / span ${place.columnSpan}`,
          gridRow: `${place.row + 1} / span ${place.rowSpan}`,
        });
    }
    cellWidth = Math.max(
      1,
      (bodyWidth - 20 - (p.panel.columns - 1) * 6) / p.panel.columns,
    );
    const textSizes = buttons.map((b) => {
      const place = placements.find((x) => x.id === b.id);
      const measure = el("span", {
        class: "measure-label",
        text: b.text || t("Button"),
      });
      measure.style.fontSize = `${13 * internalScale}px`;
      measure.style.width = `${Math.max(1, cellWidth * place.columnSpan + 6 * (place.columnSpan - 1) - 16)}px`;
      root.append(measure);
      const height = measure.getBoundingClientRect().height / scale;
      measure.remove();
      return {
        id: b.id,
        height,
      };
    });
    const configuredRows = p.panel.rows,
      displayRows =
        Number.isInteger(configuredRows) && configuredRows > 0
          ? Math.max(configuredRows, rowCount)
          : rowCount;
    const fit = fitGrid({
      placements,
      availableHeight: Math.max(0, bodyHeight - 20),
      availableWidth: bodyWidth,
      textSizes,
      contentScale: internalScale,
      editing: isEditing(),
      preferredHeight: p.panel.rowHeight || 88,
      rows: configuredRows,
    });
    if (!keepCellHeight) cellHeight = fit.cellHeight;
    const contentHeight =
      20 + displayRows * cellHeight + Math.max(0, displayRows - 1) * 6;
    const overflowing = keepCellHeight
      ? contentHeight > bodyHeight
      : fit.overflow;
    grid.style.gridTemplateColumns = `repeat(${p.panel.columns},minmax(0,1fr))`;
    grid.style.gridAutoRows = `${cellHeight}px`;
    grid.style.setProperty("--grid-cell-width", `${cellWidth + 6}px`);
    grid.style.setProperty("--grid-cell-height", `${cellHeight + 6}px`);
    grid.classList.toggle("editing", isEditing());
    grid.classList.toggle("hide-icons", fit.hideIcons);
    grid.classList.toggle("has-overflow", overflowing);
    body.classList.toggle("has-overflow", overflowing);
    grid.style.setProperty("--button-content-scale", String(internalScale));
    const heightCss = overflowing ? `${Math.ceil(contentHeight)}px` : "100%";
    Object.assign(grid.style, {
      width: "100%",
      height: heightCss,
      transform: "none",
    });
    Object.assign(canvas.style, {
      width: "100%",
      height: heightCss,
    });
    if (overflowing && savedScrollTop) body.scrollTop = savedScrollTop;
  }
  function render() {
    if (disposed || gesture) return;
    const p = getProject(),
      mode = getMode(),
      panel = { ...p.panel, mode },
      view = viewport(),
      rect = fitPanel(panel, view);
    area.dataset.panelMode = p.panel.visible === false ? "hidden" : mode;
    root.hidden = p.panel.visible === false;
    area.style.setProperty(
      "--dock-width",
      `${rect.width}px`,
    );
    root.className = `surface-panel ${mode}`;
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
    for (const [m, name, label] of [
      ["floating", "float", t("Float panel")],
      ["docked", "dock", t("Dock right")],
      ["fullscreen", "full", t("Fill window")],
    ])
      headerControls.append(
        iconButton(name, label, () => changePanel({ mode: m }), {
          "aria-pressed": mode === m,
          class: `icon-button${mode === m ? " selected" : ""}`,
        }),
      );
    headerControls.append(
      iconButton("edit", t("Edit surface"), () => setEditing(!isEditing()), {
        class: `icon-button panel-edit${isEditing() ? " selected" : ""}`,
        "aria-pressed": isEditing(),
      }),
      iconButton("plus", t("Add button"), () => onAddButton()),
    );
    header.append(
      iconButton("settings", t("Layout settings"), () => onLayout(), {
        class: "icon-button panel-layout",
      }),
      iconButton(
        "close",
        "Close control surface panel",
        () => changePanel({ visible: false }),
        { class: "icon-button panel-close" },
      ),
    );
    body = el("div", { class: "panel-body" });
    canvas = el("div", { class: "panel-canvas" });
    grid = el("div", { class: "button-grid" });
    canvas.append(grid);
    body.append(canvas);
    const { placements } = packButtons(p.buttons, p.panel.columns);
    keyNodes.clear();
    for (const b of p.buttons) {
      const place = placements.find((x) => x.id === b.id),
        wrap = el("div", { class: "key-wrap", "data-key": b.id });
      Object.assign(wrap.style, {
        gridColumn: `${place.column + 1} / span ${place.columnSpan}`,
        gridRow: `${place.row + 1} / span ${place.rowSpan}`,
      });
      const key = el("button", {
        type: "button",
        class: `surface-key${b.type === "toggle" && b.state ? " is-on" : ""}${b.display === "icon" && b.icon && p.assets[b.icon] ? " icon-only" : ""}`,
        title: b.text || t("Button"),
        "aria-label": b.text || t("Button"),
        "aria-pressed": b.type === "toggle" ? b.state : undefined,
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
          // A genuine drag must not also open the editor on release.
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
          editProject((p) => {
            const buttons = positionButtons(p.buttons, p.panel.columns, b.id, {
              row: Math.max(
                0,
                place.row +
                  (e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0),
              ),
              column: Math.max(
                0,
                Math.min(
                  p.panel.columns - place.columnSpan,
                  place.column +
                    (e.key === "ArrowRight"
                      ? 1
                      : e.key === "ArrowLeft"
                        ? -1
                        : 0),
                ),
              ),
            });
            const { rowCount: nextRows } = packButtons(buttons, p.panel.columns);
            return {
              ...p,
              panel:
                p.panel.rows !== undefined && nextRows > p.panel.rows
                  ? { ...p.panel, rows: Math.min(32, nextRows) }
                  : p.panel,
              buttons,
            };
          });
        };
      }
      if (b.icon && p.assets[b.icon] && b.display !== "text")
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
      if (b.type === "toggle")
        key.append(
          el(
            "span",
            {
              class: `key-state${b.state ? " on" : ""}`,
              "aria-hidden": "true",
            },
            el("i", { class: "key-light" }),
          ),
        );
      key.append(
        el("span", { class: "key-text", text: b.text || t("Button") }),
      );
      wrap.append(key);
      if (isEditing()) {
        const resize = el(
          "button",
          {
            class: "key-resize",
            title: t("Resize button"),
            "aria-label": t("Resize {name}. Arrow keys change cells.", {
              name: b.text,
            }),
          },
          icon("resize"),
        );
        resize.onpointerdown = (e) => {
          const bounds = wrap.getBoundingClientRect();
          move(e, "button", {
            ...place,
            width: bounds.width / surfaceScale(root),
            height: bounds.height / surfaceScale(root),
          });
        };
        resize.onkeydown = (e) => {
          if (
            !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)
          )
            return;
          e.preventDefault();
          editProject((p) => {
            const buttons = positionButtons(p.buttons, p.panel.columns, b.id, {
              columnSpan: Math.max(
                1,
                Math.min(
                  p.panel.columns,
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
                  32,
                  b.rowSpan +
                    (e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0),
                ),
              ),
            });
            const { rowCount: nextRows } = packButtons(buttons, p.panel.columns);
            return {
              ...p,
              panel:
                p.panel.rows !== undefined && nextRows > p.panel.rows
                  ? { ...p.panel, rows: Math.min(32, nextRows) }
                  : p.panel,
              buttons,
            };
          });
        };
        wrap.append(resize);
      }
      grid.append(wrap);
      keyNodes.set(b.id, wrap);
    }
    if (!p.buttons.length)
      grid.append(
        el("button", {
          class: "empty-add",
          text: t("+ Add button"),
          onClick: () => onAddButton(),
        }),
      );
    root.append(header, body);
    if (mode === "docked") {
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
          changePanel({
            dockWidth: Math.max(
              120,
              Math.min(
                view.width,
                p.panel.dockWidth + (e.key === "ArrowLeft" ? 10 : -10),
              ),
            ),
          });
        }
      };
      root.append(divider);
    }
    if (mode === "floating") {
      const handle = iconButton(
        "resize",
        t("Resize floating panel"),
        () => {},
        {
          class: "panel-resize",
        },
      );
      handle.onpointerdown = (e) => move(e, "panel");
      root.append(handle);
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
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      root.replaceChildren();
    },
  };
}
