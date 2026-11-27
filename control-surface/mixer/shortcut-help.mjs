import { el } from "../ui/dom.mjs";
import { getLanguage, t } from "../ui/i18n.mjs";

const deleteFx = ["Alt + Click", "Delete FX"],
  deleteSend = ["Alt + Click", "Delete send"],
  fxMenu = ["Right-click", "FX menu"],
  sendMenu = ["Right-click", "Send menu"];

// Put nested controls before their parent rows so the hints match the hit target.
const hints = [
  [".slot-insert.above", ["Click", "Insert effect here"]],
  [
    ".slot-insert.below",
    ["Click", "Insert send here"],
    ["Drag", "Send to track or FX"],
  ],
  [".add-effect", ["Click", "Add effect"]],
  [".add-send", ["Click", "Add send"], ["Drag", "Send to track or FX"]],
  [
    ".effect-row.offline .effect-dot[data-can-offline]:not(.send-enable)",
    ["Alt + Click", "Enable FX"],
    fxMenu,
  ],
  [
    ".effect-dot[data-can-offline]:not(.send-enable)",
    ["Click / Drag", "Toggle FX bypass"],
    ["Alt + Click", "Disable FX"],
    fxMenu,
  ],
  [
    ".effect-dot:not(.send-enable):enabled",
    ["Click / Drag", "Toggle FX bypass"],
    fxMenu,
  ],
  [".effect-dot:not(.send-enable):disabled", fxMenu],
  [
    ".effect-name",
    ["Double-click", "Open FX window"],
    deleteFx,
    ["Ctrl + Click", "Replace FX"],
    ["Drag", "Move FX"],
    fxMenu,
  ],
  [".effect-row[data-occupied]", deleteFx, fxMenu],
  [".send-enable", ["Click / Drag", "Toggle send"], deleteSend, sendMenu],
  [
    ".send-level",
    ["Drag", "Adjust send level"],
    ["Click", "Enter send level"],
    deleteSend,
    sendMenu,
  ],
  [
    ".send-name",
    ["Click", "Change send destination"],
    ["Drag", "Move send"],
    deleteSend,
    sendMenu,
  ],
  [".send-row[data-occupied]", deleteSend, sendMenu],
  [".meter-clip", ["Click", "Clear signal chain clips"]],
  [".channel-fader", ["Drag", "Adjust gain"], ["Double-click", "Reset gain to 0 dB"]],
  [".fx-bypass-button", ["Click", "Toggle FX chain bypass"]],
  [".solo-button", ["Click", "Toggle solo"], ["Right-click", "Solo menu"]],
  [".phase-button", ["Click", "Toggle phase invert"]],
  [".routing-divider", ["Drag", "Resize FX and sends"]],
  [".lower-divider", ["Drag", "Resize fader area"]],
  [".channel-input", ["Click", "Input"], ["Right-click", "Input menu"]],
  [
    ".channel-footer",
    ["Click", "Channel settings"],
    ["Drag", "Move track"],
    ["Right-click", "Channel menu"],
  ],
  [".spacer-handle", ["Drag", "Move spacer"], ["Right-click", "Configure spacer"]],
  [".mixer-spacer", ["Right-click", "Configure spacer"]],
];

export function mountShortcutHelp(mixer, bar) {
  const group = el("div", { class: "shortcut-hints", "aria-live": "polite" });
  bar.prepend(group);
  let shown, shownLang;
  const update = (next) => {
    const lang = getLanguage();
    if (shown === next && shownLang === lang) return;
    shown = next;
    shownLang = lang;
    group.replaceChildren(
      ...(next?.slice(1) || []).map(([gesture, description]) =>
        el("span", {}, [el("kbd", { text: t(gesture) }), ` ${t(description)}`]),
      ),
    );
  };
  const draggingHint = [
    "dragging",
    ["Right-click", "Cancel drag"],
  ];
  const onHover = (event) => {
    const target = event.target;
    if (mixer.dataset.dragging) update(draggingHint);
    else if (target.closest("[inert]")) update(undefined);
    else update(hints.find(([selector]) => target.closest(selector)));
  };
  const clear = () => update(undefined);
  const observer = new MutationObserver(() => {
    if (mixer.dataset.dragging) update(draggingHint);
    else if (shown === draggingHint) update(undefined);
  });
  observer.observe(mixer, {
    attributes: true,
    attributeFilter: ["data-dragging"],
  });
  mixer.addEventListener("pointerover", onHover);
  mixer.addEventListener("pointermove", onHover);
  mixer.addEventListener("pointerleave", clear);
  window.addEventListener("blur", clear);
  return () => {
    observer.disconnect();
    mixer.removeEventListener("pointerover", onHover);
    mixer.removeEventListener("pointermove", onHover);
    mixer.removeEventListener("pointerleave", clear);
    window.removeEventListener("blur", clear);
    clear();
  };
}
