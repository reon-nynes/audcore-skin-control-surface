import { t } from "./i18n.mjs";
import { el, field, iconButton } from "./dom.mjs";
import { SPACER_WIDTHS } from "../mixer/presentation.mjs";
export function mountShell(
  root,
  {
    fileActions,
    projectCommands,
    getProject,
    editProject,
    store,
    adapter,
    onUndo,
    canUndo,
    onError,
    getRecoveries = () => [],
    onRecover = () => {},
  },
) {
  let popup, selectedSpacer;
  const safe = (action) => {
    try {
      Promise.resolve(action()).catch(onError);
    } catch (error) {
      onError(error);
    }
  };
  const popover = el("aside", { class: "shell-popover", hidden: true });
  root.parentElement.append(popover);
  const editMixer = (change) =>
    editProject((p) => ({
      ...p,
      mixer: { fxRatio: 0.72, ...p.mixer, ...change(p.mixer || {}) },
    }));
  function select(label, options, value, change) {
    const node = el(
      "select",
      { "aria-label": t(label) },
      options.map(([value, text]) => el("option", { value, text })),
    );
    node.value = value;
    node.onchange = () => safe(() => change(node.value));
    return node;
  }
  function renderPopover() {
    if (
      popover.contains(document.activeElement) &&
      document.activeElement.matches(
        "input[type=text],input[type=number],input:not([type]),select",
      )
    )
      return;
    popover.replaceChildren();
    popover.hidden = !popup;
    if (popup) {
      const anchor =
        popup === "layout"
          ? document.querySelector(".panel-layout")
          : root.querySelector("[data-track-list]");
      const rect = anchor?.getBoundingClientRect(),
        app = root.parentElement,
        bounds = app.getBoundingClientRect(),
        scale = bounds.width / app.offsetWidth;
      const top = rect ? (rect.bottom - bounds.top) / scale + 4 : 56;
      popover.style.left = `${Math.max(8, Math.min(app.clientWidth - 268, rect ? (rect.right - bounds.left) / scale - 260 : 8))}px`;
      popover.style.top = `${Math.min(top, Math.max(8, app.clientHeight - 120))}px`;
      popover.style.maxHeight = `${Math.max(80, app.clientHeight - parseFloat(popover.style.top) - 8)}px`;
    }
    if (!popup) return;
    const p = getProject();
    popover.setAttribute(
      "aria-label",
      t(popup === "tracks" ? "Tracks" : "Layout"),
    );
    popover.append(
      el("header", { class: "popover-header" }, [
        el("strong", { text: t(popup === "tracks" ? "Tracks" : "Layout") }),
        iconButton("close", t("Close settings"), () => {
          popup = null;
          renderPopover();
        }),
      ]),
    );
    const body = el("div", { class: "popover-body" });
    popover.append(body);
    if (popup === "tracks") {
      for (const c of store.getState().channels.values())
        body.append(
          el("label", { class: "check-field" }, [
            el("input", {
              type: "checkbox",
              checked: !c.hidden,
              onChange: (e) =>
                safe(() => adapter.setHidden(c.id, !e.target.checked)),
            }),
            c.name,
          ]),
        );
      return;
    }
    const name = el("input", {
      value: p.name,
      "aria-label": t("Surface name"),
      onChange: (e) =>
        safe(() => editProject((p) => ({ ...p, name: e.target.value }))),
    });
    body.append(field(t("Name"), name));
    for (const item of getRecoveries())
      body.append(
        el("button", {
          "data-recovery": item.id,
          text: t("Recover surface: {name}", { name: item.name }),
          onClick: () => safe(() => onRecover(item.id)),
        }),
      );
    if (canUndo())
      body.append(
        el("button", {
          text: t("Undo surface edit"),
          onClick: () => safe(onUndo),
        }),
      );
    for (const [key, label, min, max] of [
      ["rowHeight", "Cell height", 32, 1000],
      ["dockWidth", "Dock width", 120, 10000],
    ]) {
      const input = el("input", {
        type: "number",
        value: p.panel[key],
        min,
        max,
        "aria-label": t(label),
      });
      input.onchange = () =>
        safe(() =>
          editProject((p) => ({
            ...p,
            panel: { ...p.panel, [key]: Number(input.value) },
          })),
        );
      body.append(field(t(label), input));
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
        "aria-label": t(label),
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
      body.append(field(t(label), input));
    }
    const labels = ["1/6", "1/4", "1/3", "1/2", "1"];
    for (const spacer of p.mixer?.spacers || []) {
      const row = el("div", {
        class: "spacer-settings",
        "data-spacer-id": spacer.id,
      });
      const update = (patch) =>
        editMixer((m) => ({
          spacers: m.spacers.map((s) =>
            s.id === spacer.id ? { ...s, ...patch } : s,
          ),
        }));
      row.append(
        field(
          t("Spacer width"),
          select(
            "Spacer width",
            SPACER_WIDTHS.map((f, i) => [String(f), labels[i]]),
            String(spacer.fraction),
            (v) => update({ fraction: Number(v) }),
          ),
        ),
      );
      const options = [
        ["", t("At end")],
        ...[...store.getState().channels.values()].map((c) => [c.id, c.name]),
      ];
      if (
        spacer.beforeChannel &&
        !store.getState().channels.has(spacer.beforeChannel)
      )
        options.push([spacer.beforeChannel, t("Missing channel")]);
      row.append(
        field(
          t("Before track"),
          select("Before track", options, spacer.beforeChannel || "", (v) =>
            update({ beforeChannel: v || null }),
          ),
        ),
        el("button", {
          text: t("Remove spacer"),
          onClick: () =>
            safe(() =>
              editMixer((m) => ({
                spacers: m.spacers.filter((s) => s.id !== spacer.id),
              })),
            ),
        }),
      );
      body.append(row);
    }
    body.append(
      el("button", {
        text: t("Add spacer"),
        onClick: () =>
          safe(() =>
            editMixer((m) => ({
              spacers: [
                ...(m.spacers || []),
                { id: crypto.randomUUID(), fraction: 0.5, beforeChannel: null },
              ],
            })),
          ),
      }),
      el("button", {
        text: t("New surface"),
        onClick: () => safe(() => fileActions.newProject(store.getState())),
      }),
      el("button", {
        text: t("Import legacy .audctl"),
        onClick: () => root.querySelector("input[type=file]").click(),
      }),
    );
    if (selectedSpacer) {
      body
        .querySelector(`[data-spacer-id="${CSS.escape(selectedSpacer)}"]`)
        ?.scrollIntoView({ block: "nearest" });
      selectedSpacer = undefined;
    }
  }
  function render() {
    const scrollLeft = root.querySelector(".toolbar-actions")?.scrollLeft || 0;
    root.replaceChildren();
    const state = store.getState(),
      audio = state.raw?.audio || {},
      rate = audio.sampleRate / 1000,
      rateText =
        Number.isFinite(rate) && rate > 0
          ? String(Number(rate.toFixed(1)))
          : "—";
    const command = (glyph, label, action) =>
      iconButton(glyph, t(label), () => safe(action));
    const input = el("input", {
      type: "file",
      accept: ".audctl,application/json",
      hidden: true,
      "aria-label": t("Import surface"),
    });
    input.onchange = () => {
      if (input.files[0]) safe(() => fileActions.importFile(input.files[0]));
    };
    const actions = el("div", { class: "toolbar-actions" }, [
      command("new", "New project", () => projectCommands.run("new")),
      command("open", "Open project", () => projectCommands.run("open")),
      command("save", "Save project", () => {
        document.activeElement?.blur();
        return projectCommands.run("save");
      }),
      command("undo", "Undo", () => adapter.bridge.history.undo()),
      command("redo", "Redo", () => adapter.bridge.history.redo()),
      iconButton("plus", t("Add channel"), (e) =>
        safe(() =>
          adapter.openMenu("AddChannel", {
            anchor: e.currentTarget.getBoundingClientRect(),
          }),
        ),
      ),
      command(
        state.playing ? "pause" : "play",
        state.playing ? "Pause" : "Play",
        () => adapter.bridge.transport.setPlaying(!store.getState().playing),
      ),
      iconButton(
        "dock",
        t("Control surface"),
        () =>
          editProject((p) => ({
            ...p,
            panel: { ...p.panel, visible: p.panel.visible === false },
          })),
        {
          "aria-pressed": getProject().panel.visible !== false,
          class: `icon-button${getRecoveries().length ? " has-recovery" : ""}`,
          "aria-description": getRecoveries().length
            ? t("Recovery available in Layout")
            : undefined,
        },
      ),
      iconButton(
        "tracks",
        t("Tracks"),
        () => {
          popup = popup === "tracks" ? null : "tracks";
          renderPopover();
        },
        { "data-track-list": "" },
      ),
    ]);
    const readout = el(
      "div",
      {
        class: `sample-rate${audio.running ? "" : " offline"}`,
        "aria-label": t("Sample rate: {rate} kHz", { rate: rateText }),
        "data-rate": audio.sampleRate,
      },
      [
        el("span", { class: "audio-rate", text: `${rateText}kHz` }),
        el("span", {
          class: "audio-buffer",
          text: Number.isFinite(audio.bufferFrames)
            ? `${audio.bufferFrames}f`
            : "—f",
        }),
        el("span", {
          class: "audio-latency",
          text: Number.isFinite(audio.latencyMs)
            ? `${Number(audio.latencyMs.toFixed(1))}ms`
            : "—ms",
        }),
      ],
    );
    root.append(
      iconButton("mixer", t("Audcore menu"), (e) =>
        safe(() =>
          adapter.openMenu("System", {
            anchor: e.currentTarget.getBoundingClientRect(),
          }),
        ),
      ),
      actions,
      el("span", { class: "toolbar-space" }),
      el("div", { class: "toolbar-right" }, [
        readout,
        iconButton(
          "settings",
          t("Audcore settings"),
          () => safe(() => adapter.bridge.settings.open()),
          { class: "icon-button host-settings" },
        ),
        command("close", "Hide audcore", async () => {
          await projectCommands.flush();
          await adapter.window.close();
        }),
      ]),
      input,
    );
    actions.scrollLeft = scrollLeft;
    const layout = document.querySelector(".panel-layout");
    if (layout) {
      layout.classList.toggle("has-recovery", getRecoveries().length > 0);
      layout.title =
        t("Layout settings") +
        (getRecoveries().length
          ? ` · ${t("Recovery available in Layout")}`
          : "");
    }
    root.onpointerdown = (e) => {
      if (
        e.button === 0 &&
        (e.target === root ||
          e.target.classList.contains("toolbar-space") ||
          e.target.classList.contains("toolbar-actions"))
      )
        safe(() => adapter.window.startDrag());
    };
    renderPopover();
  }
  const escape = (e) => {
    if (e.key === "Escape" && popup) {
      popup = null;
      document.activeElement?.blur();
      renderPopover();
    }
  };
  popover.addEventListener("keydown", escape);
  return {
    render,
    toggleLayout() {
      popup = popup === "layout" ? null : "layout";
      document.activeElement?.blur();
      renderPopover();
    },
    openLayout(id) {
      selectedSpacer = id;
      popup = "layout";
      document.activeElement?.blur();
      renderPopover();
    },
    dispose() {
      popover.remove();
      root.replaceChildren();
    },
  };
}
