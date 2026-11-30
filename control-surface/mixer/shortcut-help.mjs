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
  [".channel-link", ["Click", "Open link setup"]],
  [".spacer-delete", ["Click", "Delete spacer"]],
  [".spacer-handle", ["Drag", "Move spacer"], ["Right-click", "Configure spacer"]],
  [".mixer-spacer", ["Right-click", "Configure spacer"]],
  // Control Surface panel
  [".empty-cell", ["Click", "Add button here"]],
  [".key-delete", ["Click", "Delete button"]],
  [".key-resize, .key-resize-corner", ["Drag", "Resize button"]],
  [
    ".button-grid.editing .surface-key",
    ["Click", "Edit button"],
    ["Drag", "Move button"],
    ["Drag corner", "Resize button"],
  ],
  [
    ".surface-key",
    ["Click", "Trigger button"],
    ["Right-click", "Edit button"],
  ],
  [".dock-divider", ["Drag", "Panel width"]],
  [".panel-resize, .panel-corner-resize", ["Drag", "Resize panel"]],
  ['[data-panel-mode-btn="floating"]', ["Click", "Float panel"]],
  ['[data-panel-mode-btn="docked-left"]', ["Click", "Dock left"]],
  ['[data-panel-mode-btn="docked"]', ["Click", "Dock right"]],
  ['[data-panel-mode-btn="fullscreen"]', ["Click", "Fill window"]],
  [".panel-edit", ["Click", "Edit surface"]],
  [".panel-grid-toggle", ["Click", "Toggle gridlines"]],
  [".panel-mode-dropdown", ["Click", "Panel mode"]],
  [".panel-more-btn", ["Click", "Panel options"]],
  [".panel-layout", ["Click", "Layout settings"]],
  [".panel-close", ["Click", "Close control surface panel"]],
  [".panel-scale-select", ["Click", "Surface scale (%)"]],
  [".surface-panel.floating .panel-header", ["Drag", "Move window"]],
  [".page-step-btn.creates-page", ["Click", "Add page"]],
  ['.page-step-btn[data-page-step="prev"]', ["Click", "Previous page"]],
  ['.page-step-btn[data-page-step="next"]', ["Click", "Next page"]],
  [".page-delete-btn", ["Click", "Remove page"]],
  [".page-dim-select", ["Click", "Change page grid size"]],
  // Button Editor & Link Setup
  [".editor-header, .midi-header", ["Drag", "Move window"]],
  [
    ".operation-row",
    ["Click", "Edit timing and curve"],
    ["Drag", "Reorder action"],
  ],
  [".record-control", ["Click", "Record live mixer changes"]],
  [".autopair-field", ["Click", "Auto-pair opposite values"]],
  [".emoji-trigger", ["Click", "Button emoji"]],
  [".color-trigger", ["Click", "Button color"]],
  // MIDI Setup
  [".midi-learn-btn", ["Click", "Auto-detect MIDI device and bind control"]],
  [
    ".midi-setup.learning",
    ["Move MIDI + Click", "Bind MIDI source to target"],
  ],
  [".midi-source-bar", ["Click", "Edit MIDI source"]],
  [".midi-target", ["Edit", "Adjust mapping range or reverse"]],
  [".midi-target-adder", ["Click", "Add MIDI target"]],
  // Top main toolbar
  ['[data-toolbar-action="system-menu"]', ["Click", "Audcore menu"]],
  ['[data-toolbar-action="new"]', ["Click", "New project"]],
  ['[data-toolbar-action="open"]', ["Click", "Open project"]],
  ['[data-toolbar-action="save"]', ["Click", "Save project"]],
  ['[data-toolbar-action="undo"]', ["Click", "Undo"]],
  ['[data-toolbar-action="redo"]', ["Click", "Redo"]],
  ['[data-toolbar-action="add-channel"]', ["Click", "Add channel"]],
  ["[data-add-spacer]", ["Click", "Add spacer"]],
  ['[data-toolbar-action="play"]', ["Click", "Play"]],
  ['[data-toolbar-action="pause"]', ["Click", "Pause"]],
  ['[data-toolbar-action="surface"]', ["Click", "Control surface"]],
  ["[data-track-list]", ["Click", "Show or hide tracks"]],
  ["[data-control-list]", ["Click", "Show or hide controls"]],
  [".midi-toolbar", ["Click", "MIDI setup"]],
  [".link-break-toolbar.active", ["Click", "Re-enable links"]],
  [".link-break-toolbar", ["Click", "Temporarily disable all links"]],
  [".zen-toolbar.active", ["Click", "Exit zen mode"]],
  [".zen-toolbar", ["Click", "Zen mode"]],
  [
    '[data-appearance-control="theme"][data-target-theme="light"]',
    ["Click", "Switch to light mode"],
  ],
  [
    '[data-appearance-control="theme"][data-target-theme="dark"]',
    ["Click", "Switch to dark mode"],
  ],
  ['[data-appearance-control="zoom-in"]', ["Click", "Zoom in"]],
  ['[data-appearance-control="zoom-out"]', ["Click", "Zoom out"]],
  [".host-settings", ["Click", "Audcore settings"]],
  ['[data-toolbar-action="hide"]', ["Click", "Hide audcore"]],
  [".toolbar-space", ["Drag", "Move window"]],
];

export function mountShortcutHelp(mixer, bar, scope = mixer) {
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
  scope.addEventListener("pointerover", onHover);
  scope.addEventListener("pointermove", onHover);
  scope.addEventListener("pointerleave", clear);
  window.addEventListener("blur", clear);
  return () => {
    observer.disconnect();
    scope.removeEventListener("pointerover", onHover);
    scope.removeEventListener("pointermove", onHover);
    scope.removeEventListener("pointerleave", clear);
    window.removeEventListener("blur", clear);
    clear();
  };
}
