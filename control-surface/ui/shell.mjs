import {addPage, buttonsOnPage} from "../project/pages.mjs";
import { t } from "./i18n.mjs";
import { el, field, iconButton } from "./dom.mjs";
import { createDropdown, hasOpenDropdown } from "./dropdown.mjs";
import { SPACER_WIDTHS, insertTrackSpacer } from "../mixer/presentation.mjs";
import { resolveControlVisibility } from "../mixer/strip-layout.mjs";
import { minGridBounds } from "../panel/layout.mjs";

const CONTROL_VISIBILITY_ITEMS = [
  ["input", "Input"],
  ["fx", "FX"],
  ["send", "Send"],
  ["solo", "Solo"],
  ["phase", "Phase"],
  ["link", "Link"],
  ["shortcut", "Shortcut"],
  ["rec", "REC"],
  ["statusBar", "Status bar"],
];
export function placeContextMenu(anchor, menuSize, viewport, gap = 4) {
  const margin = 8,
    maxLeft = Math.max(margin, viewport.width - menuSize.width - margin),
    below = anchor.bottom + gap,
    above = anchor.y - gap - menuSize.height,
    fitsBelow = below + menuSize.height <= viewport.height - margin,
    fitsAbove = above >= margin,
    roomBelow = viewport.height - anchor.bottom,
    roomAbove = anchor.y,
    direction =
      fitsBelow || (!fitsAbove && roomBelow >= roomAbove) ? "down" : "up",
    maxTop = Math.max(margin, viewport.height - menuSize.height - margin),
    top = Math.max(
      margin,
      Math.min(maxTop, direction === "down" ? below : above),
    );
  return {
    left: Math.max(margin, Math.min(maxLeft, anchor.x)),
    top,
    direction,
  };
}
export function mountShell(
  root,
  {
    fileActions, getPage, selectPage, isEditing = () => false,
    dispatchMixerOperation, onMidi,
    isMidiOpen = () => false,
    isMidiDisabled = () => false,
    isLinksDisabled = () => false,
    onToggleLinksDisabled = () => {},
    isZenMode = () => false,
    onToggleZenMode = () => {},
    getSelectedChannelId = () => null,
    projectCommands,
    getProject,
    editProject,
    store,
    adapter,
    actionHistory = adapter.bridge.history,
    onError,
    getRecoveries = () => [],
    onRecover = () => {},
  },
) {
  let popup, selectedSpacer, popupAnchor, toolbarSignature;
  const safe = (action) => {
    try {
      Promise.resolve(action()).catch(onError);
    } catch (error) {
      onError(error);
    }
  };
  const popover = el("aside", { class: "shell-popover", hidden: true });
  const historyWarning = el("div", {
    class: "history-warning",
    role: "status",
    "aria-atomic": "true",
    hidden: true,
  });
  root.parentElement.append(popover);
  const closeLayout = () => {
    popup = null;
    document.activeElement?.blur();
    renderPopover(true);
  };
  const toolbarTrigger = () =>
    root.querySelector(
      popup === "tracks"
        ? "[data-track-list]"
        : popup === "controls"
          ? "[data-control-list]"
          : "[data-add-spacer]",
    );
  const toolbarPopup = () =>
    popup === "tracks" || popup === "controls" || popup === "spacer-add";
  const dismissPopover = (event) => {
    if (event.target.closest?.(".ui-dropdown-menu")) return;
    const insidePopover = popover.contains(event.target),
      layoutTrigger = root.parentElement?.querySelector(".panel-layout"),
      panel = root.parentElement?.querySelector(".surface-panel");
    if (
      !insidePopover &&
      (popup === "spacer" ||
        (toolbarPopup() && !toolbarTrigger()?.contains(event.target)))
    ) {
      popup = null;
      renderPopover();
    } else if (
      popup === "layout" &&
      !insidePopover &&
      !layoutTrigger?.contains(event.target)
    ) {
      if (!panel?.contains(event.target)) closeLayout();
    }
  };
  const dismissClick = (event) => {
    if (event.target.closest?.(".ui-dropdown-menu")) return;
    if (toolbarPopup()) {
      dismissPopover(event);
      return;
    }
    const layoutTrigger = root.parentElement?.querySelector(".panel-layout");
    if (
      popup === "layout" &&
      !popover.contains(event.target) &&
      !layoutTrigger?.contains(event.target)
    )
      closeLayout();
  };
  document.addEventListener("pointerdown", dismissPopover, true);
  document.addEventListener("click", dismissClick, true);
  const editMixer = (change) =>
    editProject((p) => ({
      ...p,
      mixer: { fxRatio: 0.72, ...p.mixer, ...change(p.mixer || {}) },
    }));
  function select(label, options, value, change) {
    return createDropdown({
      label: t(label),
      options,
      value,
      onChange: (v) => safe(() => change(v)),
      onBlur: renderPopover,
    });
  }
  function positionPopover() {
    if (!popup || popup === "spacer") return;
    const anchor =
        popup === "layout"
          ? document.querySelector(".panel-layout")
          : toolbarTrigger(),
      rect = popupAnchor || anchor?.getBoundingClientRect(),
      app = root.parentElement,
      bounds = app.getBoundingClientRect(),
      scale = bounds.width / app.offsetWidth,
      top = rect ? (rect.bottom - bounds.top) / scale + 4 : 56;
    const centered = toolbarPopup(),
      width = popover.offsetWidth,
      anchorX = rect
        ? centered
          ? (rect.left + rect.width / 2 - bounds.left) / scale - width / 2
          : (rect.right - bounds.left) / scale - width
        : 8,
      menuTop = centered
        ? top
        : Math.min(top, Math.max(8, app.clientHeight - 120));
    popover.style.left = `${Math.max(8, Math.min(app.clientWidth - width - 8, anchorX))}px`;
    popover.style.top = `${menuTop}px`;
    popover.style.maxHeight = `${Math.max(centered ? 0 : 80, app.clientHeight - menuTop - 8)}px`;
  }
  function renderPopover(force = false) {
    if (
      !force &&
      (hasOpenDropdown(popover) ||
        (popover.contains(document.activeElement) &&
          document.activeElement.matches(
            "input[type=text],input[type=number],input:not([type]),select",
          )))
    )
      return;
    const contextMenu = popup === "spacer";
    popover.replaceChildren();
    popover.className = `shell-popover${contextMenu ? " spacer-context-menu" : ""}`;
    delete popover.dataset.direction;
    popover.hidden = !popup;
    positionPopover();
    if (!popup) return;
    const p = getProject();
    const popupTitle =
      popup === "tracks"
        ? "Tracks"
        : popup === "controls"
          ? "Controls"
          : popup.startsWith("spacer")
            ? "Spacer"
            : "Layout";
    popover.setAttribute("aria-label", t(popupTitle));
    if (!contextMenu)
      popover.append(
        el("header", { class: "popover-header" }, [
          el("strong", {
            text: t(popupTitle),
          }),
          iconButton("close", t("Close settings"), () => {
            popup = null;
            renderPopover();
          }),
        ]),
      );
    const body = el("div", {
      class: `popover-body${contextMenu ? " context-menu-body" : ""}`,
      role: contextMenu ? "menu" : undefined,
    });
    popover.append(body);
    if (popup === "tracks") {
      for (const c of store.getState().channels.values()) {
        let bypassLink = false;
        body.append(
          el("label", { class: "check-field" }, [
            el("input", {
              type: "checkbox",
              checked: !c.hidden,
              onClick: (e) => {
                bypassLink = Boolean(e.ctrlKey);
              },
              onChange: (e) => {
                const hidden = !e.target.checked;
                const ctrl = bypassLink;
                bypassLink = false;
                if (dispatchMixerOperation) {
                  safe(() =>
                    dispatchMixerOperation(
                      { kind: "channel.hidden", channel: c.id, value: hidden },
                      { bypassLink: ctrl },
                    ),
                  );
                  return;
                }
                safe(() =>
                  actionHistory.runEdit
                    ? actionHistory.runEdit((edit) =>
                        edit.operation({
                          id: "shell",
                          kind: "channel.hidden",
                          channel: c.id,
                          value: hidden,
                        }),
                      )
                    : adapter.setHidden(c.id, hidden),
                );
              },
            }),
            c.name,
          ]),
        );
      }
      positionPopover();
      return;
    }
    if (popup === "controls") {
      const zenMode = Boolean(isZenMode());
      const fieldKey = zenMode ? "zenControls" : "controls";
      const vis = resolveControlVisibility(p.mixer?.[fieldKey], {
        zenMode,
        raw: store.getState().raw,
      });
      for (const [key, label] of CONTROL_VISIBILITY_ITEMS) {
        body.append(
          el("label", { class: "check-field" }, [
            el("input", {
              type: "checkbox",
              checked: vis[key],
              "data-control-key": key,
              onChange: (e) => {
                const checked = e.target.checked;
                safe(() => {
                  const latest = getProject();
                  const curVis = resolveControlVisibility(
                    latest.mixer?.[fieldKey],
                    { zenMode, raw: store.getState().raw },
                  );
                  editMixer(() => ({
                    [fieldKey]: { ...curVis, [key]: checked },
                  }));
                });
              },
            }),
            t(label),
          ]),
        );
      }
      positionPopover();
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
      const close = () => {
        popup = null;
        renderPopover();
      };
      const menuItem = (label, checked, action, attributes = {}) =>
        el(
          "button",
          {
            class: "context-menu-item",
            role: checked === undefined ? "menuitem" : "menuitemradio",
            "aria-checked": checked,
            onClick: () =>
              safe(() => {
                action();
                close();
              }),
            ...attributes,
          },
          [
            el("span", {
              class: `context-menu-check${checked ? " checked" : ""}`,
              "aria-hidden": "true",
            }),
            el("span", { class: "context-menu-label", text: t(label) }),
          ],
        );
      if (popup === "spacer") {
        if (!spacer) {
          popup = null;
          popover.hidden = true;
          return;
        }
        body.append(
          menuItem("Delete spacer", undefined, () =>
            editMixer((m) => ({
              spacers: m.spacers.filter((s) => s.id !== spacer.id),
            })),
          ),
          el("div", { class: "context-menu-separator", role: "separator" }),
        );
        for (const [right, label] of [
          [false, "Align left"],
          [true, "Align right"],
        ])
          body.append(
            menuItem(label, !!spacer.alignRight === right, () =>
              update({ alignRight: right, beforeChannel: null }),
            ),
          );
        body.append(
          el("div", { class: "context-menu-separator", role: "separator" }),
        );
      }
      const gridContainer = contextMenu
        ? body
        : el("div", { class: "spacer-width-grid" });
      if (!contextMenu) body.append(gridContainer);
      for (const [i, fraction] of SPACER_WIDTHS.entries())
        gridContainer.append(
          contextMenu
            ? menuItem(
                ["1/6", "1/5", "1/4", "1/3", "1/2", "1"][i],
                spacer?.fraction === fraction,
                () => update({ fraction }),
                {
                  "aria-label":
                    t("Spacer width") +
                    " " +
                    ["1/6", "1/5", "1/4", "1/3", "1/2", "1"][i],
                },
              )
            : el("button", {
                type: "button",
                text: ["1/6", "1/5", "1/4", "1/3", "1/2", "1"][i],
                "aria-label":
                  t("Spacer width") +
                  " " +
                  ["1/6", "1/5", "1/4", "1/3", "1/2", "1"][i],
                onClick: () =>
                  safe(() => {
                    editMixer((m) => ({
                      spacers: insertTrackSpacer(
                        { mixer: m },
                        store.getState(),
                        getSelectedChannelId(),
                        {
                          id: crypto.randomUUID(),
                          fraction,
                        },
                      ),
                    }));
                    close();
                  }),
              }),
        );
      if (!contextMenu) positionPopover();
      if (contextMenu) {
        const app = root.parentElement,
          bounds = app.getBoundingClientRect(),
          scale = bounds.width / app.offsetWidth,
          anchor = {
            x: (popupAnchor.x - bounds.left) / scale,
            y: (popupAnchor.y - bounds.top) / scale,
            right: (popupAnchor.right - bounds.left) / scale,
            bottom: (popupAnchor.bottom - bounds.top) / scale,
          };
        popover.style.maxHeight = `${Math.max(80, app.clientHeight - 16)}px`;
        const position = placeContextMenu(
          anchor,
          { width: popover.offsetWidth, height: popover.offsetHeight },
          { width: app.clientWidth, height: app.clientHeight },
        );
        popover.style.left = `${position.left}px`;
        popover.style.top = `${position.top}px`;
        popover.dataset.direction = position.direction;
      }
      return;
    }
    const pageBounds = (project) => project.pages.map(page => ({page,...minGridBounds(buttonsOnPage(project,page.id),project.panel.columns)}));
    const bounds = {minRows:Math.max(...pageBounds(p).map(b => b.minRows))};
    if (isEditing()) {
      const page = getPage();
      const name = el("input",{type:"text",value:page.name,maxLength:256,"aria-label":t("Page name")});
      name.onchange = () => editProject(p => ({...p,pages:p.pages.map(item => item.id === page.id ? {...item,name:name.value.trim() || page.name} : item)}));
      body.append(field(t("Page name"),name),el("div",{class:"field-row"},[
        el("button",{text:t("Add page"),onClick:() => {
          const next = addPage(getProject()); editProject(() => next); selectPage(next.pages.at(-1).id);
          renderPopover(true);
        }}),
        el("button",{text:t("Remove page"),disabled:p.pages.length === 1 || buttonsOnPage(p,page.id).length > 0,onClick:() => {
          editProject(p => ({...p,pages:p.pages.filter(item => item.id !== page.id)}));
          selectPage(getProject().pages[0].id); renderPopover(true);
        }}),
      ]));
    }
    for (const [key, label, options, current] of [
      [
        "scale",
        "Surface scale (%)",
        [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, p.panel.scale ?? 1]
          .filter((v, i, a) => a.indexOf(v) === i)
          .sort((a, b) => a - b)
          .map((v) => [String(v), Math.round(v * 100) + "%"]),
        p.panel.scale ?? 1,
      ],
      [
        "columns",
        "Columns per row",
        Array.from({ length: 32 }, (_, i) => [String(i + 1), String(i + 1)]),
        p.panel.columns,
      ],
      [
        "rows",
        "Rows",
        Array.from({ length: 32 }, (_, i) => [String(i + 1), String(i + 1)]),
        Math.max(p.panel.rows ?? bounds.minRows, bounds.minRows),
      ],
    ]) {
      const node = select(label, options, String(current), (v) => {
        const latest = getProject();
        const value = Number(v);
        const blocked = pageBounds(latest).find(b => (key === "columns" && value < b.minColumns) || (key === "rows" && value < b.minRows));
        if (blocked) {
          node.value = String(latest.panel[key]);
          onError(t("No room on page {name}",{name:blocked.page.name}));
          return;
        }
        node.value = String(value);
        editProject((p) => ({
          ...p,
          panel: { ...p.panel, [key]: value },
        }));
      });
      body.append(field(t(label), node));
    }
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
    const state = store.getState(),
      audio = state.raw?.audio || {},
      appearance = state.raw?.appearance || {},
      rate = audio.sampleRate / 1000,
      rateText =
        Number.isFinite(rate) && rate > 0
          ? String(Number(rate.toFixed(1)))
          : "—";
    const history = actionHistory.getStatus();
    const recoveryCount = getRecoveries().length;
    const midiOpen = Boolean(isMidiOpen());
    const midiDisabled = Boolean(isMidiDisabled());
    const zenMode = Boolean(isZenMode());
    const controlVis = resolveControlVisibility(
      getProject().mixer?.[zenMode ? "zenControls" : "controls"],
      { zenMode, raw: state.raw },
    );
    const showStatusBar = controlVis.statusBar;
    if (zenMode && (popup === "spacer" || popup === "spacer-add")) {
      popup = null;
    }
    const nextSignature = JSON.stringify([
      t("Tracks"),
      audio.sampleRate,
      audio.latencyMs,
      audio.bufferFrames,
      audio.running,
      state.playing,
      state.ready,
      state.raw?.channelControls,
      history,
      projectCommands.busy,
      appearance.theme,
      appearance.scale,
      getProject().panel.visible !== false,
      midiOpen,
      midiDisabled,
      isLinksDisabled(),
      zenMode,
      showStatusBar,
      recoveryCount,
    ]);
    if (nextSignature === toolbarSignature) {
      if (popup) renderPopover();
      return;
    }
    toolbarSignature = nextSignature;
    const scrollLeft = root.querySelector(".toolbar-actions")?.scrollLeft || 0;
    root.replaceChildren();
    const command = (glyph, label, action, disabled = false, attrs = {}) =>
      iconButton(glyph, t(label), () => safe(action), { disabled, ...attrs });
    const input = el("input", {
      type: "file",
      accept: ".audctl,application/json",
      hidden: true,
      "aria-label": t("Import surface"),
    });
    input.onchange = () => {
      if (input.files[0]) safe(() => fileActions.importFile(input.files[0]));
    };
    const playButton = command(
      state.playing ? "pause" : "play",
      state.playing ? "Pause" : "Play",
      () => adapter.bridge.transport.setPlaying(!store.getState().playing),
      false,
      { "data-toolbar-action": state.playing ? "pause" : "play" },
    );
    const linkButton = iconButton(
      isLinksDisabled() ? "linkBreak" : "link",
      t(
        isLinksDisabled()
          ? "Links temporarily disabled"
          : "Temporarily disable all links",
      ),
      () => onToggleLinksDisabled?.(),
      {
        class: `icon-button link-break-toolbar${isLinksDisabled() ? " active" : ""}`,
        "aria-pressed": isLinksDisabled(),
        "data-toolbar-action": "link-break",
      },
    );
    const tracksButton = iconButton(
      "tracks",
      t("Tracks"),
      () => {
        popupAnchor = undefined;
        popup = popup === "tracks" ? null : "tracks";
        renderPopover();
      },
      { "data-track-list": "" },
    );
    const controlsButton = iconButton(
      "controls",
      t("Controls"),
      () => {
        popupAnchor = undefined;
        popup = popup === "controls" ? null : "controls";
        renderPopover();
      },
      { "data-control-list": "" },
    );
    const surfaceButton = iconButton(
      "surface",
      t("Control surface"),
      () =>
        editProject((p) => ({
          ...p,
          panel: { ...p.panel, visible: p.panel.visible === false },
        })),
      {
        "aria-pressed": getProject().panel.visible !== false,
        "data-toolbar-action": "surface",
        class: `icon-button${getRecoveries().length ? " has-recovery" : ""}`,
        "aria-description": getRecoveries().length
          ? t("Recovery available in Layout")
          : undefined,
      },
    );
    const actions = el(
      "div",
      { class: "toolbar-actions" },
      zenMode
        ? [playButton, linkButton, tracksButton, controlsButton, surfaceButton]
        : [
            command("new", "New project", () => projectCommands.run("new"), false, {
              "data-toolbar-action": "new",
            }),
            command("open", "Open project", () => projectCommands.run("open"), false, {
              "data-toolbar-action": "open",
            }),
            command(
              "save",
              "Save project",
              () => {
                document.activeElement?.blur();
                return projectCommands.run("save");
              },
              false,
              { "data-toolbar-action": "save" },
            ),
            command(
              "undo",
              "Undo",
              () => actionHistory.undo(),
              !history.canUndo || projectCommands.busy || !state.ready,
              { "data-toolbar-action": "undo" },
            ),
            command(
              "redo",
              "Redo",
              () => actionHistory.redo(),
              !history.canRedo || projectCommands.busy || !state.ready,
              { "data-toolbar-action": "redo" },
            ),
            playButton,
            linkButton,
            tracksButton,
            controlsButton,
            el("span", {
              class: "toolbar-btn-spacer",
              "aria-hidden": "true",
            }),
            iconButton(
              "plus",
              t("Add channel"),
              (e) =>
                safe(() =>
                  adapter.openMenu("AddChannel", {
                    anchor: e.currentTarget.getBoundingClientRect(),
                  }),
                ),
              { "data-toolbar-action": "add-channel" },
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
            iconButton(
              "midi",
              midiDisabled ? t("MIDI devices could not be retrieved") : t("MIDI"),
              () => {
                if (midiDisabled) return;
                closeLayout();
                onMidi?.();
              },
              {
                class: `icon-button midi-toolbar${midiOpen && !midiDisabled ? " active" : ""}`,
                disabled: midiDisabled,
                "aria-label": midiDisabled
                  ? t("MIDI devices could not be retrieved")
                  : "MIDI",
                "aria-pressed": midiOpen && !midiDisabled,
                "data-toolbar-action": "midi",
              },
            ),
            surfaceButton,
          ],
    );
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
          class: "audio-latency",
          text: Number.isFinite(audio.latencyMs)
            ? `${Number(audio.latencyMs.toFixed(1))}ms`
            : "—ms",
        }),
        el("span", {
          class: "audio-buffer",
          text: Number.isFinite(audio.bufferFrames)
            ? `${audio.bufferFrames}f`
            : "—f",
        }),
      ],
    );
    const footer = document.querySelector("#shortcut-help"),
      existingReadout = footer?.querySelector(".sample-rate");
    if (!showStatusBar) {
      existingReadout?.remove();
      if (footer) footer.hidden = true;
    } else {
      if (footer) footer.hidden = false;
      if (existingReadout) existingReadout.replaceWith(readout);
      else footer?.append(readout);
      if (footer) {
        if (!historyWarning.isConnected) readout.before(historyWarning);
        footer.classList.toggle("has-history-warning", history.disabled);
        historyWarning.hidden = !history.disabled;
        const message = history.disabled
          ? t("Skin edits can no longer be undone. Restart the skin.")
          : "";
        if (historyWarning.textContent !== message)
          historyWarning.textContent = message;
      }
    }
    const zenButton = iconButton(
      "zen",
      t(zenMode ? "Exit zen mode" : "Zen mode"),
      () => safe(() => onToggleZenMode?.()),
      {
        class: `icon-button zen-toolbar${zenMode ? " active" : ""}`,
        "aria-pressed": zenMode,
        "data-toolbar-action": "zen",
      },
    );
    const currentTheme = appearance.theme === "light" ? "light" : "dark",
      targetTheme = currentTheme === "light" ? "dark" : "light",
      currentScale = Number.isFinite(appearance.scale) ? appearance.scale : 1,
      scaleBy = (amount) => {
        const next = Math.max(0.75, Math.min(2, currentScale + amount));
        safe(() => adapter.bridge.appearance.setScale(Number(next.toFixed(2))));
      },
      appearanceControls = [
        zenButton,
        iconButton(
          targetTheme === "light" ? "sun" : "moon",
          t(
            targetTheme === "light"
              ? "Switch to light mode"
              : "Switch to dark mode",
          ),
          () => safe(() => adapter.bridge.appearance.setTheme(targetTheme)),
          {
            "data-appearance-control": "theme",
            "data-target-theme": targetTheme,
          },
        ),
        iconButton("zoom-in", t("Zoom in"), () => scaleBy(0.25), {
          "data-appearance-control": "zoom-in",
        }),
        iconButton("zoom-out", t("Zoom out"), () => scaleBy(-0.25), {
          "data-appearance-control": "zoom-out",
        }),
      ];
    root.append(
      iconButton(
        "mixer",
        t("Audcore menu"),
        (e) =>
          safe(() =>
            adapter.openMenu("System", {
              anchor: e.currentTarget.getBoundingClientRect(),
            }),
          ),
        { "data-toolbar-action": "system-menu" },
      ),
      actions,
      el("span", { class: "toolbar-space" }),
      el("div", { class: "toolbar-right" }, [
        ...(!showStatusBar ? [readout] : []),
        ...appearanceControls,
        iconButton(
          "settings",
          t("Audcore settings"),
          () => safe(() => adapter.bridge.settings.open()),
          { class: "icon-button host-settings" },
        ),
        command(
          "close",
          "Hide audcore",
          async () => {
            await projectCommands.flush();
            await adapter.window.close();
          },
          false,
          { "data-toolbar-action": "hide" },
        ),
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
          e.target.classList.contains("toolbar-actions") ||
          e.target.classList.contains("toolbar-btn-spacer") ||
          e.target.closest(".toolbar-right .sample-rate"))
      )
        safe(() => adapter.window.startDrag());
    };
    renderPopover();
  }
  const escape = (e) => {
    if (e.key === "Escape" && popup) {
      const trigger = toolbarPopup() ? toolbarTrigger() : null;
      popup = null;
      document.activeElement?.blur();
      renderPopover();
      trigger?.focus();
    }
  };
  popover.addEventListener("keydown", escape);
  const escapeToolbar = (event) => {
    if (toolbarPopup()) escape(event);
  };
  document.addEventListener("keydown", escapeToolbar);
  window.addEventListener("resize", positionPopover);
  root.addEventListener("scroll", positionPopover);
  return {
    render,
    toggleLayout() {
      popupAnchor = undefined;
      popup = popup === "layout" ? null : "layout";
      document.activeElement?.blur();
      renderPopover();
    },
    repositionPopover: positionPopover,
    openSpacer(id, anchor) {
      selectedSpacer = id;
      popupAnchor = anchor;
      popup = "spacer";
      document.activeElement?.blur();
      renderPopover();
    },
    dispose() {
      document.removeEventListener("pointerdown", dismissPopover, true);
      document.removeEventListener("click", dismissClick, true);
      document.removeEventListener("keydown", escapeToolbar);
      window.removeEventListener("resize", positionPopover);
      root.removeEventListener("scroll", positionPopover);
      popover.remove();
      root.replaceChildren();
    },
  };
}
