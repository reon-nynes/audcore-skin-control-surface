import { renderLinkSidebar, renderLinkDraft } from "./link-setup.mjs";
import {
  isRealValuedLinkKind,
  stripTargetForOp,
} from "../project/link-groups.mjs";
import { buttonIcons } from "../ui/button-icons.mjs";
import { supportsRamp, curves } from "../operations/timing.mjs";
import { t, getLanguage } from "../ui/i18n.mjs";
import { el, icon, iconButton, surfaceScale } from "../ui/dom.mjs";
import { createDropdown, hasOpenDropdown } from "../ui/dropdown.mjs";
import {
  buildActionLabel,
  effectDropdownOptions,
  effectSlotNumber,
} from "../ui/action-label.mjs";
import {
  getOperationDefinitions,
  operationKey,
  readOperationValue,
  describeOperation,
  resolveOperation,
} from "../operations/catalog.mjs";

const COLOR_SWATCHES = [
  "#38b9ec",
  "#4c8bf5",
  "#7b6cf6",
  "#b86bff",
  "#e85d9e",
  "#ef655e",
  "#f38d43",
  "#f3ad50",
  "#e2c94c",
  "#6ecb63",
  "#2eb895",
  "#35b6c4",
  "#8b949c",
  "#50545a",
];

let topFloatingZ = 50;
export function bringFloatingToFront(node) {
  node.style.zIndex = String(++topFloatingZ);
}

export function formatMaxTwoDecimals(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return value;
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function makeFloatingCornerResizers(
  root,
  {
    getBounds,
    getMin,
    onFocus = () => {},
    onStart = () => {},
    onResize,
    onEnd = () => {},
    margin = 0,
  },
) {
  return ["nw", "ne", "sw", "se"].map((corner) => {
    const handle = el("div", {
      class: `panel-corner-resize ${corner}`,
      role: "separator",
      "aria-label": t("Resize panel"),
    });
    handle.onpointerdown = (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      onFocus();
      onStart();
      const scale = surfaceScale(root);
      const start = {
        x: e.clientX,
        y: e.clientY,
        left: root.offsetLeft,
        top: root.offsetTop,
        width: root.offsetWidth,
        height: root.offsetHeight,
      };
      const rightEdge = start.left + start.width;
      const bottomEdge = start.top + start.height;
      handle.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const bounds = getBounds();
        if (!bounds) return;
        const dx = (ev.clientX - start.x) / scale;
        const dy = (ev.clientY - start.y) / scale;
        const { minW, minH } = getMin(bounds);
        let left = start.left,
          top = start.top,
          width = start.width,
          height = start.height;
        if (corner.includes("e")) {
          const maxW = Math.max(minW, bounds.width - left - margin);
          width = Math.round(Math.max(minW, Math.min(maxW, start.width + dx)));
        } else {
          const clampedLeft = Math.max(
            margin,
            Math.min(rightEdge - minW, start.left + dx),
          );
          left = Math.round(clampedLeft);
          width = Math.round(rightEdge - left);
        }
        if (corner.includes("s")) {
          const maxH = Math.max(minH, bounds.height - top - margin);
          height = Math.round(
            Math.max(minH, Math.min(maxH, start.height + dy)),
          );
        } else {
          const clampedTop = Math.max(
            margin,
            Math.min(bottomEdge - minH, start.top + dy),
          );
          top = Math.round(clampedTop);
          height = Math.round(bottomEdge - top);
        }
        onResize({ x: left, y: top, width, height }, bounds);
      };
      const end = () => {
        onEnd();
        handle.removeEventListener("pointermove", move);
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", end, { once: true });
      handle.addEventListener("pointercancel", end, { once: true });
    };
    return handle;
  });
}

export function mountEditor(
  root,
  {
    model,
    store,
    catalog = getOperationDefinitions(),
    onMoved = () => {},
    onError = () => {},
    onDelete = () => {},
    defaultOffset = null,
    getWindowState = () => null,
    onWindowChange = () => {},
  },
) {
  const defaultPos = () => ({
    x: defaultOffset?.x ?? null,
    y: defaultOffset?.y ?? 12,
  });
  let previousFocus,
    opened = false,
    position = defaultPos(),
    size = { width: null, height: null },
    dragging = false,
    resizing = false,
    renderedLanguage,
    renderedId,
    draggedKey,
    selectedKey = null,
    openDrawer = null,
    draftKind = catalog[0]?.kind,
    draftChannelId,
    draftEffectId,
    draftSendId,
    lastSignature;

  const syncWindowState = () => {
    const saved = getWindowState?.();
    position = {
      x: Number.isFinite(saved?.x) ? saved.x : defaultPos().x,
      y: Number.isFinite(saved?.y) ? saved.y : defaultPos().y,
    };
    size = {
      width: Number.isFinite(saved?.width) ? saved.width : null,
      height: Number.isFinite(saved?.height) ? saved.height : null,
    };
  };
  const emitGeometry = () => {
    const patch = {};
    if (Number.isFinite(position.x)) patch.x = Math.round(position.x);
    if (Number.isFinite(position.y)) patch.y = Math.round(position.y);
    if (Number.isFinite(size.width)) patch.width = Math.round(size.width);
    if (Number.isFinite(size.height)) patch.height = Math.round(size.height);
    if (Object.keys(patch).length) onWindowChange(patch);
  };
  syncWindowState();

  const bringFront = () => bringFloatingToFront(root);
  root.addEventListener("pointerdown", bringFront, true);

  const safe = (action) => {
    try {
      const result = action();
      Promise.resolve(result).catch(onError);
    } catch (error) {
      onError(error);
    }
  };

  const select = (label, options, value, change, extraAttrs = {}) =>
    createDropdown({
      label,
      title: extraAttrs.title ?? label,
      className: extraAttrs.class ?? "",
      options,
      value,
      onChange: (v) => safe(() => change(v)),
    });

  function valueInput(def, value, change, label = t("Value")) {
    if (def.type === "boolean")
      return select(
        label,
        [
          ["true", t("On")],
          ["false", t("Off")],
        ],
        String(value),
        (v) => change(v === "true"),
        { class: "op-value-input" },
      );
    const displayValue =
      def.type === "number" ? formatMaxTwoDecimals(Number(value)) : value;
    const input = el("input", {
      class: "op-value-input",
      type: def.type === "number" ? "number" : "text",
      value: displayValue,
      min: def.min,
      max: def.max,
      step: def.step && def.step >= 0.01 ? def.step : 0.01,
      title: label,
      "aria-label": label,
    });
    const commit = () =>
      safe(() =>
        change(
          def.type === "number"
            ? formatMaxTwoDecimals(Number(input.value))
            : input.value,
        ),
      );
    input.oninput = () => {
      if (def.type !== "number" || (input.value !== "" && input.validity.valid))
        commit();
    };
    input.onchange = commit;
    return input;
  }

  function multiplierInput(value, change, label = t("Multiplier")) {
    const input = el("input", {
      class: "op-value-input multiplier-input",
      type: "number",
      value: formatMaxTwoDecimals(Number(value)),
      min: -1000,
      max: 1000,
      step: 0.01,
      title: label,
      "aria-label": label,
    });
    const commit = () => {
      if (input.value === "" || !input.validity.valid) return;
      const parsed = formatMaxTwoDecimals(Number(input.value));
      if (Number.isFinite(parsed)) safe(() => change(parsed));
    };
    input.oninput = commit;
    input.onchange = () => {
      if (input.value === "" || !input.validity.valid) {
        input.value = String(formatMaxTwoDecimals(Number(value)));
        return;
      }
      const parsed = formatMaxTwoDecimals(Number(input.value));
      input.value = String(parsed);
      commit();
    };
    return input;
  }

  const TRANSPORT_TRACK = "__transport__";

  function buildPicker(container) {
    function picker() {
      container.replaceChildren();
      const state = store.getState(),
        { link, linkChannelId, button } = model.getState(),
        isRelativeLink = link && button?.type === "relative",
        defs = link
          ? catalog.filter((d) =>
              isRelativeLink
                ? isRealValuedLinkKind(d.kind)
                : d.kind !== "channel.recording",
            )
          : catalog;
      const channels = [...state.channels.values()];
      const hasTransport = defs.some((d) => d.scope === "transport");
      if (
        draftChannelId !== TRANSPORT_TRACK &&
        !state.channels.has(draftChannelId)
      ) {
        draftChannelId =
          (link && state.channels.has(linkChannelId)
            ? linkChannelId
            : channels[0]?.id) ?? (hasTransport ? TRANSPORT_TRACK : undefined);
      }
      if (draftChannelId === TRANSPORT_TRACK && !hasTransport) {
        draftChannelId = channels[0]?.id;
      }

      const trackOptions = channels.map((c) => [
        c.id,
        c.icon ? `${c.icon} ${c.name}` : c.name,
      ]);
      if (hasTransport) trackOptions.push([TRANSPORT_TRACK, t("Transport")]);

      container.append(
        select(
          t("Channel"),
          trackOptions,
          draftChannelId,
          (v) => {
            draftChannelId = v;
            draftEffectId = undefined;
            draftSendId = undefined;
            picker();
          },
          { class: "adder-select adder-ch" },
        ),
      );

      const isTransport = draftChannelId === TRANSPORT_TRACK;
      const paramDefs = isTransport
        ? defs.filter((d) => d.scope === "transport")
        : defs.filter((d) => d.scope !== "transport");
      if (!paramDefs.some((d) => d.kind === draftKind)) {
        draftKind =
          paramDefs.find((d) => d.kind === "channel.mute")?.kind ||
          paramDefs[0]?.kind;
      }
      const def = paramDefs.find((d) => d.kind === draftKind) || defs[0];
      container.append(
        select(
          t("Operation"),
          paramDefs.map((d) => [d.kind, t(d.label)]),
          def.kind,
          (v) => {
            draftKind = v;
            picker();
          },
          { class: "adder-select adder-op" },
        ),
      );

      const op = { kind: def.kind, id: "draft" };
      if (def.scope !== "transport") op.channel = draftChannelId;
      const c = !isTransport ? state.channels.get(draftChannelId) : null;
      if (def.scope === "effect") {
        if (!c?.effects.some((e) => e.instance === draftEffectId))
          draftEffectId = c?.effects[0]?.instance;
        container.append(
          select(
            t("Effect"),
            effectDropdownOptions(model.getProject?.(), state, c),
            draftEffectId,
            (v) => {
              draftEffectId = v;
              picker();
            },
            { class: "adder-select adder-sub" },
          ),
        );
        op.instance = draftEffectId;
        if (def.kind === "effect.primary") {
          const parameters =
            c?.effects.find((e) => e.instance === draftEffectId)?.primaries ||
            [];
          op.parameter = parameters[0]?.id;
          container.append(
            el("span", { class: "adder-line-break", "aria-hidden": "true" }),
            select(
              t("Parameter"),
              parameters.map((p) => [p.id, p.name]),
              op.parameter,
              (v) => {
                op.parameter = v;
              },
              { class: "adder-select adder-sub adder-param" },
            ),
          );
        }
      }
      if (def.scope === "send") {
        const sends = (c?.sends || []).filter((s) => s.replayable !== false);
        if (!sends.some((s) => s.discriminator === draftSendId))
          draftSendId = sends[0]?.discriminator;
        const s = sends.find((s) => s.discriminator === draftSendId);
        container.append(
          select(
            t("Send"),
            sends.map((s) => [
              s.discriminator,
              state.channels.get(s.targetChannelId)?.name ||
                s.label ||
                s.targetChannelId,
            ]),
            draftSendId,
            (v) => {
              draftSendId = v;
              picker();
            },
            { class: "adder-select adder-sub" },
          ),
        );
        op.sendDiscriminator = draftSendId;
        op.sendTarget = s?.targetChannelId;
      }
      if (isRelativeLink) {
        let multiplier = 1;
        const input = multiplierInput(
          multiplier,
          (v) => {
            multiplier = v;
          },
          t("Multiplier"),
        );
        input.classList.add("adder-value");
        container.append(input);
        let valid = true;
        try {
          resolveOperation({ ...op, value: def.min }, state);
        } catch {
          valid = false;
        }
        container.append(
          iconButton(
            "plus",
            t("Add operation"),
            () =>
              safe(() =>
                model.addOperation({
                  ...op,
                  id: crypto.randomUUID(),
                  multiplier,
                }),
              ),
            {
              class: "icon-button add-op-btn settings-primary",
              disabled: !valid,
            },
          ),
        );
        return;
      }
      let value =
        def.type === "boolean" ? false : def.type === "number" ? def.min : "";
      try {
        value = readOperationValue({ ...op, value }, state);
      } catch {
        /* missing target leaves Add unavailable */
      }
      if (def.type === "number") value = formatMaxTwoDecimals(Number(value));
      const input = valueInput(
        def,
        value,
        (v) => {
          value = v;
        },
        t("New value"),
      );
      input.classList.add("adder-value");
      container.append(input);
      let valid = true;
      try {
        resolveOperation({ ...op, value }, state);
      } catch {
        valid = false;
      }
      container.append(
        iconButton(
          "plus",
          t("Add operation"),
          () =>
            safe(() =>
              model.addOperation({ ...op, id: crypto.randomUUID(), value }),
            ),
          {
            class: "icon-button add-op-btn settings-primary",
            disabled: !valid,
          },
        ),
      );
    }
    picker();
  }

  function makeInlineTimingRow(entry) {
    const state = store.getState();
    const op = entry.on || entry.off || entry.actions;
    if (!op) return el("li", { class: "operation-timing-row" });
    const canRamp = supportsRamp(op, state);
    const timeField = (key, label) => {
      const currentMs = Math.max(0, Math.round(op[key] ?? 0));
      const input = el("input", {
        class: "timing-num",
        type: "number",
        min: 0,
        step: 1,
        value: currentMs,
        title: t(label),
        "aria-label": t(label),
      });
      input.onchange = () => {
        const raw = Number(input.value);
        if (input.value !== "" && Number.isFinite(raw) && raw >= 0) {
          const ms = Math.round(raw);
          input.value = String(ms);
          safe(() => model.setTargetTiming(entry.key, { [key]: ms }));
        } else {
          input.value = String(Math.max(0, Math.round(op[key] ?? 0)));
        }
      };
      return input;
    };
    const items = [
      el("label", { class: "timing-field", title: t("Delay (ms)") }, [
        el("span", { text: t("Delay (ms)") }),
        timeField("delayMs", "Delay (ms)"),
      ]),
    ];
    if (canRamp) {
      items.push(
        el("label", { class: "timing-field", title: t("Change time (ms)") }, [
          el("span", { text: t("Time (ms)") }),
          timeField("durationMs", "Change time (ms)"),
        ]),
        el("label", { class: "timing-field timing-curve", title: t("Curve") }, [
          el("span", { text: t("Curve") }),
          select(
            t("Curve"),
            Object.keys(curves).map((id) => [id, t(id)]),
            op.curve || "linear",
            (curve) => model.setTargetTiming(entry.key, { curve }),
            { class: "timing-select" },
          ),
        ]),
      );
    }
    return el("li", { class: "operation-timing-row" }, [
      el("div", { class: "timing-line" }, items),
    ]);
  }

  function dimsFor(link) {
    return link
      ? { minW: 560, defaultW: 650, minH: 300, defaultH: 470 }
      : { minW: 400, defaultW: 460, minH: 280, defaultH: 470 };
  }

  function applyBox(rect, link) {
    const d = dimsFor(link);
    const minW = Math.min(d.minW, rect.width);
    const desiredW = size.width ?? d.defaultW;
    const width = Math.max(minW, Math.min(desiredW, rect.width));
    const defaultX = link
      ? Math.max(8, Math.round((rect.width - width) / 2))
      : Math.max(8, rect.width - width - 16);
    const x = Math.max(0, Math.min(position.x ?? defaultX, rect.width - width));
    const top = Math.max(0, Math.min(position.y, rect.height - 100));
    const maxH = Math.max(140, rect.height - top - 4);
    root.style.left = `${x}px`;
    root.style.top = `${top}px`;
    root.style.width = `${width}px`;
    root.style.maxHeight = `${maxH}px`;
    const desiredH = size.height ?? d.defaultH;
    if (desiredH !== null) {
      root.style.height = `${Math.max(Math.min(d.minH, maxH), Math.min(desiredH, maxH))}px`;
    } else {
      root.style.height = "";
    }
  }

  function render() {
    if (dragging || resizing || draggedKey || hasOpenDropdown(root)) return;
    const { button, list, recording, pages, link, linkGroups, draft } =
      model.getState();
    const active = document.activeElement;
    if (
      button &&
      button.id === renderedId &&
      renderedLanguage === getLanguage() &&
      root.contains(active) &&
      (active.tagName === "TEXTAREA" ||
        (active.tagName === "INPUT" &&
          ["text", "number"].includes(active.type)))
    )
      return;

    const allOps = button
      ? button.type === "relative"
        ? button.targets || []
        : button.type === "toggle"
          ? [...button.on, ...button.off]
          : button.actions
      : [];
    const signature = JSON.stringify([
      button,
      list,
      recording,
      pages,
      getLanguage(),
      link,
      linkGroups?.map((g) => [g.id, g.type, g.members, g.enabled !== false]),
      draft,
      openDrawer,
      selectedKey,
      [...store.getState().channels.values()].map((c) => [
        c.id,
        c.name,
        c.icon,
        c.displayColor,
        c.effects.map((e) => [
          e.instance,
          e.name,
          effectSlotNumber(model.getProject?.(), store.getState(), c.id, e.instance),
        ]),
      ]),
      allOps.map((op) => {
        try {
          const checkOp =
            button?.type === "relative"
              ? stripTargetForOp(
                  op,
                  catalog.find((d) => d.kind === op.kind)?.min ?? 0,
                )
              : op;
          resolveOperation(checkOp, store.getState());
          return describeOperation(checkOp, store.getState());
        } catch {
          return null;
        }
      }),
    ]);
    if (signature === lastSignature) return;
    lastSignature = signature;

    const preserve = renderedId === button?.id;
    if (!preserve) {
      openDrawer = null;
      selectedKey = null;
      if (link) draftChannelId = undefined;
    }
    const contentScroll = preserve
      ? root.querySelector(".editor-content")?.scrollTop || 0
      : 0;
    const opListScroll = preserve
      ? root.querySelector(".operation-list")?.scrollTop || 0
      : 0;
    const sidebarScroll = preserve
      ? root.querySelector(".split-sidebar-list")?.scrollTop || 0
      : 0;
    renderedId = button?.id;
    renderedLanguage = getLanguage();
    root.replaceChildren();
    root.hidden = !button;
    if (!button) {
      if (opened) {
        opened = false;
        openDrawer = null;
        selectedKey = null;
        previousFocus?.focus?.();
      }
      return;
    }
    if (!opened) {
      previousFocus = document.activeElement;
      opened = true;
      bringFront();
    } else if (!preserve) {
      bringFront();
    }
    root.classList.toggle("is-link-setup", link);

    const rect = {
        width: root.parentElement.clientWidth,
        height: root.parentElement.clientHeight,
      },
      scale = surfaceScale(root);
    applyBox(rect, link);

    const header = el("header", { class: "editor-header" }, [
      el("strong", { text: t(link ? "Link setup" : "Button editor") }),
      iconButton(
        "close",
        t(link ? "Close link setup" : "Close button editor"),
        () => model.close(),
      ),
    ]);
    header.onpointerdown = (e) => {
      if (e.button !== 0 || e.target.closest("button")) return;
      e.preventDefault();
      bringFront();
      dragging = true;
      const start = {
        x: e.clientX,
        y: e.clientY,
        left: root.offsetLeft,
        top: root.offsetTop,
      };
      header.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const curRect = {
          width: root.parentElement.clientWidth,
          height: root.parentElement.clientHeight,
        };
        position = {
          x: Math.max(
            0,
            Math.min(
              curRect.width - root.offsetWidth,
              start.left + (ev.clientX - start.x) / scale,
            ),
          ),
          y: Math.max(
            0,
            Math.min(
              curRect.height - 100,
              start.top + (ev.clientY - start.y) / scale,
            ),
          ),
        };
        applyBox(curRect, link);
      };
      const end = () => {
        dragging = false;
        header.removeEventListener("pointermove", move);
        emitGeometry();
      };
      header.addEventListener("pointermove", move);
      header.addEventListener("pointerup", end, { once: true });
      header.addEventListener("pointercancel", end, { once: true });
    };

    const content = el("div", { class: "editor-content" });
    let bodyContainer = content;

    if (link) {
      const split = el("div", { class: "split-layout" });
      const sidebar = el("div", { class: "split-sidebar" });
      renderLinkSidebar(sidebar, model, store.getState(), safe);
      const detail = el("div", { class: "split-detail" }, [content]);
      split.append(sidebar, detail);
      bodyContainer = split;

      if (draft) {
        renderLinkDraft(content, model, safe);
        const draftFooter = el("footer", { class: "editor-footer" }, [
          el("div", { class: "editor-footer-actions" }, [
            el("button", {
              type: "button",
              text: t("Cancel"),
              onClick: () => model.close(),
            }),
            el("button", {
              type: "button",
              class: "settings-primary",
              text: t("OK"),
              onClick: () => safe(() => model.commit()),
            }),
          ]),
        ]);
        root.append(
          header,
          bodyContainer,
          draftFooter,
          ...makeResizeHandles(link),
        );
        return;
      }
      const hasRows =
        button.type === "relative"
          ? (button.targets?.length || 0) > 0
          : (button.on?.length || 0) > 0 || (button.off?.length || 0) > 0;
      const groupEnabled = button.enabled !== false;
      const enableSwitch = el("button", {
        type: "button",
        class: "enable-switch",
        role: "switch",
        "aria-checked": String(groupEnabled),
        title: t(groupEnabled ? "Disable link group" : "Enable link group"),
        "aria-label": t(
          groupEnabled ? "Disable link group" : "Enable link group",
        ),
        onClick: () =>
          safe(() => model.setGroupEnabled(button.id, !groupEnabled)),
      });
      const linkTypeGroup = el(
        "div",
        {
          class: "btn-group link-type-group",
          role: "group",
          "aria-label": t("Link type"),
        },
        [
          ["toggle", "State link"],
          ["relative", "Value link"],
        ].map(([v, labelText]) =>
          el("button", {
            type: "button",
            class: button.type === v ? "selected" : "",
            "aria-pressed": button.type === v,
            disabled: hasRows && button.type !== v,
            title:
              hasRows && button.type !== v
                ? t("Remove existing actions before changing link type")
                : t(labelText),
            text: t(labelText),
            onClick: () => safe(() => model.setField("type", v)),
          }),
        ),
      );
      content.append(
        el("div", { class: "link-type-row" }, [enableSwitch, linkTypeGroup]),
      );
    } else {
      // Appearance row: [Emoji trigger] [Text input] [Color swatch trigger]
      const currentEmoji = button.emojiId ? buttonIcons[button.emojiId] : null;
      const emojiBtn = el(
        "button",
        {
          type: "button",
          class: `appearance-trigger emoji-trigger${openDrawer === "emoji" ? " selected" : ""}${!currentEmoji && !button.icon ? " is-empty" : ""}`,
          title: t("Button emoji"),
          "aria-label": t("Button emoji"),
          "aria-expanded": openDrawer === "emoji",
          text: currentEmoji ?? undefined,
          onClick: () => {
            openDrawer = openDrawer === "emoji" ? null : "emoji";
            render();
          },
        },
        currentEmoji ? [] : icon("faceSmile"),
      );
      const text = el("textarea", {
        rows: 1,
        value: button.text,
        placeholder: t("Button text"),
        "aria-label": t("Button text"),
      });
      text.oninput = () => safe(() => model.setField("text", text.value));

      const colorBtn = el(
        "button",
        {
          type: "button",
          class: `appearance-trigger color-trigger${openDrawer === "color" ? " selected" : ""}${button.color ? " has-color" : ""}`,
          title: t("Button color"),
          "aria-label": t("Button color"),
          "aria-expanded": openDrawer === "color",
          onClick: () => {
            openDrawer = openDrawer === "color" ? null : "color";
            render();
          },
        },
        el("span", { class: "color-dot" }),
      );
      if (button.color)
        colorBtn.querySelector(".color-dot").style.background = button.color;

      content.append(
        el("div", { class: "appearance-row" }, [emojiBtn, text, colorBtn]),
      );

      if (openDrawer === "emoji") {
        const grid = el("div", {
          class: "emoji-grid",
          role: "listbox",
          "aria-label": t("Emoji icons"),
        });
        for (const [id, glyph] of Object.entries(buttonIcons)) {
          grid.append(
            el("button", {
              type: "button",
              class: `emoji-cell${button.emojiId === id ? " selected" : ""}`,
              text: glyph,
              title: t(id),
              "aria-label": t(id),
              "aria-selected": button.emojiId === id,
              onClick: () => {
                safe(() => model.setField("emojiId", id));
                openDrawer = null;
                render();
              },
            }),
          );
        }
        const drawerBar = el("div", { class: "drawer-bar" }, [
          el("span", { class: "drawer-title", text: t("Emoji icons") }),
          el("button", {
            type: "button",
            class: "drawer-clear-btn",
            text: t("None"),
            disabled: !button.emojiId && !button.icon,
            onClick: () => {
              safe(() => model.setField("emojiId", null));
              openDrawer = null;
              render();
            },
          }),
        ]);
        content.append(
          el("div", { class: "editor-drawer emoji-drawer" }, [drawerBar, grid]),
        );
      }

      if (openDrawer === "color") {
        const swatches = el("div", { class: "color-swatches" });
        for (const hex of COLOR_SWATCHES) {
          const swatch = el("button", {
            type: "button",
            class: `color-swatch${button.color?.toLowerCase() === hex ? " selected" : ""}`,
            title: hex,
            "aria-label": hex,
            onClick: () => safe(() => model.setField("color", hex)),
          });
          swatch.style.backgroundColor = hex;
          swatches.append(swatch);
        }
        const nativeColor = el("input", {
          type: "color",
          class: "color-custom-input",
          value: button.color ?? "#38b9ec",
          title: t("Custom color"),
          "aria-label": t("Custom color"),
        });
        nativeColor.onchange = () =>
          safe(() => model.setField("color", nativeColor.value));
        const colorFooter = el("div", { class: "drawer-bar color-drawer-footer" }, [
          el("label", { class: "color-custom-label" }, [
            nativeColor,
            el("span", { text: t("Custom color") }),
          ]),
          el("button", {
            type: "button",
            class: "drawer-clear-btn",
            text: t("Reset color"),
            disabled: !button.color,
            onClick: () => safe(() => model.setField("color", null)),
          }),
        ]);
        content.append(
          el("div", { class: "editor-drawer color-drawer" }, [
            swatches,
            colorFooter,
          ]),
        );
      }

      // Segmented button groups for Behavior & Display
      const behaviorGroup = el(
        "div",
        {
          class: "btn-group",
          role: "group",
          "aria-label": t("Button behavior"),
        },
        [
          ["normal", "Normal"],
          ["toggle", "Toggle"],
        ].map(([v, labelText]) =>
          el("button", {
            type: "button",
            class: button.type === v ? "selected" : "",
            "aria-pressed": button.type === v,
            text: t(labelText),
            onClick: () => safe(() => model.setField("type", v)),
          }),
        ),
      );
      const displayGroup = el(
        "div",
        {
          class: "btn-group",
          role: "group",
          "aria-label": t("Button display"),
        },
        [
          ["text", "Text"],
          ["icon", "Icon"],
          ["icon-and-text", "Icon + text"],
        ].map(([v, labelText]) =>
          el("button", {
            type: "button",
            class: button.display === v ? "selected" : "",
            "aria-pressed": button.display === v,
            text: t(labelText),
            onClick: () => safe(() => model.setField("display", v)),
          }),
        ),
      );

      content.append(
        el("div", { class: "option-groups-row" }, [behaviorGroup, displayGroup]),
      );
    }

    const isToggle = button.type === "toggle";
    const isRelative = link && button.type === "relative";

    // Record bar: Record changes + Auto-pair (NO On/Off switch!)
    const recordBtn = el("button", {
      type: "button",
      class: `record-control${recording ? " recording" : ""}`,
      text: recording ? t("Stop recording") : t("Record changes"),
      "aria-pressed": recording,
      onClick: () => safe(() => model.setRecording(!recording)),
    });
    const recordBarChildren = [recordBtn];
    if (isToggle) {
      const check = el("input", {
        type: "checkbox",
        checked: button.autoGenerateOpposite,
        onChange: (e) =>
          safe(() => model.setField("autoGenerateOpposite", e.target.checked)),
      });
      recordBarChildren.push(
        el(
          "label",
          {
            class: "check-field autopair-field",
            title: t("Auto-pair opposite values"),
          },
          [check, el("span", { text: t("Auto-pair") })],
        ),
      );
    }
    content.append(el("div", { class: "record-bar" }, recordBarChildren));

    // Unified Action Table (scrollable list, right trash, drag spacer cue, click to expand timing row below!)
    const entries = [];
    if (isRelative) {
      for (const op of button.targets || []) {
        entries.push({ key: operationKey(op), target: op });
      }
    } else if (isToggle) {
      const byKey = new Map();
      for (const op of button.on) {
        const key = operationKey(op);
        const item = { key, on: op, off: null };
        byKey.set(key, item);
        entries.push(item);
      }
      for (const op of button.off) {
        const key = operationKey(op);
        let item = byKey.get(key);
        if (!item) {
          item = { key, on: null, off: op };
          byKey.set(key, item);
          entries.push(item);
        } else item.off = op;
      }
    } else {
      for (const op of button.actions) {
        entries.push({ key: operationKey(op), actions: op });
      }
    }
    if (isRelative || (selectedKey && !entries.some((e) => e.key === selectedKey)))
      selectedKey = null;

    const listBox = el("div", {
      class: `action-table${isToggle ? " is-toggle" : ""}${isRelative ? " is-relative" : ""}`,
    });
    const headings = el(
      "div",
      { class: "action-headings" },
      isToggle
        ? [
            el("span", { text: t("Action") }),
            el("span", { text: t("On") }),
            el("span", { text: t("Off") }),
            el("span", { text: "" }),
          ]
        : [
            el("span", { text: t("Action") }),
            el("span", { text: t(isRelative ? "Multiplier" : "Target") }),
            el("span", { text: "" }),
          ],
    );
    const operations = el("ol", { class: "operation-list" });
    const state = store.getState();

    if (!entries.length) {
      operations.append(
        el("li", { class: "operation-empty", text: t("No actions yet") }),
      );
    }

    const clearDropCues = () => {
      operations
        .querySelectorAll(".drop-before,.drop-after")
        .forEach((n) => n.classList.remove("drop-before", "drop-after"));
    };

    const proj = model.getProject?.();
    for (const [index, entry] of entries.entries()) {
      const sampleOp = entry.target || entry.on || entry.off || entry.actions;
      const def = catalog.find((d) => d.kind === sampleOp.kind);
      let missing = false;
      try {
        resolveOperation(
          isRelative ? stripTargetForOp(sampleOp, def?.min ?? 0) : sampleOp,
          state,
        );
      } catch {
        missing = true;
      }
      const slotNum =
        sampleOp.channel && sampleOp.instance && !missing
          ? effectSlotNumber(proj, state, sampleOp.channel, sampleOp.instance)
          : 0;
      const desc =
        describeOperation(sampleOp, state) +
        (slotNum > 0 ? " · " + t("Slot {n}", { n: slotNum }) : "");
      const isSelected = selectedKey === entry.key;
      const row = el("li", {
        class: `operation-row${missing ? " missing" : ""}${isSelected ? " is-selected" : ""}`,
        "data-target-key": entry.key,
        "data-entry-index": index,
      });

      const labelNode = buildActionLabel({
        op: sampleOp,
        def,
        project: proj,
        state,
        title: desc,
      });
      row.append(labelNode);
      const ghostSourceNode = labelNode;

      const renderCell = (op, side, otherOp) => {
        if (op) {
          return def
            ? valueInput(
                def,
                op.value,
                (v) => model.editOperation(op.id, v, side),
                `${t(side === "on" ? "On" : side === "off" ? "Off" : "Operation value")} · ${desc}`,
              )
            : el("span", { text: String(op.value) });
        }
        return el(
          "button",
          {
            type: "button",
            class: "add-side-btn",
            title: t(side === "on" ? "Add to On" : "Add to Off"),
            "aria-label": t(side === "on" ? "Add to On" : "Add to Off"),
            onClick: () => {
              const { id, origin, pairId, ...base } = otherOp;
              const nextVal =
                typeof otherOp.value === "boolean"
                  ? !otherOp.value
                  : otherOp.value;
              safe(() =>
                model.addOperation(
                  { ...base, id: crypto.randomUUID(), value: nextVal },
                  otherOp.value,
                  side,
                ),
              );
            },
          },
          icon("plus"),
        );
      };

      if (isRelative) {
        row.append(
          multiplierInput(
            entry.target.multiplier,
            (v) => model.editOperation(entry.target.id, v, "targets"),
            `${t("Multiplier")} · ${desc}`,
          ),
        );
      } else if (isToggle) {
        row.append(
          renderCell(entry.on, "on", entry.off),
          renderCell(entry.off, "off", entry.on),
        );
      } else {
        row.append(renderCell(entry.actions, "actions", null));
      }

      row.append(
        iconButton(
          "trash",
          t("Remove operation"),
          (e) => {
            e.stopPropagation();
            if (selectedKey === entry.key) selectedKey = null;
            safe(() => model.removeTarget(entry.key));
          },
          { class: "icon-button danger-icon-btn row-trash-btn" },
        ),
      );

      // Pointer-based drag-and-drop (keeps exact UI scale & clean single drop spacer!) + click-to-toggle inline timing row
      row.onpointerdown = (e) => {
        if (e.button !== 0 || e.target.closest("input,select,button")) return;
        const startX = e.clientX,
          startY = e.clientY;
        const pScale = surfaceScale(root);
        let activeDrag = false,
          ghost = null,
          dropTarget = null;
        row.setPointerCapture(e.pointerId);

        const updateGhost = (ev) => {
          if (!ghost) return;
          const rootRect = root.getBoundingClientRect();
          const gx = (ev.clientX - rootRect.left) / pScale - 16;
          const gy = (ev.clientY - rootRect.top) / pScale - 16;
          ghost.style.left = `${Math.max(6, Math.min(root.offsetWidth - 120, gx))}px`;
          ghost.style.top = `${Math.max(6, Math.min(root.offsetHeight - 34, gy))}px`;
        };

        const onMove = (ev) => {
          if (!activeDrag) {
            if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return;
            activeDrag = true;
            draggedKey = entry.key;
            row.classList.add("is-dragging");
            ghost = el("div", { class: "operation-drag-ghost" }, [
              ghostSourceNode.cloneNode(true),
            ]);
            ghost.style.maxWidth = `${Math.max(120, row.offsetWidth - 20)}px`;
            root.append(ghost);
          }
          updateGhost(ev);
          clearDropCues();
          dropTarget = null;
          const rows = [...operations.querySelectorAll(".operation-row")];
          for (const candidate of rows) {
            const cKey = candidate.dataset.targetKey;
            if (cKey === entry.key) continue;
            const b = candidate.getBoundingClientRect();
            if (ev.clientY >= b.top - 4 && ev.clientY <= b.bottom + 4) {
              const after = ev.clientY >= b.top + b.height / 2;
              candidate.classList.add(after ? "drop-after" : "drop-before");
              dropTarget = {
                index: Number(candidate.dataset.entryIndex),
                after,
              };
              break;
            }
          }
          if (!dropTarget && rows.length) {
            const first = rows[0],
              last = rows[rows.length - 1];
            const firstB = first.getBoundingClientRect(),
              lastB = last.getBoundingClientRect();
            if (ev.clientY < firstB.top && first.dataset.targetKey !== entry.key) {
              first.classList.add("drop-before");
              dropTarget = {
                index: Number(first.dataset.entryIndex),
                after: false,
              };
            } else if (
              ev.clientY > lastB.bottom &&
              last.dataset.targetKey !== entry.key
            ) {
              last.classList.add("drop-after");
              dropTarget = {
                index: Number(last.dataset.entryIndex),
                after: true,
              };
            }
          }
        };

        const cleanup = (ev) => {
          row.removeEventListener("pointermove", onMove);
          row.removeEventListener("pointerup", onUp);
          row.removeEventListener("pointercancel", cleanup);
          if (row.hasPointerCapture(e.pointerId))
            row.releasePointerCapture(e.pointerId);
          ghost?.remove();
          ghost = null;
          row.classList.remove("is-dragging");
          clearDropCues();
          const wasDrag = activeDrag;
          draggedKey = undefined;
          if (!wasDrag && ev.type === "pointerup") {
            if (!isRelative) {
              selectedKey = selectedKey === entry.key ? null : entry.key;
              render();
            }
            return;
          }
          if (wasDrag && ev.type === "pointerup" && dropTarget) {
            let to = dropTarget.after ? dropTarget.index + 1 : dropTarget.index;
            if (index < to) to -= 1;
            to = Math.max(0, Math.min(entries.length - 1, to));
            if (to !== index) {
              safe(() => model.moveTargetTo(entry.key, to));
              return;
            }
          }
          if (wasDrag) render();
        };
        const onUp = (ev) => cleanup(ev);
        row.addEventListener("pointermove", onMove);
        row.addEventListener("pointerup", onUp, { once: true });
        row.addEventListener("pointercancel", cleanup, { once: true });
      };

      operations.append(row);
      if (isSelected) {
        operations.append(makeInlineTimingRow(entry));
      }
    }

    listBox.append(headings, operations);
    content.append(listBox);

    // Single-line compact Add Operation bar with + icon button
    const picker = el("div", { class: "operation-adder" });
    buildPicker(picker);
    content.append(picker);

    // Footer (Button Editor has Delete button + Done; Link Setup has Delete all link groups + Done)
    const deleteBtn = !link
      ? el(
          "button",
          {
            type: "button",
            class: "danger-text footer-delete-btn",
            onClick: () => onDelete(button.id),
          },
          [icon("trash"), el("span", { text: t("Delete button") })],
        )
      : linkGroups.length
        ? el(
            "button",
            {
              type: "button",
              class: "danger-text footer-delete-btn footer-delete-all-links",
              onClick: () => safe(() => model.deleteAllGroups()),
            },
            [icon("trash"), el("span", { text: t("Delete all link groups") })],
          )
        : null;
    const footer = el("footer", { class: "editor-footer" }, [
      deleteBtn,
      el("div", { class: "editor-footer-actions" }, [
        el("button", {
          type: "button",
          text: t("Cancel"),
          onClick: () => model.close(),
        }),
        el("button", {
          type: "button",
          class: "settings-primary",
          text: t("OK"),
          onClick: () =>
            safe(() => {
              const result = model.commit();
              if (result?.movedPageId) onMoved(result.movedPageId);
            }),
        }),
      ]),
    ]);

    root.append(header, bodyContainer, footer, ...makeResizeHandles(link));
    content.scrollTop = contentScroll;
    operations.scrollTop = opListScroll;
    const sb = root.querySelector(".split-sidebar-list");
    if (sb) sb.scrollTop = sidebarScroll;
  }

  function makeResizeHandles(link) {
    return makeFloatingCornerResizers(root, {
      getBounds: () =>
        root.parentElement
          ? {
              width: root.parentElement.clientWidth,
              height: root.parentElement.clientHeight,
            }
          : null,
      getMin: (curRect) => {
        const d = dimsFor(link);
        return {
          minW: Math.min(d.minW, curRect.width),
          minH: Math.min(d.minH, Math.max(140, curRect.height - 8)),
        };
      },
      onFocus: bringFront,
      onStart: () => {
        resizing = true;
      },
      onResize: ({ x, y, width, height }, curRect) => {
        position = { x, y };
        size = { width, height };
        applyBox(curRect, link);
      },
      onEnd: () => {
        resizing = false;
        emitGeometry();
      },
      margin: 4,
    });
  }

  const escape = (e) => {
    if (e.key === "Escape" && opened) {
      e.stopPropagation();
      if (openDrawer) {
        openDrawer = null;
        render();
      } else {
        model.close();
      }
    }
  };
  root.addEventListener("keydown", escape);

  return {
    render,
    bringToFront: bringFront,
    syncWindowState,
    dispose() {
      root.removeEventListener("pointerdown", bringFront, true);
      root.removeEventListener("keydown", escape);
      root.replaceChildren();
    },
  };
}
