import {
  buttonsOnPage,
  firstFreeCell,
  placeButton,
} from "../project/pages.mjs";
import { buttonIcons } from "../ui/button-icons.mjs";
import { t, getLanguage } from "../ui/i18n.mjs";
import { el, icon, iconButton, surfaceScale } from "../ui/dom.mjs";
import {
  packButtons,
  fitPanel,
  snapButtonSpan,
  panelViewport,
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
    getPage,
    selectPage,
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
    rendered,
    gap = 6,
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
      pageId = getPage().id,
      pointerScale = surfaceScale(root);
    gesture = { kind, pageId };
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
        result = {
          dockWidth: Math.round(
            Math.max(120, Math.min(view.width, rect.width - dx)),
          ),
        };
        root.style.width = `${result.dockWidth}px`;
        root.style.left = `${view.width - result.dockWidth}px`;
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
            gap,
            columns: p.panel.columns,
          },
        );
        preview(size);
      }
      if (kind === "tile") {
        if (Math.hypot(dx, dy) < 4 && !result) return;
        preview({
          column: Math.max(
            0,
            Math.min(
              p.panel.columns - button.columnSpan,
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
      rendered = undefined;
      if (target.hasPointerCapture(e.pointerId)) target.releasePointerCapture(e.pointerId);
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
    const { columns, rows, scale = 1 } = getProject().panel;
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
      if (node)
        Object.assign(node.style, {
          gridColumn: place.column + 1 + " / span " + place.columnSpan,
          gridRow: place.row + 1 + " / span " + place.rowSpan,
        });
    }
  }
  function render() {
    if (gesture && gesture.pageId !== getPage().id) return gesture.cancel();
    if (disposed || gesture) return;
    const p = getProject(),
      mode = getMode(),
      panel = { ...p.panel, mode },
      view = viewport(),
      rect = fitPanel(panel, view);
    const page = getPage(),
      buttons = buttonsOnPage(p, page.id);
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
    ]);
    if (rendered === signature) return;
    rendered = signature;
    area.dataset.panelMode = p.panel.visible === false ? "hidden" : mode;
    root.hidden = p.panel.visible === false;
    area.style.setProperty("--dock-width", `${rect.width}px`);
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
      iconButton(
        "plus",
        t(
          firstFreeCell(p, page.id, { columnSpan: 1, rowSpan: 1 })
            ? "Add button"
            : "Add button on new page",
        ),
        () => onAddButton(),
      ),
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
    const { placements } = packButtons(buttons, p.panel.columns);
    keyNodes.clear();
    for (const b of buttons) {
      const place = placements.find((x) => x.id === b.id),
        wrap = el("div", { class: "key-wrap", "data-key": b.id });
      Object.assign(wrap.style, {
        gridColumn: `${place.column + 1} / span ${place.columnSpan}`,
        gridRow: `${place.row + 1} / span ${place.rowSpan}`,
      });
      const key = el("button", {
        type: "button",
        class: `surface-key${b.type === "toggle" && b.state ? " is-on" : ""}${b.display === "icon" && (b.emojiId || (b.icon && p.assets[b.icon])) ? " icon-only" : ""}`,
        title: b.text || t("Button"),
        "aria-label": b.text || t("Button"),
        "data-midi-kind":"surface.button",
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
            return placeButton(p, b.id, {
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
          });
        };
      }
      if (b.color) {
        key.style.backgroundColor = b.color;
        const rgb = [1, 3, 5]
          .map((start) => parseInt(b.color.slice(start, start + 2), 16) / 255)
          .map((v) =>
            v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
          );
        key.style.color =
          rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722 > 0.179
            ? "#000"
            : "#fff";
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
            return placeButton(p, b.id, {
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
          });
        };
        wrap.append(resize);
      }
      grid.append(wrap);
      keyNodes.set(b.id, wrap);
    }
    if (!buttons.length)
      grid.append(
        el("button", {
          class: "empty-add",
          text: t("+ Add button"),
          onClick: () => onAddButton(),
        }),
      );
    const index = p.pages.findIndex((item) => item.id === page.id);
    const flip = (offset, label, glyph) =>
      el("button", {
        type: "button",
        text: glyph,
        "aria-label": t(label),
        title: t(label),
        disabled: !p.pages[index + offset],
        onClick: () => selectPage(p.pages[index + offset].id),
      });
    const navigation = el(
      "nav",
      { class: "page-nav", "aria-label": t("Pages") },
      [
        flip(-1, "Previous page", "‹"),
        el("span", {
          text: t("Page {name}", { name: page.name }),
          title: page.name,
        }),
        flip(1, "Next page", "›"),
      ],
    );
    root.append(header, navigation, body);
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
    pageChanged() { gesture?.cancel(); },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      root.replaceChildren();
    },
  };
}
