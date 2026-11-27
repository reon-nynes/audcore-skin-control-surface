import {moveToPage,placeButton} from "../project/pages.mjs";
import {defaultTiming, supportsRamp} from "../operations/timing.mjs";
import {
  authorOperation,
  authorButton,
  editOperation,
  removeOperation,
} from "../operations/pairing.mjs";
import { readOperationValue, operationKey } from "../operations/catalog.mjs";
import { createButton } from "../project/model.mjs";
export function initializeToggle(button, state) {
  const matches = (list) =>
    list.length > 0 &&
    list.every((op) => {
      try {
        const value = readOperationValue(op, state);
        return typeof value === "number" && typeof op.value === "number"
          ? Math.abs(value - op.value) <= 1e-5
          : Object.is(value, op.value);
      } catch {
        return false;
      }
    });
  return {
    ...button,
    state: matches(button.on) ? true : matches(button.off) ? false : false,
  };
}
export function createEditorModel({
  getProject,
  editProject,
  store,
  recorder,
  onChange = () => {},
  onRecordingChange = () => {},
}) {
  let buttonId,
    list = "actions";
  const current = () => getProject().buttons.find((b) => b.id === buttonId);
  const stop = () => {
    recorder.stop("editor");
    onRecordingChange(false);
  };
  const apply = (change) => {
    editProject(change);
    onChange();
  };
  return {
    getState() {
      const button = current();
      if (button && !Array.isArray(button[list]))
        list = button.type === "toggle" ? "on" : "actions";
      return { buttonId, list, button, pages:getProject().pages, recording: recorder.isRecording() };
    },
    open(id) {
      stop();
      buttonId = id;
      list = current()?.type === "toggle" ? "on" : "actions";
      onChange();
    },
    selectList(next) {
      if (!current() || !Array.isArray(current()[next]))
        throw Error("Invalid action list");
      stop();
      list = next;
      onChange();
    },
    close() {
      stop();
      buttonId = undefined;
      onChange();
    },
    setField(field, value) {
      if (
        ![
          "text",
          "icon", "emojiId", "color", "pageId",
          "display",
          "columnSpan",
          "rowSpan",
          "type",
          "autoGenerateOpposite",
        ].includes(field)
      )
        throw Error("Invalid button field");
      if (Object.is(current()?.[field], value)) return;
      if (field === "pageId") return apply(p => moveToPage(p,buttonId,value));
      if (field === "rowSpan" || field === "columnSpan") return apply(p => placeButton(p,buttonId,{[field]:value}));
      if (field === "emojiId") return apply(p => ({...p, buttons:p.buttons.map(b => b.id !== buttonId ? b :
        {...b,emojiId:value,icon:null,display:value && b.display==="text" ? "icon-and-text" : !value ? "text" : b.display})}));
      if (field === "type") {
        stop();
        apply((p) => ({
          ...p,
          buttons: p.buttons.map((b) => {
            if (b.id !== buttonId || b.type === value) return b;
            let fresh = {
              ...createButton(value,b.pageId),
              row:b.row, column:b.column, emojiId:b.emojiId, color:b.color,
              id: b.id,
              text: b.text,
              icon: b.icon,
              display: b.display,
              columnSpan: b.columnSpan,
              rowSpan: b.rowSpan,
            };
            if (value === "normal") fresh.actions = b[list] || [];
            else {
              for (const operation of b.actions || []) {
                let before = operation.value;
                try {
                  before = readOperationValue(operation, store.getState());
                } catch {
                  /* Unresolved controls retain their authored baseline. */
                }
                fresh = authorButton(fresh, "on", operation, before);
              }
              fresh = initializeToggle(fresh, store.getState());
            }
            return fresh;
          }),
        }));
        list = value === "toggle" ? "on" : "actions";
        onChange();
        return;
      }
      apply((p) => ({
        ...p,
        buttons: p.buttons.map((b) =>
          b.id === buttonId ? { ...b, [field]: value } : b,
        ),
      }));
    },
    addOperation(operation) {
      const b = current();
      if (!b) throw Error("Button is missing");
      const existing = current()?.[list].find(row => operationKey(row) === operationKey(operation));
      const op = { ...(existing || defaultTiming(supportsRamp(operation, store.getState()))), ...operation, id: operation.id || crypto.randomUUID() };
      const before = readOperationValue(op, store.getState());
      const empty = b.type === "toggle" && !b.on.length && !b.off.length;
      apply((p) => {
        const next = authorOperation(p, {
          buttonId,
          list,
          operation: op,
          before,
          source: "manual",
        });
        if (empty)
          next.buttons = next.buttons.map((b) =>
            b.id === buttonId ? initializeToggle(b, store.getState()) : b,
          );
        return next;
      });
    },
    editOperation(id, value) {
      const operation = current()?.[list].find((op) => op.id === id);
      let before = operation?.value;
      try {
        before = readOperationValue(operation, store.getState());
      } catch {
        /* Unresolved rows remain editable. */
      }
      apply((p) =>
        editOperation(p, { buttonId, list, operationId: id, value, before }),
      );
    },
    setOperationTiming(id, patch) {
      const op = current()?.[list].find(row => row.id === id);
      if (op) apply(p => authorOperation(p, {buttonId, list, operation:{...op, ...patch}, before:op.value}));
    },
    removeOperation(id) {
      apply((p) => removeOperation(p, { buttonId, list, operationId: id }));
    },
    moveOperationTo(id, to) {
      apply((p) => ({
        ...p,
        buttons: p.buttons.map((b) => {
          if (b.id !== buttonId) return b;
          const ops = [...b[list]],
            from = ops.findIndex((op) => op.id === id);
          if (from < 0 || to < 0 || to >= ops.length) return b;
          ops.splice(to,0,...ops.splice(from,1));
          return { ...b, [list]: ops };
        }),
      }));
    },
    moveOperation(id,offset) {
      const from = current()?.[list].findIndex(op => op.id === id);
      if (from >= 0) this.moveOperationTo(id,from+offset);
    },
    setRecording(enabled) {
      if (enabled) {
        recorder.start({ buttonId, list });
        onRecordingChange(true);
      } else stop();
      onChange();
    },
    setIcon({ id, asset }, targetButtonId = buttonId) {
      if (!getProject().buttons.some((b) => b.id === targetButtonId))
        throw Error("Button was removed before the icon finished loading");
      apply((p) => ({
        ...p,
        assets: { ...p.assets, [id]: asset },
        buttons: p.buttons.map((b) =>
          b.id === targetButtonId ? { ...b, icon: id } : b,
        ),
      }));
    },
  };
}
