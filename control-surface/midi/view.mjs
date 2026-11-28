import { el } from "../ui/dom.mjs";
import { t, getLanguage } from "../ui/i18n.mjs";
import { describeOperation } from "../operations/catalog.mjs";
import {
  defaultRange,
  effectiveRange,
  sourceKey,
  targetKey,
} from "./mappings.mjs";

export function mountMidiView({
  getProject,
  getState,
  editProject,
  learn,
  inputs,
  getPorts,
  available,
  onError,
  onLearn,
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
  let opened = false,
    selected = "",
    choices = [],
    signature,
    lastMode;
  const listeners = new AbortController();
  const button = (label, action) =>
    el("button", {
      type: "button",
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
  function sourceName(s) {
    const ports = getPorts().inputs;
    const port = ports.find((p) => p.id === s.portId);
    const duplicateName =
      port && ports.some((p) => p.id !== port.id && p.name === port.name);
    const name = duplicateName
      ? port.name + " (" + port.id + ")"
      : port?.name || s.portId;
    return t("{port} · Ch {channel} · {control} {number}", {
      port: name,
      channel: s.channel,
      control: s.family === "cc" ? "CC" : t("Note"),
      number: s.number,
    });
  }
  const label = (ref) =>
    ref.kind === "surface.button"
      ? getProject().buttons.find((b) => b.id === ref.buttonId)?.text ||
        ref.buttonId
      : describeOperation(ref, getState());
  const close = () => {
    opened = false;
    selected = "";
    choices = [];
    learn.discard();
    root.hidden = true;
    if (dialog.open) dialog.close();
    signature = undefined;
  };
  function stop() {
    learn.stop();
    choices = [];
    const s = learn.snapshot().source;
    if (s) selected = sourceKey(s);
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
  function targetRow(key, target) {
    const { ref } = target,
      bounds = defaultRange(ref, getState()),
      range = effectiveRange(target.range, bounds),
      id = targetKey(ref);
    const row = el("fieldset", { class: "midi-target" }, [
      el("legend", { text: label(ref) }),
    ]);
    if (!available(ref))
      row.append(el("span", { class: "midi-state", text: t("Unavailable") }));
    for (const [field, name] of [
      ["min", "Start"],
      ["max", "End"],
      ...(range.type === "continuous"
        ? []
        : [["decision", "Decision point (%)"]]),
    ]) {
      const input = el("input", {
        type: "number",
        step: "any",
        min: field === "decision" ? 0 : bounds.min,
        max: field === "decision" ? 100 : bounds.max,
        value: range[field],
        "aria-label": t(name),
      });
      input.onchange = () => {
        const value = input.valueAsNumber;
        if (!input.value || !input.checkValidity() || !Number.isFinite(value)) {
          input.value = range[field];
          return;
        }
        try {
          const nextRange = effectiveRange(
            { ...range, [field]: value },
            bounds,
          );
          input.value = nextRange[field];
          editTargets(key, (targets) =>
            targets.map((v) =>
              targetKey(v.ref) === id ? { ...v, range: nextRange } : v,
            ),
          );
        } catch (e) {
          onError(e);
          input.value = range[field];
        }
        render();
      };
      row.append(
        el("label", {}, [
          t(
            range.type !== "continuous" && field !== "decision"
              ? name + " (%)"
              : name,
          ),
          input,
        ]),
      );
    }
    row.append(
      button("Remove target", () =>
        editTargets(key, (targets) =>
          targets.filter((v) => targetKey(v.ref) !== id),
        ),
      ),
    );
    return row;
  }
  function render(force = false) {
    if (!opened) return;
    const draft = learn.snapshot(),
      ports = getPorts(),
      project = getProject();
    const learning = draft.mode === "learning",
      warning = draft.mode === "warning",
      review = draft.mode === "review";
    const mappings = project.midiMappings;
    const active =
      mappings.find((m) => sourceKey(m.source) === selected) || mappings[0];
    const names = active?.targets.map(({ ref }) => [
      label(ref),
      available(ref),
      defaultRange(ref, getState()),
    ]);
    const stamp = JSON.stringify([
      getLanguage(),
      draft,
      ports,
      choices,
      learning ? null : mappings,
      selected,
      names,
      blocked(),
    ]);
    if (!force && stamp === signature) return;
    signature = stamp;
    const returnFocus = lastMode === "warning" && !warning;
    lastMode = draft.mode;
    const scroll = root.scrollTop;
    root.replaceChildren();
    root.hidden = false;
    root.inert = blocked();
    root.classList.toggle("learning", learning);
    if (!warning && dialog.open) dialog.close();
    if (learning) {
      root.append(
        el("strong", { text: t("MIDI Learn") }),
        el("span", {
          text: draft.source
            ? sourceName(draft.source)
            : t("Move a MIDI control"),
        }),
        el("span", { text: t("{n} targets", { n: draft.targets.length }) }),
      );
      for (const ref of choices)
        root.append(
          button(label(ref), () => {
            learn.touch(ref);
            choices = [];
          }),
        );
      root.append(button("Stop Learning", stop));
      return;
    }
    const heading = el("header", {}, [
      el("strong", { text: t("MIDI setup") }),
      button("Close", close),
    ]);
    root.append(heading);
    if (review || warning) {
      root.append(el("h3", { text: sourceName(draft.source) }));
      for (const { ref } of draft.targets)
        root.append(
          el("div", { class: "midi-line" }, [
            label(ref),
            button("Remove target", () => learn.removeTarget(ref)),
          ]),
        );
      root.append(
        button("Save mapping", stop),
        button("Discard", () => learn.discard()),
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
          button("Back to mapping", () => learn.back()),
          button("Add anyway", () => learn.confirm()),
        );
        if (!dialog.open) dialog.showModal();
      }
    } else {
      root.append(el("h3", { text: t("MIDI inputs") }));
      if (ports.status === "error")
        root.append(
          el("p", {
            role: "status",
            text: t("MIDI access failed") + " · " + ports.error,
          }),
          button("Retry", () => inputs.connect()),
        );
      if (ports.status === "requesting")
        root.append(el("p", { text: t("Requesting MIDI access…") }));
      if (ports.status === "ready" && !ports.inputs.length)
        root.append(el("p", { text: t("No MIDI inputs") }));
      for (const port of ports.inputs) {
        const input = el("input", {
          type: "checkbox",
          checked: port.enabled,
          "aria-label": port.name,
          onChange: (e) => inputs.setEnabled(port.id, e.target.checked),
        });
        const state =
          port.error ||
          (port.state === "disconnected"
            ? t("Disconnected")
            : port.open
              ? t("Listening")
              : "");
        root.append(
          el("label", { class: "midi-line" }, [
            input,
            port.name,
            el("small", { text: state }),
          ]),
        );
      }
      root.append(
        el("div", { class: "midi-line" }, [
          el("h3", { text: t("Mappings") }),
          button("MIDI Learn", () => {
            onLearn();
            learn.start();
          }),
        ]),
      );
      if (draft.message)
        root.append(el("p", { role: "status", text: t(draft.message) }));
      if (active) {
        const list = el("select", {
          "aria-label": t("Mappings"),
          onChange: (e) => {
            selected = e.target.value;
            render();
          },
        });
        for (const m of mappings) {
          const port = ports.inputs.find((p) => p.id === m.source.portId);
          const suffix = port?.open ? "" : " · " + t("Unavailable");
          list.add(
            new Option(sourceName(m.source) + suffix, sourceKey(m.source)),
          );
        }
        const key = sourceKey(active.source);
        list.value = key;
        root.append(list);
        for (const target of active.targets)
          root.append(targetRow(key, target));
        root.append(button("Delete mapping", () => editTargets(key, () => [])));
      }
    }
    root.scrollTop = scroll;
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
  const consumedPointers = new Set();
  function capture(event) {
    if (event.type === "pointerdown") consumedPointers.delete(event.pointerId);
    else if (consumedPointers.has(event.pointerId)) {
      if (event.type === "click" || event.type === "pointercancel")
        consumedPointers.delete(event.pointerId);
      event.preventDefault();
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
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === "pointerdown") consumedPointers.add(event.pointerId);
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
    open() {
      if (blocked()) return;
      if (opened) {
        if (learn.snapshot().mode === "idle") close();
        return;
      }
      opened = true;
      render(true);
      inputs.connect();
    },
    render,
    close,
    dispose() {
      listeners.abort();
      close();
      dialog.remove();
      root.remove();
    },
  };
}
