import { t } from "../ui/i18n.mjs";
import { el, iconButton } from "../ui/dom.mjs";
import { resolveOperation } from "../operations/catalog.mjs";
import { placeEffect } from "./model.mjs";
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
  },
) {
  const controls = new Map();
  const epochGuard = createEpochGuard(store);
  let levels = new Map(),
    meterEpoch = store.getState().epoch,
    meterFrame;
  function paintMeters() {
    meterFrame = undefined;
    const state = store.getState();
    if (state.epoch !== meterEpoch || !state.ready) levels = new Map();
    for (const [id, { rail }] of controls) {
      const peak = levels.get(id)?.peak || 0;
      rail.querySelector(".meter-fill").style.height =
        `${100 * meterFraction(peak)}%`;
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
    queue = Promise.resolve();
  const safe = (promise) => Promise.resolve(promise).catch(onError);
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
    safe(
      adapter.openMenu(kind, { target, anchor: node.getBoundingClientRect() }),
    );
  function begin() {
    if (gesture) return;
    gesture = true;
    queue = queue.then(() => adapter.beginEdit()).catch(onError);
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
    if (disposed || gesture) return;
    const state = store.getState(),
      p = getProject();
    controls.clear();
    root.replaceChildren();
    const shown = [...state.channels.values()]
      .filter((c) => p.channels[c.id]?.visible)
      .sort((a, b) => Number(a.alignRight) - Number(b.alignRight));
    const maxSlots = Math.max(
      1,
      ...shown.map((c) => p.channels[c.id].fxSlots.length + 1),
    );
    for (const c of shown) {
      const strip = el("section", {
        class: `channel-strip${c.alignRight ? " align-right" : ""}`,
        "aria-label": c.name,
      });
      strip.style.setProperty("--track-color", c.displayColor);
      const input = el("button", {
        class: "channel-input",
        text: c.inputLabel || "—",
        title: c.inputLabel || t("Input"),
      });
      input.onclick = () => menu("Input", c, input);
      input.oncontextmenu = (e) => {
        e.preventDefault();
        menu("InputContext", c, input);
      };
      const fx = el("div", { class: "fx-list" });
      const slots = p.channels[c.id].fxSlots;
      for (let i = 0; i < maxSlots; i++) {
        if (isEditing()) {
          fx.append(slotEditor(c, i));
          continue;
        }
        const instance = slots[i],
          effect = c.effects.find((e) => e.instance === instance);
        if (effect) {
          const row = el("div", { class: "effect-row" }),
            dot = el("button", {
              class: `effect-dot${effect.bypass ? " bypassed" : ""}`,
              title: t("{name} bypass", { name: effect.name }),
              "aria-label": t("{name} bypass", { name: effect.name }),
              "aria-pressed": effect.bypass,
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
              safe(adapter.openEffectEditor({ channel: c.id, instance })),
          });
          row.append(dot, name);
          row.oncontextmenu = (e) => {
            e.preventDefault();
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
        else fx.append(el("div", { class: "fx-empty", "aria-hidden": "true" }));
      }
      const sends = el("div", { class: "send-list" });
      for (const s of c.sends) {
        const name =
          state.channels.get(s.targetChannelId)?.name ||
          state.raw.sidechainLabels?.[s.identity.dest.instance] ||
          s.label ||
          s.targetChannelId;
        const b = el("button", {
          class: `send-row${s.enabled ? "" : " inactive"}`,
          text: `● ${name}`,
          title: `${name} · ${s.levelDb.toFixed(1)} dB`,
        });
        b.onclick = () =>
          menu("SendPrimary", { channel: c.id, send: s.discriminator }, b);
        b.oncontextmenu = (e) => {
          e.preventDefault();
          menu("Send", { channel: c.id, send: s.discriminator }, b);
        };
        sends.append(b);
      }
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
        const valid = epochGuard.capture();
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
      const buttons = el("div", { class: "channel-tools" }, [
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
      strip.append(input, fx, sends, lower, footer);
      root.append(strip);
      controls.set(c.id, { fader, gain, rail });
    }
    root.classList.toggle("empty", shown.length === 0);
    paintMeters();
  }
  const hide = () => end();
  window.addEventListener("pagehide", hide);
  return {
    render,
    updateMeters,
    dispose() {
      disposed = true;
      epochGuard.dispose();
      cancelAnimationFrame(meterFrame);
      end();
      window.removeEventListener("pagehide", hide);
      root.replaceChildren();
    },
  };
}
