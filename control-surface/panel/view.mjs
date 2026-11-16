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
    onError = () => {},
    isEditing = () => false,
    setEditing = () => {},
    getMode = () => getProject().panel.mode,
    getGeneration = () => 0,
  },
) {
  let body,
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
    panelViewport(
      { width: area.clientWidth, height: area.clientHeight },
      surfaceScale(area),
      getProject().panel.scale ?? 1,
    );
  function changePanel(update) {
    editProject((p) => ({ ...p, panel: { ...p.panel, ...update } }));
  }
  function move(e, kind, button) {
    const scale = surfaceScale(root);
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const p = getProject(),
      generation = getGeneration(),
      panel = { ...p.panel, mode: getMode() },
      view = viewport(),
      rect = fitPanel(panel, view),
      start = { x: e.clientX, y: e.clientY };
    gesture = { kind, rect, button, start };
    const initialCell = { cellWidth, cellHeight };
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    let result;
    const moving = (ev) => {
      const dx = (ev.clientX - start.x) / scale,
        dy = (ev.clientY - start.y) / scale;
      if (kind === "dock") {
        result = {
          dockWidth: Math.max(120, Math.min(view.width, rect.width - dx)),
        };
        root.style.width = `${result.dockWidth}px`;
        root.style.left = `${(view.width - result.dockWidth) * view.relativeScale}px`;
        area.style.setProperty(
          "--dock-width",
          `${result.dockWidth * view.relativeScale}px`,
        );
      }
      if (kind === "move") {
        result = {
          floating: {
            ...p.panel.floating,
            ...rect,
            x: Math.max(0, Math.min(view.width - rect.width, rect.x + dx)),
            y: Math.max(0, Math.min(view.height - rect.height, rect.y + dy)),
          },
        };
        root.style.left = `${result.floating.x * view.relativeScale}px`;
        root.style.top = `${result.floating.y * view.relativeScale}px`;
      }
      if (kind === "panel") {
        result = {
          floating: {
            ...p.panel.floating,
            ...rect,
            width: Math.max(
              120,
              Math.min(view.width - rect.x, rect.width + dx),
            ),
            height: Math.max(
              100,
              Math.min(view.height - rect.y, rect.height + dy),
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
                    (dy + (body.scrollTop - button.scrollTop)) /
                      (initialCell.cellHeight + 6),
                  ),
              ),
            ),
          }),
        };
        layoutGrid(result.buttons, true);
      }
      if (kind !== "button" && kind !== "tile") layoutGrid();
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
        if (kind === "button" || kind === "tile")
          editProject((p) => ({
            ...p,
            buttons: result.buttons,
          }));
        else changePanel(result);
      }
      render();
    };
    target.addEventListener("pointermove", moving);
    target.addEventListener("pointerup", end, { once: true });
    target.addEventListener("pointercancel", end, { once: true });
  }
  function layoutGrid(buttons = getProject().buttons, keepCellHeight = false) {
    if (!body || !grid) return;
    const p = getProject(),
      { placements } = packButtons(buttons, p.panel.columns);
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
      (body.clientWidth - 20 - (p.panel.columns - 1) * 6) / p.panel.columns,
    );
    const textSizes = buttons.map((b) => {
      const place = placements.find((x) => x.id === b.id);
      const measure = el("span", {
        class: "measure-label",
        text: b.text || t("Button"),
      });
      measure.style.width = `${Math.max(1, cellWidth * place.columnSpan + 6 * (place.columnSpan - 1) - 16)}px`;
      root.append(measure);
      const height =
        measure.getBoundingClientRect().height / surfaceScale(root);
      measure.remove();
      return { id: b.id, height: height + (b.type === "toggle" ? 14 : 0) };
    });
    const fit = fitGrid({
      placements,
      availableHeight: Math.max(0, body.clientHeight - 20),
      availableWidth: body.clientWidth,
      textSizes,
      editing: isEditing(),
      preferredHeight: p.panel.rowHeight || 88,
    });
    if (!keepCellHeight) cellHeight = fit.cellHeight;
    grid.style.gridTemplateColumns = `repeat(${p.panel.columns},minmax(0,1fr))`;
    grid.style.gridAutoRows = `${cellHeight}px`;
    grid.style.setProperty("--grid-cell-width", `${cellWidth + 6}px`);
    grid.style.setProperty("--grid-cell-height", `${cellHeight + 6}px`);
    grid.classList.toggle("editing", isEditing());
    grid.classList.toggle("hide-icons", fit.hideIcons);
    grid.classList.toggle("has-overflow", fit.overflow);
  }
  function render() {
    if (
      disposed ||
      gesture ||
      root.querySelector(".panel-columns:focus,.panel-scale:focus")
    )
      return;
    const p = getProject(),
      mode = getMode(),
      panel = { ...p.panel, mode },
      view = viewport(),
      rect = fitPanel(panel, view);
    area.dataset.panelMode = p.panel.visible === false ? "hidden" : mode;
    root.hidden = p.panel.visible === false;
    area.style.setProperty(
      "--dock-width",
      `${rect.width * view.relativeScale}px`,
    );
    root.className = `surface-panel ${mode}`;
    Object.assign(root.style, {
      left: `${rect.x * view.relativeScale}px`,
      top: `${rect.y * view.relativeScale}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      transform: `scale(${view.relativeScale})`,
      transformOrigin: "0 0",
    });
    root.style.setProperty("--ui-scale", String(view.pixelScale));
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
    const columns = el("input", {
      class: "panel-columns",
      type: "number",
      min: 1,
      max: 32,
      value: p.panel.columns,
      "aria-label": t("Columns per row"),
      title: t("Columns per row"),
    });
    columns.onchange = () => {
      if (columns.value && columns.validity.valid)
        changePanel({ columns: Number(columns.value) });
      else columns.reportValidity();
    };
    columns.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        columns.blur();
      }
    };
    columns.onblur = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(render);
    };
    headerControls.append(
      iconButton("edit", t("Edit surface"), () => setEditing(!isEditing()), {
        class: `icon-button panel-edit${isEditing() ? " selected" : ""}`,
        "aria-pressed": isEditing(),
      }),
      columns,
      iconButton("plus", t("Add button"), () => onAddButton()),
    );
    const scale = el(
      "select",
      {
        class: "panel-scale",
        "aria-label": t("Surface scale (%)"),
        title: t("Surface scale (%)"),
      },
      [...new Set([0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, p.panel.scale ?? 1])]
        .sort((a, b) => a - b)
        .map((value) =>
          el("option", {
            value: String(value),
            text: `${Math.round(value * 100)}%`,
          }),
        ),
    );
    scale.value = String(p.panel.scale ?? 1);
    scale.onchange = () => {
      changePanel({ scale: Number(scale.value) });
      scale.blur();
    };
    headerControls.append(scale);
    header.append(
      iconButton("settings", t("Layout settings"), () => onLayout(), {
        class: "icon-button panel-layout",
      }),
    );
    body = el("div", { class: "panel-body" });
    grid = el("div", { class: "button-grid" });
    body.append(grid);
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
          editProject((p) => ({
            ...p,
            buttons: positionButtons(p.buttons, p.panel.columns, b.id, {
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
            }),
          }));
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
            [el("i", { class: "key-light" }), t(b.state ? "On" : "Off")],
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
          editProject((p) => ({
            ...p,
            buttons: positionButtons(p.buttons, p.panel.columns, b.id, {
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
            }),
          }));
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
