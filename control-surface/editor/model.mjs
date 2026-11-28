import {createLinkGroup, groupForChannel, planMemberAdd, applyMemberAdd, mergeConflicts, deleteGroup, removeMember} from "../project/link-groups.mjs";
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
  let collection = "buttons", draft, pendingMerge;
  let buttonId,
    list = "actions";
  const current = () => draft ?? getProject()[collection]?.find((b) => b.id === buttonId);
  const stop = () => {
    recorder.stop("editor");
    onRecordingChange(false);
  };
  const apply = (change) => {
    editProject(change);
    onChange();
  };
  function addMember(channel, operation, before) {
    if (pendingMerge) throw Error("Resolve the current merge first");
    const anchor = operation ? {side:list, operation} : undefined;
    const proposal = planMemberAdd(getProject(), buttonId, channel, anchor);
    const targetList = list, id = buttonId;
    const finish = choices => apply(p => {
      const next = applyMemberAdd(p,proposal,choices);
      if (operation && proposal.incoming && proposal.incoming.id !== id) {
        const absorbed = groupForChannel(next,channel)[targetList].find(row => operationKey(row) === operationKey(operation));
        if (absorbed?.value === operation.value) return next;
      }
      return operation ? authorOperation(next,{collection:"linkGroups", buttonId:id, list:targetList, operation,before,state:store.getState()}) : next;
    });
    if (proposal.incoming && proposal.incoming.id !== buttonId &&
        (!proposal.orientation || mergeConflicts(proposal,proposal.orientation).length)) {
      stop();
      pendingMerge = {proposal, finish};
      onChange();
    } else finish({});
  }
  return {
    effectSlot(channelId,instance) {
      const slots = getProject().channels[channelId]?.fxSlots ?? store.getState().channels.get(channelId)?.nativeFxSlots;
      return (slots?.indexOf(instance) ?? -1) + 1;
    },
    openLink(channelId) {
      stop(); pendingMerge = undefined;
      collection = "linkGroups";
      const group = groupForChannel(getProject(), channelId);
      draft = group ? undefined : createLinkGroup(channelId);
      buttonId = (group ?? draft).id;
      list = "on"; onChange();
    },
    createGroup() {
      if (!draft) return;
      const group = draft;
      apply(p => {
        if (groupForChannel(p,group.members[0])) throw Error("Link group changed. Reopen setup.");
        return {...p,linkGroups:[...p.linkGroups,group]};
      });
      draft = undefined; onChange();
    },
    addMember,
    removeMember(channel) { apply(p=>removeMember(p,buttonId,channel)); if (!current()) this.close(); },
    deleteGroup() { apply(p=>deleteGroup(p,buttonId)); this.close(); },
    resolveMerge(choices) {
      const merge = pendingMerge;
      pendingMerge = undefined;
      try { if (choices && merge) merge.finish(choices); }
      finally { onChange(); }
    },
    getState() {
      const button = current();
      if (button && !Array.isArray(button[list]))
        list = button.type === "toggle" ? "on" : "actions";
      return { buttonId, list, button, link:collection === 'linkGroups', draft:!!draft, merge:pendingMerge?.proposal, pages:getProject().pages, recording: recorder.isRecording() };
    },
    open(id) {
      stop(); collection = "buttons"; draft = pendingMerge = undefined;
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
      buttonId = undefined; collection = "buttons"; draft = pendingMerge = undefined;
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
      if (collection === "linkGroups" && field !== "autoGenerateOpposite") throw Error("Invalid link group field");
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
        [collection]: p[collection].map((b) =>
          b.id === buttonId ? { ...b, [field]: value } : b,
        ),
      }));
    },
    addOperation(operation, capturedBefore) {
      const b = current();
      if (!b) throw Error("Button is missing");
      const existing = current()?.[list].find(row => operationKey(row) === operationKey(operation));
      const op = { ...(existing || defaultTiming(supportsRamp(operation, store.getState()))), ...operation, id: operation.id || crypto.randomUUID() };
      const before = capturedBefore ?? readOperationValue(op, store.getState());
      if (collection === "linkGroups") {
        if (draft || op.kind === "channel.recording") throw Error("Invalid link target");
        // Keep an absorbed row's authored timing when adding it to the destination.
        const row = {...operation,id:operation.id ?? crypto.randomUUID()};
        if (op.channel) return addMember(op.channel,row,before);
        return apply(p => authorOperation(p,{collection,buttonId,list,operation:row,before,state:store.getState()}));
      }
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
        editOperation(p, { collection, buttonId, list, operationId: id, value, before }),
      );
    },
    setOperationTiming(id, patch) {
      const op = current()?.[list].find(row => row.id === id);
      if (op) apply(p => authorOperation(p, {collection,buttonId, list, operation:{...op, ...patch}, before:op.value}));
    },
    removeOperation(id) {
      apply((p) => removeOperation(p, { collection, buttonId, list, operationId: id }));
    },
    moveOperationTo(id, to) {
      apply((p) => ({
        ...p,
        [collection]: p[collection].map((b) => {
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
        if (collection === "linkGroups") recorder.start({buttonId,list,collection,
          capture:(op,before) => this.addOperation(op,before)});
        else recorder.start({ buttonId, list });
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
