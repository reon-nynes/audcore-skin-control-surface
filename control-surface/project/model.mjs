import { validateProject } from "./codec.mjs";
import { t } from "../ui/i18n.mjs";
/** @typedef {{format:'audctl',version:2,id:string,name:string,channels:Object,panel:Object,buttons:Array,assets:Object}} Project */
export function createProject(
  hostState,
  { id = crypto.randomUUID(), name = t("Untitled") } = {},
) {
  return {
    format: "audctl",
    version: 2,
    pages: [{ id: "page-1", name: "1" }],
    id,
    name,
    channels: Object.fromEntries(
      [...hostState.channels].map(([id, c]) => [
        id,
        {
          visible: !c.hidden,
          fxSlots: c.nativeFxSlots ?? c.effects.map((e) => e.instance),
          ...(c.slotsLinked ? { fxSlotsNative: true } : {}),
        },
      ]),
    ),
    panel: {
      scale: 1,
      mode: "docked",
      columns: 3,
      rows: 4,
      dockWidth: 360,
      rowHeight: 88,
      floating: { x: 24, y: 24, width: 360, height: 400 },
    },
    buttons: [],
    linkGroups: [],
    midiMappings: [],
    assets: {},
  };
}
export function createButton(type = "normal", pageId = "page-1") {
  const b = {
    id: crypto.randomUUID(),
    text: t("Button"),
    pageId,
    icon: null,
    display: "icon-and-text",
    columnSpan: 1,
    rowSpan: 1,
    type,
  };
  return type === "toggle"
    ? { ...b, state: false, autoGenerateOpposite: true, on: [], off: [] }
    : { ...b, actions: [] };
}
export function updateProject(project, edit) {
  const next = edit(structuredClone(project));
  validateProject(next);
  return next;
}
