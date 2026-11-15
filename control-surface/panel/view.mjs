import { t } from "../ui/i18n.mjs";
import { el, icon, iconButton, surfaceScale } from "../ui/dom.mjs";
import { packButtons, fitPanel, fitGrid, snapButtonSpan } from "./layout.mjs";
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
    onError = () => {},
    isEditing = () => false,
    setEditing = () => {},
    getMode = () => getProject().panel.mode,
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
  function changePanel(update) {
    editProject((p) => ({ ...p, panel: { ...p.panel, ...update } }));
  }
  function move(e, kind, button) {
    const scale = surfaceScale(root);
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const p = getProject(),
      panel = { ...p.panel, mode: getMode() },
      rect = fitPanel(panel, {
        width: area.clientWidth,
        height: area.clientHeight,
      }),
      start = { x: e.clientX, y: e.clientY };
    gesture = { kind, rect, button, start };
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    let result;
    const moving = (ev) => {
      const dx = (ev.clientX - start.x) / scale,
        dy = (ev.clientY - start.y) / scale;
      if (kind === "dock") {
        result = {
          dockWidth: Math.max(120, Math.min(area.clientWidth, rect.width - dx)),
        };
        root.style.width = `${result.dockWidth}px`;
        root.style.left = `${area.clientWidth - result.dockWidth}px`;
        area.style.setProperty("--dock-width", `${result.dockWidth}px`);
      }
      if (kind === "move") {
        result = {
          floating: {
            ...p.panel.floating,
            ...rect,
            x: Math.max(
              0,
              Math.min(area.clientWidth - rect.width, rect.x + dx),
            ),
            y: Math.max(
              0,
              Math.min(area.clientHeight - rect.height, rect.y + dy),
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
            width: Math.max(
              120,
              Math.min(area.clientWidth - rect.x, rect.width + dx),
            ),
            height: Math.max(
              100,
              Math.min(area.clientHeight - rect.y, rect.height + dy),
            ),
          },
        };
        root.style.width = `${result.floating.width}px`;
        root.style.height = `${result.floating.height}px`;
      }
      if (kind === "button") {
        const node = keyNodes.get(button.id),
          size = snapButtonSpan(
            { width: button.width + dx, height: button.height + dy },
            {
              cellWidth,
              cellHeight,
              gap: 6,
              columns: Math.max(1, p.panel.columns - button.column),
            },
          );
        result = { buttonId: button.id, ...size };
        if (node) {
          node.style.gridColumnEnd = `span ${size.columnSpan}`;
          node.style.gridRowEnd = `span ${size.rowSpan}`;
        }
      }
      if (kind !== "button") layoutGrid();
    };
    const end = () => {
      target.removeEventListener("pointermove", moving);
      target.removeEventListener("pointerup", end);
      target.removeEventListener("pointercancel", end);
      gesture = undefined;
      if (result) {
        if (kind === "button")
          editProject((p) => ({
            ...p,
            buttons: p.buttons.map((b) =>
              b.id === result.buttonId
                ? {
                    ...b,
                    columnSpan: result.columnSpan,
                    rowSpan: result.rowSpan,
                  }
                : b,
            ),
          }));
        else changePanel(result);
      }
      render();
    };
    target.addEventListener("pointermove", moving);
    target.addEventListener("pointerup", end, { once: true });
    target.addEventListener("pointercancel", end, { once: true });
  }
  function layoutGrid() {
    if (!body || !grid) return;
    const p = getProject(),
      { placements } = packButtons(p.buttons, p.panel.columns);
    cellWidth = Math.max(
      1,
      (body.clientWidth - 20 - (p.panel.columns - 1) * 6) / p.panel.columns,
    );
    const textSizes = p.buttons.map((b) => {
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
    cellHeight = fit.cellHeight;
    grid.style.gridTemplateColumns = `repeat(${p.panel.columns},minmax(0,1fr))`;
    grid.style.gridAutoRows = `${cellHeight}px`;
    grid.classList.toggle("hide-icons", fit.hideIcons);
    grid.classList.toggle("has-overflow", fit.overflow);
  }
  function render() {
    if (disposed || gesture || root.querySelector(".panel-columns:focus"))
      return;
    const p = getProject(),
      mode = getMode(),
      panel = { ...p.panel, mode },
      rect = fitPanel(panel, {
        width: area.clientWidth,
        height: area.clientHeight,
      });
    area.dataset.panelMode = mode;
    area.style.setProperty("--dock-width", `${rect.width}px`);
    root.className = `surface-panel ${mode}`;
    Object.assign(root.style, {
      left: `${rect.x}px`,
      top: `${rect.y}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
    root.replaceChildren();
    const header = el("header", { class: "panel-header" });
    header.append(
      el("span", { class: "panel-title", text: p.name, title: p.name }),
    );
    header.onpointerdown = (e) => {
      if (mode === "floating" && !e.target.closest("button,input,select"))
        move(e, "move");
    };
    for (const [m, name, label] of [
      ["floating", "float", t("Float panel")],
      ["docked", "dock", t("Dock right")],
      ["fullscreen", "full", t("Fill window")],
    ])
      header.append(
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
    header.append(
      iconButton("edit", t("Edit surface"), () => setEditing(!isEditing()), {
        class: `icon-button panel-edit${isEditing() ? " selected" : ""}`,
        "aria-pressed": isEditing(),
      }),
      columns,
      iconButton("plus", t("Add button"), () => onAddButton()),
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
            buttons: p.buttons.map((x) =>
              x.id !== b.id
                ? x
                : {
                    ...x,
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
                          (e.key === "ArrowDown"
                            ? 1
                            : e.key === "ArrowUp"
                              ? -1
                              : 0),
                      ),
                    ),
                  },
            ),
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
        "aria-valuemax": area.clientWidth,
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
                area.clientWidth,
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
    body.onpointerdown = (e) => {
      const bounds = body.getBoundingClientRect();
      const scrollbar = getComputedStyle(body, "::-webkit-scrollbar");
      const scale = surfaceScale(body);
      const rightGutter =
        Math.max(
          body.offsetWidth - body.clientWidth,
          body.scrollHeight > body.clientHeight
            ? parseFloat(scrollbar.width) || 7
            : 0,
        ) * scale;
      const bottomGutter =
        Math.max(
          body.offsetHeight - body.clientHeight,
          body.scrollWidth > body.clientWidth
            ? parseFloat(scrollbar.height) || 7
            : 0,
        ) * scale;
      const inContent =
        e.clientX >= bounds.left &&
        e.clientX < bounds.right - rightGutter &&
        e.clientY >= bounds.top &&
        e.clientY < bounds.bottom - bottomGutter;
      if (
        inContent &&
        mode === "fullscreen" &&
        e.button === 0 &&
        (e.target === body || e.target === grid)
      )
        Promise.resolve(adapter.window.startDrag?.()).catch(onError);
    };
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
