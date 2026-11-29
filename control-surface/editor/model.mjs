import {
  addMemberToGroup,
  createLinkGroup,
  deleteGroup,
  groupsForChannel,
  removeMember,
  replaceGroup,
  syncGroupMembers,
} from "../project/link-groups.mjs";
import { moveToPage, placeButton } from "../project/pages.mjs";
import { defaultTiming, supportsRamp } from "../operations/timing.mjs";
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
  let collection = "buttons",
    draft,
    linkChannelId,
    buttonId,
    list = "actions";
  const current = () =>
    draft ?? getProject()[collection]?.find((b) => b.id === buttonId);
  const stop = () => {
    recorder.stop("editor");
    onRecordingChange(false);
  };
  const apply = (change) => {
    editProject(change);
    onChange();
  };

  function addMember(channel, operation, before, targetList = list) {
    const id = buttonId;
    apply((p) => {
      const next = addMemberToGroup(p, id, channel);
      return operation
        ? authorOperation(next, {
            collection: "linkGroups",
            buttonId: id,
            list: targetList,
            operation,
            before,
            state: store.getState(),
            forcePairBoolean: true,
          })
        : next;
    });
  }

  return {
    effectSlot(channelId, instance) {
      const slots =
        getProject().channels[channelId]?.fxSlots ??
        store.getState().channels.get(channelId)?.nativeFxSlots;
      return (slots?.indexOf(instance) ?? -1) + 1;
    },
    openLink(channelId, groupId) {
      stop();
      collection = "linkGroups";
      linkChannelId = channelId;
      const groups = groupsForChannel(getProject(), channelId);
      const selected =
        (groupId && groups.find((g) => g.id === groupId)) || groups[0];
      draft = selected ? undefined : createLinkGroup(channelId);
      buttonId = (selected ?? draft).id;
      list = "on";
      onChange();
    },
    selectLinkGroup(groupId) {
      if (collection !== "linkGroups") return;
      stop();
      const group = getProject().linkGroups?.find((g) => g.id === groupId);
      if (!group) return;
      draft = undefined;
      buttonId = group.id;
      list = "on";
      onChange();
    },
    createGroup() {
      const group = draft ?? createLinkGroup(linkChannelId);
      if (!group?.members?.length) return;
      apply((p) => ({ ...p, linkGroups: [...(p.linkGroups || []), group] }));
      draft = undefined;
      buttonId = group.id;
      list = "on";
      onChange();
    },
    createNewGroup() {
      if (collection !== "linkGroups" || !linkChannelId) return;
      stop();
      const group = createLinkGroup(linkChannelId);
      apply((p) => ({ ...p, linkGroups: [...(p.linkGroups || []), group] }));
      draft = undefined;
      buttonId = group.id;
      list = "on";
      onChange();
    },
    addMember,
    removeMember(channel) {
      const id = buttonId;
      apply((p) => removeMember(p, id, channel));
      if (!current()) {
        const remaining = linkChannelId
          ? groupsForChannel(getProject(), linkChannelId)
          : [];
        if (remaining.length) {
          draft = undefined;
          buttonId = remaining[0].id;
          list = "on";
          onChange();
        } else if (linkChannelId) {
          draft = createLinkGroup(linkChannelId);
          buttonId = draft.id;
          list = "on";
          onChange();
        } else {
          this.close();
        }
      }
    },
    deleteGroup(targetId = buttonId) {
      apply((p) => deleteGroup(p, targetId));
      const remaining = linkChannelId
        ? groupsForChannel(getProject(), linkChannelId)
        : [];
      if (targetId === buttonId) {
        if (remaining.length) {
          draft = undefined;
          buttonId = remaining[0].id;
          list = "on";
          onChange();
        } else if (linkChannelId) {
          draft = createLinkGroup(linkChannelId);
          buttonId = draft.id;
          list = "on";
          onChange();
        } else {
          this.close();
        }
      } else {
        onChange();
      }
    },
    deleteAllGroups() {
      if (collection !== "linkGroups" || !linkChannelId) return;
      stop();
      const ids = new Set(
        groupsForChannel(getProject(), linkChannelId).map((g) => g.id),
      );
      if (ids.size) {
        apply((p) => ({
          ...p,
          linkGroups: (p.linkGroups || []).filter((g) => !ids.has(g.id)),
        }));
      }
      draft = createLinkGroup(linkChannelId);
      buttonId = draft.id;
      list = "on";
      onChange();
    },
    getState() {
      const button = current();
      if (button && !Array.isArray(button[list]))
        list = button.type === "toggle" ? "on" : "actions";
      const link = collection === "linkGroups";
      const channelGroups =
        link && linkChannelId
          ? groupsForChannel(getProject(), linkChannelId)
          : [];
      const linkGroups =
        link &&
        !draft &&
        button &&
        !channelGroups.some((g) => g.id === button.id)
          ? [...channelGroups, button]
          : channelGroups;
      return {
        buttonId,
        list,
        button,
        link,
        linkChannelId,
        linkGroups,
        draft: !!draft,
        pages: getProject().pages,
        recording: recorder.isRecording(),
      };
    },
    open(id) {
      stop();
      collection = "buttons";
      draft = undefined;
      linkChannelId = undefined;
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
      collection = "buttons";
      draft = undefined;
      linkChannelId = undefined;
      onChange();
    },
    setField(field, value) {
      if (
        ![
          "text",
          "icon",
          "emojiId",
          "color",
          "pageId",
          "display",
          "columnSpan",
          "rowSpan",
          "type",
          "autoGenerateOpposite",
        ].includes(field)
      )
        throw Error("Invalid button field");
      if (collection === "linkGroups" && field !== "autoGenerateOpposite")
        throw Error("Invalid link group field");
      if (Object.is(current()?.[field], value)) return;
      if (field === "pageId") return apply((p) => moveToPage(p, buttonId, value));
      if (field === "rowSpan" || field === "columnSpan")
        return apply((p) => placeButton(p, buttonId, { [field]: value }));
      if (field === "emojiId")
        return apply((p) => ({
          ...p,
          buttons: p.buttons.map((b) =>
            b.id !== buttonId
              ? b
              : {
                  ...b,
                  emojiId: value,
                  icon: null,
                  display:
                    value && b.display === "text"
                      ? "icon-and-text"
                      : !value
                        ? "text"
                        : b.display,
                },
          ),
        }));
      if (field === "type") {
        stop();
        apply((p) => ({
          ...p,
          buttons: p.buttons.map((b) => {
            if (b.id !== buttonId || b.type === value) return b;
            let fresh = {
              ...createButton(value, b.pageId),
              row: b.row,
              column: b.column,
              emojiId: b.emojiId,
              color: b.color,
              id: b.id,
              text: b.text,
              icon: b.icon,
              display: b.display,
              columnSpan: b.columnSpan,
              rowSpan: b.rowSpan,
            };
            if (value === "normal") fresh.actions = b[list] || b.on || [];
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
      if (field === "autoGenerateOpposite" && value === true) {
        apply((p) => ({
          ...p,
          [collection]: p[collection].map((b) => {
            if (b.id !== buttonId) return b;
            let updated = { ...b, autoGenerateOpposite: true };
            if (updated.type === "toggle") {
              const state = store.getState();
              const onKeys = new Set(updated.on.map((op) => operationKey(op)));
              const offKeys = new Set(updated.off.map((op) => operationKey(op)));
              for (const op of [...updated.on]) {
                const k = operationKey(op);
                const offOp = updated.off.find((o) => operationKey(o) === k);
                if (
                  !offKeys.has(k) ||
                  (collection === "linkGroups" &&
                    typeof op.value === "boolean" &&
                    offOp?.value === op.value)
                ) {
                  let before = op.value;
                  try {
                    before = readOperationValue(op, state);
                  } catch {}
                  updated = authorButton(updated, "on", op, before, state, {
                    forcePairBoolean: collection === "linkGroups",
                  });
                }
              }
              for (const op of [...updated.off]) {
                const k = operationKey(op);
                if (!onKeys.has(k)) {
                  let before = op.value;
                  try {
                    before = readOperationValue(op, state);
                  } catch {}
                  updated = authorButton(updated, "off", op, before, state, {
                    forcePairBoolean: collection === "linkGroups",
                  });
                }
              }
            }
            return updated;
          }),
        }));
        return;
      }
      apply((p) => ({
        ...p,
        [collection]: p[collection].map((b) =>
          b.id === buttonId ? { ...b, [field]: value } : b,
        ),
      }));
    },
    addOperation(operation, capturedBefore, targetList = list) {
      const b = current();
      if (!b) throw Error("Button is missing");
      const activeList = Array.isArray(b[targetList]) ? targetList : list;
      const existing = b[activeList].find(
        (row) => operationKey(row) === operationKey(operation),
      );
      const op = {
        ...(existing || defaultTiming(supportsRamp(operation, store.getState()))),
        ...operation,
        id: operation.id || crypto.randomUUID(),
      };
      const before = capturedBefore ?? readOperationValue(op, store.getState());
      if (collection === "linkGroups") {
        if (draft || op.kind === "channel.recording")
          throw Error("Invalid link target");
        const row = { ...operation, id: operation.id ?? crypto.randomUUID() };
        if (op.channel) return addMember(op.channel, row, before, activeList);
        return apply((p) =>
          authorOperation(p, {
            collection,
            buttonId,
            list: activeList,
            operation: row,
            before,
            state: store.getState(),
            forcePairBoolean: true,
          }),
        );
      }
      const empty = b.type === "toggle" && !b.on.length && !b.off.length;
      apply((p) => {
        const next = authorOperation(p, {
          buttonId,
          list: activeList,
          operation: op,
          before,
          source: "manual",
        });
        if (empty)
          next.buttons = next.buttons.map((item) =>
            item.id === buttonId
              ? initializeToggle(item, store.getState())
              : item,
          );
        return next;
      });
    },
    editOperation(id, value, targetList = list) {
      const operation = current()?.[targetList]?.find((op) => op.id === id);
      let before = operation?.value;
      try {
        before = readOperationValue(operation, store.getState());
      } catch {
        /* Unresolved rows remain editable. */
      }
      apply((p) =>
        editOperation(p, {
          collection,
          buttonId,
          list: targetList,
          operationId: id,
          value,
          before,
          forcePairBoolean: collection === "linkGroups",
        }),
      );
    },
    setOperationTiming(id, patch, targetList = list) {
      const op = current()?.[targetList]?.find((row) => row.id === id);
      if (op)
        apply((p) =>
          authorOperation(p, {
            collection,
            buttonId,
            list: targetList,
            operation: { ...op, ...patch },
            before: op.value,
          }),
        );
    },
    removeOperation(id, targetList = list) {
      apply((p) => {
        const next = removeOperation(p, {
          collection,
          buttonId,
          list: targetList,
          operationId: id,
        });
        if (collection !== "linkGroups") return next;
        const updated = next.linkGroups?.find((g) => g.id === buttonId);
        return updated
          ? replaceGroup(next, syncGroupMembers(updated, linkChannelId))
          : next;
      });
    },
    removeTarget(key) {
      const b = current();
      if (!b) return;
      if (b.type !== "toggle") {
        const op = b.actions?.find((row) => operationKey(row) === key);
        if (op) this.removeOperation(op.id, "actions");
        return;
      }
      apply((p) => ({
        ...p,
        [collection]: p[collection].map((item) => {
          if (item.id !== buttonId) return item;
          const nextItem = {
            ...item,
            on: item.on.filter((row) => operationKey(row) !== key),
            off: item.off.filter((row) => operationKey(row) !== key),
          };
          return collection === "linkGroups"
            ? syncGroupMembers(nextItem, linkChannelId)
            : nextItem;
        }),
      }));
    },
    moveOperationTo(id, to, targetList = list) {
      apply((p) => ({
        ...p,
        [collection]: p[collection].map((b) => {
          if (b.id !== buttonId) return b;
          const ops = [...b[targetList]],
            from = ops.findIndex((op) => op.id === id);
          if (from < 0 || to < 0 || to >= ops.length) return b;
          ops.splice(to, 0, ...ops.splice(from, 1));
          return { ...b, [targetList]: ops };
        }),
      }));
    },
    moveTargetTo(key, toIndex) {
      const b = current();
      if (!b) return;
      if (b.type !== "toggle") {
        const op = b.actions?.find((row) => operationKey(row) === key);
        if (op) this.moveOperationTo(op.id, toIndex, "actions");
        return;
      }
      apply((p) => ({
        ...p,
        [collection]: p[collection].map((item) => {
          if (item.id !== buttonId) return item;
          const order = [];
          for (const row of [...item.on, ...item.off]) {
            const k = operationKey(row);
            if (!order.includes(k)) order.push(k);
          }
          const from = order.indexOf(key);
          if (from < 0 || toIndex < 0 || toIndex >= order.length) return item;
          order.splice(toIndex, 0, ...order.splice(from, 1));
          const rank = new Map(order.map((k, idx) => [k, idx]));
          const byOrder = (a, c) =>
            (rank.get(operationKey(a)) ?? 0) - (rank.get(operationKey(c)) ?? 0);
          return {
            ...item,
            on: [...item.on].sort(byOrder),
            off: [...item.off].sort(byOrder),
          };
        }),
      }));
    },
    moveOperation(id, offset, targetList = list) {
      const from = current()?.[targetList]?.findIndex((op) => op.id === id);
      if (from >= 0) this.moveOperationTo(id, from + offset, targetList);
    },
    setRecording(enabled) {
      if (enabled) {
        if (collection === "linkGroups")
          recorder.start({
            buttonId,
            list,
            collection,
            capture: (op, before) => this.addOperation(op, before, list),
          });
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
