import { el, icon } from "./dom.mjs";
import { t } from "./i18n.mjs";

/** Return 1-based FX slot position in the mixer FX list, or 0 if unavailable. */
export function effectSlotNumber(project, state, channelId, instance) {
  if (!channelId || !instance) return 0;
  const projectSlots = project?.channels?.[channelId]?.fxSlots;
  if (Array.isArray(projectSlots)) {
    const idx = projectSlots.indexOf(instance);
    if (idx >= 0) return idx + 1;
  }
  const channel = state?.channels?.get(channelId);
  if (Array.isArray(channel?.nativeFxSlots)) {
    const idx = channel.nativeFxSlots.indexOf(instance);
    if (idx >= 0) return idx + 1;
  }
  const idx = channel?.effects?.findIndex((e) => e.instance === instance) ?? -1;
  return idx >= 0 ? idx + 1 : 0;
}

export function createFxSlotBadge(slotNumber) {
  if (!Number.isInteger(slotNumber) || slotNumber <= 0) return null;
  return el("span", {
    class: "fx-slot-badge",
    text: String(slotNumber),
    "aria-hidden": "true",
  });
}

export function effectDropdownOptions(project, state, channel) {
  if (!channel?.effects?.length) return [];
  return channel.effects.map((e) => {
    const slot = effectSlotNumber(project, state, channel.id, e.instance);
    return {
      value: e.instance,
      label: e.name,
      badge: slot > 0 ? String(slot) : undefined,
    };
  });
}

export function buildTrackPill(channel, extraClass = "") {
  const trackName = channel?.name || t("Missing channel");
  const pill = el(
    "span",
    { class: `action-track-pill${extraClass ? ` ${extraClass}` : ""}` },
    [
      channel?.icon
        ? el("span", {
            class: "action-track-icon",
            text: channel.icon,
            "aria-hidden": "true",
          })
        : null,
      el("span", { class: "action-track-name", text: trackName }),
    ],
  );
  if (channel?.displayColor) {
    pill.style.setProperty("--track-color", channel.displayColor);
  }
  return pill;
}

export function buildActionLabel({
  op,
  def,
  project,
  state,
  title,
  className = "operation-label",
  pillClass = "",
}) {
  if (op.kind === "surface.button") {
    const btnText =
      project?.buttons?.find((b) => b.id === op.buttonId)?.text || op.buttonId;
    return el("span", { class: className, title: title || btnText }, [
      el(
        "span",
        {
          class: `action-track-pill${pillClass ? ` ${pillClass}` : ""} is-surface-btn`,
        },
        [
          icon("surface"),
          el("span", { class: "action-track-name", text: btnText }),
        ],
      ),
    ]);
  }
  if (!op.channel) {
    const labelText = def ? t(def.label) : op.kind;
    return el("span", { class: className, title: title || labelText }, [
      el("span", { class: "action-track-pill is-transport" }, [
        icon("play"),
        el("span", {
          class: "action-track-name",
          text: labelText || title || "",
        }),
      ]),
    ]);
  }
  const ch = state?.channels?.get(op.channel);
  if (op.instance) {
    const fx = ch?.effects.find((e) => e.instance === op.instance);
    const slot = fx
      ? effectSlotNumber(project, state, op.channel, op.instance)
      : 0;
    const fxName = fx?.name || t("Missing effect");
    const detail =
      op.kind === "effect.primary"
        ? fx?.primaries.find((p) => p.id === op.parameter)?.name ||
          t("Parameter {id}", { id: op.parameter })
        : def
          ? t(def.label)
          : op.kind;
    return el("span", { class: className, title }, [
      buildTrackPill(ch, pillClass),
      createFxSlotBadge(slot),
      el("span", {
        class: "action-param-text",
        text: `${fxName} · ${detail}`,
      }),
    ]);
  }
  const send = ch?.sends.find((s) => s.discriminator === op.sendDiscriminator);
  const dest = send && state?.channels?.get(send.targetChannelId);
  const paramParts = [
    send ? dest?.name || send.targetChannelId : null,
    def ? t(def.label) : op.kind,
  ].filter(Boolean);
  return el("span", { class: className, title }, [
    buildTrackPill(ch, pillClass),
    el("span", {
      class: "action-param-text",
      text: paramParts.join(" · "),
    }),
  ]);
}
