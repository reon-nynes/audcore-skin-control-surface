import {
  mixerItems,
  formatSendLevel,
  linkGroups,
  channelShortcut,
  fxDelay,
} from "./presentation.mjs";
import { windowDragHandler } from "../ui/window-drag.mjs";
import { t } from "../ui/i18n.mjs";
import { el, icon, iconButton, surfaceScale } from "../ui/dom.mjs";
import { createMixerDrag } from "./drag.mjs";
import { createMixerActions } from "./actions.mjs";
import {
  sendLevelFillFraction,
  effectAcceptsSidechain,
  connectedSidechainInstances,
  receivingSidechainInstances,
  connectedSignalChainChannels,
  canAddSendRoute,
  createRoutingOverlay,
} from "./routing.mjs";
import {
  normalizeMeters,
  meterFraction,
  stepPeakHold,
} from "./meters.mjs";
import { createEpochGuard } from "../host/store.mjs";
import { effectMenuExpectation } from "../operations/history.mjs";
export function mountMixer(
  root,
  {
    store,
    getProject,
    editProject,
    adapter,
    runHistoryEdit,
    beginHistoryGesture,
    onError = () => {},
    onEditSpacer = () => {},
    getGeneration = () => 0,
  },
) {
  const controls = new Map();
  root.onpointerdown = windowDragHandler(
    adapter,
    ".mixer,.channel-strip,.channel-routing,.fx-list,.fx-content,.fx-virtual,.fx-empty,.fx-delay,.send-list,.send-content,.send-virtual,.send-empty,.mixer-spacer",
    onError,
  );
  let dragging = false;
  const epochGuard = createEpochGuard(store);
  const clipped = new Set();
  const peakHolds = new Map();
  let levels = new Map(),
    meterEpoch,
    meterGeneration,
    meterFrame;
  function syncMeterContext(state) {
    const generation = getGeneration();
    if (
      state.epoch !== meterEpoch ||
      generation !== meterGeneration ||
      !state.ready
    ) {
      levels.clear();
      clipped.clear();
      peakHolds.clear();
      meterEpoch = state.epoch;
      meterGeneration = generation;
    }
  }
  function paintLevel(node, value) {
    node.setAttribute(
      "aria-valuenow",
      String(value > 0 ? Math.max(-60, Math.min(12, 20 * Math.log10(value))) : -60),
    );
  }
  function scheduleMeters() {
    if (disposed || meterFrame) return;
    meterFrame = requestAnimationFrame(() => {
      meterFrame = undefined;
      paintMeters();
    });
  }
  function paintMeters() {
    syncMeterContext(store.getState());
    const now = performance.now();
    let keepAnimating = false;
    for (const [id, { lanes, clip }] of controls) {
      const level = levels.get(id);
      for (const { node, rmsFill, peakCap, rmsField, peakField } of lanes) {
        const rmsVal = level?.[rmsField] ?? 0;
        const peakVal = level?.[peakField] ?? 0;
        const rmsFrac = meterFraction(rmsVal);
        const holdKey = `${id}:${peakField}`;
        const hold = stepPeakHold(peakHolds.get(holdKey), peakVal, rmsFrac, now);
        if (hold.level > 0) peakHolds.set(holdKey, hold);
        else peakHolds.delete(holdKey);
        if (hold.level > Math.max(meterFraction(peakVal), rmsFrac))
          keepAnimating = true;
        node.dataset.rms = String(rmsVal);
        node.dataset.peak = String(peakVal);
        node.dataset.peakHold = String(hold.level);
        rmsFill.style.height = `${100 * rmsFrac}%`;
        rmsFill.classList.toggle("clipping", rmsVal >= 1);
        peakCap.hidden = hold.level === 0;
        peakCap.style.setProperty("--peak-hold", `${100 * hold.level}%`);
        peakCap.classList.toggle("clipping", hold.clipping);
        node.classList.toggle("clipping", peakVal >= 1 || hold.clipping);
        paintLevel(node, rmsVal);
      }
      clip.hidden = !clipped.has(id);
    }
    if (keepAnimating) scheduleMeters();
  }
  function updateMeters(frame) {
    const state = store.getState();
    syncMeterContext(state);
    levels = normalizeMeters(frame, state);
    // Keep a peak even if a quieter frame replaces it before the next paint.
    for (const [id, { peak, peakL, peakR }] of levels)
      if (Math.max(peak, peakL, peakR) >= 1) clipped.add(id);
    scheduleMeters();
  }
  let disposed = false,
    gesture = false,
    liveEdit,
    lastFaderTap = null,
    suppressFaderDblclickUntil = 0;
  const safe = (action) => {
    try {
      return Promise.resolve(
        typeof action === "function" ? action() : action,
      ).catch(onError);
    } catch (error) {
      onError(error);
      return Promise.resolve();
    }
  };
  const send = (op) =>
    safe(() =>
      runHistoryEdit((edit) => edit.operation({ ...op, id: "mixer" })),
    );
  const menu = (kind, target, node) => {
    const anchor = node.getBoundingClientRect();
    const open = () => adapter.openMenu(kind, { target, anchor });
    return safe(() =>
      kind === "Effect"
        ? runHistoryEdit((edit) =>
            edit.native(effectMenuExpectation(target), open),
          )
        : open(),
    );
  };
  const actions = createMixerActions({
    store,
    adapter,
    getProject,
    editProject,
    getGeneration,
    runEdit: runHistoryEdit,
  });
  const routingOverlay = createRoutingOverlay(root, {
    getState: () => store.getState(),
    getScale: () => surfaceScale(root),
  });
  const drag = createMixerDrag(root, {
    onError,
    onActive(value) {
      dragging = value;
      root.setAttribute("aria-busy", String(value));
      if (value) routingOverlay.clear();
      else render();
    },
    onDrop: (payload, target) =>
      payload.kind === "send-create"
        ? actions.createSend(payload, target)
        : actions.drop(payload, target),
    onKeyboard: actions.keyboard,
    canDrop: actions.canDrop,
    canAddSend: (payload, target) => {
      const state = store.getState();
      return (
        state.ready &&
        state.epoch === payload.epoch &&
        getGeneration() === payload.generation &&
        canAddSendRoute(state, payload.channel, target)
      );
    },
  });
  const removals = new Set();
  const insertLabel = (kind) =>
    kind === "effect" ? "Insert effect here" : "Insert send here";
  function bindInsert(row, payload, edge = false) {
    const add = iconButton("plus", insertLabel(payload.kind), () => {}, {
      class: `slot-insert ${payload.kind === "effect" ? "above" : "below"}${edge ? " edge" : ""}`,
    });
    if (payload.kind === "send") {
      drag.bind(add, { ...payload, kind: "send-create" });
    } else {
      add.onpointerdown = (e) => {
        e.preventDefault();
        e.stopPropagation();
      };
    }
    add.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      insertAt(payload, row);
    };
    row.append(add);
  }
  function insertAt(payload, anchor) {
    const bounds = anchor.getBoundingClientRect();
    safe(() => actions.insert(payload, bounds));
  }
  function addSlotButton(payload, virtual) {
    const effect = payload.kind === "effect";
    const button = iconButton(
      "plus",
      effect ? "Add effect" : "Add send",
      (e) => insertAt(payload, e.currentTarget),
      {
        class: effect ? "add-effect" : "add-send",
        // Only real slots can receive Tab focus; the extras may be clipped.
        tabIndex: virtual ? -1 : 0,
      },
    );
    if (!effect) drag.bind(button, { ...payload, kind: "send-create" });
    return button;
  }
  const bypassDots = new WeakMap();
  let paint;
  function bindBypass(node, target, current, apply) {
    bypassDots.set(node, { ...target, apply });
    node.onclick = (event) => {
      // Mouse clicks are handled on pointerdown/up. Keep keyboard and touch activation.
      if (!event.detail || ["touch", "pen"].includes(event.pointerType))
        safe(() => runHistoryEdit((edit) => apply(!current, edit)));
    };
    node.onpointerdown = (event) => {
      if (
        event.pointerType !== "mouse" ||
        event.button !== 0 ||
        event.altKey ||
        node.disabled ||
        paint ||
        gesture ||
        dragging
      )
        return;
      event.preventDefault();
      node.focus({ preventScroll: true });
      const { channel } = target;
      const value = !current;
      const valid = epochGuard.capture();
      const generation = getGeneration();
      const seen = new Map();
      const listeners = new AbortController();
      const options = { signal: listeners.signal };
      let x = event.clientX,
        y = event.clientY;
      const visit = (dot) => {
        const entry = bypassDots.get(dot);
        if (
          !entry ||
          dot.disabled ||
          entry.channel !== channel ||
          seen.has(entry.id)
        )
          return;
        seen.set(entry.id, entry);
        dot.classList.toggle("bypassed", value);
        dot.setAttribute("aria-pressed", String(entry.send ? !value : value));
        if (entry.send) dot.parentElement.classList.toggle("inactive", value);
      };
      const trace = (event) => {
        const steps = Math.max(
          1,
          Math.ceil(Math.hypot(event.clientX - x, event.clientY - y) / 5),
        );
        for (let i = 1; i <= steps; i++)
          visit(
            root.ownerDocument.elementFromPoint(
              x + ((event.clientX - x) * i) / steps,
              y + ((event.clientY - y) * i) / steps,
            ),
          );
        x = event.clientX;
        y = event.clientY;
      };
      const finish = (commit) => {
        listeners.abort();
        if (!commit || !valid() || getGeneration() !== generation) {
          paint = undefined;
          render();
          return;
        }
        safe(() =>
          runHistoryEdit(async (edit) => {
            for (const entry of seen.values()) {
              if (!valid() || getGeneration() !== generation) return;
              edit.check();
              await entry.apply(value, edit);
            }
          }),
        ).finally(() => {
          // Let the host-state frame redraw instead of replacing the dots
          // immediately under the pointer and then replacing them again.
          paint = undefined;
          requestAnimationFrame(() => {
            if (node.isConnected) render();
          });
        });
      };
      paint = () => finish(false);
      node.setPointerCapture(event.pointerId);
      node.addEventListener("lostpointercapture", paint, options);
      visit(node);
      window.addEventListener(
        "pointermove",
        (e) => {
          if (e.pointerId !== event.pointerId) return;
          if (!(e.buttons & 1)) finish(true);
          else trace(e);
        },
        options,
      );
      window.addEventListener(
        "pointerup",
        (e) => {
          if (e.pointerId !== event.pointerId || e.button !== 0) return;
          trace(e);
          finish(true);
        },
        options,
      );
      window.addEventListener(
        "pointercancel",
        (e) => {
          if (e.pointerId === event.pointerId) finish(false);
        },
        options,
      );
      window.addEventListener("blur", () => finish(false), options);
    };
  }
  function bindDelete(row, payload) {
    row.addEventListener(
      "pointerdown",
      (e) => {
        if (e.button === 0 && e.altKey) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      true,
    );
    row.addEventListener(
      "dblclick",
      (e) => {
        if (e.altKey) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      true,
    );
    row.addEventListener(
      "click",
      (e) => {
        if (!e.altKey || e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const key = `${payload.kind}:${payload.channel}:${payload.id}`;
        if (removals.has(key)) return;
        removals.add(key);
        safe(() => actions.remove(payload)).finally(() => {
          removals.delete(key);
          render();
        });
      },
      true,
    );
  }
  function bindDivider(node, routing) {
    const save = (ratio) =>
      editProject((p) => ({ ...p, mixer: { ...p.mixer, fxRatio: ratio } }));
    node.onkeydown = (e) => {
      if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
      e.preventDefault();
      save(
        Math.max(
          0.1,
          Math.min(
            0.9,
            e.key === "Home"
              ? 0.1
              : e.key === "End"
                ? 0.9
                : (getProject().mixer?.fxRatio ?? 0.72) +
                  (e.key === "ArrowUp" ? -0.02 : 0.02),
          ),
        ),
      );
    };
    node.onpointerdown = (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      gesture = true;
      const scale = surfaceScale(root),
        height = routing.clientHeight,
        start = e.clientY,
        initial = getProject().mixer?.fxRatio ?? 0.72;
      let ratio = initial;
      node.setPointerCapture(e.pointerId);
      const move = (ev) => {
        ratio = Math.max(
          0.1,
          Math.min(
            0.9,
            initial + (ev.clientY - start) / scale / Math.max(1, height),
          ),
        );
        root.style.setProperty("--fx-split", `${ratio * 100}%`);
      };
      const end = () => {
        node.removeEventListener("pointermove", move);
        node.removeEventListener("pointerup", end);
        node.removeEventListener("pointercancel", end);
        gesture = false;
        save(ratio);
        render();
      };
      node.addEventListener("pointermove", move);
      node.addEventListener("pointerup", end);
      node.addEventListener("pointercancel", end);
    };
  }
  function bindSendLevel(node, row, c, s) {
    const target = {
      channel: c.id,
      send: s.discriminator,
      destination: s.targetChannelId,
      routeContext: JSON.stringify([
        store.getState().raw?.graph?.backend,
        store.getState().raw?.graph?.output_device,
        store.getState().raw?.outputLabels,
      ]),
    };
    let value = s.levelDb,
      dragged = false;
    const syncFill = (db) => {
      row.style.setProperty(
        "--send-fill",
        `${(sendLevelFillFraction(db) * 100).toFixed(2)}%`,
      );
    };
    syncFill(value);
    const write = (next) => {
      value = Math.round(Math.max(-60, Math.min(6, next)) * 10) / 10;
      node.textContent = `${value.toFixed(1)} dB`;
      syncFill(value);
      const db = value;
      liveEdit
        ?.write(
          (edit) => edit.sendValue(target, "level", db),
          `send:${c.id}:${s.discriminator}`,
        )
        ?.catch(() => {});
    };
    node.onpointerdown = (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      dragged = false;
      const start = e.clientX,
        initial = value,
        scale = surfaceScale(root);
      node.setPointerCapture(e.pointerId);
      const move = (ev) => {
        if (!dragged && Math.abs(ev.clientX - start) < 3) return;
        if (!dragged) {
          dragged = true;
          begin();
          node.classList.add("dragging");
        }
        write(initial + (ev.clientX - start) / scale / 4);
      };
      const finish = () => {
        node.removeEventListener("pointermove", move);
        node.removeEventListener("pointerup", finish);
        node.removeEventListener("pointercancel", finish);
        node.removeEventListener("lostpointercapture", finish);
        node.classList.remove("dragging");
        if (dragged) end();
      };
      node.addEventListener("pointermove", move);
      node.addEventListener("pointerup", finish);
      node.addEventListener("pointercancel", finish);
      node.addEventListener("lostpointercapture", finish);
    };
    node.onclick = () => {
      if (dragged) {
        dragged = false;
        return;
      }
      const input = el("input", {
        class: "send-level-input",
        type: "number",
        min: -60,
        max: 6,
        step: 0.1,
        value: formatSendLevel(value),
        "aria-label": node.getAttribute("aria-label"),
      });
      let closed = false;
      const finish = (commit) => {
        if (closed) return;
        const parsed =
          input.value !== "" && Number.isFinite(Number(input.value))
            ? Number(formatSendLevel(Number(input.value)))
            : null;
        if (commit && (parsed === null || parsed < -60 || parsed > 6)) {
          input.reportValidity();
          return;
        }
        closed = true;
        input.remove();
        if (commit) {
          begin();
          input.value = formatSendLevel(parsed);
          write(parsed);
          end();
        } else render();
      };
      input.onpointerdown = (e) => e.stopPropagation();
      input.onkeydown = (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          finish(true);
        }
        if (e.key === "Escape") {
          e.preventDefault();
          finish(false);
        }
      };
      input.onblur = () => {
        if (
          input.value !== "" &&
          Number.isFinite(Number(input.value)) &&
          Number(input.value) >= -60.05 &&
          Number(input.value) <= 6.05
        )
          finish(true);
        else {
          closed = true;
          render();
        }
      };
      node.replaceWith(input);
      input.focus();
      input.select();
    };
    node.onkeydown = (e) => {
      if (!["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp"].includes(e.key))
        return;
      e.preventDefault();
      begin();
      write(
        value +
          (["ArrowLeft", "ArrowDown"].includes(e.key) ? -1 : 1) *
            (e.shiftKey ? 0.1 : 1),
      );
    };
    node.onkeyup = (event) => {
      if (event.key.startsWith("Arrow")) end();
    };
    node.onblur = end;
  }
  function begin() {
    if (gesture) return;
    gesture = true;
    liveEdit = beginHistoryGesture();
  }
  function end() {
    if (!liveEdit) return;
    gesture = false;
    const group = liveEdit;
    liveEdit = undefined;
    const done = group.finish();
    if (done) safe(() => done).then(render);
  }
  function render() {
    if (
      disposed ||
      gesture ||
      paint ||
      dragging ||
      root.querySelector(".send-level-input:focus")
    )
      return;
    const state = store.getState(),
      p = getProject(),
      // The flex wrappers clip spare rows without making them scrollable.
      routingBudget = Math.max(64, root.clientHeight),
      compactHeight = window.innerHeight < 380,
      stripChromeHeight = compactHeight ? 194 : 258,
      routingHeight =
        root.querySelector(".channel-routing")?.clientHeight ||
        Math.max(64, root.clientHeight - stripChromeHeight),
      fxRatio = p.mixer?.fxRatio ?? 0.72,
      sendSlotBudget = Math.max(24, (routingHeight - 5) * (1 - fxRatio));
    controls.clear();
    root.replaceChildren();
    const items = mixerItems(p, state),
      shown = items.filter((i) => i.kind === "channel").map((i) => i.channel),
      connectedSc = connectedSidechainInstances(state),
      receivingSc = receivingSidechainInstances(state);
    for (const item of items) {
      if (item.kind === "spacer") {
        const gap = el("div", {
          class: `mixer-spacer${item.alignRight ? " align-right" : ""}`,
          "data-spacer": item.spacer.id,
          "data-mixer-item": `spacer:${item.spacer.id}`,
          "data-align-right": String(item.alignRight),
        });
        gap.style.width = `${item.width}px`;
        gap.style.flexBasis = `${item.width}px`;
        const handle = iconButton("grip", t("Configure spacer"), () => {}, {
          class: "spacer-handle",
          "aria-label": t("Move spacer"),
          title: t("Move spacer"),
        });
        drag.bind(handle, {
          kind: "spacer",
          id: item.spacer.id,
          epoch: state.epoch,
          generation: getGeneration(),
        });
        gap.append(handle);
        gap.oncontextmenu = (e) => {
          e.preventDefault();
          e.stopPropagation();
          onEditSpacer(item.spacer.id, {
            x: e.clientX,
            y: e.clientY,
            width: 1,
            height: 1,
            right: e.clientX,
            bottom: e.clientY,
          });
        };
        root.append(gap);
        continue;
      }
      const c = item.channel;
      const strip = el("section", {
        class: `channel-strip${c.alignRight ? " align-right" : ""}${c.muted ? " muted" : ""}`,
        "data-channel": c.id,
        "data-mixer-item": `channel:${c.id}`,
        "data-align-right": String(item.alignRight),
        "aria-label": c.name,
      });
      strip.oncontextmenu = (e) => {
        e.preventDefault();
        e.stopPropagation();
        menu("Channel", c, {
          getBoundingClientRect: () => ({
            x: e.clientX,
            y: e.clientY,
            width: 1,
            height: 1,
          }),
        });
      };
      strip.style.setProperty("--track-color", c.displayColor);
      const input = el("button", {
        class: "channel-input",
        "data-channel": c.id,
        text: c.inputLabel || "—",
        title: c.inputLabel || t("Input"),
      });
      input.onclick = () => menu("Input", c, input);
      input.oncontextmenu = (e) => {
        e.preventDefault();
        e.stopPropagation();
        menu("InputContext", c, input);
      };
      const fxOrder = JSON.stringify(c.effects.map((e) => e.instance));
      const sendOrder = JSON.stringify(c.sends.map((s) => s.discriminator));
      const insertion = (kind, slot, leading) => ({
        kind,
        channel: c.id,
        slot,
        leading,
        order: kind === "effect" ? fxOrder : sendOrder,
        epoch: state.epoch,
        generation: getGeneration(),
      });
      const fx = el("div", { class: "fx-list" });
      const fxContent = el("div", { class: "fx-content" }),
        fxVirtual = el("div", { class: "fx-virtual" });
      fx.append(fxContent, fxVirtual);
      const slots = p.channels[c.id].fxSlots,
        firstTrailingFx = slots.findLastIndex((id) => id !== null) + 1,
        delay = fxDelay(c, state.raw),
        // Saved trailing gaps remain addressable when visible, but never cause overflow.
        requiredFx = firstTrailingFx + 1;
      const fxCount = Math.min(
        128,
        Math.max(requiredFx + 1, Math.ceil(routingBudget / 32)),
      );
      let delayHomeGap, delayNextGap, delayNode;
      for (let i = 0; i < fxCount; i++) {
        const container = i < requiredFx ? fxContent : fxVirtual;
        const instance = slots[i],
          effect = c.effects.find((e) => e.instance === instance);
        if (effect) {
          const acceptsSc = effectAcceptsSidechain(effect, state.raw),
            scReceiving = receivingSc.has(effect.identity.instance),
            scConnected = connectedSc.has(effect.identity.instance);
          const row = el("div", {
              class: `effect-row${effect.offline ? " offline" : ""}`,
              "data-drop-kind": "effect",
              "data-channel": c.id,
              "data-slot": i,
              "data-order": fxOrder,
              "data-occupied": "true",
              "data-effect-instance": effect.identity.instance,
              "data-effect-uuid": effect.instance,
              "data-has-sidechain": String(acceptsSc),
            }),
            dot = el("button", {
              class: `effect-dot${effect.bypass ? " bypassed" : ""}`,
              title: t("{name} bypass", { name: effect.name }),
              "aria-label": t("{name} bypass", { name: effect.name }),
              "aria-pressed": effect.bypass,
              disabled: effect.offline,
            });
          bindBypass(
            dot,
            { channel: c.id, id: `fx:${instance}` },
            effect.bypass,
            (value, edit) => {
              const latest = store
                .getState()
                .channels.get(c.id)
                ?.effects.find((e) => e.instance === instance);
              if (!latest || latest.offline || latest.bypass === value) return;
              const op = {
                id: "mixer",
                kind: "effect.bypass",
                channel: c.id,
                instance,
                value,
              };
              return edit.operation(op);
            },
          );
          const name = el("button", {
            class: "effect-name",
            text: effect.name,
            title: effect.name,
            onClick: (event) => {
              if (!event.ctrlKey) return;
              event.preventDefault();
              event.stopPropagation();
              safe(() => actions.selectEffect({ channel: c.id, instance }));
            },
            onDblclick: () =>
              safe(() => adapter.openEffectEditor({ channel: c.id, instance })),
          });
          drag.bind(name, {
            kind: "effect",
            channel: c.id,
            id: instance,
            epoch: state.epoch,
            generation: getGeneration(),
            order: fxOrder,
          });
          if (effect.offline)
            dot.append(
              el("span", {
                class: "effect-stop",
                text: "■",
                "aria-hidden": "true",
              }),
            );
          row.append(dot, name);
          if (scReceiving)
            row.append(
              el(
                "span",
                {
                  class: `effect-sidechain${scConnected ? " connected" : ""}`,
                  "aria-hidden": "true",
                },
                icon("sidechain"),
              ),
            );
          if (i === 0 || slots[i - 1])
            bindInsert(row, insertion("effect", i), i === 0);
          bindDelete(row, {
            kind: "effect",
            channel: c.id,
            id: instance,
            epoch: state.epoch,
            generation: getGeneration(),
          });
          row.oncontextmenu = (e) => {
            e.preventDefault();
            e.stopPropagation();
            menu("Effect", { channel: c.id, instance }, row);
          };
          container.append(row);
        } else if (instance)
          container.append(
            el("div", {
              class: "effect-row missing",
              text: t("Missing effect"),
              title: instance,
            }),
          );
        else {
          const gap = el("div", {
            class: "fx-empty",
            "data-drop-kind": "effect",
            "data-channel": c.id,
            "data-slot": i,
            "data-order": fxOrder,
          });
          gap.append(addSlotButton(insertion("effect", i), i >= requiredFx));
          if (delay && i === firstTrailingFx) {
            delayHomeGap = gap;
            delayNode = el(
              "div",
              {
                class: `fx-delay${delay.high ? " high" : ""}`,
                "aria-label": t(
                  delay.ignored
                    ? "FX delay: {delay} (compensation ignored)"
                    : "FX delay: {delay}",
                  { delay: delay.text },
                ),
                title: delay.ignored
                  ? t("Delay compensation ignored")
                  : undefined,
              },
              [delay.ignored ? icon("lightning") : null, delay.text],
            );
            gap.append(delayNode);
          } else if (delay && i === firstTrailingFx + 1) {
            delayNextGap = gap;
          }
          container.append(gap);
        }
      }
      if (delayNode && delayHomeGap) {
        const placeDelay = (dodge) => {
          if (!dodge) {
            delayNode.classList.remove("delay-hidden");
            if (delayNode.parentElement !== delayHomeGap)
              delayHomeGap.append(delayNode);
            return;
          }
          const scale = surfaceScale(root),
            listRect = fx.getBoundingClientRect(),
            homeRect = delayHomeGap.getBoundingClientRect(),
            roomBelow = (listRect.bottom - homeRect.bottom) / scale;
          if (delayNextGap && roomBelow >= 24) {
            delayNode.classList.remove("delay-hidden");
            if (delayNode.parentElement !== delayNextGap)
              delayNextGap.append(delayNode);
          } else {
            if (delayNode.parentElement !== delayHomeGap)
              delayHomeGap.append(delayNode);
            delayNode.classList.add("delay-hidden");
          }
        };
        const refreshDelay = () => {
          const hovered = delayHomeGap.matches(":hover");
          const focused = delayHomeGap.matches(
            ":has(> .add-effect:focus-visible)",
          );
          placeDelay(hovered || focused);
        };
        delayHomeGap.addEventListener("pointerenter", () => placeDelay(true));
        delayHomeGap.addEventListener("pointerleave", refreshDelay);
        delayHomeGap.addEventListener("focusin", refreshDelay);
        delayHomeGap.addEventListener("focusout", refreshDelay);
      }
      const sends = el("div", { class: "send-list" }),
        sendVirtual = el("div", { class: "send-virtual" }),
        sendContent = el("div", { class: "send-content" });
      sends.append(sendVirtual, sendContent);
      const stored = [
        ...(p.channels[c.id].sendSlots || c.sends.map((s) => s.discriminator)),
      ];
      const rows = Math.max(1, Math.ceil(sendSlotBudget / 24));
      const leading = Math.min(
        Math.max(0, 128 - stored.length),
        Math.max(stored.length < 128 ? 1 : 0, rows - stored.length),
      );
      const sendSlots = [...Array(leading).fill(null), ...stored];
      const lastSendSlot = sendSlots.findLastIndex((id) =>
        c.sends.some((s) => s.discriminator === id),
      );
      for (let slot = 0; slot < sendSlots.length; slot++) {
        const virtual = slot < leading;
        const sendContainer = virtual ? sendVirtual : sendContent;
        const id = sendSlots[slot],
          s = c.sends.find((s) => s.discriminator === id);
        if (!s) {
          if (id) {
            sendContainer.append(
              el("div", {
                class: "send-row missing",
                text: t("Missing send"),
                title: id,
              }),
            );
            continue;
          }
          sendContainer.append(
            el(
              "div",
              {
                class: "send-empty",
                "data-drop-kind": "send",
                "data-channel": c.id,
                "data-slot": slot,
                "data-leading": leading,
                "data-order": sendOrder,
              },
              addSlotButton(insertion("send", slot, leading), virtual),
            ),
          );
          continue;
        }
        const name =
          state.channels.get(s.targetChannelId)?.name ||
          state.raw.sidechainLabels?.[s.identity.dest.instance] ||
          s.label ||
          s.targetChannelId;
        const isSidechain = s.identity?.dest?.kind === "sidechain";
        const row = el("div", {
          class: `send-row${s.enabled ? "" : " inactive"}`,
          "data-drop-kind": "send",
          "data-channel": c.id,
          "data-slot": slot,
          "data-leading": leading,
          "data-order": sendOrder,
          "data-occupied": "true",
          "data-send-id": s.discriminator,
          "data-send-kind": s.identity?.dest?.kind || "",
        });
        const enable = el(
          "button",
          {
            class: `effect-dot send-enable${isSidechain ? " sidechain-send" : ""}${s.enabled ? "" : " bypassed"}`,
            title: t("{name} enabled", { name }),
            "aria-label": t("{name} enabled", { name }),
            "aria-pressed": s.enabled,
          },
          isSidechain ? icon("sidechain") : undefined,
        );
        bindBypass(
          enable,
          { channel: c.id, id: `send:${s.discriminator}`, send: true },
          !s.enabled,
          (bypassed, edit) => {
            const current = store
              .getState()
              .channels.get(c.id)
              ?.sends.find((send) => send.discriminator === s.discriminator);
            if (!current || current.enabled === !bypassed) return;
            return edit.sendValue(
              {
                channel: c.id,
                send: s.discriminator,
                destination: s.targetChannelId,
              },
              "enabled",
              !bypassed,
            );
          },
        );
        const label = el("button", {
          class: "send-name",
          text: name,
          title: name,
        });
        label.onclick = () => {
          const bounds = label.getBoundingClientRect();
          safe(() =>
            actions.selectSend(
              { channel: c.id, send: s.discriminator },
              bounds,
            ),
          );
        };
        drag.bind(label, {
          kind: "send",
          channel: c.id,
          id: s.discriminator,
          epoch: state.epoch,
          generation: getGeneration(),
          order: sendOrder,
        });
        const level = el("button", {
          class: "send-level",
          text: `${s.levelDb.toFixed(1)} dB`,
          title: t("Send level (dB)"),
          "aria-label": t("{name} send level (dB)", { name }),
        });
        bindSendLevel(level, row, c, s);
        row.append(enable, label, level);
        if (sendSlots[slot + 1] || slot === lastSendSlot)
          bindInsert(
            row,
            insertion("send", slot, leading),
            slot === lastSendSlot,
          );
        bindDelete(row, {
          kind: "send",
          channel: c.id,
          id: s.discriminator,
          epoch: state.epoch,
          generation: getGeneration(),
        });
        const levelHover = (e) => {
          const bounds = row.getBoundingClientRect();
          row.classList.toggle(
            "level-hover",
            e.clientX >= bounds.left + bounds.width / 2,
          );
        };
        row.addEventListener("pointermove", levelHover);
        row.addEventListener("pointerenter", levelHover);
        row.addEventListener("pointerleave", () =>
          row.classList.remove("level-hover"),
        );
        row.oncontextmenu = (e) => {
          e.preventDefault();
          e.stopPropagation();
          menu("Send", { channel: c.id, send: s.discriminator }, row);
        };
        sendContainer.append(row);
      }
      const routing = el("div", { class: "channel-routing" });
      const divider = el("div", {
        class: "routing-divider",
        role: "separator",
        tabIndex: 0,
        "aria-label": t("FX and sends divider"),
        "aria-orientation": "horizontal",
        "aria-valuemin": 10,
        "aria-valuemax": 90,
        "aria-valuenow": Math.round((p.mixer?.fxRatio ?? 0.72) * 100),
      });
      bindDivider(divider, routing);
      routing.append(fx, divider, sends);
      const lower = el("div", { class: "channel-lower" }),
        gain = el("output", { class: "gain-value", text: c.gainDb.toFixed(1) }),
        db = el("span", { class: "gain-unit", text: "dB" });
      const fader = el("input", {
        type: "range",
        class: "channel-fader",
        min: -60,
        max: 12,
        step: 0.1,
        value: c.gainDb,
        "aria-label": t("{name} gain (dB)", { name: c.name }),
      });
      const resetFader = () => {
        fader.value = "0";
        gain.textContent = "0.0";
        send({ kind: "channel.gain", channel: c.id, value: 0 });
      };
      fader.onpointerdown = (e) => {
        if (e.button !== 0) return;
        const now = performance.now();
        if (
          lastFaderTap &&
          lastFaderTap.channel === c.id &&
          now - lastFaderTap.time <= 400 &&
          Math.hypot(e.clientX - lastFaderTap.x, e.clientY - lastFaderTap.y) <=
            10
        ) {
          e.preventDefault();
          e.stopPropagation();
          lastFaderTap = null;
          suppressFaderDblclickUntil = now + 500;
          resetFader();
          return;
        }
        lastFaderTap = {
          channel: c.id,
          time: now,
          x: e.clientX,
          y: e.clientY,
        };
        begin();
      };
      fader.onpointerup = end;
      fader.onpointercancel = end;
      fader.onlostpointercapture = end;
      fader.onblur = end;
      fader.onkeydown = (e) => {
        if (/^(Arrow|Home|End|Page)/.test(e.key)) begin();
      };
      fader.onkeyup = (e) => {
        if (/^(Arrow|Home|End|Page)/.test(e.key)) end();
      };
      fader.oninput = () => {
        const value = Number(fader.value);
        gain.textContent = value.toFixed(1);
        const op = { id: "mixer", kind: "channel.gain", channel: c.id, value };
        if (liveEdit)
          liveEdit
            .write((edit) => edit.operation(op), `gain:${c.id}`)
            ?.catch(() => {});
        else send(op);
      };
      fader.ondblclick = () => {
        if (performance.now() < suppressFaderDblclickUntil) return;
        resetFader();
      };
      const marks = el(
        "div",
        { class: "fader-marks" },
        ["0", "12", "24", "36", "48", "∞"].map((text) => el("span", { text })),
      );
      const stereo = c.identity.channel_mode !== 1; // 1 is the native mono input mode.
      const rail = el("div", { class: `meter-rail${stereo ? " stereo" : ""}` });
      const laneSpecs = stereo
        ? [
            ["rmsL", "peakL", "{name} left level (dBFS)"],
            ["rmsR", "peakR", "{name} right level (dBFS)"],
          ]
        : [["rms", "peak", "{name} level (dBFS)"]];
      const lanes = laneSpecs.map(([rmsField, peakField, label]) => {
        const rmsFill = el("div", { class: "meter-rms-fill" });
        const peakCap = el("div", { class: "meter-peak-cap", hidden: true });
        const node = el(
          "div",
          {
            class: "meter-lane",
            role: "meter",
            "aria-label": t(label, { name: c.name }),
            "aria-valuemin": -60,
            "aria-valuemax": 12,
            "aria-valuenow": -60,
          },
          [rmsFill, peakCap],
        );
        return { rmsField, peakField, rmsFill, peakCap, node };
      });
      rail.append(...lanes.map((lane) => lane.node));
      const clipLabel = t("Clear {name} clip indicator", { name: c.name });
      const clip = el("button", {
        class: "meter-clip",
        type: "button",
        hidden: true,
        title: clipLabel,
        "aria-label": clipLabel,
        onClick: (event) => {
          const chain = connectedSignalChainChannels(store.getState(), c.id);
          const targets = chain.size ? chain : [c.id];
          for (const id of targets) {
            clipped.delete(id);
            const entry = controls.get(id);
            if (entry) entry.clip.hidden = true;
          }
          if (event.detail === 0) fader.focus();
        },
      });
      const link = iconButton(
        "link",
        t("{name} link", { name: c.name }),
        (e) => menu("LinkSettings", c, e.currentTarget),
        {
          class: "icon-button channel-link",
          onContextmenu: (e) => {
            e.preventDefault();
            e.stopPropagation();
            menu("Link", c, e.currentTarget);
          },
        },
      );
      const groups = linkGroups(c);
      if (groups.length) {
        link.classList.add("linked");
        link.replaceChildren(
          ...groups.map((code) =>
            el("span", { class: "link-group", text: code }),
          ),
        );
      }
      const record = el(
        "button",
        {
          class: `record-button${c.recording ? " active" : ""}${c.recordingStopping ? " stopping" : ""}`,
          "aria-label": t("{name} recording", { name: c.name }),
          "aria-pressed": c.recording,
          disabled: c.recordingStopping,
          onClick: () =>
            send({
              kind: "channel.recording",
              channel: c.id,
              value: !c.recording,
            }),
          onContextmenu: (e) => {
            e.preventDefault();
            e.stopPropagation();
            menu("Recording", c, e.currentTarget);
          },
        },
        icon("recLabel"),
      );
      const shortcut = iconButton(
        "keyboard",
        t("{name} shortcut", { name: c.name }),
        (e) => menu("Shortcut", c, e.currentTarget),
        { class: "icon-button channel-shortcut" },
      );
      const binding = channelShortcut(c);
      if (binding) {
        shortcut.classList.add("bound");
        shortcut.title = `${t("{name} shortcut", { name: c.name })}: ${binding.raw}`;
        shortcut.replaceChildren(
          ...(binding.modifiers
            ? [el("span", { class: "shortcut-mods", text: binding.modifiers })]
            : []),
          el("span", {
            class: `shortcut-key${binding.key.length > 2 ? " long" : ""}`,
            text: binding.key,
          }),
        );
      }
      const buttons = el("div", { class: "channel-tools" }, [
        link,
        shortcut,
        record,
        iconButton(
          c.muted ? "mute" : "volume",
          t("{name} mute", { name: c.name }),
          () => send({ kind: "channel.mute", channel: c.id, value: !c.muted }),
          {
            class: `mute-button${c.muted ? " muted" : ""}`,
            "aria-pressed": c.muted,
          },
        ),
      ]);
      lower.append(clip, rail, fader, marks, gain, db, buttons);
      const footer = el("button", {
        class: "channel-footer",
        text: `${c.icon} ${c.name}`,
        title: c.name,
      });
      footer.onclick = () =>
        safe(() =>
          adapter.openMenu("ChannelSettings", {
            target: c,
            anchor: footer.getBoundingClientRect(),
          }),
        );
      drag.bind(footer, {
        kind: "track",
        channel: c.id,
        id: c.id,
        epoch: state.epoch,
        generation: getGeneration(),
        order: JSON.stringify([...state.channels.keys()]),
      });
      strip.append(input, routing, lower, footer);
      root.append(strip);
      controls.set(c.id, { fader, gain, lanes, clip });
    }
    root.style.setProperty(
      "--fx-split",
      `${100 * (p.mixer?.fxRatio ?? 0.72)}%`,
    );
    root.classList.toggle("empty", shown.length === 0);
    root.classList.toggle("compact-height", root.clientHeight < 260);
    paintMeters();
    routingOverlay.refresh();
  }
  const hide = () => {
    paint?.();
    end();
  };
  root.oncontextmenu = (e) => {
    e.preventDefault();
    if (!e.target.closest(".channel-strip"))
      menu("AddChannel", null, {
        getBoundingClientRect: () => ({
          x: e.clientX,
          y: e.clientY,
          width: 1,
          height: 1,
        }),
      });
  };
  const routeWheel = (event) => {
    const list = event.target.closest?.(".fx-list, .send-list");
    if (list && root.contains(list) && list.scrollHeight > list.clientHeight)
      return;
    const unit =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 16
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? root.clientWidth
            : 1,
      delta =
        Math.abs(event.deltaY) >= Math.abs(event.deltaX)
          ? event.deltaY
          : event.deltaX,
      max = Math.max(0, root.scrollWidth - root.clientWidth),
      next = Math.max(0, Math.min(max, root.scrollLeft + delta * unit));
    if (next === root.scrollLeft) return;
    event.preventDefault();
    root.scrollLeft = next;
  };
  root.addEventListener("wheel", routeWheel, { passive: false });
  const sizeObserver = new ResizeObserver(() => {
    if (!gesture && !dragging) render();
  });
  sizeObserver.observe(root);
  window.addEventListener("pagehide", hide);
  return {
    render,
    updateMeters,
    dispose() {
      disposed = true;
      epochGuard.dispose();
      sizeObserver.disconnect();
      routingOverlay.dispose();
      drag.dispose();
      actions.dispose();
      cancelAnimationFrame(meterFrame);
      hide();
      root.removeEventListener("wheel", routeWheel);
      window.removeEventListener("pagehide", hide);
      root.replaceChildren();
    },
  };
}
