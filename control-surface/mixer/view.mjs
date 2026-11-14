import { t } from "../ui/i18n.mjs";
import { el, iconButton, surfaceScale } from "../ui/dom.mjs";
import { resolveOperation } from "../operations/catalog.mjs";
import { placeEffect, planSlotDrop, reorderTracks } from "./model.mjs";
import { createMixerDrag } from "./drag.mjs";
import { normalizeMeters, meterFraction } from "./meters.mjs";
import { createEpochGuard } from "../host/store.mjs";
export function mountMixer(
  root,
  {
    store,
    getProject,
    editProject,
    adapter,
    onError = () => {},
    isEditing = () => false,
    getGeneration = () => 0,
  },
) {
  const controls = new Map();
  let dragging = false;
  const epochGuard = createEpochGuard(store);
  let levels = new Map(),
    meterEpoch = store.getState().epoch,
    meterFrame;
  function paintMeters() {
    meterFrame = undefined;
    const state = store.getState();
    if (state.epoch !== meterEpoch || !state.ready) levels = new Map();
    for (const [id, { rail, rms }] of controls) {
      const peak = levels.get(id)?.peak || 0;
      rail.querySelector(".meter-fill").style.bottom =
        `${100 * meterFraction(peak)}%`;
      const value = levels.get(id)?.rms || 0;
      rms.dataset.rms = String(value);
      rms.setAttribute(
        "aria-valuenow",
        String(
          value > 0 ? Math.max(-60, Math.min(12, 20 * Math.log10(value))) : -60,
        ),
      );
      rms.querySelector(".meter-rms-fill").style.height =
        `${100 * meterFraction(value)}%`;
      rail.dataset.peak = String(peak);
      rail.setAttribute(
        "aria-valuenow",
        String(
          peak > 0 ? Math.max(-60, Math.min(12, 20 * Math.log10(peak))) : -60,
        ),
      );
      rail.classList.toggle("clipping", peak > 1);
    }
  }
  function updateMeters(frame) {
    const state = store.getState();
    meterEpoch = state.epoch;
    levels = normalizeMeters(frame, state);
    if (!meterFrame) meterFrame = requestAnimationFrame(paintMeters);
  }
  let disposed = false,
    gesture = false,
    queue = Promise.resolve(),
    gestureLease = () => false;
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
  const send = (op) => {
    try {
      return safe(
        adapter.execute(
          { ...op, id: "mixer" },
          resolveOperation({ ...op, id: "mixer" }, store.getState()),
        ),
      );
    } catch (error) {
      onError(error);
      return Promise.resolve();
    }
  };
  const menu = (kind, target, node) =>
    safe(() =>
      adapter.openMenu(kind, { target, anchor: node.getBoundingClientRect() }),
    );
  const drag = createMixerDrag(root, {
    onError,
    async onKeyboard(payload, direction) {
      const state = store.getState(),
        c = state.channels.get(payload.channel);
      if (
        !state.ready ||
        state.epoch !== payload.epoch ||
        getGeneration() !== payload.generation ||
        !c
      )
        throw Error("Audcore project or state changed");
      if (payload.kind === "track") {
        const order = [...state.channels.keys()],
          index = order.indexOf(c.id),
          target = order[index + direction];
        if (target)
          await adapter.reorderTracks(reorderTracks(order, c.id, target));
        return;
      }
      const key = payload.kind === "effect" ? "fxSlots" : "sendSlots",
        order =
          payload.kind === "effect"
            ? c.effects.map((e) => e.instance)
            : c.sends.map((s) => s.discriminator),
        index = order.indexOf(payload.id),
        target = index + direction;
      if (target < 0 || target >= order.length) return;
      if (payload.order !== JSON.stringify(order))
        throw Error("Track order changed");
      if (payload.kind === "effect")
        await adapter.moveEffect(
          { channel: c.id, instance: payload.id },
          target,
        );
      else await adapter.moveSend({ channel: c.id, send: payload.id }, target);
      if (getGeneration() !== payload.generation) return;
      editProject((p) => {
        const slots = p.channels[c.id][key],
          a = slots.indexOf(payload.id),
          b = slots.indexOf(order[target]);
        if (a >= 0 && b >= 0) [slots[a], slots[b]] = [slots[b], slots[a]];
        return p;
      });
    },
    onActive(value) {
      dragging = value;
      if (!value) render();
    },
    async onDrop(payload, node) {
      const state = store.getState(),
        targetId = node.dataset.channel;
      if (
        !state.ready ||
        state.epoch !== payload.epoch ||
        getGeneration() !== payload.generation
      )
        throw Error("Audcore project or state changed");
      if (payload.kind === "track") {
        if (payload.order !== JSON.stringify([...state.channels.keys()]))
          throw Error("Track order changed");
        if (payload.channel !== targetId)
          await adapter.reorderTracks(
            reorderTracks(
              [...state.channels.keys()],
              payload.channel,
              targetId,
            ),
          );
        return;
      }
      const source = state.channels.get(payload.channel),
        target = state.channels.get(targetId),
        slot = Number(node.dataset.slot);
      if (!source || !target) throw Error("Channel is missing");
      const property = payload.kind === "effect" ? "fxSlots" : "sendSlots";
      const leading = Number(node.dataset.leading || 0);
      const slots = [
        ...Array(leading).fill(null),
        ...(getProject().channels[targetId][property] || []),
      ];
      if (payload.kind === "send" && payload.channel !== targetId)
        throw Error("Move sends within the same channel");
      const copy = payload.channel !== targetId;
      const order =
        payload.kind === "effect"
          ? target.effects.map((e) => e.instance)
          : target.sends.map((s) => s.discriminator);
      const sourceOrder =
        payload.kind === "effect"
          ? source.effects.map((e) => e.instance)
          : source.sends.map((s) => s.discriminator);
      if (
        payload.order !== JSON.stringify(sourceOrder) ||
        node.dataset.order !== JSON.stringify(order)
      )
        throw Error("Track order changed");
      let plan = planSlotDrop(slots, payload.id, slot, order, { copy });
      if (copy) {
        const existing = new Set(order);
        await adapter.copyEffect(
          { channel: source.id, instance: payload.id },
          target.id,
          plan.index,
        );
        const next = await waitForState((s) => {
          const candidates =
            s.channels
              .get(target.id)
              ?.effects.filter((e) => !existing.has(e.instance)) || [];
          return candidates.length === 1 ? candidates[0] : null;
        });
        plan.slots[slot] = next.instance;
      } else if (plan.index !== null) {
        if (payload.kind === "effect")
          await adapter.moveEffect(
            { channel: source.id, instance: payload.id },
            plan.index,
          );
        else
          await adapter.moveSend(
            { channel: source.id, send: payload.id },
            plan.index,
          );
      }
      if (getGeneration() !== payload.generation) return;
      editProject((p) => ({
        ...p,
        channels: {
          ...p.channels,
          [targetId]: { ...p.channels[targetId], [property]: plan.slots },
        },
      }));
    },
  });
  function waitForState(predicate) {
    return new Promise((resolve, reject) => {
      const current = predicate(store.getState());
      if (current) {
        resolve(current);
        return;
      }
      let stop;
      const timer = setTimeout(() => {
        stop?.();
        reject(Error("Waiting for the copied effect; check the native rack"));
      }, 4000);
      stop = store.subscribe(({ after }) => {
        if (!after.ready) return;
        const value = predicate(after);
        if (value) {
          clearTimeout(timer);
          stop();
          resolve(value);
        }
      });
    });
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
  function bindSendLevel(node, c, s) {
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
    let value = s.levelDb;
    const write = (next) => {
      value = Math.round(Math.max(-120, Math.min(12, next)) * 10) / 10;
      node.textContent = `${value.toFixed(1)} dB`;
      const valid = gestureLease,
        db = value;
      queue = queue
        .then(() =>
          valid() ? adapter.setSendValue(target, "level", db) : undefined,
        )
        .catch(onError);
    };
    node.onpointerdown = (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      begin();
      node.classList.add("dragging");
      const start = e.clientX,
        initial = value,
        scale = surfaceScale(root);
      node.setPointerCapture(e.pointerId);
      const move = (ev) => write(initial + (ev.clientX - start) / scale / 4);
      const finish = () => {
        node.removeEventListener("pointermove", move);
        node.removeEventListener("pointerup", finish);
        node.removeEventListener("pointercancel", finish);
        node.classList.remove("dragging");
        end();
      };
      node.addEventListener("pointermove", move);
      node.addEventListener("pointerup", finish);
      node.addEventListener("pointercancel", finish);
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
    node.onkeyup = end;
    node.onblur = end;
    node.ondblclick = () => {
      begin();
      write(0);
      end();
    };
  }
  function begin() {
    if (gesture) return;
    gesture = true;
    gestureLease = epochGuard.capture();
    const valid = gestureLease;
    queue = queue
      .then(() => (valid() ? adapter.beginEdit() : undefined))
      .catch(onError);
  }
  function end() {
    if (!gesture) return;
    gesture = false;
    queue = queue
      .then(() => adapter.endEdit())
      .catch(onError)
      .then(render);
  }
  function slotEditor(channel, slot) {
    const slots = getProject().channels[channel.id].fxSlots;
    const picker = el("select", { "aria-label": t("Effect display slot") }, [
      el("option", { value: "", text: t("Empty") }),
      ...channel.effects.map((e) =>
        el("option", { value: e.instance, text: e.name }),
      ),
    ]);
    picker.value = slots[slot] ?? "";
    picker.onchange = () => {
      editProject((p) =>
        placeEffect(p, {
          channelId: channel.id,
          instance: picker.value || null,
          slot,
        }),
      );
    };
    return picker;
  }
  function render() {
    if (disposed || gesture || dragging) return;
    const state = store.getState(),
      p = getProject();
    controls.clear();
    root.replaceChildren();
    const shown = [...state.channels.values()].filter(
      (c) => p.channels[c.id]?.visible,
    );
    const maxSlots = Math.max(
      1,
      ...shown.map((c) => p.channels[c.id].fxSlots.length + 1),
    );
    for (const c of shown) {
      const strip = el("section", {
        class: `channel-strip${c.alignRight ? " align-right" : ""}${c.muted ? " muted" : ""}`,
        "data-channel": c.id,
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
        text: c.inputLabel || "—",
        title: c.inputLabel || t("Input"),
      });
      input.onclick = () => menu("Input", c, input);
      input.oncontextmenu = (e) => {
        e.preventDefault();
        e.stopPropagation();
        menu("InputContext", c, input);
      };
      const fx = el("div", { class: "fx-list" });
      const slots = p.channels[c.id].fxSlots;
      const routingBudget = Math.max(64, root.clientHeight - 326),
        ratio = p.mixer?.fxRatio ?? 0.72;
      const fxCount = Math.min(
        128,
        Math.max(maxSlots + 2, Math.floor((routingBudget * ratio) / 32)),
      );
      for (let i = 0; i < fxCount; i++) {
        if (isEditing()) {
          fx.append(slotEditor(c, i));
          continue;
        }
        const instance = slots[i],
          effect = c.effects.find((e) => e.instance === instance);
        if (effect) {
          const row = el("div", {
              class: `effect-row${effect.offline ? " offline" : ""}`,
            }),
            dot = el("button", {
              class: `effect-dot${effect.bypass ? " bypassed" : ""}`,
              title: t("{name} bypass", { name: effect.name }),
              "aria-label": t("{name} bypass", { name: effect.name }),
              "aria-pressed": effect.bypass,
              disabled: effect.offline,
            });
          dot.onclick = () =>
            send({
              kind: "effect.bypass",
              channel: c.id,
              instance,
              value: !effect.bypass,
            });
          const name = el("button", {
            class: "effect-name",
            text: effect.name,
            title: effect.name,
            onClick: () =>
              safe(() => adapter.openEffectEditor({ channel: c.id, instance })),
          });
          drag.bind(name, {
            kind: "effect",
            channel: c.id,
            id: instance,
            epoch: state.epoch,
            generation: getGeneration(),
            order: JSON.stringify(c.effects.map((e) => e.instance)),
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
          row.oncontextmenu = (e) => {
            e.preventDefault();
            e.stopPropagation();
            menu("Effect", { channel: c.id, instance }, row);
          };
          fx.append(row);
        } else if (instance)
          fx.append(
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
            "data-order": JSON.stringify(c.effects.map((e) => e.instance)),
          });
          if (i === Math.max(0, slots.findLastIndex((x) => x !== null) + 1))
            gap.append(
              iconButton(
                "plus",
                t("Add effect"),
                () => safe(() => adapter.addEffect(c.id)),
                { class: "add-effect" },
              ),
            );
          fx.append(gap);
        }
      }
      const sends = el("div", { class: "send-list" });
      const sendSlots =
        p.channels[c.id].sendSlots || c.sends.map((s) => s.discriminator);
      const leading = Math.max(
        0,
        Math.floor((routingBudget * (1 - ratio) - 5) / 24) -
          sendSlots.length -
          2,
      );
      for (let i = 0; i < leading; i++)
        sends.append(
          el("div", {
            class: "send-empty",
            "data-drop-kind": "send",
            "data-channel": c.id,
            "data-slot": i,
            "data-leading": leading,
            "data-order": JSON.stringify(c.sends.map((s) => s.discriminator)),
          }),
        );
      sends.append(
        iconButton(
          "plus",
          t("Add send"),
          (e) => menu("AddSend", c, e.currentTarget),
          { class: "add-send" },
        ),
      );
      for (let slot = 0; slot < Math.min(128, sendSlots.length + 1); slot++) {
        const id = sendSlots[slot],
          s = c.sends.find((s) => s.discriminator === id);
        if (!s) {
          if (id) {
            sends.append(
              el("div", {
                class: "send-row missing",
                text: t("Missing send"),
                title: id,
              }),
            );
            continue;
          }
          sends.append(
            el("div", {
              class: "send-empty",
              "data-drop-kind": "send",
              "data-channel": c.id,
              "data-slot": slot,
              "data-order": JSON.stringify(c.sends.map((s) => s.discriminator)),
            }),
          );
          continue;
        }
        const name =
          state.channels.get(s.targetChannelId)?.name ||
          state.raw.sidechainLabels?.[s.identity.dest.instance] ||
          s.label ||
          s.targetChannelId;
        const row = el("div", {
          class: `send-row${s.enabled ? "" : " inactive"}`,
        });
        const enable = el("button", {
          class: `effect-dot send-enable${s.enabled ? "" : " bypassed"}`,
          title: t("{name} enabled", { name }),
          "aria-label": t("{name} enabled", { name }),
          "aria-pressed": s.enabled,
        });
        enable.onclick = () =>
          safe(() =>
            adapter.setSendValue(
              {
                channel: c.id,
                send: s.discriminator,
                destination: s.targetChannelId,
              },
              "enabled",
              !s.enabled,
            ),
          );
        const label = el("button", {
          class: "send-name",
          text: name,
          title: name,
        });
        label.onclick = () =>
          menu("SendPrimary", { channel: c.id, send: s.discriminator }, label);
        drag.bind(label, {
          kind: "send",
          channel: c.id,
          id: s.discriminator,
          epoch: state.epoch,
          generation: getGeneration(),
          order: JSON.stringify(c.sends.map((s) => s.discriminator)),
        });
        const level = el("button", {
          class: "send-level",
          text: `${s.levelDb.toFixed(1)} dB`,
          title: t("Send level (dB)"),
          "aria-label": t("{name} send level (dB)", { name }),
        });
        bindSendLevel(level, c, s);
        row.append(enable, label, level);
        row.oncontextmenu = (e) => {
          e.preventDefault();
          e.stopPropagation();
          menu("Send", { channel: c.id, send: s.discriminator }, row);
        };
        sends.append(row);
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
      fader.onpointerdown = begin;
      fader.onpointerup = end;
      fader.onpointercancel = end;
      fader.onblur = end;
      fader.onkeydown = (e) => {
        if (e.key.startsWith("Arrow")) begin();
      };
      fader.onkeyup = end;
      fader.oninput = () => {
        const value = Number(fader.value);
        gain.textContent = value.toFixed(1);
        const valid = gestureLease;
        queue = queue.then(() =>
          valid()
            ? send({ kind: "channel.gain", channel: c.id, value })
            : undefined,
        );
      };
      fader.ondblclick = () =>
        send({ kind: "channel.gain", channel: c.id, value: 0 });
      const marks = el(
        "div",
        { class: "fader-marks" },
        ["0", "12", "24", "36", "48"].map((text) => el("span", { text })),
      );
      const rail = el(
        "div",
        {
          class: "meter-rail",
          role: "meter",
          "aria-label": t("{name} level (dBFS)", { name: c.name }),
          "aria-valuemin": -60,
          "aria-valuemax": 12,
          "aria-valuenow": -60,
        },
        el("div", { class: "meter-fill" }),
      );
      const rms = el(
        "div",
        {
          class: "meter-rms",
          role: "meter",
          "aria-label": t("{name} RMS level (dBFS)", { name: c.name }),
          "aria-valuemin": -60,
          "aria-valuemax": 12,
          "aria-valuenow": -60,
        },
        el("div", { class: "meter-rms-fill" }),
      );
      rail.prepend(rms);
      const buttons = el("div", { class: "channel-tools" }, [
        iconButton(
          "link",
          t("{name} link", { name: c.name }),
          (e) => menu("Link", c, e.currentTarget),
          {
            class: "icon-button channel-link",
            onContextmenu: (e) => {
              e.preventDefault();
              e.stopPropagation();
              menu("LinkSettings", c, e.currentTarget);
            },
          },
        ),
        iconButton("keyboard", t("{name} shortcut", { name: c.name }), (e) =>
          menu("Shortcut", c, e.currentTarget),
        ),
        el("button", {
          class: `record-button${c.recording ? " active" : ""}`,
          text: "REC",
          "aria-label": t("{name} recording", { name: c.name }),
          "aria-pressed": c.recording,
          onClick: () =>
            send({
              kind: "channel.recording",
              channel: c.id,
              value: !c.recording,
            }),
        }),
        iconButton(
          "record",
          t("{name} mute", { name: c.name }),
          () => send({ kind: "channel.mute", channel: c.id, value: !c.muted }),
          {
            class: `mute-button${c.muted ? " muted" : ""}`,
            "aria-pressed": c.muted,
          },
        ),
      ]);
      lower.append(rail, fader, marks, gain, db, buttons);
      const footer = el("button", {
        class: "channel-footer",
        text: `${c.icon} ${c.name}`,
        title: c.name,
      });
      footer.onclick = () =>
        safe(
          adapter.openMenu("Channel", {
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
      controls.set(c.id, { fader, gain, rail, rms });
    }
    root.style.setProperty(
      "--fx-split",
      `${100 * (p.mixer?.fxRatio ?? 0.72)}%`,
    );
    root.classList.toggle("empty", shown.length === 0);
    root.classList.toggle("compact-height", root.clientHeight < 260);
    paintMeters();
  }
  const hide = () => end();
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
  window.addEventListener("pagehide", hide);
  return {
    render,
    updateMeters,
    dispose() {
      disposed = true;
      epochGuard.dispose();
      drag.dispose();
      cancelAnimationFrame(meterFrame);
      end();
      window.removeEventListener("pagehide", hide);
      root.replaceChildren();
    },
  };
}
