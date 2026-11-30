import {operationKey} from "../operations/identity.mjs";
import {validateMappings} from "../midi/mappings.mjs";
import {packButtons} from "../panel/layout.mjs";
import { migratePages, buttonsOnPage, pageDimensions } from "./pages.mjs";
import { buttonIcons } from "../ui/button-icons.mjs";
import {
  CONTROL_VISIBILITY_KEYS,
  MIN_LOWER_HEIGHT,
  MAX_LOWER_HEIGHT,
} from "../mixer/strip-layout.mjs";

export const LIMITS = {
  file: 32 * 1024 * 1024,
  icon: 2 * 1024 * 1024,
  assets: 256,
  buttons: 512,
  operations: 2048,
};
const booleans = new Set([
  "transport.playing",
  "channel.mute",
  "channel.hidden",
  "channel.solo",
  "channel.soloSafe",
  "channel.recording",
  "channel.fxBypass",
  "effect.bypass",
  "effect.offline",
  "send.enabled",
]);
const ranges = {
  "channel.gain": [-60, 12],
  "channel.phase": [0, 360],
  "send.level": [-120, 12],
  "send.tap": [0, 2],
  "effect.wet": [0, 1],
  "effect.primary": [0, 1],
};
function require(condition, message) {
  if (!condition) throw Error(message);
}
const text = (s, max = 4096) => typeof s === "string" && s.length <= max;
const key = (s) =>
  text(s, 256) &&
  s.length > 0 &&
  !["__proto__", "constructor", "prototype"].includes(s);
const number = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
const integer = (v, min, max) => Number.isInteger(v) && number(v, min, max);
export function validateOperation(op) {
  require(op && key(op.id), "Invalid operation ID");
  require(booleans.has(op.kind) ||
    op.kind in ranges ||
    op.kind ===
      "channel.name", "Unsupported operation: only absolute assignments are accepted");
  if (op.kind !== "transport.playing")
    require(key(op.channel), "Operation channel is missing");
  if (op.kind.startsWith("effect."))
    require(key(op.instance), "Operation effect is missing");
  if (op.kind.startsWith("send."))
    require(key(op.sendDiscriminator) &&
      key(op.sendTarget), "Operation send identity is missing");
  if (op.kind === "effect.primary")
    require(key(op.parameter), "Parameter ID is missing");
  if (booleans.has(op.kind))
    require(typeof op.value === "boolean", "Operation requires a boolean");
  if (op.kind in ranges) {
    const [min, max] = ranges[op.kind];
    require(number(op.value, min, max), "Operation value is out of range");
    if (op.kind === "send.tap")
      require(Number.isInteger(op.value), "Send tap must be an integer");
  }
  if (op.kind === "channel.name")
    require(text(op.value, 1024), "Invalid channel name");
  for (const field of ["delayMs", "durationMs"])
    if (op[field] !== undefined) require(number(op[field], 0, Number.MAX_SAFE_INTEGER), "Invalid action timing");
  if (op.curve !== undefined) require(["linear", "ease-in", "ease-out", "s-curve"].includes(op.curve), "Invalid action curve");
  if (op.pairId !== undefined)
    require(key(op.pairId), "Invalid operation pair");
  if (op.origin !== undefined)
    require(["explicit", "generated"].includes(
      op.origin,
    ), "Invalid operation origin");
}
export function validateProject(p) {
  if (p?.midiMappings !== undefined) validateMappings(p.midiMappings,LIMITS.operations,validateOperation);
  require(p?.format === "audctl" &&
    [1, 2].includes(p.version), "Unsupported .audctl format or version");
  require(key(p.id) && text(p.name, 256), "Invalid project name or identity");
  require(p.channels &&
    typeof p.channels === "object" &&
    !Array.isArray(p.channels), "Invalid channel layout");
  for (const [id, c] of Object.entries(p.channels))
    require(key(id) &&
      typeof c.visible === "boolean" &&
      (c.fxSlotsNative === undefined || typeof c.fxSlotsNative === "boolean") &&
      Array.isArray(c.fxSlots) &&
      c.fxSlots.length <= 128 &&
      c.fxSlots.every((v) => v === null || key(v)) &&
      new Set(c.fxSlots.filter((v) => v !== null)).size ===
        c.fxSlots.filter((v) => v !== null)
          .length, "Invalid FX slots or visibility");
  const panel = p.panel,
    f = panel?.floating;
  for (const c of Object.values(p.channels)) {
    for (const name of ["fxSlotsRemoved", "sendSlotsRemoved"])
      if (c[name] !== undefined)
        require(Array.isArray(c[name]) &&
          c[name].length <= 128 &&
          c[name].every(
            (entry) => entry && key(entry.id) && integer(entry.slot, 0, 127),
          ) &&
          new Set(c[name].map((entry) => entry.id)).size ===
            c[name].length, "Invalid removed slot history");
    if (c.sendSlots !== undefined)
      require(Array.isArray(c.sendSlots) &&
        c.sendSlots.length <= 128 &&
        c.sendSlots.every((v) => v === null || key(v)) &&
        new Set(c.sendSlots.filter((v) => v !== null)).size ===
          c.sendSlots.filter((v) => v !== null)
            .length, "Invalid send display slots");
  }
  const validControlVisibility = (map) =>
    map &&
    typeof map === "object" &&
    !Array.isArray(map) &&
    Object.entries(map).every(
      ([k, v]) => CONTROL_VISIBILITY_KEYS.includes(k) && typeof v === "boolean",
    );
  if (p.mixer !== undefined)
    require(
      p.mixer &&
        typeof p.mixer === "object" &&
        !Array.isArray(p.mixer) &&
        (p.mixer.fxRatio === undefined || number(p.mixer.fxRatio, 0.1, 0.9)) &&
        (p.mixer.lowerHeight === undefined ||
          number(p.mixer.lowerHeight, MIN_LOWER_HEIGHT, MAX_LOWER_HEIGHT)) &&
        (p.mixer.controls === undefined ||
          validControlVisibility(p.mixer.controls)) &&
        (p.mixer.zenControls === undefined ||
          validControlVisibility(p.mixer.zenControls)),
      "Invalid mixer divider",
    );
  if (p.mixer?.spacers !== undefined) {
    const spacers = p.mixer.spacers;
    require(Array.isArray(spacers) && spacers.length <= 128, "Invalid spacers");
    require(new Set(spacers.map((s) => s?.id)).size ===
      spacers.length, "Duplicate spacer ID");
    for (const s of spacers)
      require(s &&
        key(s.id) &&
        [1 / 6, 1 / 5, 1 / 4, 1 / 3, 1 / 2, 1].includes(s.fraction) &&
        (s.alignRight === undefined || typeof s.alignRight === "boolean") &&
        (s.beforeChannel === null ||
          key(s.beforeChannel)), "Invalid spacer configuration");
  }
  require(panel &&
    (panel.visible === undefined || typeof panel.visible === "boolean") &&
    (panel.showGrid === undefined || typeof panel.showGrid === "boolean") &&
    (panel.activePageId === undefined || key(panel.activePageId)) &&
    number(panel.scale ?? 1, 0.5, 2) &&
    ["docked", "docked-left", "floating", "fullscreen"].includes(panel.mode) &&
    integer(panel.columns, 1, 32) &&
    ((p.version === 1 && panel.rows === undefined) || integer(panel.rows, 1, 32)) &&
    number(panel.dockWidth, 120, 10000) &&
    number(panel.rowHeight ?? 88, 32, 1000) &&
    f &&
    number(f.x, -10000, 10000) &&
    number(f.y, -10000, 10000) &&
    number(f.width, 120, 10000) &&
    number(f.height, 100, 10000), "Invalid panel dimensions");
  if (panel.windows !== undefined) {
    require(
      panel.windows &&
        typeof panel.windows === "object" &&
        !Array.isArray(panel.windows) &&
        Object.keys(panel.windows).every((k) =>
          ["editor", "link", "midi"].includes(k),
        ),
      "Invalid panel dimensions",
    );
    for (const win of Object.values(panel.windows)) {
      if (win === undefined) continue;
      require(
        win &&
          typeof win === "object" &&
          !Array.isArray(win) &&
          (win.x === undefined || number(win.x, -10000, 10000)) &&
          (win.y === undefined || number(win.y, -10000, 10000)) &&
          (win.width === undefined || number(win.width, 100, 10000)) &&
          (win.height === undefined || number(win.height, 100, 10000)) &&
          (win.open === undefined || typeof win.open === "boolean") &&
          (win.buttonId === undefined ||
            win.buttonId === null ||
            key(win.buttonId)) &&
          (win.channelId === undefined ||
            win.channelId === null ||
            key(win.channelId)) &&
          (win.groupId === undefined ||
            win.groupId === null ||
            key(win.groupId)),
        "Invalid panel dimensions",
      );
    }
  }
  require(p.assets &&
    typeof p.assets === "object" &&
    !Array.isArray(p.assets) &&
    Object.keys(p.assets).length <= LIMITS.assets, "Invalid icon assets");
  for (const [id, a] of Object.entries(p.assets)) {
    require(key(id) &&
      a.mime === "image/png" &&
      a.encoding === "base64" &&
      typeof a.data === "string" &&
      a.data.length <= Math.ceil(LIMITS.icon / 3) * 4 &&
      /^[A-Za-z0-9+/]+={0,2}$/.test(a.data) &&
      a.data.length % 4 === 0, "Invalid or oversized PNG icon");
    let bytes;
    try {
      bytes = atob(a.data);
    } catch {
      throw Error("Invalid PNG icon");
    }
    require(bytes.length >= 24 &&
      bytes.slice(0, 8) === "\x89PNG\r\n\x1a\n" &&
      bytes.slice(12, 16) === "IHDR", "Invalid PNG icon");
  }
  require(Array.isArray(p.buttons) &&
    p.buttons.length <= LIMITS.buttons, "Too many buttons");
  const pages = new Set();
  if (p.version === 2) {
    require(Array.isArray(p.pages) && p.pages.length > 0, "Missing pages");
    for (const page of p.pages) {
      require(
        key(page?.id) &&
          text(page.name, 256) &&
          !pages.has(page.id) &&
          (page.columns === undefined || integer(page.columns, 1, 32)) &&
          (page.rows === undefined || integer(page.rows, 1, 32)),
        "Invalid page",
      );
      pages.add(page.id);
    }
  }
  const ids = new Set();
  let count = 0;
  for (const b of p.buttons) {
    if (p.version === 2) {
      require(pages.has(b.pageId), "Invalid button page");
      require(b.color == null || /^#[0-9a-f]{6}$/i.test(b.color), "Invalid button color");
      require(b.emojiId == null || Object.hasOwn(buttonIcons,b.emojiId), "Invalid button emoji");
    }
    require((b.row === undefined && b.column === undefined) ||
      (integer(b.row, 0, 65535) &&
        integer(b.column, 0, 31)), "Invalid button position");
    require(key(b.id) && !ids.has(b.id), "Duplicate button ID");
    ids.add(b.id);
    require(text(b.text) &&
      ["text", "icon", "icon-and-text"].includes(b.display) &&
      integer(b.columnSpan, 1, 32) &&
      integer(b.rowSpan, 1, 32), "Invalid button appearance");
    require(b.icon === null ||
      (key(b.icon) && Object.hasOwn(p.assets, b.icon)), "Missing button icon");
    require(["normal", "toggle"].includes(b.type), "Invalid button type");
    if (b.type === "toggle")
      require(typeof b.state === "boolean" &&
        typeof b.autoGenerateOpposite === "boolean", "Invalid toggle state");
    const opIds = new Set();
    for (const list of b.type === "toggle" ? [b.on, b.off] : [b.actions]) {
      require(Array.isArray(list), "Missing button action list");
      for (const op of list) {
        validateOperation(op);
        require(!opIds.has(op.id), "Duplicate operation ID");
        opIds.add(op.id);
        count++;
      }
    }
  }
  if (p.version === 2) {
    for (const page of p.pages) {
      const buttons = buttonsOnPage(p, page.id);
      const { columns, rows } = pageDimensions(p, page);
      require(
        buttons.every(
          (b) =>
            (b.column ?? 0) + b.columnSpan <= columns &&
            (b.row ?? 0) + b.rowSpan <= rows,
        ) && packButtons(buttons, columns).rowCount <= rows,
        "Buttons exceed page bounds",
      );
    }
  }
  const groupIds = new Set();
  const realValuedLinkKinds = new Set([
    "channel.gain",
    "send.level",
    "effect.wet",
    "effect.primary",
  ]);
  if (p.linkGroups !== undefined) {
    require(Array.isArray(p.linkGroups), "Invalid link groups");
    for (const group of p.linkGroups) {
      require(key(group?.id) && !groupIds.has(group.id), "Invalid link group identity");
      groupIds.add(group.id);
      require(
        group.type === "toggle" || group.type === "relative",
        "Invalid link group state",
      );
      require(
        group.enabled === undefined || typeof group.enabled === "boolean",
        "Invalid link group state",
      );
      require(Array.isArray(group.members) && group.members.length, "Missing group members");
      const groupMembers = new Set();
      for (const member of group.members) {
        require(key(member) && !groupMembers.has(member), "Invalid or overlapping group member");
        groupMembers.add(member);
      }
      if (group.type === "relative") {
        require(Array.isArray(group.targets), "Missing link action list");
        const rowIds = new Set();
        const targets = new Set();
        for (const row of group.targets) {
          require(row && key(row.id), "Invalid operation ID");
          require(realValuedLinkKinds.has(row.kind), "Invalid link target");
          require(key(row.channel) && group.members.includes(row.channel), "Invalid link target");
          if (row.kind.startsWith("effect."))
            require(key(row.instance), "Operation effect is missing");
          if (row.kind === "effect.primary")
            require(key(row.parameter), "Parameter ID is missing");
          if (row.kind.startsWith("send."))
            require(
              key(row.sendDiscriminator) && key(row.sendTarget),
              "Operation send identity is missing",
            );
          require(
            number(row.multiplier, -1000, 1000) &&
              Math.abs(row.multiplier * 100 - Math.round(row.multiplier * 100)) <
                1e-6,
            "Invalid link multiplier",
          );
          const target = operationKey(row);
          require(!rowIds.has(row.id) && !targets.has(target), "Duplicate link action");
          rowIds.add(row.id);
          targets.add(target);
          count++;
        }
        continue;
      }
      require(typeof group.state === "boolean" &&
        typeof group.autoGenerateOpposite === "boolean", "Invalid link group state");
      const rowIds = new Set();
      for (const rows of [group.on,group.off]) {
        require(Array.isArray(rows), "Missing link action list");
        const targets = new Set();
        for (const row of rows) {
          validateOperation(row);
          const target = operationKey(row);
          require(!rowIds.has(row.id) && !targets.has(target), "Duplicate link action");
          require(row.kind !== "channel.recording" &&
            (row.kind === "transport.playing" || group.members.includes(row.channel)), "Invalid link target");
          rowIds.add(row.id);
          targets.add(target);
          count++;
        }
      }
    }
  }
  require(count <= LIMITS.operations, "Too many operations");
  return p;
}
export function normalizeProject(p) {
  validateProject(p);
  const project = p.version === 1 ? validateProject(migratePages(p)) : p;
  if (project.linkGroups !== undefined && project.midiMappings !== undefined) return project;
  return {linkGroups:[], midiMappings:[], ...project};
}
export function parseProject(text) {
  require(typeof text === "string" &&
    new TextEncoder().encode(text).length <=
      LIMITS.file, "Project file is too large");
  let p;
  try {
    p = JSON.parse(text);
  } catch {
    throw Error("The .audctl file is not valid JSON");
  }
  return normalizeProject(p);
}
export function serializeProject(project) {
  validateProject(project);
  const out = JSON.stringify(project, null, 2);
  require(new TextEncoder().encode(out).length <=
    LIMITS.file, "Project file is too large");
  return out;
}
