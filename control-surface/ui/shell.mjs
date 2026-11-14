import { el, field, iconButton } from "./dom.mjs";
export function mountShell(
  root,
  {
    fileActions,
    getProject,
    editProject,
    store,
    adapter,
    isEditing,
    setEditing,
    onUndo,
    canUndo,
    onError,
  },
) {
  let popup;
  const safe = (action) => {
    try {
      Promise.resolve(action()).catch(onError);
    } catch (error) {
      onError(error);
    }
  };
  const popover = el("aside", { class: "shell-popover", hidden: true });
  root.parentElement.append(popover);
  function renderPopover() {
    popover.replaceChildren();
    popover.hidden = !popup;
    if (!popup) return;
    const p = getProject();
    popover.append(
      el("header", { class: "popover-header" }, [
        el("strong", { text: popup === "tracks" ? "Tracks" : "Layout" }),
        iconButton("close", "Close settings", () => {
          popup = null;
          renderPopover();
        }),
      ]),
    );
    const body = el("div", { class: "popover-body" });
    popover.append(body);
    if (popup === "tracks")
      for (const c of store.getState().channels.values()) {
        const input = el("input", {
          type: "checkbox",
          checked: !!p.channels[c.id]?.visible,
          onChange: (e) =>
            editProject((p) => ({
              ...p,
              channels: {
                ...p.channels,
                [c.id]: { ...p.channels[c.id], visible: e.target.checked },
              },
            })),
        });
        body.append(el("label", { class: "check-field" }, [input, c.name]));
      }
    else {
      const name = el("input", {
        value: p.name,
        "aria-label": "Surface name",
        onChange: (e) =>
          safe(() => editProject((p) => ({ ...p, name: e.target.value }))),
      });
      body.append(field("Name", name));
      for (const [key, label, min, max] of [
        ["columns", "Columns", 1, 32],
        ["rowHeight", "Cell height", 32, 1000],
        ["dockWidth", "Dock width", 120, 10000],
      ]) {
        const input = el("input", {
          type: "number",
          value: p.panel[key],
          min,
          max,
          "aria-label": label,
        });
        input.onchange = () =>
          safe(() =>
            editProject((p) => ({
              ...p,
              panel: { ...p.panel, [key]: Number(input.value) },
            })),
          );
        body.append(field(label, input));
      }
      for (const [key, label, min] of [
        ["width", "Floating width", 120],
        ["height", "Floating height", 100],
        ["x", "Floating X", 0],
        ["y", "Floating Y", 0],
      ]) {
        const input = el("input", {
          type: "number",
          value: p.panel.floating[key],
          min,
          max: 10000,
          "aria-label": label,
        });
        input.onchange = () =>
          safe(() =>
            editProject((p) => ({
              ...p,
              panel: {
                ...p.panel,
                floating: { ...p.panel.floating, [key]: Number(input.value) },
              },
            })),
          );
        body.append(field(label, input));
      }
      body.append(
        el("button", {
          text: "New surface",
          onClick: () => safe(() => fileActions.newProject(store.getState())),
        }),
      );
    }
  }
  function render() {
    root.replaceChildren();
    const input = el("input", {
      type: "file",
      accept: ".audctl,application/json",
      hidden: true,
      "aria-label": "Import surface",
    });
    input.onchange = () => {
      if (input.files[0]) safe(() => fileActions.importFile(input.files[0]));
    };
    root.append(
      iconButton("settings", "Audcore menu", (e) =>
        safe(() =>
          adapter.openMenu("System", {
            anchor: e.currentTarget.getBoundingClientRect(),
          }),
        ),
      ),
      iconButton(
        store.getState().playing ? "pause" : "play",
        store.getState().playing ? "Pause" : "Play",
        () =>
          safe(() =>
            adapter.execute(
              {
                id: "transport",
                kind: "transport.playing",
                value: !store.getState().playing,
              },
              {},
            ),
          ),
      ),
      el("button", {
        text: "Tracks",
        onClick: () => {
          popup = popup === "tracks" ? null : "tracks";
          renderPopover();
        },
      }),
      iconButton("dock", "Layout settings", () => {
        popup = popup === "layout" ? null : "layout";
        renderPopover();
      }),
      iconButton("edit", "Edit surface", () => setEditing(!isEditing()), {
        "aria-pressed": isEditing(),
        class: `icon-button${isEditing() ? " selected" : ""}`,
      }),
    );
    if (isEditing())
      root.append(
        iconButton("undo", "Undo surface edit", onUndo, {
          disabled: !canUndo(),
        }),
      );
    root.append(
      el("button", { text: "Import", onClick: () => input.click() }),
      el("button", {
        text: "Export",
        onClick: () => safe(() => fileActions.exportProject()),
      }),
      input,
      el("span", { class: "toolbar-space" }),
    );
    root.append(
      iconButton(
        "settings",
        "Audcore settings",
        () => safe(() => adapter.bridge.settings.open()),
        { class: "icon-button host-settings" },
      ),
    );
    root.append(
      el("div", { class: "window-controls" }, [
        el("button", {
          text: "−",
          "aria-label": "Minimize",
          onClick: () => safe(() => adapter.window.minimize()),
        }),
        iconButton("full", "Maximize or restore", () =>
          safe(() => adapter.window.toggleMaximize()),
        ),
        iconButton("close", "Close audcore window", () =>
          safe(() => adapter.window.close()),
        ),
      ]),
    );
    root.onpointerdown = (e) => {
      if (
        e.button === 0 &&
        (e.target === root || e.target.classList.contains("toolbar-space"))
      )
        safe(() => adapter.window.startDrag());
    };
    renderPopover();
  }
  const escape = (e) => {
    if (e.key === "Escape" && popup) {
      popup = null;
      renderPopover();
    }
  };
  popover.addEventListener("keydown", escape);
  return {
    render,
    dispose() {
      popover.remove();
      root.replaceChildren();
    },
  };
}
