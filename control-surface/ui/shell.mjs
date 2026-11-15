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
    actionHistory = adapter.bridge.history,
    onUndo,
    canUndo,
    onError,
    getRecoveries = () => [],
    onRecover = () => {},
  },
) {
  let popup, selectedSpacer, popupAnchor;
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
          : root.querySelector(
              popup === "tracks" ? "[data-track-list]" : "[data-add-spacer]",
            );
      const rect = popupAnchor || anchor?.getBoundingClientRect(),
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
      t(
        popup === "tracks"
          ? "Tracks"
          : popup.startsWith("spacer")
            ? "Spacer"
            : "Layout",
      ),
    );
    popover.append(
      el("header", { class: "popover-header" }, [
        el("strong", {
          text: t(
            popup === "tracks"
              ? "Tracks"
              : popup.startsWith("spacer")
                ? "Spacer"
                : "Layout",
          ),
        }),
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
    if (popup === "spacer-add" || popup === "spacer") {
      const spacer = p.mixer?.spacers?.find((s) => s.id === selectedSpacer);
      const update = (patch) =>
        editMixer((m) => ({
          spacers: (m.spacers || []).map((s) =>
            s.id === selectedSpacer ? { ...s, ...patch } : s,
          ),
        }));
      if (popup === "spacer") {
        if (!spacer) {
          popup = null;
          popover.hidden = true;
          return;
        }
        body.append(
          el("button", {
            text: t("Delete spacer"),
            onClick: () =>
              safe(() => {
                editMixer((m) => ({
                  spacers: m.spacers.filter((s) => s.id !== spacer.id),
                }));
                popup = null;
                renderPopover();
              }),
          }),
        );
        for (const [right, label] of [
          [false, "Align left"],
          [true, "Align right"],
        ])
          body.append(
            el("button", {
              text: t(label),
              "aria-pressed": !!spacer.alignRight === right,
              onClick: () =>
                safe(() => {
                  update({ alignRight: right, beforeChannel: null });
                  renderPopover();
                }),
            }),
          );
      }
      for (const [i, fraction] of SPACER_WIDTHS.entries())
        body.append(
          el("button", {
            text: ["1/6", "1/5", "1/4", "1/3", "1/2", "1"][i],
            "aria-label":
              t("Spacer width") +
              " " +
              ["1/6", "1/5", "1/4", "1/3", "1/2", "1"][i],
            "aria-pressed": spacer?.fraction === fraction,
            onClick: () =>
              safe(() => {
                if (spacer) update({ fraction });
                else
                  editMixer((m) => ({
                    spacers: [
                      ...(m.spacers || []),
                      {
                        id: crypto.randomUUID(),
                        fraction,
                        beforeChannel: null,
                        alignRight: false,
                      },
                    ],
                  }));
                popup = null;
                renderPopover();
              }),
          }),
        );
      return;
    }
    for (const [key, label, options] of [
      [
        "scale",
        "Surface scale (%)",
        [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, p.panel.scale ?? 1]
          .filter((v, i, a) => a.indexOf(v) === i)
          .sort((a, b) => a - b)
          .map((v) => [String(v), Math.round(v * 100) + "%"]),
      ],
      [
        "columns",
        "Columns per row",
        Array.from({ length: 32 }, (_, i) => [String(i + 1), String(i + 1)]),
      ],
    ])
      body.append(
        field(
          t(label),
          select(label, options, String(p.panel[key] ?? 1), (v) =>
            editProject((p) => ({
              ...p,
              panel: { ...p.panel, [key]: Number(v) },
            })),
          ),
        ),
      );
    for (const item of getRecoveries())
      body.append(
        el("button", {
          "data-recovery": item.id,
          text: t("Recover surface: {name}", { name: item.name }),
          onClick: () => safe(() => onRecover(item.id)),
        }),
      );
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
      command("undo", "Undo", () => actionHistory.undo()),
      command("redo", "Redo", () => actionHistory.redo()),
      iconButton("plus", t("Add channel"), (e) =>
        safe(() =>
          adapter.openMenu("AddChannel", {
            anchor: e.currentTarget.getBoundingClientRect(),
          }),
        ),
      ),
      iconButton(
        "spacer",
        t("Add spacer"),
        () => {
          popupAnchor = undefined;
          popup = popup === "spacer-add" ? null : "spacer-add";
          renderPopover();
        },
        { "data-add-spacer": "" },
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
          popupAnchor = undefined;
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
      popupAnchor = undefined;
      popup = popup === "layout" ? null : "layout";
      document.activeElement?.blur();
      renderPopover();
    },
    openSpacer(id, anchor) {
      selectedSpacer = id;
      popupAnchor = anchor;
      popup = "spacer";
      document.activeElement?.blur();
      renderPopover();
    },
    dispose() {
      popover.remove();
      root.replaceChildren();
    },
  };
}
