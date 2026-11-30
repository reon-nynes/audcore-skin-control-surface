import {
  addMemberToGroup,
  createLinkGroup,
  deleteGroup,
  groupsForChannel,
  isRealValuedLinkKind,
  removeMember,
  replaceGroup,
  roundMultiplier,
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
  onCommit = () => {},
}) {
  let collection = "buttons",
    working,
    dirty = false,
    draft,
    linkChannelId,
    buttonId,
    list = "actions";

  const activeProject = () => (dirty && working ? working : getProject());
  const current = () =>
    draft ?? activeProject()[collection]?.find((b) => b.id === buttonId);
  const defaultListFor = (item) =>
    item?.type === "relative"
      ? "targets"
      : item?.type === "toggle"
        ? "on"
        : "actions";
  const isLinkGroupEmpty = (group) =>
    group?.type === "relative"
      ? !(group.targets?.length)
      : !(group?.on?.length) && !(group?.off?.length);
  const stop = () => {
    recorder.stop("editor");
    onRecordingChange(false);
  };
  const apply = (change) => {
    const base = dirty && working ? working : structuredClone(getProject());
    working = change(base);
    dirty = true;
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
    getProject: activeProject,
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
      working = structuredClone(getProject());
      dirty = false;
      const groups = groupsForChannel(working, channelId);
      const selected =
        (groupId && groups.find((g) => g.id === groupId)) || groups[0];
      draft = selected ? undefined : createLinkGroup(channelId);
      buttonId = (selected ?? draft).id;
      list = defaultListFor(selected ?? draft);
      onChange();
    },
    selectLinkGroup(groupId) {
      if (collection !== "linkGroups") return;
      stop();
      const group = activeProject().linkGroups?.find((g) => g.id === groupId);
      if (!group) return;
      draft = undefined;
      buttonId = group.id;
      list = defaultListFor(group);
      onChange();
    },
    createGroup(type = "toggle") {
      const group = draft
        ? type === "relative"
          ? createLinkGroup(linkChannelId, "relative")
          : draft
        : createLinkGroup(linkChannelId, type);
      if (!group?.members?.length) return;
      apply((p) => ({ ...p, linkGroups: [...(p.linkGroups || []), group] }));
      draft = undefined;
      buttonId = group.id;
      list = defaultListFor(group);
      onChange();
    },
    createNewGroup(type = "toggle") {
      if (collection !== "linkGroups" || !linkChannelId) return;
      stop();
      const group = createLinkGroup(linkChannelId, type);
      apply((p) => ({ ...p, linkGroups: [...(p.linkGroups || []), group] }));
      draft = undefined;
      buttonId = group.id;
      list = defaultListFor(group);
      onChange();
    },
    addMember,
    removeMember(channel) {
      const id = buttonId;
      const beforeGroups = linkChannelId
        ? groupsForChannel(activeProject(), linkChannelId)
        : [];
      const removedIndex = beforeGroups.findIndex((g) => g.id === id);
      apply((p) => removeMember(p, id, channel));
      if (!current()) {
        const remaining = linkChannelId
          ? groupsForChannel(activeProject(), linkChannelId)
          : [];
        if (remaining.length) {
          draft = undefined;
          const nextIndex =
            removedIndex >= 0
              ? Math.min(removedIndex, remaining.length - 1)
              : 0;
          buttonId = remaining[nextIndex].id;
          list = defaultListFor(remaining[nextIndex]);
          onChange();
        } else if (linkChannelId) {
          draft = createLinkGroup(linkChannelId);
          buttonId = draft.id;
          list = defaultListFor(draft);
          onChange();
        } else {
          this.close();
        }
      }
    },
    setGroupEnabled(targetId, enabled) {
      const nextEnabled = Boolean(enabled);
      apply((p) => ({
        ...p,
        linkGroups: (p.linkGroups || []).map((g) => {
          if (g.id !== targetId) return g;
          if (nextEnabled) {
            const { enabled: _e, ...rest } = g;
            return rest;
          }
          return { ...g, enabled: false };
        }),
      }));
    },
    deleteGroup(targetId = buttonId) {
      const beforeGroups = linkChannelId
        ? groupsForChannel(activeProject(), linkChannelId)
        : [];
      const deletedIndex = beforeGroups.findIndex((g) => g.id === targetId);
      apply((p) => deleteGroup(p, targetId));
      const remaining = linkChannelId
        ? groupsForChannel(activeProject(), linkChannelId)
        : [];
      if (targetId === buttonId) {
        if (remaining.length) {
          draft = undefined;
          const nextIndex =
            deletedIndex >= 0
              ? Math.min(deletedIndex, remaining.length - 1)
              : 0;
          buttonId = remaining[nextIndex].id;
          list = defaultListFor(remaining[nextIndex]);
          onChange();
        } else if (linkChannelId) {
          draft = createLinkGroup(linkChannelId);
          buttonId = draft.id;
          list = defaultListFor(draft);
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
        groupsForChannel(activeProject(), linkChannelId).map((g) => g.id),
      );
      if (ids.size) {
        apply((p) => ({
          ...p,
          linkGroups: (p.linkGroups || []).filter((g) => !ids.has(g.id)),
        }));
      }
      draft = createLinkGroup(linkChannelId);
      buttonId = draft.id;
      list = defaultListFor(draft);
      onChange();
    },
    getState() {
      const button = current();
      if (button && !Array.isArray(button[list]))
        list = defaultListFor(button);
      const link = collection === "linkGroups";
      const channelGroups =
        link && linkChannelId
          ? groupsForChannel(activeProject(), linkChannelId)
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
      working = structuredClone(getProject());
      dirty = false;
      list = defaultListFor(current());
      onChange();
    },
    selectList(next) {
      if (!current() || !Array.isArray(current()[next]))
        throw Error("Invalid action list");
      stop();
      list = next;
      onChange();
    },
    commit() {
      stop();
      const staged = dirty ? working : undefined;
      const col = collection;
      const targetId = buttonId;
      let movedPageId = null;
      if (staged && col === "linkGroups") {
        const nextGroups = structuredClone(staged.linkGroups || []);
        const prevGroups = getProject().linkGroups || [];
        if (JSON.stringify(nextGroups) !== JSON.stringify(prevGroups)) {
          const prevById = new Map(prevGroups.map((g) => [g.id, g]));
          const nextById = new Map(nextGroups.map((g) => [g.id, g]));
          for (const id of new Set([...prevById.keys(), ...nextById.keys()])) {
            if (JSON.stringify(prevById.get(id)) !== JSON.stringify(nextById.get(id))) {
              onCommit(col, id);
            }
          }
          editProject((p) => ({ ...p, linkGroups: nextGroups }));
        }
      } else if (staged && col === "buttons" && targetId) {
        const edited = staged.buttons?.find((b) => b.id === targetId);
        const live = getProject().buttons?.find((b) => b.id === targetId);
        if (edited && live) {
          const assetsChanged =
            edited.icon &&
            staged.assets?.[edited.icon] &&
            !getProject().assets?.[edited.icon];
          if (
            assetsChanged ||
            JSON.stringify(edited) !== JSON.stringify(live)
          ) {
            onCommit(col, targetId);
            if (edited.pageId !== live.pageId) movedPageId = edited.pageId;
            editProject((p) => {
              let next = {
                ...p,
                assets: assetsChanged
                  ? { ...p.assets, [edited.icon]: staged.assets[edited.icon] }
                  : p.assets,
                buttons: p.buttons.map((b) =>
                  b.id === targetId ? structuredClone(edited) : b,
                ),
              };
              const liveBtn = p.buttons.find((b) => b.id === targetId);
              if (liveBtn && edited.pageId !== liveBtn.pageId) {
                next = moveToPage(
                  {
                    ...next,
                    buttons: next.buttons.map((b) =>
                      b.id === targetId ? { ...b, pageId: liveBtn.pageId } : b,
                    ),
                  },
                  targetId,
                  edited.pageId,
                );
              }
              return next;
            });
          }
        }
      }
      working = undefined;
      dirty = false;
      buttonId = undefined;
      collection = "buttons";
      draft = undefined;
      linkChannelId = undefined;
      onChange();
      return { movedPageId };
    },
    close() {
      stop();
      working = undefined;
      dirty = false;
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
      if (
        collection === "linkGroups" &&
        !["autoGenerateOpposite", "type"].includes(field)
      )
        throw Error("Invalid link group field");
      if (Object.is(current()?.[field], value)) return;
      if (collection === "linkGroups" && field === "type") {
        if (!["toggle", "relative"].includes(value))
          throw Error("Invalid link group field");
        const cur = current();
        if (!cur || draft) throw Error("Link group is missing");
        if (!isLinkGroupEmpty(cur))
          throw Error("Remove existing actions before changing link type");
        stop();
        apply((p) =>
          replaceGroup(
            p,
            value === "relative"
              ? {
                  id: cur.id,
                  type: "relative",
                  members: cur.members,
                  targets: [],
                }
              : {
                  id: cur.id,
                  type: "toggle",
                  members: cur.members,
                  state: false,
                  autoGenerateOpposite: true,
                  on: [],
                  off: [],
                },
          ),
        );
        list = value === "relative" ? "targets" : "on";
        onChange();
        return;
      }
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
    addOperation(
      operation,
      capturedBefore,
      targetList = list,
      { recorded = false } = {},
    ) {
      const b = current();
      if (!b) throw Error("Button is missing");
      if (collection === "linkGroups") {
        if (draft || operation.kind === "channel.recording")
          throw Error("Invalid link target");
        if (b.type === "relative") {
          if (!isRealValuedLinkKind(operation.kind)) {
            if (recorded) return;
            throw Error(
              "Only continuous parameters can be added to a value link group",
            );
          }
          if (!operation.channel) throw Error("Invalid link target");
          const key = operationKey(operation);
          apply((p) => {
            const cur = p.linkGroups.find((g) => g.id === buttonId);
            if (!cur) throw Error("Link group is missing");
            const targets = [...(cur.targets || [])];
            const index = targets.findIndex((row) => operationKey(row) === key);
            const existing = index >= 0 ? targets[index] : null;
            const multiplier =
              recorded && existing
                ? existing.multiplier
                : Number.isFinite(operation.multiplier)
                  ? roundMultiplier(operation.multiplier)
                  : 1;
            const row = {
              id: existing?.id || operation.id || crypto.randomUUID(),
              kind: operation.kind,
              channel: operation.channel,
              ...(operation.instance !== undefined
                ? { instance: operation.instance }
                : {}),
              ...(operation.parameter !== undefined
                ? { parameter: operation.parameter }
                : {}),
              ...(operation.sendDiscriminator !== undefined
                ? { sendDiscriminator: operation.sendDiscriminator }
                : {}),
              ...(operation.sendTarget !== undefined
                ? { sendTarget: operation.sendTarget }
                : {}),
              multiplier,
            };
            if (index < 0) targets.push(row);
            else targets[index] = row;
            const nextGroup = syncGroupMembers(
              {
                id: cur.id,
                type: "relative",
                members: cur.members.includes(operation.channel)
                  ? cur.members
                  : [...cur.members, operation.channel],
                targets,
              },
              linkChannelId,
            );
            return replaceGroup(p, nextGroup);
          });
          list = "targets";
          return;
        }
        // State link (type === "toggle"): allows both switches (triggers) and continuous values (controlled only).
        const activeList = Array.isArray(b[targetList]) ? targetList : "on";
        const existing = b[activeList].find(
          (row) => operationKey(row) === operationKey(operation),
        );
        const op = {
          ...(existing ||
            defaultTiming(supportsRamp(operation, store.getState()))),
          ...operation,
          id: operation.id || crypto.randomUUID(),
        };
        const before = capturedBefore ?? readOperationValue(op, store.getState());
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
      const empty = b.type === "toggle" && !b.on.length && !b.off.length;
      apply((p) => {
        const next = authorOperation(p, {
          buttonId,
          list: activeList,
          operation: op,
          before,
          source: recorded ? "recorded" : "manual",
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
      const cur = current();
      if (collection === "linkGroups" && cur?.type === "relative") {
        if (!Number.isFinite(value)) throw Error("Invalid link multiplier");
        const rounded = roundMultiplier(value);
        apply((p) => {
          const g = p.linkGroups.find((item) => item.id === buttonId);
          return replaceGroup(p, {
            ...g,
            targets: (g?.targets || []).map((row) =>
              row.id === id ? { ...row, multiplier: rounded } : row,
            ),
          });
        });
        return;
      }
      const operation = cur?.[targetList]?.find((op) => op.id === id);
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
    setTargetTiming(key, patch) {
      const cur = current();
      if (!cur || cur.type === "relative") return;
      if (cur.type !== "toggle") {
        const op = cur.actions?.find((row) => operationKey(row) === key);
        if (op) this.setOperationTiming(op.id, patch, "actions");
        return;
      }
      apply((p) => ({
        ...p,
        [collection]: p[collection].map((item) => {
          if (item.id !== buttonId) return item;
          return {
            ...item,
            on: item.on.map((row) =>
              operationKey(row) === key ? { ...row, ...patch } : row,
            ),
            off: item.off.map((row) =>
              operationKey(row) === key ? { ...row, ...patch } : row,
            ),
          };
        }),
      }));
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
        const cur = p[collection]?.find((g) => g.id === buttonId);
        if (collection === "linkGroups" && cur?.type === "relative") {
          return replaceGroup(
            p,
            syncGroupMembers(
              { ...cur, targets: (cur.targets || []).filter((r) => r.id !== id) },
              linkChannelId,
            ),
          );
        }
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
      if (b.type === "relative") {
        const target = b.targets?.find((row) => operationKey(row) === key);
        if (target) this.removeOperation(target.id, "targets");
        return;
      }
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
      if (b.type === "relative") {
        const op = b.targets?.find((row) => operationKey(row) === key);
        if (op) this.moveOperationTo(op.id, toIndex, "targets");
        return;
      }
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
        const target = current();
        const activeList = defaultListFor(target);
        if (collection === "linkGroups")
          recorder.start({
            buttonId,
            list: activeList,
            collection,
            target,
            hasTarget: () => Boolean(current()),
            capture: (op, before) =>
              this.addOperation(op, before, list, { recorded: true }),
          });
        else
          recorder.start({
            buttonId,
            list: Array.isArray(target?.[list]) ? list : activeList,
            target,
            hasTarget: () => Boolean(current()),
            onRecord: (op, before) =>
              this.addOperation(op, before, list, { recorded: true }),
          });
        onRecordingChange(true);
      } else stop();
      onChange();
    },
    setIcon({ id, asset }, targetButtonId = buttonId) {
      if (!activeProject().buttons.some((b) => b.id === targetButtonId))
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
