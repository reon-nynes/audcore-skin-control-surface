import { el, icon, iconButton, surfaceScale } from "../ui/dom.mjs";
import {
  buildActionLabel,
  effectDropdownOptions,
  effectSlotNumber,
} from "../ui/action-label.mjs";
import {
  closeActiveDropdown,
  createDropdown,
  hasOpenDropdown,
} from "../ui/dropdown.mjs";
import { t, getLanguage } from "../ui/i18n.mjs";
import { formatMidiNote } from "./inputs.mjs";
import {
  describeOperation,
  getOperationDefinitions,
  resolveOperation,
} from "../operations/catalog.mjs";
import {
  defaultRange,
  effectiveRange,
  mapValue,
  operationFor,
  sourceKey,
  targetKey,
} from "./mappings.mjs";
import {
  bringFloatingToFront,
  formatMaxTwoDecimals,
  makeFloatingCornerResizers,
} from "../editor/view.mjs";

const MIN_MIDI_WIDTH = 620;
const DEFAULT_MIDI_WIDTH = 740;
const MIN_MIDI_HEIGHT = 300;
const DEFAULT_MIDI_HEIGHT = 480;

export function mountMidiView({
  getProject,
  getState,
  editProject,
  learn,
  inputs,
  getPorts,
  getLearnPortId = () => "",
  setLearnPortId = () => {},
  getLiveValue = () => undefined,
  available,
  onError,
  onLearn,
  getWindowState = () => null,
  onWindowChange = () => {},
  onOpenChange = () => {},
  blocked,
}) {
  const root = el("aside", {
    class: "midi-setup",
    hidden: true,
    "aria-label": "MIDI",
  });
  document.querySelector("#toolbar").after(root);
  const dialog = el("dialog", {
    class: "midi-warning",
    "aria-labelledby": "midi-warning-title",
  });
  document.body.append(dialog);
  const unavailableDialog = el("dialog", {
    class: "midi-unavailable-dialog",
    "aria-labelledby": "midi-unavailable-title",
  });
  document.body.append(unavailableDialog);
  function showUnavailableModal() {
    unavailableDialog.replaceChildren(
      el("h2", { id: "midi-unavailable-title", text: t("MIDI unavailable") }),
      el("p", {
        text: t(
          "MIDI devices could not be retrieved. MIDI Learn has been disabled, and your existing MIDI mappings have been kept.",
        ),
      }),
      el("footer", { class: "midi-unavailable-actions" }, [
        el("button", {
          type: "button",
          class: "settings-primary",
          text: t("OK"),
          onClick: () => {
            if (unavailableDialog.open) unavailableDialog.close();
          },
        }),
      ]),
    );
    if (!unavailableDialog.open) unavailableDialog.showModal();
  }
  function handleUnavailable() {
    close({ silent: true });
    showUnavailableModal();
  }
  let opened = false,
    selected = "",
    manualDraft = null,
    choices = [],
    signature,
    lastMode,
    position = { x: 24, y: 56 },
    size = { width: DEFAULT_MIDI_WIDTH, height: DEFAULT_MIDI_HEIGHT },
    dragging = false,
    resizing = false,
    adderKind = "channel.gain",
    adderButtonId,
    adderChannelId,
    adderEffectId,
    adderSendId,
    adderParamId,
    liveBadgeNode = null,
    liveBadgeSource = null;

  function applyLiveBadge(node, source, value) {
    if (!node || !source) return;
    if (source.family === "note") {
      const pressed = typeof value === "number" && value > 0;
      node.classList.add("is-note");
      node.classList.toggle("pressed", pressed);
      node.classList.toggle("active", pressed);
      node.textContent = formatMidiNote(source.number) || "—";
    } else {
      node.classList.remove("is-note", "pressed");
      node.classList.toggle("active", value !== undefined);
      node.textContent = value !== undefined ? String(value) : "—";
    }
  }

  function updateLiveMonitor() {
    if (!opened || !liveBadgeNode || !liveBadgeSource) return;
    applyLiveBadge(liveBadgeNode, liveBadgeSource, getLiveValue(liveBadgeSource));
  }

  const syncWindowState = () => {
    const saved = getWindowState?.();
    position = {
      x: Number.isFinite(saved?.x) ? saved.x : 24,
      y: Number.isFinite(saved?.y) ? saved.y : 56,
    };
    size = {
      width: Number.isFinite(saved?.width) ? saved.width : DEFAULT_MIDI_WIDTH,
      height: Number.isFinite(saved?.height) ? saved.height : DEFAULT_MIDI_HEIGHT,
    };
  };
  const emitWindowState = () => {
    onWindowChange({
      x: Math.round(position.x),
      y: Math.round(position.y),
      width: Math.round(size.width),
      height: Math.round(size.height),
      open: opened,
    });
  };
  syncWindowState();

  const listeners = new AbortController();
  const bringFront = () => bringFloatingToFront(root);
  root.addEventListener("pointerdown", bringFront, true);

  const button = (label, action, className) =>
    el("button", {
      type: "button",
      class: className,
      text: t(label),
      onClick: () => {
        try {
          action();
          render();
        } catch (error) {
          onError(error);
          render(true);
        }
      },
    });

  const iconAction = (glyph, label, action, className = "icon-button") =>
    iconButton(
      glyph,
      t(label),
      (e) => {
        e.stopPropagation();
        try {
          action();
          render();
        } catch (error) {
          onError(error);
          render(true);
        }
      },
      { class: className },
    );

  function sourceName(s) {
    const ports = getPorts().inputs;
    const port = ports.find((p) => p.id === s.portId);
    const duplicateName =
      port && ports.some((p) => p.id !== port.id && p.name === port.name);
    const name = duplicateName
      ? port.name + " (" + port.id + ")"
      : port?.name || s.portId;
    const base = t("{port} · Ch {channel} · {control} {number}", {
      port: name,
      channel: s.channel,
      control: s.family === "cc" ? "CC" : t("Note"),
      number: s.number,
    });
    return s.family === "note"
      ? `${base} (${t(s.trigger === "off" ? "Note Off" : "Note On")})`
      : base;
  }

  const label = (ref) =>
    ref.kind === "surface.button"
      ? getProject().buttons.find((b) => b.id === ref.buttonId)?.text ||
        ref.buttonId
      : describeOperation(ref, getState());

  function buildTargetLabel(ref, className = "midi-target-name") {
    const project = getProject();
    const state = getState();
    const slotNum =
      ref.channel && ref.instance
        ? effectSlotNumber(project, state, ref.channel, ref.instance)
        : 0;
    const fullText =
      label(ref) + (slotNum > 0 ? " · " + t("Slot {n}", { n: slotNum }) : "");
    const def = getOperationDefinitions().find((d) => d.kind === ref.kind);
    return buildActionLabel({
      op: ref,
      def,
      project,
      state,
      title: fullText,
      className,
      pillClass: "midi-track-pill",
    });
  }

  const close = ({ silent = false } = {}) => {
    const wasOpen = opened;
    opened = false;
    selected = "";
    manualDraft = null;
    choices = [];
    closeActiveDropdown();
    onLearn(false);
    learn.discard();
    root.classList.remove("learning");
    root.hidden = true;
    if (dialog.open) dialog.close();
    signature = undefined;
    if (wasOpen && !silent) emitWindowState();
    if (wasOpen) onOpenChange(false);
  };

  function stop() {
    const before = learn.snapshot();
    learn.stop();
    const after = learn.snapshot();
    choices = [];
    const saved = after.mode === "idle" && after.source ? after.source : null;
    if (after.mode !== "warning") {
      onLearn(false, saved || (before.targets.length ? before.source : null));
    }
    if (saved) {
      selected = sourceKey(saved);
      manualDraft = null;
    }
  }

  function editTargets(key, change) {
    editProject((p) => ({
      ...p,
      midiMappings: p.midiMappings.flatMap((m) => {
        if (sourceKey(m.source) !== key) return [m];
        const targets = change(m.targets);
        return targets.length ? [{ ...m, targets }] : [];
      }),
    }));
  }

  function updateMappingSource(oldKey, nextSource) {
    const nextKey = sourceKey(nextSource);
    if (manualDraft) {
      manualDraft = { ...manualDraft, source: nextSource };
      render(true);
      return;
    }
    if (nextKey === oldKey) return;
    const existing = getProject().midiMappings;
    if (existing.some((m) => sourceKey(m.source) === nextKey)) {
      onError(t("Source already mapped"));
      render(true);
      return;
    }
    editProject((p) => ({
      ...p,
      midiMappings: p.midiMappings.map((m) =>
        sourceKey(m.source) === oldKey ? { ...m, source: nextSource } : m,
      ),
    }));
    selected = nextKey;
    render(true);
  }

  function startManualMapping() {
    const ports = getPorts().inputs;
    const defaultPort =
      ports.find((p) => p.enabled)?.id || ports[0]?.id || "midi-1";
    const existingKeys = new Set(
      getProject().midiMappings.map((m) => sourceKey(m.source)),
    );
    let number = 0;
    while (
      number < 127 &&
      existingKeys.has(
        sourceKey({ portId: defaultPort, channel: 1, family: "cc", number }),
      )
    )
      number++;
    manualDraft = {
      source: { portId: defaultPort, channel: 1, family: "cc", number },
    };
    selected = "__manual_draft__";
    render(true);
  }

  function applyBox() {
    const parent = root.parentElement;
    if (!parent) return;
    const vw = parent.clientWidth,
      vh = parent.clientHeight;
    const minW = Math.min(MIN_MIDI_WIDTH, Math.max(240, vw - 12));
    const width = Math.max(minW, Math.min(size.width, vw - 12));
    const x = Math.max(6, Math.min(position.x, vw - width - 6));
    const y = Math.max(6, Math.min(position.y, vh - 100));
    const maxH = Math.max(160, vh - y - 8);
    root.style.left = `${x}px`;
    root.style.top = `${y}px`;
    root.style.width = `${width}px`;
    root.style.maxHeight = `${maxH}px`;
    if (size.height !== null) {
      root.style.height = `${Math.max(Math.min(MIN_MIDI_HEIGHT, maxH), Math.min(size.height, maxH))}px`;
    } else {
      root.style.height = "";
    }
  }

  function clearBox() {
    root.style.left = "";
    root.style.top = "";
    root.style.width = "";
    root.style.height = "";
    root.style.maxHeight = "";
  }

  function makeResizeHandles() {
    return makeFloatingCornerResizers(root, {
      getBounds: () =>
        root.parentElement
          ? {
              width: root.parentElement.clientWidth,
              height: root.parentElement.clientHeight,
            }
          : null,
      getMin: (parent) => ({
        minW: Math.min(MIN_MIDI_WIDTH, Math.max(240, parent.width - 12)),
        minH: Math.min(MIN_MIDI_HEIGHT, Math.max(160, parent.height - 14)),
      }),
      onFocus: bringFront,
      onStart: () => {
        resizing = true;
      },
      onResize: ({ x, y, width, height }) => {
        position = { x, y };
        size = { width, height };
        applyBox();
      },
      onEnd: () => {
        resizing = false;
        emitWindowState();
      },
      margin: 6,
    });
  }

  function buildSourceBar(source, oldKey, ports) {
    const portOptions = ports.inputs.map((p) => [p.id, p.name]);
    if (!portOptions.some(([id]) => id === source.portId)) {
      portOptions.unshift([source.portId, source.portId]);
    }
    const portSel = createDropdown({
      label: t("Device"),
      title: t("Device"),
      className: "midi-src-port",
      options: portOptions,
      value: source.portId,
      onChange: (v) => updateMappingSource(oldKey, { ...source, portId: v }),
    });

    const chSel = createDropdown({
      label: t("MIDI channel"),
      title: t("MIDI channel"),
      className: "midi-src-ch",
      options: Array.from({ length: 16 }, (_, i) => [
        String(i + 1),
        `Ch ${i + 1}`,
      ]),
      value: String(source.channel),
      onChange: (v) =>
        updateMappingSource(oldKey, { ...source, channel: Number(v) }),
    });

    const famSel = createDropdown({
      label: t("Type"),
      title: t("Type"),
      className: "midi-src-fam",
      options: [
        ["cc", "CC"],
        ["note", t("Note")],
      ],
      value: source.family,
      onChange: (family) => {
        const next = { ...source, family };
        if (family !== "note") delete next.trigger;
        updateMappingSource(oldKey, next);
      },
    });

    const numInput = el("input", {
      class: "midi-src-num",
      type: "number",
      min: 0,
      max: 127,
      step: 1,
      value: source.number,
      title: t("Number"),
      "aria-label": t("Number"),
    });
    numInput.onchange = () => {
      const n = Math.round(numInput.valueAsNumber);
      if (!Number.isInteger(n) || n < 0 || n > 127) {
        numInput.value = String(source.number);
        return;
      }
      numInput.value = String(n);
      updateMappingSource(oldKey, { ...source, number: n });
    };

    let trigSel = null;
    if (source.family === "note") {
      trigSel = createDropdown({
        label: t("Note trigger"),
        title: t("Note trigger"),
        className: "midi-src-trig",
        options: [
          ["on", t("Note On")],
          ["off", t("Note Off")],
        ],
        value: source.trigger === "off" ? "off" : "on",
        onChange: (v) => {
          const next = { ...source };
          if (v === "off") next.trigger = "off";
          else delete next.trigger;
          updateMappingSource(oldKey, next);
        },
      });
    }

    const liveBadge = el("span", {
      class: "midi-live-value",
      "aria-live": "polite",
    });
    liveBadgeNode = liveBadge;
    liveBadgeSource = source;
    applyLiveBadge(liveBadge, source, getLiveValue(source));

    return el("div", { class: "midi-source-bar" }, [
      el("span", { class: "midi-source-label", text: t("Source") }),
      portSel,
      chSel,
      famSel,
      numInput,
      trigSel,
      liveBadge,
    ]);
  }

  function targetRow(key, target) {
    const { ref } = target,
      bounds = defaultRange(ref, getState()),
      range = effectiveRange(target.range, bounds),
      id = targetKey(ref);

    const fields = el("div", { class: "midi-target-fields" });
    if (range.type === "continuous") {
      // Linear mapping endpoints: Start can be higher than End for reversed control.
      for (const [field, name] of [
        ["min", "Start"],
        ["max", "End"],
      ]) {
        const ariaLabel = t(name);
        const input = el("input", {
          type: "number",
          step: "any",
          min: bounds.min,
          max: bounds.max,
          value: formatMaxTwoDecimals(range[field]),
          "aria-label": ariaLabel,
          title: ariaLabel,
        });
        input.onchange = () => {
          const raw = input.valueAsNumber;
          if (!input.value || !input.checkValidity() || !Number.isFinite(raw)) {
            input.value = String(formatMaxTwoDecimals(range[field]));
            return;
          }
          const value = formatMaxTwoDecimals(raw);
          try {
            const nextRange = effectiveRange(
              { ...range, [field]: value },
              bounds,
            );
            input.value = String(formatMaxTwoDecimals(nextRange[field]));
            editTargets(key, (targets) =>
              targets.map((v) =>
                targetKey(v.ref) === id ? { ...v, range: nextRange } : v,
              ),
            );
          } catch (e) {
            onError(e);
            input.value = String(formatMaxTwoDecimals(range[field]));
          }
          render();
        };
        fields.append(
          el("label", { class: "midi-range-field", title: ariaLabel }, [
            el("span", { text: ariaLabel }),
            input,
          ]),
        );
      }
    } else {
      // Switch / Action targets: just Decision point (%) + Reversed checkbox (no Start%/End%).
      const isReversed = range.min > range.max;
      const thresholdPct = formatMaxTwoDecimals(
        Math.max(
          0,
          Math.min(
            100,
            range.min + (range.decision / 100) * (range.max - range.min),
          ),
        ),
      );
      const applySwitch = (nextThreshold, nextReversed) => {
        const clamped = formatMaxTwoDecimals(
          Math.max(0, Math.min(100, nextThreshold)),
        );
        const nextRange = {
          ...range,
          min: nextReversed ? 100 : 0,
          max: nextReversed ? 0 : 100,
          decision: nextReversed ? formatMaxTwoDecimals(100 - clamped) : clamped,
        };
        editTargets(key, (targets) =>
          targets.map((v) =>
            targetKey(v.ref) === id ? { ...v, range: nextRange } : v,
          ),
        );
      };
      const threshLabel = t("Decision point (%)");
      const threshInput = el("input", {
        type: "number",
        step: "any",
        min: 0,
        max: 100,
        value: thresholdPct,
        "aria-label": threshLabel,
        title: threshLabel,
      });
      threshInput.onchange = () => {
        const raw = threshInput.valueAsNumber;
        if (
          !threshInput.value ||
          !threshInput.checkValidity() ||
          !Number.isFinite(raw)
        ) {
          threshInput.value = String(thresholdPct);
          return;
        }
        try {
          applySwitch(raw, isReversed);
        } catch (e) {
          onError(e);
          threshInput.value = String(thresholdPct);
        }
        render();
      };
      const revCheck = el("input", {
        type: "checkbox",
        checked: isReversed,
        "aria-label": t("Reversed"),
        onChange: (e) => {
          try {
            applySwitch(thresholdPct, e.target.checked);
          } catch (err) {
            onError(err);
          }
          render();
        },
      });
      fields.append(
        el("label", { class: "midi-range-field", title: threshLabel }, [
          el("span", { text: t("Threshold (%)") }),
          threshInput,
        ]),
        el("label", { class: "check-field midi-reversed-field" }, [
          revCheck,
          el("span", { text: t("Reversed") }),
        ]),
      );
    }

    const removeBtn = iconAction(
      "trash",
      "Remove target",
      () =>
        editTargets(key, (targets) =>
          targets.filter((v) => targetKey(v.ref) !== id),
        ),
      "icon-button danger-icon-btn row-trash-btn",
    );
    const unavailableBadge = !available(ref)
      ? el("span", { class: "midi-state", text: t("Unavailable") })
      : null;

    return el("div", { class: "midi-target" }, [
      buildTargetLabel(ref),
      unavailableBadge,
      fields,
      removeBtn,
    ]);
  }

  const SURFACE_TARGET = "__surface__";

  function buildTargetAdder(container, activeSource, existingTargets) {
    const draw = () => {
      container.replaceChildren();
      const state = getState(),
        project = getProject();
      const midiDefs = getOperationDefinitions().filter(
        (d) => d.type !== "string" && d.scope !== "transport",
      );
      const channels = [...state.channels.values()];
      if (
        adderChannelId !== SURFACE_TARGET &&
        !state.channels.has(adderChannelId)
      ) {
        adderChannelId =
          adderKind === "surface.button"
            ? SURFACE_TARGET
            : (channels[0]?.id ?? SURFACE_TARGET);
      }

      const makeSel = (ariaLabel, opts, val, onChange, cls) =>
        createDropdown({
          label: ariaLabel,
          title: ariaLabel,
          className: cls,
          options: opts,
          value: val ?? "",
          onChange: (v) => {
            onChange(v);
            draw();
          },
        });

      const sourceOptions = [
        ...channels.map((c) => [c.id, c.icon ? `${c.icon} ${c.name}` : c.name]),
        [SURFACE_TARGET, t("Control surface button")],
      ];
      container.append(
        makeSel(
          t("Channel"),
          sourceOptions,
          adderChannelId,
          (v) => {
            adderChannelId = v;
            adderEffectId = undefined;
            adderSendId = undefined;
            adderParamId = undefined;
            if (v === SURFACE_TARGET) adderKind = "surface.button";
            else if (!midiDefs.some((d) => d.kind === adderKind))
              adderKind = midiDefs[0]?.kind;
          },
          "adder-select adder-ch",
        ),
      );

      let ref = null;
      if (adderChannelId === SURFACE_TARGET) {
        const buttons = project.buttons;
        if (!buttons.some((b) => b.id === adderButtonId))
          adderButtonId = buttons[0]?.id;
        container.append(
          makeSel(
            t("Button"),
            buttons.map((b) => [b.id, b.text || t("Button")]),
            adderButtonId,
            (v) => {
              adderButtonId = v;
            },
            "adder-select adder-op",
          ),
        );
        if (adderButtonId)
          ref = { kind: "surface.button", buttonId: adderButtonId };
      } else {
        if (!midiDefs.some((d) => d.kind === adderKind))
          adderKind = midiDefs[0]?.kind;
        const def = midiDefs.find((d) => d.kind === adderKind);
        container.append(
          makeSel(
            t("Operation"),
            midiDefs.map((d) => [d.kind, t(d.label)]),
            adderKind,
            (v) => {
              adderKind = v;
            },
            "adder-select adder-op",
          ),
        );
        const c = state.channels.get(adderChannelId);
        if (c && def) {
          ref = { kind: adderKind, channel: adderChannelId };
          if (def.scope === "effect") {
            if (!c.effects.some((e) => e.instance === adderEffectId))
              adderEffectId = c.effects[0]?.instance;
            container.append(
              makeSel(
                t("Effect"),
                effectDropdownOptions(project, state, c),
                adderEffectId,
                (v) => {
                  adderEffectId = v;
                  adderParamId = undefined;
                },
                "adder-select adder-sub",
              ),
            );
            if (adderEffectId) ref.instance = adderEffectId;
            else ref = null;
            if (ref && adderKind === "effect.primary") {
              const params =
                c.effects.find((e) => e.instance === adderEffectId)?.primaries ||
                [];
              if (!params.some((p) => p.id === adderParamId))
                adderParamId = params[0]?.id;
              container.append(
                el("span", { class: "adder-line-break", "aria-hidden": "true" }),
                makeSel(
                  t("Parameter"),
                  params.map((p) => [p.id, p.name]),
                  adderParamId,
                  (v) => {
                    adderParamId = v;
                  },
                  "adder-select adder-sub adder-param",
                ),
              );
              if (adderParamId) ref.parameter = adderParamId;
              else ref = null;
            }
          } else if (def.scope === "send") {
            const sends = c.sends.filter((s) => s.replayable !== false);
            if (!sends.some((s) => s.discriminator === adderSendId))
              adderSendId = sends[0]?.discriminator;
            const send = sends.find((s) => s.discriminator === adderSendId);
            container.append(
              makeSel(
                t("Send"),
                sends.map((s) => [
                  s.discriminator,
                  state.channels.get(s.targetChannelId)?.name ||
                    s.label ||
                    s.targetChannelId,
                ]),
                adderSendId,
                (v) => {
                  adderSendId = v;
                },
                "adder-select adder-sub",
              ),
            );
            if (send) {
              ref.sendDiscriminator = send.discriminator;
              ref.sendTarget = send.targetChannelId;
            } else ref = null;
          }
        }
      }

      let valid = false;
      let range;
      if (ref) {
        try {
          range = defaultRange(ref, state);
          if (ref.kind !== "surface.button") {
            resolveOperation(operationFor(ref, mapValue(range, 0)), state);
          }
          const tk = targetKey(ref);
          valid = !existingTargets.some((item) => targetKey(item.ref) === tk);
        } catch {
          valid = false;
        }
      }

      container.append(
        iconAction(
          "plus",
          "Add target",
          () => {
            if (!valid || !ref) return;
            const entry = { ref, range };
            const sk = sourceKey(activeSource);
            if (manualDraft) {
              const cur = getProject().midiMappings;
              if (cur.some((m) => sourceKey(m.source) === sk)) {
                editTargets(sk, (targets) =>
                  targets.some((v) => targetKey(v.ref) === targetKey(ref))
                    ? targets
                    : [...targets, entry],
                );
              } else {
                editProject((p) => ({
                  ...p,
                  midiMappings: [
                    ...p.midiMappings,
                    {
                      source: activeSource,
                      targets: [entry],
                      ...(manualDraft.enabled === false
                        ? { enabled: false }
                        : {}),
                    },
                  ],
                }));
              }
              manualDraft = null;
              selected = sk;
            } else {
              editTargets(sk, (targets) => [...targets, entry]);
            }
          },
          "icon-button add-op-btn settings-primary",
        ),
      );
      container.lastChild.disabled = !valid;
    };
    draw();
  }

  function render(force = false) {
    if (!opened || dragging || resizing || (!force && hasOpenDropdown(root)))
      return;
    const draft = learn.snapshot(),
      ports = getPorts(),
      project = getProject();
    const learning = draft.mode === "learning",
      warning = draft.mode === "warning",
      review = draft.mode === "review";
    const mappings = project.midiMappings;
    const active = manualDraft
      ? null
      : mappings.find((m) => sourceKey(m.source) === selected) || mappings[0];
    const names = active?.targets.map(({ ref }) => [
      label(ref),
      available(ref),
      defaultRange(ref, getState()),
    ]);
    const stamp = JSON.stringify([
      getLanguage(),
      draft,
      ports,
      getLearnPortId(),
      choices,
      learning ? null : mappings,
      selected,
      manualDraft,
      names,
      [...getState().channels.values()].map((c) => [
        c.id,
        c.name,
        c.icon,
        c.displayColor,
        c.effects.map((e) => [
          e.instance,
          e.name,
          effectSlotNumber(project, getState(), c.id, e.instance),
        ]),
      ]),
      project.buttons.map((b) => [b.id, b.text]),
      blocked(),
    ]);
    if (!force && stamp === signature) return;
    signature = stamp;
    const returnFocus = lastMode === "warning" && !warning;
    lastMode = draft.mode;
    const targetsScroll = root.querySelector(".midi-targets-list")?.scrollTop || 0;
    const sidebarScroll = root.querySelector(".split-sidebar-list")?.scrollTop || 0;
    liveBadgeNode = null;
    liveBadgeSource = null;
    root.replaceChildren();
    root.hidden = false;
    root.inert = blocked();
    root.classList.toggle("learning", learning);
    if (!warning && dialog.open) dialog.close();
    if (learning) {
      clearBox();
      const learnPortId = getLearnPortId();
      const connectedPorts = ports.inputs.filter((p) => p.state !== "disconnected");
      let listenName = t("All MIDI Devices");
      let listenState = "";
      let dotClass = "disconnected";
      if (learnPortId) {
        const port = ports.inputs.find((p) => p.id === learnPortId);
        listenName = port?.name || learnPortId;
        dotClass = port?.error
          ? "error"
          : port?.open
            ? "open"
            : "disconnected";
        listenState =
          port?.error ||
          (!port || port.state === "disconnected"
            ? t("Disconnected")
            : port.open
              ? t("Listening")
              : "");
      } else {
        const anyOpen = connectedPorts.some((p) => p.open);
        dotClass =
          ports.status === "error"
            ? "error"
            : anyOpen
              ? "open"
              : "disconnected";
        listenState =
          ports.status === "error"
            ? t("MIDI access failed")
            : ports.status === "requesting"
              ? t("Requesting MIDI access…")
              : anyOpen
                ? t("Listening")
                : connectedPorts.length
                  ? ""
                  : t("No MIDI inputs");
      }
      const listeningPill = el(
        "span",
        {
          class: "midi-input-item midi-learn-listening-pill",
          title: listenState ? `${listenName} · ${listenState}` : listenName,
        },
        [
          el("span", {
            class: `midi-dot ${dotClass}`,
            "aria-hidden": "true",
          }),
          el("span", { class: "midi-input-name", text: listenName }),
          listenState ? el("small", { text: listenState }) : null,
        ],
      );
      const sourceBadge = el(
        "span",
        {
          class: `midi-learn-pill${draft.source ? " captured" : ""}`,
        },
        [
          el("span", { class: "midi-learn-pill-k", text: t("Source") }),
          el("span", {
            class: "midi-learn-pill-v",
            text: draft.source
              ? sourceName(draft.source)
              : t("Move a MIDI control"),
          }),
        ],
      );
      const targetsWrap = el("div", { class: "midi-learn-targets" });
      if (draft.targets.length) {
        for (const { ref } of draft.targets) {
          targetsWrap.append(
            el("span", { class: "midi-learn-target-chip" }, [
              el("span", { text: label(ref), title: label(ref) }),
              iconAction(
                "close",
                "Remove target",
                () => learn.removeTarget(ref),
                "icon-button midi-learn-chip-remove",
              ),
            ]),
          );
        }
      } else if (!choices.length) {
        targetsWrap.append(
          el("span", {
            class: "midi-learn-pill",
            text: t("Touch a mixer or surface control"),
          }),
        );
      }
      for (const ref of choices) {
        targetsWrap.append(
          button(
            label(ref),
            () => {
              learn.touch(ref);
              choices = [];
            },
            "midi-learn-choice",
          ),
        );
      }
      const actions = el("div", { class: "midi-learn-bar-actions" }, [
        button("Cancel", () => {
          choices = [];
          onLearn(false);
          learn.discard();
        }),
        button("Stop Learning", stop, "settings-primary"),
      ]);
      root.append(
        el("span", { class: "midi-learn-heading" }, [
          el("span", { class: "midi-learn-live-dot", "aria-hidden": "true" }),
          el("strong", { text: t("MIDI Learn") }),
        ]),
        listeningPill,
        sourceBadge,
        el("span", { class: "midi-learn-sep", text: "→", "aria-hidden": "true" }),
        targetsWrap,
        actions,
      );
      return;
    }

    applyBox();
    const heading = el("header", { class: "midi-header" }, [
      el("strong", { text: t("MIDI setup") }),
      iconButton("close", t("Close settings"), close),
    ]);
    heading.onpointerdown = (e) => {
      if (e.button !== 0 || e.target.closest("button")) return;
      e.preventDefault();
      bringFront();
      dragging = true;
      const scale = surfaceScale(root),
        start = {
          x: e.clientX,
          y: e.clientY,
          left: root.offsetLeft,
          top: root.offsetTop,
        };
      heading.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const parent = root.parentElement;
        if (!parent) return;
        position = {
          x: Math.max(
            6,
            Math.min(
              parent.clientWidth - root.offsetWidth - 6,
              start.left + (ev.clientX - start.x) / scale,
            ),
          ),
          y: Math.max(
            6,
            Math.min(
              parent.clientHeight - 100,
              start.top + (ev.clientY - start.y) / scale,
            ),
          ),
        };
        applyBox();
      };
      const end = () => {
        dragging = false;
        heading.removeEventListener("pointermove", move);
        emitWindowState();
      };
      heading.addEventListener("pointermove", move);
      heading.addEventListener("pointerup", end, { once: true });
      heading.addEventListener("pointercancel", end, { once: true });
    };

    if (review || warning) {
      const body = el("div", { class: "midi-body" });
      const targets = el("section", { class: "midi-section" }, [
        el("h3", { text: sourceName(draft.source) }),
      ]);
      body.append(targets);
      for (const { ref } of draft.targets)
        targets.append(
          el("div", { class: "midi-line midi-review-row" }, [
            buildTargetLabel(ref),
            iconAction(
              "trash",
              "Remove target",
              () => learn.removeTarget(ref),
              "icon-button danger-icon-btn row-trash-btn",
            ),
          ]),
        );
      root.append(
        heading,
        body,
        el("footer", { class: "midi-actions" }, [
          button("Discard", () => {
            onLearn(false);
            learn.discard();
          }),
          button("Save mapping", stop, "settings-primary"),
        ]),
        ...makeResizeHandles(),
      );
      if (warning) {
        dialog.replaceChildren(
          el("h2", {
            id: "midi-warning-title",
            text: t("Shared MIDI targets"),
          }),
          el("p", {
            text: t(
              "Adding {source}. Each target follows the most recent value it receives.",
              { source: sourceName(draft.source) },
            ),
          }),
        );
        for (const { ref, sources } of draft.conflicts)
          dialog.append(
            el("p", {
              text: label(ref) + " ← " + sources.map(sourceName).join(", "),
            }),
          );
        dialog.append(
          el("footer", { class: "midi-actions" }, [
            button("Back to mapping", () => learn.back()),
            button(
              "Add anyway",
              () => {
                const src = learn.snapshot().source;
                learn.confirm();
                const after = learn.snapshot();
                if (after.mode === "idle") {
                  onLearn(false, after.source || src);
                  if (after.source) {
                    selected = sourceKey(after.source);
                    manualDraft = null;
                  }
                }
              },
              "settings-primary",
            ),
          ]),
        );
        if (!dialog.open) dialog.showModal();
      }
      return;
    }

    // Single compact top row: [MIDI inputs] [All MIDI Devices / specific device dropdown] ... [Start MIDI Learn]
    const devicesBar = el("div", { class: "midi-inputs-bar" });
    const devicesTop = el("div", { class: "midi-inputs-top" }, [
      el("span", { class: "midi-inputs-title", text: t("MIDI inputs") }),
    ]);
    const midiDisabled = ports.status === "timeout" || Boolean(ports.disabled);
    if (midiDisabled) {
      devicesTop.append(
        el("span", {
          role: "status",
          class: "midi-hint",
          text: t("MIDI devices could not be retrieved"),
        }),
      );
    } else if (ports.status === "error") {
      devicesTop.append(
        el("span", {
          role: "status",
          class: "midi-hint",
          text: t("MIDI access failed") + " · " + ports.error,
        }),
        button("Retry", () => inputs.connect()),
      );
    } else if (ports.status === "requesting") {
      devicesTop.append(
        el("span", { class: "midi-hint", text: t("Requesting MIDI access…") }),
      );
    } else if (ports.status === "ready") {
      const connectedPorts = ports.inputs.filter(
        (p) => p.state !== "disconnected",
      );
      const currentLearnPort = connectedPorts.some(
        (p) => p.id === getLearnPortId(),
      )
        ? getLearnPortId()
        : "";
      if (currentLearnPort !== getLearnPortId()) {
        setLearnPortId(currentLearnPort);
      }
      const deviceSelect = createDropdown({
        label: t("Select MIDI input"),
        title: t("Select MIDI input"),
        className: "midi-input-select",
        options: [
          ["", t("All MIDI Devices")],
          ...connectedPorts.map((p) => [p.id, p.name]),
        ],
        value: currentLearnPort,
        onChange: (v) => {
          setLearnPortId(v);
          render(true);
        },
      });
      devicesTop.append(deviceSelect);
    }

    // Distinct Start MIDI Learn button right-aligned next to the MIDI input dropdown
    const learnBtn = el(
      "button",
      {
        type: "button",
        class: "midi-learn-btn",
        disabled: midiDisabled,
        onClick: () => {
          if (midiDisabled) return;
          closeActiveDropdown();
          manualDraft = null;
          learn.start();
          onLearn(true);
          render(true);
        },
      },
      [
        el("span", { class: "midi-learn-dot", "aria-hidden": "true" }),
        el("span", { text: t("Start MIDI Learn") }),
      ],
    );
    devicesTop.append(learnBtn);
    devicesBar.append(devicesTop);

    // Master-detail split for Mappings
    const split = el("div", { class: "split-layout midi-split" });
    const sidebar = el("div", { class: "split-sidebar midi-sidebar" });
    const sidebarHead = el("div", { class: "split-sidebar-head" }, [
      el("h3", { text: t("Mappings") }),
      iconAction(
        "plus",
        "Add mapping",
        startManualMapping,
        "icon-button add-op-btn settings-primary",
      ),
    ]);
    const sidebarList = el("div", {
      class: "split-sidebar-list",
      role: "listbox",
      "aria-label": t("Mappings"),
    });
    if (!mappings.length && !manualDraft) {
      sidebarList.append(
        el("div", { class: "split-empty", text: t("No mappings yet") }),
      );
    }
    for (const [index, m] of mappings.entries()) {
      const key = sourceKey(m.source);
      const isSelected = !manualDraft && active && sourceKey(active.source) === key;
      const enabled = m.enabled !== false;
      const port = ports.inputs.find((p) => p.id === m.source.portId);
      const sub =
        sourceName(m.source) + (port?.open ? "" : " · " + t("Unavailable"));
      sidebarList.append(
        el(
          "div",
          {
            class: `split-item${isSelected ? " selected" : ""}${enabled ? "" : " is-disabled"}`,
            role: "option",
            tabIndex: 0,
            "aria-selected": isSelected,
            onClick: (e) => {
              if (e.target.closest("button")) return;
              manualDraft = null;
              selected = key;
              render();
            },
            onKeydown: (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                manualDraft = null;
                selected = key;
                render();
              }
            },
          },
          [
            el("div", { class: "split-item-main" }, [
              el("span", {
                class: "split-item-title",
                text: t("Mapping {n}", { n: index + 1 }),
              }),
              el("span", {
                class: "split-item-sub",
                text: sub,
                title: sub,
              }),
            ]),
            iconAction(
              "trash",
              "Delete mapping",
              () => {
                const before = getProject().midiMappings;
                const deletedIndex = before.findIndex(
                  (item) => sourceKey(item.source) === key,
                );
                const wasSelected =
                  !manualDraft && active && sourceKey(active.source) === key;
                editTargets(key, () => []);
                if (wasSelected) {
                  const remaining = getProject().midiMappings;
                  if (remaining.length) {
                    const nextIndex =
                      deletedIndex >= 0
                        ? Math.min(deletedIndex, remaining.length - 1)
                        : 0;
                    selected = sourceKey(remaining[nextIndex].source);
                  } else {
                    selected = "";
                  }
                }
              },
              "icon-button danger-icon-btn row-trash-btn",
            ),
          ],
        ),
      );
    }
    if (manualDraft) {
      sidebarList.append(
        el(
          "div",
          {
            class: `split-item selected${manualDraft.enabled === false ? " is-disabled" : ""}`,
            role: "option",
            "aria-selected": true,
          },
          [
            el("div", { class: "split-item-main" }, [
              el("span", {
                class: "split-item-title",
                text: t("Mapping {n}", { n: mappings.length + 1 }),
              }),
              el("span", {
                class: "split-item-sub",
                text: sourceName(manualDraft.source),
              }),
            ]),
            iconAction(
              "trash",
              "Discard",
              () => {
                manualDraft = null;
                selected = "";
              },
              "icon-button danger-icon-btn row-trash-btn",
            ),
          ],
        ),
      );
    }
    sidebar.append(sidebarHead, sidebarList);

    // Right detail pane
    const detail = el("div", { class: "split-detail midi-detail" });
    if (draft.message) {
      detail.append(
        el("p", {
          role: "status",
          class: "midi-status-msg",
          text: t(draft.message),
        }),
      );
    }
    const shownSource = manualDraft?.source || active?.source;
    const shownTargets = manualDraft ? [] : active?.targets || [];
    if (shownSource) {
      const key = sourceKey(shownSource);
      const mappingEnabled = manualDraft
        ? manualDraft.enabled !== false
        : active?.enabled !== false;
      const enableSwitch = el("button", {
        type: "button",
        class: "enable-switch",
        role: "switch",
        "aria-checked": String(mappingEnabled),
        title: t(mappingEnabled ? "Disable mapping" : "Enable mapping"),
        "aria-label": t(mappingEnabled ? "Disable mapping" : "Enable mapping"),
        onClick: () => {
          const nextEnabled = !mappingEnabled;
          if (manualDraft) {
            manualDraft = { ...manualDraft, enabled: nextEnabled };
            render();
            return;
          }
          try {
            editProject((p) => ({
              ...p,
              midiMappings: p.midiMappings.map((item) => {
                if (sourceKey(item.source) !== key) return item;
                if (nextEnabled) {
                  const { enabled: _e, ...rest } = item;
                  return rest;
                }
                return { ...item, enabled: false };
              }),
            }));
            render();
          } catch (error) {
            onError(error);
            render(true);
          }
        },
      });
      detail.append(
        el("div", { class: "midi-source-row" }, [
          enableSwitch,
          buildSourceBar(shownSource, key, ports),
        ]),
      );
      const targetsList = el("div", { class: "midi-targets-list" });
      if (!shownTargets.length) {
        targetsList.append(
          el("div", {
            class: "midi-targets-empty",
            text: t("Touch a mixer or surface control"),
          }),
        );
      } else {
        for (const target of shownTargets)
          targetsList.append(targetRow(key, target));
      }
      detail.append(targetsList);
      const adder = el("div", { class: "midi-target-adder" });
      buildTargetAdder(adder, shownSource, shownTargets);
      detail.append(adder);
    } else if (!draft.message) {
      detail.append(
        el("div", { class: "midi-detail-empty", text: t("No mappings yet") }),
      );
    }

    split.append(sidebar, detail);
    root.append(heading, devicesBar, split, ...makeResizeHandles());

    const tl = root.querySelector(".midi-targets-list");
    if (tl) tl.scrollTop = targetsScroll;
    sidebarList.scrollTop = sidebarScroll;
    if (returnFocus)
      (
        root.querySelector("select") ||
        root.querySelector("button:last-of-type")
      )?.focus();
  }

  dialog.oncancel = (e) => {
    e.preventDefault();
    learn.back();
    render();
  };

  const consumedPointers = new Map();
  function capture(event) {
    if (event.type === "pointerdown") consumedPointers.delete(event.pointerId);
    else if (consumedPointers.has(event.pointerId)) {
      const info = consumedPointers.get(event.pointerId);
      if (event.type === "click" || event.type === "pointercancel") {
        consumedPointers.delete(event.pointerId);
      } else if (event.type === "pointerup") {
        const pid = event.pointerId;
        setTimeout(() => consumedPointers.delete(pid), 0);
      }
      if (!info.allowDblclick) event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (learn.snapshot().mode !== "learning" || blocked()) return;
    const node = event.target.closest?.("[data-midi-kind]");
    if (
      !node ||
      (event.type === "keydown" &&
        ![
          " ",
          "Enter",
          "ArrowLeft",
          "ArrowRight",
          "ArrowUp",
          "ArrowDown",
          "Home",
          "End",
          "PageUp",
          "PageDown",
        ].includes(event.key))
    )
      return;
    if (
      event.type === "dblclick" &&
      node.dataset.midiKind === "effect.parameters"
    )
      return;
    const allowDblclick = node.dataset.midiKind === "effect.parameters";
    if (!allowDblclick) event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === "pointerdown")
      consumedPointers.set(event.pointerId, { allowDblclick });
    if (!["pointerdown", "click", "keydown"].includes(event.type)) return;
    let kind = node.dataset.midiKind;
    const channel = node.closest(".channel-strip")?.dataset.channel;
    let ref = { kind, channel };
    if (kind === "surface.button")
      ref = { kind, buttonId: node.closest("[data-key]").dataset.key };
    if (kind.startsWith("send.")) {
      const send = getState()
        .channels.get(channel)
        ?.sends.find(
          (s) =>
            s.discriminator === node.closest("[data-send-id]")?.dataset.sendId,
        );
      if (!send || send.replayable === false) return;
      Object.assign(ref, {
        sendTarget: send.targetChannelId,
        sendDiscriminator: send.discriminator,
      });
    }
    if (kind.startsWith("effect.")) {
      ref.instance = node.closest("[data-effect-uuid]").dataset.effectUuid;
      if (kind === "effect.parameters") {
        const effect = getState()
          .channels.get(channel)
          ?.effects.find((e) => e.instance === ref.instance);
        choices = [
          { ...ref, kind: "effect.wet" },
          ...(effect?.primaries || []).map((p) => ({
            ...ref,
            kind: "effect.primary",
            parameter: p.id,
          })),
        ];
        render();
        return;
      }
      if (event.altKey && node.dataset.canOffline === "true")
        ref.kind = "effect.offline";
    }
    choices = [];
    learn.touch(ref);
    render();
  }

  for (const type of [
    "pointerdown",
    "pointerup",
    "pointercancel",
    "click",
    "dblclick",
    "contextmenu",
    "keydown",
    "input",
    "change",
    "wheel",
  ])
    document.addEventListener(type, capture, {
      capture: true,
      passive: false,
      signal: listeners.signal,
    });

  return {
    open({ silent = false } = {}) {
      if (blocked()) return;
      if (inputs.isDisabled?.()) {
        if (!silent) showUnavailableModal();
        return;
      }
      if (opened) {
        if (learn.snapshot().mode === "idle") close({ silent });
        return;
      }
      opened = true;
      bringFront();
      inputs.connect();
      render(true);
      if (!silent) emitWindowState();
      onOpenChange(true);
    },
    handleUnavailable,
    showUnavailableModal,
    isOpen: () => opened,
    syncWindowState,
    updateLiveMonitor,
    render,
    close,
    dispose() {
      root.removeEventListener("pointerdown", bringFront, true);
      listeners.abort();
      close({ silent: true });
      if (unavailableDialog.open) unavailableDialog.close();
      unavailableDialog.remove();
      dialog.remove();
      root.remove();
    },
  };
}
