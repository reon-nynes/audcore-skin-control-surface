import {
  mixerItems,
  formatSendLevel,
  hasLinkedPeer,
  recordingGroup,
  tapMarker,
  channelShortcut,
} from "./presentation.mjs";
import { createLatencyCalculator } from "./latency.mjs";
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
  smoothRms,
  meterFraction,
  dbMeterFraction,
  stepPeakHold,
} from "./meters.mjs";
import {
  MIN_LOWER_HEIGHT,
  DEFAULT_LOWER_HEIGHT,
  TOOL_ORDER,
  resolveChannelControls,
  resolveEffectiveChannelControls,
  resolveStripVerticalLayout,
  visibleToolButtons,
  faderScaleTicks,
  effectLatencyMs,
} from "./strip-layout.mjs";
import { createEpochGuard } from "../host/store.mjs";
import { effectMenuExpectation } from "../operations/history.mjs";
import { groupsForChannel } from "../project/link-groups.mjs";
import { operationKey } from "../operations/identity.mjs";
export function mountMixer(
  root,
  {
    store,
    getProject,
    editProject,
    adapter,
    runHistoryEdit,
    beginHistoryGesture,
    takeManual = () => {},
    onError = () => {},
    blocked = () => false,
    dispatchLink = () => undefined,
    dispatchRelativeLink = (_op, _prev, requested) => ({
      sourceValue: requested,
      blocked: false,
      updates: [],
    }),
    onContinuousWrite = () => {},
    captureDirect = (_op, run) => run(),
    onOpenLink = () => {},
    onEditSpacer = () => {},
    onOutsidePress = () => {},
    holdingClickTarget = () => false,
    isZenMode = () => false,
    getGeneration = () => 0,
  },
) {
  const controls = new Map();
  let lastStructureSignature;
  let knownSpacerContext = null;
  let knownSpacerIds = new Set();
  const flashingSpacerDeadlines = new Map();
  const spacerFlashTimers = new Map();
  const clearSpacerFlashes = () => {
    for (const timer of spacerFlashTimers.values()) clearTimeout(timer);
    spacerFlashTimers.clear();
    flashingSpacerDeadlines.clear();
  };
  let selectedChannelId = null, selectionEpoch, selectionGeneration;
  const selectTrack = (id) => {
    if (id === selectedChannelId) return;
    root.querySelector(".selected-track")?.classList.remove("selected-track");
    selectedChannelId = id;
    if (id) {
      selectionEpoch = store.getState().epoch;
      selectionGeneration = getGeneration();
      root.querySelector(`.channel-strip[data-channel="${CSS.escape(id)}"]`)?.classList.add("selected-track");
    }
  };
  const getSelectedChannelId = () => {
    const state = store.getState();
    const channel = state.channels.get(selectedChannelId);
    if (!state.ready || !channel || channel.hidden || selectionEpoch !== state.epoch ||
        selectionGeneration !== getGeneration()) selectTrack(null);
    return selectedChannelId;
  };
  const selectFromPointer = event => {
    if (event.button === 0) selectTrack(event.target.closest(".channel-strip")?.dataset.channel ?? null);
  };
  root.addEventListener("pointerdown", selectFromPointer, true);
  root.onpointerdown = windowDragHandler(
    adapter,
    ".mixer,.channel-strip,.channel-routing,.fx-list,.fx-content,.fx-virtual,.fx-empty,.fx-delay,.send-list,.send-content,.send-virtual,.send-empty,.mixer-spacer",
    onError,
  );
  let dragging = false;
  const epochGuard = createEpochGuard(store);
  const clipped = new Set();
  const peakHolds = new Map();
  const rmsEnvelopes = new Map();
  let lastFrameAt = 0, frameHasLoudness = false;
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
      rmsEnvelopes.clear();
      frameHasLoudness = false;
      meterEpoch = state.epoch;
      meterGeneration = generation;
    }
  }
  function paintLevel(node, value, maxDb = 12) {
    node.setAttribute(
      "aria-valuenow",
      String(
        value > 0
          ? Math.max(-60, Math.min(maxDb, 20 * Math.log10(value)))
          : -60,
      ),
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
    const state = store.getState();
    syncMeterContext(state);
    const faderMaxDb = resolveChannelControls(state.raw).faderMaxDb;
    const loudnessEnabled = state.raw?.meterOptions?.loudness === true;
    if (!loudnessEnabled) frameHasLoudness = false;
    root.classList.toggle("loudness-enabled", loudnessEnabled);
    const now = performance.now();
    let keepAnimating = false;
    for (const [id, { lanes, clip }] of controls) {
      const level = levels.get(id);
      const envelopes = rmsEnvelopes.get(id) ?? {};
      rmsEnvelopes.set(id, envelopes);
      for (const {
        node,
        rmsFill,
        loudnessFill,
        peakCap,
        rmsField,
        peakField,
        loudnessField,
      } of lanes) {
        const rmsVal = level?.[rmsField] ?? 0;
        const peakVal = level?.[peakField] ?? 0;
        const loudnessVal = frameHasLoudness ? level?.[loudnessField] ?? null : null;
        const previous = envelopes[rmsField];
        // Time spent idle belongs to the previous reading.
        const start = Math.max(previous?.at ?? now, lastFrameAt);
        const atFrame = previous
          ? smoothRms(previous.value, previous.target, start - previous.at)
          : 0;
        let displayed = smoothRms(atFrame, rmsVal, now - start);
        if (Math.abs(displayed - rmsVal) < 0.00001) displayed = rmsVal;
        else keepAnimating = true;
        envelopes[rmsField] = { value: displayed, target: rmsVal, at: now };
        const rmsFrac = meterFraction(displayed, faderMaxDb);
        const loudnessFrac = dbMeterFraction(loudnessVal, faderMaxDb);
        const holdKey = `${id}:${peakField}`;
        const hold = stepPeakHold(
          peakHolds.get(holdKey),
          peakVal,
          meterFraction(rmsVal, faderMaxDb),
          now,
          faderMaxDb,
        );
        if (hold.level > 0) peakHolds.set(holdKey, hold);
        else peakHolds.delete(holdKey);
        if (hold.level > Math.max(meterFraction(peakVal, faderMaxDb), rmsFrac))
          keepAnimating = true;
        node.dataset.rms = String(rmsVal);
        node.dataset.peak = String(peakVal);
        node.dataset.peakHold = String(hold.level);
        node.dataset.loudness = loudnessVal === null ? "" : String(loudnessVal);
        const isRmsClipping = rmsVal >= 1;
        rmsFill.style.height = `${100 * rmsFrac}%`;
        rmsFill.classList.toggle("clipping", isRmsClipping);
        loudnessFill.style.height = `${100 * loudnessFrac}%`;
        loudnessFill.classList.toggle("clipping", isRmsClipping);
        peakCap.hidden = hold.level === 0;
        peakCap.style.setProperty("--peak-hold", `${100 * hold.level}%`);
        peakCap.classList.toggle("clipping", hold.clipping);
        node.classList.toggle("clipping", peakVal >= 1 || hold.clipping);
        paintLevel(node, rmsVal, faderMaxDb);
      }
      clip.hidden = !clipped.has(id);
    }
    if (keepAnimating) scheduleMeters();
  }
  function updateMeters(frame) {
    const state = store.getState();
    syncMeterContext(state);
    levels = normalizeMeters(frame, state);
    lastFrameAt = performance.now();
    frameHasLoudness = state.raw?.meterOptions?.loudness === true;
    // Keep a peak even if a quieter frame replaces it before the next paint.
    for (const [id, { peak, peakL, peakR }] of levels)
      if (Math.max(peak, peakL, peakR) >= 1) clipped.add(id);
    scheduleMeters();
  }
  let disposed = false,
    gesture = false,
    liveEdit,
    activeFader,
    activeGestureOwner = null,
    ctrlHeld = false,
    gestureCtrl = false,
    lastFaderTap = null,
    suppressFaderDblclickUntil = 0;
  const peerTracked = new Map();
  const onCtrlKey = (event) => {
    ctrlHeld = Boolean(event.ctrlKey);
    if (event.key === "Control") gestureCtrl = event.type === "keydown";
  };
  const clearCtrl = () => {
    ctrlHeld = false;
    gestureCtrl = false;
  };
  window.addEventListener("keydown", onCtrlKey, true);
  window.addEventListener("keyup", onCtrlKey, true);
  window.addEventListener("blur", clearCtrl);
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
  const send = (op, options = {}) => {
    if (blocked()) return;
    const group = dispatchLink(
      op,
      op.kind === "channel.phase" ? "phase" : "switch",
      undefined,
      { bypassLink: Boolean(options.bypassLink) },
    );
    if (group) return safe(group.run);
    takeManual(op);
    return safe(() => captureDirect(op,() => runHistoryEdit(edit => edit.operation({...op,id:"mixer"}))));
  };
  const queueRelativeUpdates = (updates) => {
    if (!updates?.length || !liveEdit) return;
    for (const u of updates) {
      takeManual(u.op);
      onContinuousWrite(u.op, u.previous);
      previewContinuous(u.op, u.value);
      liveEdit
        .write(async (edit) => {
          try {
            await edit.operation(u.op);
          } catch (error) {
            if (edit.check?.current?.() === false) throw error;
          }
        }, `rel:${u.key}`)
        ?.catch(() => {});
    }
  };
  const blockLinkedEdit = (event, channelId, field, effectId) => {
    if (!event.ctrlKey || !hasLinkedPeer(store.getState(), channelId, field, effectId)) return false;
    event.preventDefault();
    onError(t("Edit skipped. This version of Audcore applies this control to the whole link group."));
    return true;
  };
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
  function bindBypass(
    node,
    target,
    current,
    apply,
    { offline = false, toggleOffline } = {},
  ) {
    const operation = bypassed => target.send
      ? {kind:"send.enabled",channel:target.channel,sendDiscriminator:target.discriminator,sendTarget:target.destination,value:!bypassed}
      : {kind:"effect.bypass",channel:target.channel,instance:target.instance,value:bypassed};
    const direct = (value,edit) => target.replayable === false ? apply(value,edit) :
      captureDirect(operation(value),()=>apply(value,edit));
    const route = (value,stroke,bypassLink = false) =>
      target.replayable === false || bypassLink
        ? undefined
        : dispatchLink(operation(value),"switch",stroke,{ bypassLink });
    bypassDots.set(node, { ...target, apply:direct, route, offline });
    node.onclick = (event) => {
      if (blocked()) return;
      if (event.altKey && !target.send) {
        event.preventDefault();
        event.stopPropagation();
        if (toggleOffline)
          safe(() => {
            const op = {kind:"effect.offline",channel:target.channel,instance:target.instance,value:!offline};
            const group = dispatchLink(op,"switch",undefined,{ bypassLink: event.ctrlKey });
            return group ? group.run() : captureDirect(op,()=>runHistoryEdit(edit=>toggleOffline(edit)));
          });
        return;
      }
      if (offline) return;
      // Mouse clicks are handled on pointerdown/up. Keep keyboard and touch activation.
      if (!event.detail || ["touch", "pen"].includes(event.pointerType)) {
        if (!target.send && blockLinkedEdit(event, target.channel, "slots", target.instance)) return;
        const group = route(!current, undefined, event.ctrlKey);
        safe(() => group ? group.run() : runHistoryEdit(edit=>direct(!current,edit)));
      }
    };
    node.onpointerdown = (event) => {
      if (
        blocked() || event.pointerType !== "mouse" ||
        event.button !== 0 ||
        event.altKey ||
        node.disabled ||
        offline ||
        paint ||
        gesture ||
        dragging
      )
        return;
      const bypassLink = Boolean(event.ctrlKey);
      const singleFx = event.ctrlKey && !target.send;
      if (singleFx && blockLinkedEdit(event, target.channel, "slots", target.instance)) return;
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
          entry.offline ||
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
        if (singleFx) return;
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
        if (!commit || blocked() || !valid() || getGeneration() !== generation) {
          paint = undefined;
          render();
          return;
        }
        safe(() => {
          const stroke = new Map(), jobs = [];
          let directBatch = [];
          const flush = () => {
            if (!directBatch.length) return;
            const batch = directBatch;
            directBatch = [];
            jobs.push(runHistoryEdit(async edit => {
              for (const entry of batch) {
                if (!valid() || getGeneration() !== generation) return;
                edit.check();
                await entry.apply(value,edit);
              }
            }));
          };
          for (const entry of seen.values()) {
            const group = entry.route(value,stroke,bypassLink);
            if (group) { flush(); jobs.push(group.run()); }
            else directBatch.push(entry);
          }
          flush();
          return Promise.all(jobs);
        }).finally(() => {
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
    const deletesRow = (event) =>
      event.altKey && !(payload.kind === "effect" && event.target.closest(".effect-dot"));
    row.addEventListener(
      "pointerdown",
      (e) => {
        if (e.button === 0 && deletesRow(e)) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      true,
    );
    row.addEventListener(
      "dblclick",
      (e) => {
        if (deletesRow(e)) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      true,
    );
    row.addEventListener(
      "click",
      (e) => {
        if (e.button !== 0 || !deletesRow(e)) return;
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
  function getVerticalLayout(controlsConfig, showRouting = true) {
    return resolveStripVerticalLayout({
      viewportHeight: root.clientHeight,
      desiredLowerHeight: getProject().mixer?.lowerHeight ?? DEFAULT_LOWER_HEIGHT,
      hasInput: controlsConfig.input,
      showRouting,
    });
  }
  function syncLowerLayout(lowerHeightPx, faderMaxDb, forceHeight = false) {
    for (const entry of controls.values()) {
      const h =
        forceHeight || !entry.lower.clientHeight
          ? lowerHeightPx
          : entry.lower.clientHeight;
      const enabledKeys = entry.toolButtons.map((b) => b.key);
      const visible = new Set(visibleToolButtons(enabledKeys, h));
      for (const { key, node } of entry.toolButtons) {
        node.hidden = !visible.has(key);
      }
      const railHeight = Math.max(40, h - 62);
      const ticks = faderScaleTicks({
        minDb: -60,
        maxDb: faderMaxDb,
        railHeight,
      });
      const sig = `${faderMaxDb}:${ticks.map((tk) => tk.db).join(",")}`;
      if (entry.marks.dataset.ticks !== sig) {
        entry.marks.dataset.ticks = sig;
        entry.marks.replaceChildren(
          ...ticks.map((tk) => {
            const span = el("span", { class: "fader-tick", text: tk.label });
            span.style.top = `${((1 - tk.fraction) * 100).toFixed(3)}%`;
            return span;
          }),
        );
      }
    }
  }
  function bindLowerDivider(node, controlsConfig) {
    const save = (lowerHeight) => {
      editProject((p) => ({
        ...p,
        mixer: {
          fxRatio: p.mixer?.fxRatio ?? 0.72,
          ...p.mixer,
          lowerHeight: Math.max(MIN_LOWER_HEIGHT, Math.round(lowerHeight)),
        },
      }));
    };
    node.onkeydown = (e) => {
      if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
      e.preventDefault();
      const { minLowerHeight: minH, maxLowerHeight: maxH } = getVerticalLayout(
        controlsConfig,
        true,
      );
      const cur = Math.max(
        minH,
        Math.min(maxH, getProject().mixer?.lowerHeight ?? DEFAULT_LOWER_HEIGHT),
      );
      const next =
        e.key === "Home"
          ? minH
          : e.key === "End"
            ? maxH
            : Math.max(
                minH,
                Math.min(maxH, cur + (e.key === "ArrowUp" ? 12 : -12)),
              );
      save(next);
      render();
    };
    node.onpointerdown = (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      gesture = true;
      const scale = surfaceScale(root),
        { minLowerHeight: minH, maxLowerHeight: maxH } = getVerticalLayout(
          controlsConfig,
          true,
        ),
        start = e.clientY,
        initial = Math.max(
          minH,
          Math.min(
            maxH,
            getProject().mixer?.lowerHeight ?? DEFAULT_LOWER_HEIGHT,
          ),
        );
      let nextHeight = initial;
      node.setPointerCapture(e.pointerId);
      const move = (ev) => {
        nextHeight = Math.round(
          Math.max(
            minH,
            Math.min(maxH, initial + (start - ev.clientY) / scale),
          ),
        );
        root.style.setProperty("--lower-height", `${nextHeight}px`);
        syncLowerLayout(nextHeight, controlsConfig.faderMaxDb, true);
        routingOverlay.refresh();
      };
      const finish = () => {
        node.removeEventListener("pointermove", move);
        node.removeEventListener("pointerup", finish);
        node.removeEventListener("pointercancel", finish);
        gesture = false;
        save(nextHeight);
        render();
      };
      node.addEventListener("pointermove", move);
      node.addEventListener("pointerup", finish);
      node.addEventListener("pointercancel", finish);
    };
  }
  function positionMark(tap) {
    const text = tapMarker(tap);
    return text
      ? el(
          "span",
          {
            class: "tap-marker",
            "data-tap": text,
            "aria-hidden": "true",
          },
          icon(`tap${text}`),
        )
      : null;
  }
  let cancelSendEntry, entryValid;
  function bindSendLevel(node, levelText, row, c, s, sendMaxDb = 6) {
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
    let value = Math.min(s.levelDb, sendMaxDb),
      dragged = false;
    const syncFill = (db) => {
      row.style.setProperty(
        "--send-fill",
        `${(sendLevelFillFraction(db, sendMaxDb) * 100).toFixed(2)}%`,
      );
    };
    const syncLevelWidth = () => {
      const scale = surfaceScale(root);
      const measured = levelText.getBoundingClientRect().width / scale;
      const width = measured > 0 ? Math.ceil(measured) : levelText.offsetWidth;
      if (width > 0) row.style.setProperty("--send-level-width", `${width}px`);
    };
    syncFill(value);
    const write = (next, bypassLink = false) => {
      const prev = value;
      const requested =
        Math.round(Math.max(-60, Math.min(sendMaxDb, next)) * 10) / 10;
      const baseOp = {
        kind: "send.level",
        channel: c.id,
        sendDiscriminator: s.discriminator,
        sendTarget: s.targetChannelId,
        value: requested,
      };
      const step =
        s.replayable === false
          ? { sourceValue: requested, blocked: false, updates: [] }
          : dispatchRelativeLink(baseOp, prev, requested, {
              bypassLink,
              trackedValues: liveEdit ? peerTracked : null,
            });
      value = step.sourceValue;
      levelText.textContent = `${value.toFixed(1)} dB`;
      syncLevelWidth();
      syncFill(value);
      if (Math.abs(value - prev) < 1e-6 && !step.updates.length) return;
      const db = value;
      const op = { ...baseOp, value: db };
      takeManual(op);
      if (s.replayable !== false) onContinuousWrite(op, prev);
      liveEdit
        ?.write(
          (edit) => s.replayable === false ? edit.sendValue(target,"level",db) : captureDirect(op,()=>edit.sendValue(target,"level",db)),
          `send:${c.id}:${s.discriminator}`,
        )
        ?.catch(() => {});
      if (s.replayable !== false) queueRelativeUpdates(step.updates);
    };
    node.onfocus = syncLevelWidth;
    node.onpointerdown = (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      syncLevelWidth();
      dragged = false;
      gestureCtrl = Boolean(e.ctrlKey);
      const start = e.clientX,
        initial = value,
        scale = surfaceScale(root);
      node.setPointerCapture(e.pointerId);
      const move = (ev) => {
        if (!dragged && Math.abs(ev.clientX - start) < 3) return;
        if (!dragged) {
          dragged = true;
          begin(undefined, node);
          node.classList.add("dragging");
        }
        write(
          initial + (ev.clientX - start) / scale / 4,
          Boolean(ev.ctrlKey || gestureCtrl || ctrlHeld),
        );
      };
      const finish = () => {
        node.removeEventListener("pointermove", move);
        node.removeEventListener("pointerup", finish);
        node.removeEventListener("pointercancel", finish);
        node.removeEventListener("lostpointercapture", finish);
        node.classList.remove("dragging");
        if (dragged) end(node);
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
        max: sendMaxDb,
        step: 0.1,
        value: formatSendLevel(value),
        "aria-label": node.getAttribute("aria-label"),
      });
      const listeners = new AbortController();
      const validEpoch = epochGuard.capture();
      const generation = getGeneration();
      entryValid = () => {
        const state = store.getState();
        return validEpoch() && getGeneration() === generation &&
          resolveChannelControls(state.raw).sendMaxDb === sendMaxDb &&
          state.channels.get(c.id)?.sends.some(send => send.discriminator === s.discriminator);
      };
      const finish = (commit, outside = false, bypassLink = false) => {
        if (listeners.signal.aborted) return;
        commit = commit && entryValid();
        const parsed =
          input.value !== "" && Number.isFinite(Number(input.value))
            ? Number(formatSendLevel(Number(input.value)))
            : null;
        if (commit && (parsed === null || parsed < -60 || parsed > sendMaxDb)) {
          if (!outside) {
            input.reportValidity();
            return;
          }
          commit = false;
        }
        listeners.abort();
        cancelSendEntry = undefined;
        entryValid = undefined;
        input.replaceWith(node);
        if (commit) {
          begin(undefined, node);
          write(parsed, bypassLink || ctrlHeld);
          end(node);
        } else if (!disposed) {
          // Host changes may have arrived while the input held focus.
          requestAnimationFrame(render);
        }
      };
      cancelSendEntry = () => finish(false);
      input.onpointerdown = (e) => e.stopPropagation();
      input.onkeydown = (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          finish(true, false, e.ctrlKey);
        }
        if (e.key === "Escape") {
          e.preventDefault();
          finish(false);
        }
      };
      input.onblur = () => finish(true, true);
      document.addEventListener("pointerdown", (event) => {
        if (event.target !== input) {
          onOutsidePress(event.pointerId);
          finish(true, true, event.ctrlKey);
        }
      }, { capture: true, signal: listeners.signal });
      node.replaceWith(input);
      input.focus();
      input.select();
    };
    node.onkeydown = (e) => {
      if (!["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp"].includes(e.key))
        return;
      e.preventDefault();
      gestureCtrl = Boolean(e.ctrlKey);
      begin(undefined, node);
      write(
        value +
          (["ArrowLeft", "ArrowDown"].includes(e.key) ? -1 : 1) *
            (e.shiftKey ? 0.1 : 1),
        Boolean(e.ctrlKey),
      );
    };
    node.onkeyup = (event) => {
      if (event.key.startsWith("Arrow")) end(node);
    };
    node.onblur = () => end(node);
    return {
      syncLevelWidth,
      setLevel(next) {
        if (node.classList.contains("dragging")) return;
        value = Math.round(Math.max(-60, Math.min(sendMaxDb, next)) * 10) / 10;
        levelText.textContent = `${value.toFixed(1)} dB`;
        syncFill(value);
      },
    };
  }
  function begin(faderId, owner = faderId ?? Symbol("gesture")) {
    if (gesture) {
      if (activeGestureOwner === owner) return;
      end();
    }
    gesture = true;
    activeFader = faderId;
    activeGestureOwner = owner;
    peerTracked.clear();
    liveEdit = beginHistoryGesture();
  }
  function end(owner) {
    if (!liveEdit) return;
    if (owner !== undefined && owner !== activeGestureOwner) return;
    gesture = false;
    gestureCtrl = false;
    activeFader = undefined;
    activeGestureOwner = null;
    peerTracked.clear();
    const group = liveEdit;
    liveEdit = undefined;
    const done = group.finish();
    if (done) safe(() => done).then(render);
  }
  function render() {
    if (entryValid && !entryValid()) cancelSendEntry();
    if (!disposed && activeFader !== undefined) {
      // Preserve the dragged input and its pointer capture. Audcore publishes
      // linked gains separately and owns the actual value of each peer.
      const state = store.getState();
      if (state.ready) {
        const { faderMaxDb } = resolveChannelControls(state.raw);
        for (const [id, { fader, gain, syncThumb, syncLastGain }] of controls) {
          const channel = state.channels.get(id);
          if (
            id === activeFader ||
            !channel ||
            peerTracked.has(operationKey({ kind: "channel.gain", channel: id }))
          )
            continue;
          const value = Math.min(channel.gainDb, faderMaxDb);
          fader.value = String(value);
          syncLastGain?.(value);
          syncThumb(value, faderMaxDb);
          gain.textContent = value.toFixed(1);
        }
      }
      return;
    }
    if (
      disposed ||
      holdingClickTarget() ||
      gesture ||
      paint ||
      dragging ||
      root.querySelector(".send-level-input:focus")
    )
      return;
    const state = store.getState(),
      p = getProject(),
      zenMode = Boolean(isZenMode()),
      controlsConfig = resolveEffectiveChannelControls(state.raw, {
        zenMode,
        controls: p.mixer?.controls,
        zenControls: p.mixer?.zenControls,
      }),
      showRouting = controlsConfig.effects || controlsConfig.sends,
      layout = getVerticalLayout(controlsConfig, showRouting),
      {
        stripHeight,
        minStripHeight,
        compactHeight,
        minLowerHeight,
        maxLowerHeight,
        effectiveLowerHeight,
        routingHeight,
      } = layout,
      // The flex wrappers clip spare rows without making them scrollable.
      routingBudget = Math.max(64, stripHeight),
      fxRatio = p.mixer?.fxRatio ?? 0.72,
      sendSlotBudget = !controlsConfig.sends
        ? 24
        : controlsConfig.effects
          ? Math.max(24, (Math.max(routingHeight, stripHeight) - 5) * (1 - fxRatio))
          : Math.max(24, Math.max(routingHeight, stripHeight));
    getSelectedChannelId();
    const items = mixerItems(p, state),
      shown = items.filter((i) => i.kind === "channel").map((i) => i.channel),
      connectedSc = connectedSidechainInstances(state),
      receivingSc = receivingSidechainInstances(state),
      channelDelay = createLatencyCalculator(state.raw, state.channels);
    const structureSignature = JSON.stringify([
      state.epoch,
      getGeneration(),
      p.id,
      p.mixer,
      p.channels,
      p.linkGroups?.map((g) => [g.members, g.enabled !== false]),
      zenMode,
      controlsConfig,
      layout,
      t("Input"),
      [...connectedSc],
      [...receivingSc],
      items.map((item) =>
        item.kind === "spacer"
          ? ["s", item.spacer.id, item.width, item.alignRight]
          : [
              "c",
              item.channel.id,
              item.channel.name,
              item.channel.displayColor,
              item.channel.icon,
              item.channel.inputLabel,
              item.channel.muted,
              item.channel.solo,
              item.channel.soloSafe,
              item.channel.recording,
              item.channel.recordingStopping,
              item.channel.phase,
              item.channel.fxBypass,
              item.channel.alignRight,
              item.channel.identity.channel_mode,
              item.channel.identity.recording_tap,
              item.channel.identity.recording_group,
              item.channel.identity.mute_shortcut,
              item.channel.identity.ignore_latency,
              channelDelay(item.channel),
              item.channel.effects.map((e) => [
                e.instance,
                e.name,
                e.bypass,
                e.offline,
                effectLatencyMs(e, state.raw, item.channel.fxBypass),
              ]),
              item.channel.sends.map((s) => [
                s.discriminator,
                s.targetChannelId,
                s.label,
                s.enabled,
                s.tap,
                s.replayable,
                s.identity?.dest?.kind,
              ]),
            ],
      ),
    ]);
    if (
      structureSignature === lastStructureSignature &&
      controls.size === shown.length
    ) {
      for (const c of shown) {
        const entry = controls.get(c.id);
        if (!entry) continue;
        const clampedGain = Math.min(c.gainDb, controlsConfig.faderMaxDb);
        entry.fader.value = String(clampedGain);
        entry.syncLastGain?.(clampedGain);
        entry.syncThumb(clampedGain, controlsConfig.faderMaxDb);
        entry.gain.textContent = clampedGain.toFixed(1);
        for (const s of c.sends) {
          const sendCtrl = entry.sends?.get(s.discriminator);
          if (sendCtrl)
            sendCtrl.setLevel(Math.min(s.levelDb, controlsConfig.sendMaxDb));
        }
      }
      paintMeters();
      return;
    }
    lastStructureSignature = structureSignature;
    const spacerContext = `${p.id}:${getGeneration()}`;
    const currentSpacerIds = items
      .filter((item) => item.kind === "spacer")
      .map((item) => item.spacer.id);
    if (knownSpacerContext !== spacerContext) {
      knownSpacerContext = spacerContext;
      clearSpacerFlashes();
      knownSpacerIds = new Set(currentSpacerIds);
    } else {
      const now = performance.now();
      for (const id of currentSpacerIds) {
        if (!knownSpacerIds.has(id)) {
          flashingSpacerDeadlines.set(id, now + 500);
          if (spacerFlashTimers.has(id)) clearTimeout(spacerFlashTimers.get(id));
          spacerFlashTimers.set(
            id,
            setTimeout(() => {
              spacerFlashTimers.delete(id);
              flashingSpacerDeadlines.delete(id);
              root
                .querySelector(`.mixer-spacer[data-spacer="${CSS.escape(id)}"]`)
                ?.classList.remove("newly-added");
            }, 500),
          );
        }
      }
      knownSpacerIds = new Set(currentSpacerIds);
    }
    for (const id of rmsEnvelopes.keys()) {
      if (!state.channels.has(id)) rmsEnvelopes.delete(id);
    }
    controls.clear();
    root.replaceChildren();
    const nowFlash = performance.now();
    for (const item of items) {
      if (item.kind === "spacer") {
        const isFlashing =
          (flashingSpacerDeadlines.get(item.spacer.id) ?? 0) > nowFlash;
        const gap = el("div", {
          class: `mixer-spacer${item.alignRight ? " align-right" : ""}${isFlashing ? " newly-added" : ""}`,
          "data-spacer": item.spacer.id,
          "data-mixer-item": `spacer:${item.spacer.id}`,
          "data-align-right": String(item.alignRight),
        });
        gap.style.width = `${item.width}px`;
        gap.style.flexBasis = `${item.width}px`;
        const delBtn = iconButton(
          "trash",
          t("Delete spacer"),
          (e) => {
            e.stopPropagation();
            editProject((cur) => ({
              ...cur,
              mixer: {
                ...cur.mixer,
                spacers: (cur.mixer?.spacers || []).filter(
                  (s) => s.id !== item.spacer.id,
                ),
              },
            }));
          },
          { class: "spacer-delete" },
        );
        delBtn.onpointerdown = (e) => e.stopPropagation();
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
        gap.append(delBtn, handle);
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
        class: `channel-strip${c.id === selectedChannelId ? " selected-track" : ""}${c.alignRight ? " align-right" : ""}${c.muted ? " muted" : ""}${showRouting ? "" : " routing-hidden"}`,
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
      let input = null;
      if (controlsConfig.input) {
        input = el("button", {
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
      }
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
      const fx = el("div", {
        class: `fx-list${c.fxBypass ? " fx-bypassed" : ""}`,
      });
      const fxContent = el("div", { class: "fx-content" }),
        fxVirtual = el("div", { class: "fx-virtual" });
      fx.append(fxContent, fxVirtual);
      const slots = p.channels[c.id].fxSlots,
        firstTrailingFx = slots.findLastIndex((id) => id !== null) + 1,
        delay = channelDelay(c),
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
            scConnected = connectedSc.has(effect.identity.instance),
            latencyMs = effectLatencyMs(effect, state.raw, c.fxBypass),
            delayWarn = latencyMs >= 10;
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
            canToggleOffline = !!adapter.capabilities?.effectOffline,
            dot = el("button", {
              "data-midi-kind":"effect.bypass",
              class: `effect-dot${effect.bypass ? " bypassed" : ""}`,
              title: t("{name} bypass", { name: effect.name }),
              "aria-label": t("{name} bypass", { name: effect.name }),
              "aria-pressed": effect.bypass,
              disabled: effect.offline && !canToggleOffline,
              "data-can-offline": canToggleOffline ? "true" : undefined,
            });
          bindBypass(
            dot,
            { channel: c.id, id: `fx:${instance}`, instance },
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
            {
              offline: effect.offline,
              toggleOffline: canToggleOffline
                ? (edit) => {
                    const latest = store
                      .getState()
                      .channels.get(c.id)
                      ?.effects.find((e) => e.instance === instance);
                    if (!latest) return;
                    return edit.operation({
                      id: "mixer",
                      kind: "effect.offline",
                      channel: c.id,
                      instance,
                      value: !latest.offline,
                    });
                  }
                : undefined,
            },
          );
          const name = el("button", {
            "data-midi-kind":"effect.parameters",
            class: "effect-name",
            text: effect.name,
            title: delayWarn
              ? `${effect.name} (${t("High latency: {delay}", { delay: `${latencyMs.toFixed(1)} ms` })})`
              : effect.name,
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
          if (delayWarn || scReceiving) {
            const badgeNodes = [];
            if (delayWarn) {
              badgeNodes.push(
                el(
                  "span",
                  { class: "effect-delay-warn", "aria-hidden": "true" },
                  icon("alert"),
                ),
              );
            }
            if (scReceiving) {
              badgeNodes.push(
                el(
                  "span",
                  {
                    class: `effect-sidechain${scConnected ? " connected" : ""}`,
                    "aria-hidden": "true",
                  },
                  icon("sidechain"),
                ),
              );
            }
            row.dataset.badgeCount = String(badgeNodes.length);
            row.append(
              el(
                "div",
                { class: "effect-badges", "aria-hidden": "true" },
                badgeNodes,
              ),
            );
          }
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
            const hasTotal = Boolean(delay.text);
            const hasIgnoredTotal = delay.ignored && hasTotal;
            const labelParts = [];
            if (hasTotal) {
              labelParts.push(
                t(
                  delay.ignored
                    ? "FX delay: {delay} (compensation ignored)"
                    : "FX delay: {delay}",
                  { delay: delay.text },
                ),
              );
            }
            if (delay.mismatch) {
              labelParts.push(
                t("Uncompensated route delay mismatch: {mismatch} ms", {
                  mismatch: delay.mismatch.slice(1),
                }),
              );
            }
            const titleParts = [];
            if (hasIgnoredTotal) titleParts.push(t("Delay compensation ignored"));
            if (delay.mismatch) {
              titleParts.push(
                t("Uncompensated route delay mismatch: {mismatch} ms", {
                  mismatch: delay.mismatch.slice(1),
                }),
              );
            }
            delayNode = el(
              "div",
              {
                class: `fx-delay${delay.high ? " high" : ""}${hasIgnoredTotal ? " ignored" : ""}${delay.mismatch ? " has-mismatch" : ""}`,
                "aria-label": labelParts.join(", "),
                title: titleParts.length ? titleParts.join(" · ") : undefined,
              },
              [
                hasIgnoredTotal ? icon("lightning") : null,
                hasTotal ? delay.text : null,
                delay.mismatch
                  ? el("span", {
                      class: "fx-delay-mismatch",
                      text: delay.mismatch,
                    })
                  : null,
              ],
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
      const sendControls = new Map();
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
          s.label ||
          s.targetChannelId;
        const isSidechain = s.identity?.dest?.kind === "sidechain";
        const isOutput = !isSidechain && s.identity?.dest?.kind !== "chain";
        const tapText = tapMarker(s.tap);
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
            class: `effect-dot send-enable${isSidechain ? " sidechain-send" : isOutput ? " output-send" : ""}${s.enabled ? "" : " bypassed"}`,
            "data-midi-kind":s.replayable !== false ? "send.enabled" : undefined,
            title: t("{name} enabled", { name }),
            "aria-label": t("{name} enabled", { name }),
            "aria-pressed": s.enabled,
            ...(tapText ? { "data-tap": tapText } : {}),
          },
          isSidechain
            ? icon(tapText ? `sidechain${tapText}` : "sidechain")
            : isOutput
              ? icon(tapText ? `outputSend${tapText}` : "outputSend")
              : tapText
                ? icon(`tap${tapText}`)
                : undefined,
        );
        bindBypass(
          enable,
          { channel: c.id, id: `send:${s.discriminator}`, send: true, discriminator:s.discriminator, destination:s.targetChannelId, replayable:s.replayable },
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
        const clampedSendDb = Math.min(s.levelDb, controlsConfig.sendMaxDb);
        const levelText = el("span", {
          class: "send-level-text",
          text: `${clampedSendDb.toFixed(1)} dB`,
        });
        const level = el(
          "button",
          {
            class: "send-level",
            "data-midi-kind":s.replayable !== false ? "send.level" : undefined,
            title: t("Send level (dB)"),
            "aria-label": t("{name} send level (dB)", { name }),
          },
          levelText,
        );
        const sendCtrl = bindSendLevel(
          level,
          levelText,
          row,
          c,
          s,
          controlsConfig.sendMaxDb,
        );
        sendControls.set(s.discriminator, sendCtrl);
        const syncLevelWidth = sendCtrl.syncLevelWidth;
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
          const hovered = e.clientX >= bounds.left + bounds.width / 2;
          if (hovered) syncLevelWidth();
          row.classList.toggle("level-hover", hovered);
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
      let routing = null,
        lowerDivider = null;
      if (showRouting) {
        routing = el("div", {
          class: `channel-routing${!controlsConfig.effects ? " no-fx" : !controlsConfig.sends ? " no-sends" : ""}`,
        });
        if (controlsConfig.effects) routing.append(fx);
        if (controlsConfig.effects && controlsConfig.sends) {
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
          routing.append(divider);
        }
        if (controlsConfig.sends) routing.append(sends);
        lowerDivider = el("div", {
          class: "lower-divider",
          role: "separator",
          tabIndex: 0,
          "aria-label": t("Fader area divider"),
          "aria-orientation": "horizontal",
          "aria-valuemin": minLowerHeight,
          "aria-valuemax": maxLowerHeight,
          "aria-valuenow": effectiveLowerHeight,
        });
        bindLowerDivider(lowerDivider, controlsConfig);
      }
      const clampedGain = Math.min(c.gainDb, controlsConfig.faderMaxDb);
      const lower = el("div", { class: "channel-lower" }),
        gain = el("output", {
          class: "gain-value",
          text: clampedGain.toFixed(1),
        }),
        db = el("span", { class: "gain-unit", text: "dB" });
      const fader = el("input", {
        type: "range",
        class: "channel-fader",
        "data-midi-kind":"channel.gain",
        min: -60,
        max: controlsConfig.faderMaxDb,
        step: 0.1,
        value: clampedGain,
        "aria-label": t("{name} gain (dB)", { name: c.name }),
      });
      const thumb = el(
        "div",
        { class: "fader-thumb", "aria-hidden": "true" },
        [
          el("div", { class: "fader-blur-outer" }),
          el("div", { class: "fader-blur-mid" }),
          el("div", { class: "fader-blur-core" }),
          el("div", { class: "fader-thumb-grip" }),
        ],
      );
      const thumbTrack = el(
        "div",
        { class: "fader-thumb-track", "aria-hidden": "true" },
        thumb,
      );
      const syncThumb = (value, maxDb = controlsConfig.faderMaxDb) => {
        const span = maxDb + 60;
        const fraction =
          span > 0 ? Math.max(0, Math.min(1, (value + 60) / span)) : 0;
        thumb.style.setProperty("--fader-pos", fraction.toFixed(5));
      };
      syncThumb(clampedGain, controlsConfig.faderMaxDb);
      let lastGain = clampedGain;
      let suppressPointerDrag = false;
      const syncLastGain = (next) => {
        lastGain = next;
      };
      const applyGain = (requestedValue, prev, bypassLink = false) => {
        const baseOp = {
          id: "mixer",
          kind: "channel.gain",
          channel: c.id,
          value: requestedValue,
        };
        const step = dispatchRelativeLink(baseOp, prev, requestedValue, {
          bypassLink,
          trackedValues: liveEdit ? peerTracked : null,
        });
        const effectiveValue = step.sourceValue;
        lastGain = effectiveValue;
        fader.value = String(effectiveValue);
        syncThumb(effectiveValue, controlsConfig.faderMaxDb);
        gain.textContent = effectiveValue.toFixed(1);
        if (Math.abs(effectiveValue - prev) < 1e-6 && !step.updates.length) {
          return;
        }
        const op = { ...baseOp, value: effectiveValue };
        takeManual(op);
        onContinuousWrite(op, prev);
        if (liveEdit) {
          liveEdit
            .write((edit) => captureDirect(op, () => edit.operation(op)), `gain:${c.id}`)
            ?.catch(() => {});
          queueRelativeUpdates(step.updates);
          return;
        }
        for (const u of step.updates) {
          takeManual(u.op);
          onContinuousWrite(u.op, u.previous);
          previewContinuous(u.op, u.value);
        }
        safe(() =>
          captureDirect(op, () =>
            runHistoryEdit(async (edit) => {
              await edit.operation(op);
              for (const u of step.updates) await edit.operation(u.op);
            }),
          ),
        );
      };
      const resetFader = (bypassLink = false) => {
        const prev = lastGain;
        applyGain(0, prev, bypassLink);
      };
      fader.onpointerdown = (e) => {
        if (e.button !== 0) return;
        if (blockLinkedEdit(e, c.id, "gain")) return;
        e.preventDefault();
        fader.focus({ preventScroll: true });
        gestureCtrl = Boolean(e.ctrlKey);
        const now = performance.now();
        if (
          lastFaderTap &&
          lastFaderTap.channel === c.id &&
          now - lastFaderTap.time <= 400 &&
          Math.hypot(e.clientX - lastFaderTap.x, e.clientY - lastFaderTap.y) <=
            10
        ) {
          e.stopPropagation();
          lastFaderTap = null;
          suppressFaderDblclickUntil = now + 500;
          suppressPointerDrag = true;
          resetFader(e.ctrlKey);
          return;
        }
        suppressPointerDrag = false;
        lastFaderTap = {
          channel: c.id,
          time: now,
          x: e.clientX,
          y: e.clientY,
        };
        const pointerId = e.pointerId;
        const startY = e.clientY;
        const startValue = Number(fader.value);
        let dragStarted = false;
        fader.setPointerCapture(pointerId);
        const onMove = (ev) => {
          if (ev.pointerId !== pointerId) return;
          const dy = startY - ev.clientY;
          if (!dragStarted) {
            if (Math.abs(dy) < 3) return;
            dragStarted = true;
            lastFaderTap = null;
            lastGain = startValue;
            begin(c.id, fader);
          }
          const maxDb = controlsConfig.faderMaxDb;
          const span = maxDb + 60;
          const travelPx = Math.max(1, thumbTrack.getBoundingClientRect().height);
          const raw = startValue + (dy / travelPx) * span;
          const clamped = Math.max(-60, Math.min(maxDb, raw));
          const snapped = Math.round(clamped * 10) / 10;
          applyGain(snapped, lastGain, gestureCtrl || ctrlHeld);
        };
        const onFinish = (ev) => {
          if (ev?.pointerId !== undefined && ev.pointerId !== pointerId) return;
          fader.removeEventListener("pointermove", onMove);
          fader.removeEventListener("pointerup", onFinish);
          fader.removeEventListener("pointercancel", onFinish);
          fader.removeEventListener("lostpointercapture", onFinish);
          if (fader.hasPointerCapture(pointerId))
            fader.releasePointerCapture(pointerId);
          suppressPointerDrag = false;
          if (dragStarted) end(fader);
        };
        fader.addEventListener("pointermove", onMove);
        fader.addEventListener("pointerup", onFinish);
        fader.addEventListener("pointercancel", onFinish);
        fader.addEventListener("lostpointercapture", onFinish);
      };
      fader.onblur = () => {
        suppressPointerDrag = false;
        end(fader);
      };
      fader.onkeydown = (e) => {
        if (/^(Arrow|Home|End|Page)/.test(e.key) && !blockLinkedEdit(e, c.id, "gain")) {
          gestureCtrl = Boolean(e.ctrlKey);
          lastGain = Number(fader.value);
          begin(c.id, fader);
        }
      };
      fader.onkeyup = (e) => {
        if (/^(Arrow|Home|End|Page)/.test(e.key)) end(fader);
      };
      fader.oninput = () => {
        if (suppressPointerDrag) {
          fader.value = String(lastGain);
          syncThumb(lastGain, controlsConfig.faderMaxDb);
          return;
        }
        const value = Number(fader.value);
        const prev = lastGain;
        applyGain(value, prev, gestureCtrl || ctrlHeld);
      };
      fader.ondblclick = (e) => {
        if (performance.now() < suppressFaderDblclickUntil) return;
        if (blockLinkedEdit(e, c.id, "gain")) return;
        resetFader(e.ctrlKey);
      };
      const marks = el("div", { class: "fader-marks" });
      const stereo = c.identity.channel_mode !== 1; // 1 is the native mono input mode.
      const rail = el("div", { class: `meter-rail${stereo ? " stereo" : ""}` });
      const laneSpecs = stereo
        ? [
            ["rmsL", "peakL", "loudnessL", "{name} left level (dBFS)"],
            ["rmsR", "peakR", "loudnessR", "{name} right level (dBFS)"],
          ]
        : [["rms", "peak", "loudness", "{name} level (dBFS)"]];
      const lanes = laneSpecs.map(
        ([rmsField, peakField, loudnessField, label]) => {
          const peakCap = el("div", { class: "meter-peak-cap", hidden: true });
          const rmsFill = el("div", { class: "meter-rms-fill" });
          const loudnessFill = el("div", { class: "meter-loudness-fill" });
          const node = el(
            "div",
            {
              class: "meter-lane",
              role: "meter",
              "aria-label": t(label, { name: c.name }),
              "aria-valuemin": -60,
              "aria-valuemax": controlsConfig.faderMaxDb,
              "aria-valuenow": -60,
            },
            [peakCap, rmsFill, loudnessFill],
          );
          return {
            rmsField,
            peakField,
            loudnessField,
            peakCap,
            rmsFill,
            loudnessFill,
            node,
          };
        },
      );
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
      const toolMap = new Map();
      if (controlsConfig.fx) {
        toolMap.set(
          "fx",
          iconButton(
            "fx",
            t("{name} FX bypass", { name: c.name }),
            (e) => !blockLinkedEdit(e, c.id, "fx") &&
              send(
                {
                  kind: "channel.fxBypass",
                  channel: c.id,
                  value: !c.fxBypass,
                },
                { bypassLink: e.ctrlKey },
              ),
            {
              class: `icon-button fx-bypass-button${!c.fxBypass ? " active" : ""}`,
              "data-midi-kind":"channel.fxBypass",
              "aria-pressed": !c.fxBypass,
            },
          ),
        );
      }
      if (controlsConfig.solo) {
        toolMap.set(
          "solo",
          iconButton(
            "solo",
            t("{name} solo", { name: c.name }),
            (e) => !blockLinkedEdit(e, c.id, "solo") &&
              send(
                { kind: "channel.solo", channel: c.id, value: !c.solo },
                { bypassLink: e.ctrlKey },
              ),
            {
              class: `icon-button solo-button${c.solo ? " active" : ""}${c.soloSafe ? " solo-safe" : ""}`,
              "data-midi-kind":"channel.solo",
              "aria-pressed": c.solo,
              onContextmenu: (e) => {
                e.preventDefault();
                e.stopPropagation();
                menu("Solo", c, e.currentTarget);
              },
            },
          ),
        );
      }
      if (controlsConfig.phase) {
        const inverted = c.phase === 180;
        toolMap.set(
          "phase",
          iconButton(
            "polarity",
            t("{name} phase invert", { name: c.name }),
            (e) =>
              send(
                {
                  kind: "channel.phase",
                  channel: c.id,
                  value: inverted ? 0 : 180,
                },
                { bypassLink: e.ctrlKey },
              ),
            {
              class: `icon-button phase-button${inverted ? " active" : ""}`,
              "data-midi-kind":"channel.phase",
              "aria-pressed": inverted,
            },
          ),
        );
      }
      if (controlsConfig.link) {
        const channelLinks = groupsForChannel(p, c.id);
        const hasActiveLink = channelLinks.some((g) => g.enabled !== false);
        const link = iconButton(
          "link",
          t("{name} link", { name: c.name }),
          () => onOpenLink(c.id),
          {
            class: `icon-button channel-link${hasActiveLink ? " linked" : ""}`,
            onContextmenu: (e) => {
              e.preventDefault();
              e.stopPropagation();
              onOpenLink(c.id);
            },
          },
        );
        toolMap.set("link", link);
      }
      if (controlsConfig.shortcut) {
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
        toolMap.set("shortcut", shortcut);
      }
      if (controlsConfig.recording) {
        const recGroup = recordingGroup(c);
        const record = el(
          "button",
          {
            class: `record-button${c.recording ? " active" : ""}${c.recordingStopping ? " stopping" : ""}`,
            "data-midi-kind":"channel.recording",
            title: t("{name} recording", { name: c.name }),
            "aria-label": t("{name} recording", { name: c.name }),
            "aria-pressed": c.recording,
            disabled: c.recordingStopping,
            onClick: (e) => !blockLinkedEdit(e, c.id, "recording") &&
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
          [
            icon("recLabel"),
            positionMark(c.identity.recording_tap),
            recGroup
              ? el("span", {
                  class: "rec-group",
                  text: recGroup,
                  "aria-hidden": "true",
                })
              : null,
          ],
        );
        toolMap.set("record", record);
      }
      const toolButtons = TOOL_ORDER.filter((key) => toolMap.has(key)).map(
        (key) => ({ key, node: toolMap.get(key) }),
      );
      const upperTools = el(
        "div",
        { class: "channel-tools-upper" },
        toolButtons.map((b) => b.node),
      );
      const buttons = el("div", { class: "channel-tools" }, [
        upperTools,
        iconButton(
          c.muted ? "mute" : "volume",
          t("{name} mute", { name: c.name }),
          (e) => !blockLinkedEdit(e, c.id, "mute") &&
            send(
              { kind: "channel.mute", channel: c.id, value: !c.muted },
              { bypassLink: e.ctrlKey },
            ),
          {
            class: `mute-button${c.muted ? " muted" : ""}`,
            "data-midi-kind":"channel.mute",
            "aria-pressed": c.muted,
          },
        ),
      ]);
      lower.append(clip, rail, thumbTrack, fader, marks, gain, db, buttons);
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
      strip.append(
        ...[input, routing, lowerDivider, lower, footer].filter(Boolean),
      );
      root.append(strip);
      controls.set(c.id, {
        fader,
        syncThumb,
        syncLastGain,
        gain,
        lanes,
        clip,
        lower,
        marks,
        toolButtons,
        sends: sendControls,
      });
    }
    root.style.setProperty(
      "--fx-split",
      `${100 * (p.mixer?.fxRatio ?? 0.72)}%`,
    );
    root.style.setProperty("--min-strip-height", `${minStripHeight}px`);
    root.style.setProperty("--lower-height", `${effectiveLowerHeight}px`);
    root.classList.toggle("empty", shown.length === 0);
    root.classList.toggle("compact-height", compactHeight);
    syncLowerLayout(effectiveLowerHeight, controlsConfig.faderMaxDb, showRouting);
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
  function previewContinuous(ref, value) {
    if (disposed || !Number.isFinite(value)) return;
    const entry = controls.get(ref.channel);
    if (!entry) return;
    const state = store.getState();
    const cfg = resolveChannelControls(state.raw);
    if (ref.kind === "channel.gain" && activeFader !== ref.channel) {
      const clamped = Math.max(-60, Math.min(cfg.faderMaxDb, value));
      entry.fader.value = String(clamped);
      entry.syncLastGain?.(clamped);
      entry.syncThumb(clamped, cfg.faderMaxDb);
      entry.gain.textContent = clamped.toFixed(1);
    } else if (ref.kind === "send.level") {
      const sendCtrl = entry.sends?.get(ref.sendDiscriminator);
      if (sendCtrl) {
        const clamped = Math.max(-60, Math.min(cfg.sendMaxDb, value));
        sendCtrl.setLevel(clamped);
      }
    }
  }
  return {
    render,
    updateMeters,
    previewContinuous,
    invalidateLoudness() {
      frameHasLoudness = false;
      scheduleMeters();
    },
    cancelGestures() {
      cancelSendEntry?.();
      drag.cancel();
      hide();
    },
    dispatchMixerOperation:send,
    getSelectedChannelId,
    clearSelection: () => selectTrack(null),
    dispose() {
      disposed = true;
      lastStructureSignature = undefined;
      clearSpacerFlashes();
      cancelSendEntry?.();
      epochGuard.dispose();
      sizeObserver.disconnect();
      routingOverlay.dispose();
      drag.dispose();
      actions.dispose();
      cancelAnimationFrame(meterFrame);
      hide();
      root.removeEventListener("pointerdown", selectFromPointer, true);
      root.removeEventListener("wheel", routeWheel);
      window.removeEventListener("keydown", onCtrlKey, true);
      window.removeEventListener("keyup", onCtrlKey, true);
      window.removeEventListener("blur", clearCtrl);
      window.removeEventListener("pagehide", hide);
      root.replaceChildren();
    },
  };
}
