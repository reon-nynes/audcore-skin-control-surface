import {
  planSlotDrop,
  removeDisplaySlot,
  removeLayoutItem,
  reconcileMixer,
} from "./model.mjs";
import { createEpochGuard } from "../host/store.mjs";
import {
  effectSlotExpectation,
  rackExpectation,
  trackOrderExpectation,
} from "../operations/history.mjs";
import { mixerItems, planMixerItemDrop } from "./presentation.mjs";
import { canAddSendRoute } from "./routing.mjs";
import { clampOperationValue } from "./strip-layout.mjs";
const pluginKey = (e) =>
  JSON.stringify([
    e?.identity.path,
    e?.identity.fuid,
    e?.identity.cid,
    e?.identity.name,
  ]);
export function createMixerActions({
  store,
  adapter: host,
  getProject,
  editProject: updateProject,
  getGeneration,
  runEdit,
}) {
  const guard = createEpochGuard(store),
    waiters = new Set();
  function mutationTools(edit) {
    if (!edit) return { adapter: host, editProject: updateProject };
    const rack = (channel, key, action, id, index, invoke, picker) =>
      edit.native(
        rackExpectation(channel, key, action, id, index, picker),
        invoke,
      );
    return {
      editProject: edit.project,
      adapter: {
        addEffect: (channel) =>
          rack(
            channel,
            "effects",
            "add",
            null,
            undefined,
            () => host.addEffect(channel),
            true,
          ),
        openMenu: (kind, args) =>
          rack(
            args.target,
            "sends",
            "add",
            null,
            undefined,
            () => host.openMenu(kind, args),
            true,
          ),
        addSend: (channel, target) =>
          rack(
            channel,
            "sends",
            "add",
            null,
            undefined,
            () => host.addSend(channel, target),
            false,
          ),
        moveEffect: (target, index) =>
          rack(target.channel, "effects", "move", target.instance, index, () =>
            host.moveEffect(target, index),
          ),
        moveSend: (target, index) =>
          rack(target.channel, "sends", "move", target.send, index, () =>
            host.moveSend(target, index),
          ),
        removeEffect: (target) =>
          rack(
            target.channel,
            "effects",
            "remove",
            target.instance,
            undefined,
            () => host.removeEffect(target),
          ),
        removeSend: (target) =>
          rack(target.channel, "sends", "remove", target.send, undefined, () =>
            host.removeSend(target),
          ),
        copyEffect: (source, target, index) =>
          rack(target, "effects", "add", null, index, () =>
            host.copyEffect(source, target, index),
          ),
        setSendValue: edit.sendValue,
        reorderTracks: (order) =>
          edit.native(trackOrderExpectation(order), () =>
            host.reorderTracks(order),
          ),
      },
    };
  }
  function lease(payload) {
    const valid = guard.capture();
    return () => {
      if (
        !valid() ||
        store.getState().epoch !== payload.epoch ||
        getGeneration() !== payload.generation
      )
        throw Error("Audcore project or state changed");
    };
  }
  function copiedEffect(channel, existing, source, check) {
    return new Promise((resolve, reject) => {
      let stop,
        timer,
        finished = false;
      const finish = (error, value) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        stop?.();
        waiters.delete(cancel);
        error ? reject(error) : resolve(value);
      };
      const cancel = () => finish(Error("Audcore project or state changed"));
      const inspect = () => {
        try {
          check();
          const target = store.getState().channels.get(channel);
          if (!target) throw Error("Channel is missing");
          const candidates = target.effects.filter(
            (e) =>
              !existing.has(e.instance) && pluginKey(e) === pluginKey(source),
          );
          if (candidates.length > 1)
            throw Error(
              "Copied effect identity is ambiguous; keep the current rack layout",
            );
          if (candidates.length === 1) finish(null, candidates[0]);
        } catch (error) {
          finish(error);
        }
      };
      waiters.add(cancel);
      timer = setTimeout(
        () =>
          finish(
            Error(
              "Copied effect identity was not confirmed; keep the current rack layout",
            ),
          ),
        4000,
      );
      stop = store.subscribe(inspect);
      inspect();
    });
  }
  const horizontal = (payload) =>
    payload.kind === "track" || payload.kind === "spacer";
  const keyForNode = (state, node) => {
    if (Object.hasOwn(node.dataset, "beforeItem"))
      return node.dataset.beforeItem || null;
    const items = mixerItems(getProject(), state),
      index = items.findIndex(
        (i) => i.kind === "channel" && i.channel.id === node.dataset.channel,
      ),
      target = items[index + (node.dataset.insert === "after" ? 1 : 0)];
    return target
      ? `${target.kind}:${target.kind === "channel" ? target.channel.id : target.spacer.id}`
      : null;
  };
  const alignmentForNode = (node) =>
    Object.hasOwn(node.dataset, "targetAlignRight")
      ? node.dataset.targetAlignRight === "true"
      : undefined;
  async function moveHorizontal(payload, beforeKey, targetAlignRight, edit) {
    const { adapter, editProject } = mutationTools(edit);
    const check = lease(payload);
    check();
    const state = store.getState(),
      previous = getProject().mixer?.spacers || [],
      plan = planMixerItemDrop(
        getProject(),
        state,
        payload,
        beforeKey,
        targetAlignRight,
      );
    if (
      payload.kind === "track" &&
      payload.order !== JSON.stringify([...state.channels.keys()])
    )
      throw Error("Track order changed");
    if (
      JSON.stringify(plan.order) !== JSON.stringify([...state.channels.keys()])
    ) {
      await adapter.reorderTracks(plan.order);
      check();
    }
    if (JSON.stringify(plan.spacers) !== JSON.stringify(previous)) {
      check();
      editProject((p) => ({
        ...p,
        mixer: {
          fxRatio: 0.72,
          ...p.mixer,
          spacers: plan.spacers.map((s) => ({
            ...s,
            ...p.mixer?.spacers?.find((current) => current.id === s.id),
            beforeChannel: s.beforeChannel,
            alignRight: s.alignRight,
          })),
        },
      }));
    }
  }
  async function syncFxSlots(channel, desired, { edit, editProject, check }) {
    const initial = store.getState().channels.get(channel);
    // Audcore's effect.moveSlot is only enabled for channels in a slots-linked group.
    if (!initial?.slotsLinked || !host.capabilities?.effectSlots) return false;
    const slots = [...desired];
    while (slots.at(-1) === null) slots.pop();
    if (
      Number.isInteger(initial.linkedSlotCount) &&
      slots.length > initial.linkedSlotCount
    )
      return false;
    let moved = false;
    const maxSteps = slots.length + 1;
    for (let step = 0; step < maxSteps; step++) {
      check();
      const current = store.getState().channels.get(channel);
      if (!current || current.effectIdentityPending)
        throw Error("Effect rack changed");
      const original =
        current.nativeFxSlots ?? current.effects.map((e) => e.instance);
      const live = [...original];
      let index = -1;
      for (let i = 0; i < slots.length; i++) {
        if (slots[i] === null || live[i] === slots[i]) continue;
        if (live[i] == null) {
          index = i;
          break;
        }
        if (index < 0) index = i;
      }
      if (index < 0) break;
      const instance = slots[index];
      const source = live.indexOf(instance);
      if (source < 0) throw Error("Effect rack changed");
      if (!current.slotsLinked || !host.capabilities?.effectSlots) {
        if (!moved) return false;
        throw Error("Linked slots unavailable");
      }
      while (live.length <= index) live.push(null);
      [live[source], live[index]] = [live[index], live[source]];
      while (live.at(-1) === null) live.pop();
      await edit?.closeNativeGroup();
      check();
      const confirmed = store.getState().channels.get(channel);
      if (
        !confirmed ||
        confirmed.effectIdentityPending ||
        JSON.stringify(
          confirmed.nativeFxSlots ?? confirmed.effects.map((e) => e.instance),
        ) !== JSON.stringify(original)
      )
        throw Error("Effect rack changed");
      const invoke = () => host.moveEffectSlot({ channel, instance }, index);
      try {
        if (edit)
          await edit.native(effectSlotExpectation(channel, live), invoke);
        else await invoke();
      } catch (error) {
        if (
          !moved &&
          /^linked slots unavailable$/i.test(error.message)
        )
          return false;
        throw error;
      }
      check();
      moved = true;
    }
    if (!moved) return true;
    editProject((p) => reconcileMixer(p, store.getState()));
    return true;
  }

  async function commitAddedSlot(
    payload,
    { effect, invoke, adapter, editProject, edit, check },
  ) {
    const source = store.getState().channels.get(payload.channel);
    if (!source) throw Error("Channel is missing");
    const key = effect ? "fxSlots" : "sendSlots",
      originalProject = structuredClone(getProject()),
      ids = (c) =>
        effect
          ? c.effects.map((e) => e.instance)
          : c.sends.map((s) => s.discriminator),
      before = ids(source),
      original = [
        ...Array(payload.leading || 0).fill(null),
        ...(getProject().channels[source.id][key] || []),
      ];
    if (JSON.stringify(before) !== payload.order)
      throw Error("Track order changed");
    const options = {
      copy: true,
      insert: effect ? "before" : "after",
      direction: effect ? 1 : -1,
    };
    // Do not invoke a native add if the target cannot hold another display item.
    planSlotDrop(original, Symbol(), payload.slot, before, options);
    await invoke(source);
    check();
    const current = store.getState().channels.get(source.id),
      fresh = ids(current),
      added = fresh.filter((id) => !before.includes(id));
    if (!added.length) return;
    if (
      added.length !== 1 ||
      JSON.stringify(fresh.filter((id) => before.includes(id))) !==
        JSON.stringify(before)
    )
      throw Error("Track order changed");
    const currentSlots = getProject().channels[source.id][key] || [];
    if (
      JSON.stringify(currentSlots) !==
      JSON.stringify(
        reconcileMixer(originalProject, store.getState()).channels[source.id][
          key
        ],
      )
    )
      throw Error("Track order changed");
    const beforeMove = structuredClone(getProject());
    const plan = planSlotDrop(
      original,
      added[0],
      payload.slot,
      before,
      options,
    );
    if (
      effect &&
      await syncFxSlots(source.id, plan.slots, { edit, editProject, check })
    )
      return;
    const expectedOrder = [...before];
    expectedOrder.splice(plan.index, 0, added[0]);
    if (plan.index !== fresh.indexOf(added[0])) {
      // Audcore can commit the add separately from its placement.
      // Separate the native groups deliberately, but keep one skin action.
      await edit?.closeNativeGroup();
      check();
      if (effect)
        await adapter.moveEffect(
          { channel: source.id, instance: added[0] },
          plan.index,
        );
      else
        await adapter.moveSend(
          { channel: source.id, send: added[0] },
          plan.index,
        );
      check();
    }
    if (
      JSON.stringify(ids(store.getState().channels.get(source.id))) !==
      JSON.stringify(expectedOrder)
    )
      throw Error("Track order changed");
    editProject((p) => {
      const live = ids(store.getState().channels.get(source.id));
      if (JSON.stringify(live) !== JSON.stringify(expectedOrder))
        throw Error("Track order changed");
      if (
        JSON.stringify(p.channels[source.id][key]) !==
        JSON.stringify(
          reconcileMixer(beforeMove, store.getState()).channels[source.id][key],
        )
      )
        throw Error("Track order changed");
      p.channels[source.id][key] = effect
        ? plan.slots
        : plan.slots.slice(
            Math.max(
              0,
              plan.slots.findIndex((id) => id !== null),
            ),
          );
      return reconcileMixer(p, store.getState());
    });
  }
  const actions = {
    async insert(payload, anchor, edit) {
      const { adapter, editProject } = mutationTools(edit);
      const check = lease(payload);
      check();
      const effect = payload.kind === "effect";
      await commitAddedSlot(payload, {
        effect,
        adapter,
        editProject,
        edit,
        check,
        invoke: (source) =>
          effect
            ? adapter.addEffect(source.id)
            : adapter.openMenu("AddSend", { target: source.id, anchor }),
      });
    },
    async createSend(payload, target, edit) {
      const { adapter, editProject } = mutationTools(edit);
      const check = lease(payload);
      check();
      if (!canAddSendRoute(store.getState(), payload.channel, target)) return;
      await commitAddedSlot(payload, {
        effect: false,
        adapter,
        editProject,
        edit,
        check,
        invoke: (source) => adapter.addSend(source.id, target),
      });
    },
    canDrop(payload, node) {
      try {
        const state = store.getState(),
          id = node.dataset.channel;
        if (
          !state.ready ||
          state.epoch !== payload.epoch ||
          getGeneration() !== payload.generation
        )
          return false;
        if (horizontal(payload)) {
          const plan = planMixerItemDrop(
            getProject(),
            state,
            payload,
            keyForNode(state, node),
            alignmentForNode(node),
          );
          return (
            JSON.stringify(plan.order) !==
              JSON.stringify([...state.channels.keys()]) ||
            JSON.stringify(plan.spacers) !==
              JSON.stringify(getProject().mixer?.spacers || [])
          );
        }
        if (payload.kind === "send" && id !== payload.channel) return false;
        const channel = state.channels.get(id),
          key = payload.kind === "effect" ? "fxSlots" : "sendSlots",
          order =
            payload.kind === "effect"
              ? channel.effects.map((e) => e.instance)
              : channel.sends.map((s) => s.discriminator),
          slots = [
            ...Array(Number(node.dataset.leading || 0)).fill(null),
            ...(getProject().channels[id][key] || []),
          ];
        const plan = planSlotDrop(
          slots,
          payload.id,
          Number(node.dataset.slot),
          order,
          {
            copy: id !== payload.channel,
            insert: node.dataset.insert,
            direction: payload.kind === "send" ? -1 : 1,
          },
        );
        if (
          payload.kind === "effect" &&
          channel.slotsLinked &&
          Number.isInteger(channel.linkedSlotCount)
        ) {
          const trimmed = [...plan.slots];
          while (trimmed.at(-1) === null) trimmed.pop();
          const limit = channel.linkedSlotCount + (id !== payload.channel ? 1 : 0);
          if (trimmed.length > limit) return false;
        }
        return JSON.stringify(plan.slots) !== JSON.stringify(slots);
      } catch {
        return false;
      }
    },
    async remove(payload, edit) {
      const { adapter, editProject } = mutationTools(edit);
      const check = lease(payload);
      check();
      const channel = store.getState().channels.get(payload.channel);
      if (!channel) throw Error("Channel is missing");
      if (payload.kind === "effect")
        await adapter.removeEffect({
          channel: channel.id,
          instance: payload.id,
        });
      else {
        const send = channel.sends.find((s) => s.discriminator === payload.id);
        if (!send) throw Error("Send is missing");
        await adapter.removeSend({
          channel: channel.id,
          send: payload.id,
          destination: send.targetChannelId,
        });
      }
      check();
      editProject((p) => {
        const key = payload.kind === "effect" ? "fxSlots" : "sendSlots";
        if (
          key === "fxSlots" &&
          store.getState().channels.get(channel.id)?.slotsLinked
        )
          return reconcileMixer(p, store.getState());
        removeLayoutItem(
          p.channels[channel.id],
          key,
          payload.id,
          payload.kind === "send" ? -1 : 1,
        );
        return p;
      });
    },
    async selectEffect({ channel, instance }, edit) {
      const { adapter, editProject } = mutationTools(edit);
      const initial = store.getState(),
        source = initial.channels.get(channel),
        original = structuredClone(
          source?.effects.find((effect) => effect.instance === instance),
        );
      if (!original) throw Error("Effect is missing");
      const originalProject = structuredClone(getProject()),
        originalSlots = [...(originalProject.channels[channel]?.fxSlots || [])],
        originalSlot = originalSlots.indexOf(instance),
        originalOrder = source.effects.map((effect) => effect.instance),
        originalIndex = originalOrder.indexOf(instance),
        before = new Set(originalOrder),
        check = lease({ epoch: initial.epoch, generation: getGeneration() }),
        effectSignature = (effect) =>
          JSON.stringify([
            effect.instance,
            effect.bypass,
            effect.offline,
            effect.wet,
            (effect.primaries || [])
              .filter(
                (p) =>
                  !Number.isFinite(p.defaultNormalized) ||
                  Math.abs(p.normalized - p.defaultNormalized) > 1e-4,
              )
              .map((p) => [p.id, Math.round(p.normalized * 1e4) / 1e4]),
            effect.identity?.path,
            effect.identity?.fuid,
            effect.identity?.cid,
            effect.identity?.name,
            effect.identity?.alias ?? null,
            effect.identity?.effect_uuid,
            effect.identity?.instance,
          ]),
        originalSignature = effectSignature(original),
        channelNow = () => store.getState().channels.get(channel),
        findEffect = (id) =>
          channelNow()?.effects.find((effect) => effect.instance === id),
        assertOriginal = () => {
          const current = findEffect(instance);
          if (!current || effectSignature(current) !== originalSignature)
            throw Error("Original effect changed; replacement cancelled");
          return current;
        },
        expectedLayout = (state) =>
          reconcileMixer(originalProject, state).channels[channel]?.fxSlots ||
          [],
        allowedLayouts = new Set([JSON.stringify(originalSlots)]),
        allowReconciledLayout = (state) =>
          allowedLayouts.add(JSON.stringify(expectedLayout(state))),
        assertLayout = () => {
          const slots = getProject().channels[channel]?.fxSlots || [];
          if (!allowedLayouts.has(JSON.stringify(slots)))
            throw Error("Effect layout changed; replacement cancelled");
        };
      if (originalSlot < 0) throw Error("Effect display slot is missing");
      let replacement,
        replacementSignature,
        originalRemoved = false;
      try {
        check();
        await adapter.addEffect(channel);
        check();
        let current = channelNow();
        if (!current) throw Error("Channel is missing");
        const additions = current.effects.filter(
          (effect) => !before.has(effect.instance),
        );
        if (!additions.length) return;
        if (additions.length !== 1)
          throw Error("Multiple effects changed; keep the current rack layout");
        replacement = additions[0];
        replacementSignature = effectSignature(replacement);
        if (
          JSON.stringify(
            current.effects
              .filter((effect) => before.has(effect.instance))
              .map((effect) => effect.instance),
          ) !== JSON.stringify(originalOrder)
        )
          throw Error("Effect rack changed; replacement cancelled");
        assertOriginal();
        allowReconciledLayout(store.getState());
        assertLayout();

        const target = { channel, instance: replacement.instance },
          beforeMoveOrder = current.effects.map((effect) => effect.instance),
          from = beforeMoveOrder.indexOf(replacement.instance);
        let afterMoveOrder = [...beforeMoveOrder], nativePlaced = false;
        if (
          from < 0 ||
          originalIndex < 0 ||
          originalIndex >= afterMoveOrder.length
        )
          throw Error("Replacement effect is missing");
        const liveSlots = current.nativeFxSlots ?? expectedLayout(store.getState());
        const oldSlot = liveSlots.indexOf(instance);
        const newSlot = liveSlots.indexOf(replacement.instance);
        if (oldSlot >= 0 && newSlot >= 0) {
          const desired = [...liveSlots];
          [desired[oldSlot], desired[newSlot]] = [desired[newSlot], desired[oldSlot]];
          nativePlaced = await syncFxSlots(channel, desired, {
            edit, editProject, check,
          });
          if (nativePlaced) afterMoveOrder = desired.filter(Boolean);
        }
        if (!nativePlaced) {
          afterMoveOrder.splice(from, 1);
          afterMoveOrder.splice(originalIndex, 0, replacement.instance);
          if (from !== originalIndex) {
            await edit?.closeNativeGroup();
            check();
            await adapter.moveEffect(target, originalIndex);
            check();
          }
        }
        current = channelNow();
        if (
          JSON.stringify(current?.effects.map((effect) => effect.instance)) !==
          JSON.stringify(afterMoveOrder)
        )
          throw Error("Effect rack changed while placing replacement");
        assertOriginal();
        const movedReplacement = findEffect(replacement.instance);
        if (
          !movedReplacement ||
          effectSignature(movedReplacement) !== replacementSignature
        )
          throw Error("Replacement effect changed while placing it");
        allowReconciledLayout(store.getState());
        assertLayout();

        const projectBeforeRemoval = structuredClone(getProject());
        await edit?.closeNativeGroup();
        check();
        await adapter.removeEffect({ channel, instance });
        check();
        current = channelNow();
        const finalOrder = afterMoveOrder.filter((id) => id !== instance),
          finalReplacement = findEffect(replacement.instance);
        if (
          current?.effects.some((effect) => effect.instance === instance) ||
          JSON.stringify(current?.effects.map((effect) => effect.instance)) !==
            JSON.stringify(finalOrder) ||
          !finalReplacement ||
          effectSignature(finalReplacement) !== replacementSignature
        )
          throw Error("Effect rack changed while removing original");
        originalRemoved = true;
        allowedLayouts.add(
          JSON.stringify(
            reconcileMixer(projectBeforeRemoval, store.getState()).channels[
              channel
            ]?.fxSlots || [],
          ),
        );
        assertLayout();

        if (nativePlaced) {
          const restoredSlots = originalSlots.map((id) =>
            id === instance ? replacement.instance : id,
          );
          await syncFxSlots(channel, restoredSlots, {
            edit,
            editProject,
            check,
          });
          check();
          allowReconciledLayout(store.getState());
        }

        editProject((project) => {
          const slots = project.channels[channel]?.fxSlots || [];
          if (!allowedLayouts.has(JSON.stringify(slots)))
            throw Error("Effect layout changed before replacement commit");
          if (nativePlaced) return reconcileMixer(project, store.getState());
          project.channels[channel].fxSlots = originalSlots.map((id) =>
            id === instance ? replacement.instance : id,
          );
          return project;
        });
      } catch (error) {
        if (replacement && !originalRemoved) {
          try {
            check();
            const originalStillPresent = findEffect(instance),
              replacementNow = findEffect(replacement.instance);
            if (
              originalStillPresent &&
              replacementNow &&
              effectSignature(replacementNow) === replacementSignature
            ) {
              await adapter.removeEffect({
                channel,
                instance: replacement.instance,
              });
              check();
              editProject((project) =>
                reconcileMixer(project, store.getState()),
              );
            }
          } catch (cleanup) {
            throw Error(
              `${error.message}; replacement cleanup failed: ${cleanup.message}`,
              { cause: error },
            );
          }
        }
        throw error;
      }
    },
    async selectSend({ channel, send }, anchor, edit) {
      const { adapter, editProject } = mutationTools(edit);
      const initial = store.getState(),
        source = initial.channels.get(channel),
        old = structuredClone(
          source?.sends.find((s) => s.discriminator === send),
        );
      if (!old) throw Error("Send is missing");
      const originalSlots = [...getProject().channels[channel].sendSlots],
        originalSlot = originalSlots.indexOf(send),
        check = lease({ epoch: initial.epoch, generation: getGeneration() }),
        before = new Set(source.sends.map((s) => s.discriminator)),
        destinations = new Set(source.sends.map((s) => s.targetChannelId)),
        identity = (s) =>
          JSON.stringify([s.targetChannelId, s.identity?.id, s.identity?.dest]),
        values = (s) => JSON.stringify([s.levelDb, s.enabled, s.tap]);
      const findOriginal = (strict = true) => {
        const current = store
          .getState()
          .channels.get(channel)
          ?.sends.find((s) => s.discriminator === send);
        if (
          !current ||
          identity(current) !== identity(old) ||
          (strict && values(current) !== values(old))
        )
          throw Error("Original send changed; replacement cancelled");
        return current;
      };
      let target,
        replacement,
        originalRemoved = false,
        cleanupAttempted = false;
      const findReplacement = () =>
        store
          .getState()
          .channels.get(channel)
          ?.sends.find(
            (s) =>
              s.discriminator === target?.send &&
              s.targetChannelId === target.destination,
          );
      const discardReplacement = async () => {
        cleanupAttempted = true;
        check();
        findOriginal(false);
        if (!findReplacement()) return;
        try {
          await adapter.removeSend(target);
          check();
        } catch (error) {
          // If guarded removal fails, silence the known addition when it is still
          // in this project. Never remove/modify the original to hide the failure.
          check();
          findOriginal(false);
          if (findReplacement())
            await adapter.setSendValue(target, "enabled", false);
          throw error;
        }
        editProject((p) => {
          p.channels[channel].sendSlots = p.channels[channel].sendSlots.map(
            (id) => (id === target.send ? null : id),
          );
          return p;
        });
      };
      const setReplacement = async (field, property, value) => {
        check();
        findOriginal();
        const fresh = findReplacement();
        if (!fresh) throw Error("Replacement send is missing");
        if (fresh[property] !== value) {
          await adapter.setSendValue(target, field, value);
          check();
          findOriginal();
        }
      };
      try {
        check();
        await adapter.openMenu("AddSend", { target: channel, anchor });
        check();
        const additions = store
          .getState()
          .channels.get(channel)
          .sends.filter((s) => !before.has(s.discriminator));
        if (!additions.length) return;
        if (additions.length !== 1)
          throw Error(
            "Multiple sends changed; choose one destination at a time",
          );
        replacement = additions[0];
        target = {
          channel,
          send: replacement.discriminator,
          destination: replacement.targetChannelId,
        };
        if (destinations.has(replacement.targetChannelId)) {
          await edit?.closeNativeGroup();
          check();
          await discardReplacement();
          return;
        }
        findOriginal();
        // Separate the picker addition from subsequent native placement/removal steps
        // while keeping the entire replacement in one skin Action Group.
        await edit?.closeNativeGroup();
        check();
        // Configure the added route silently, restore its final enable state only
        // when ready, and remove the guarded original as the final native step.
        const clampedLevel = clampOperationValue(
          { kind: "send.level", value: old.levelDb },
          store.getState(),
        ).value;
        await setReplacement("enabled", "enabled", false);
        await setReplacement("level", "levelDb", clampedLevel);
        await setReplacement("tap", "tap", old.tap);
        await edit?.closeNativeGroup();
        check();
        const oldNow = findOriginal();
        await adapter.moveSend(target, oldNow.index);
        check();
        findOriginal();
        await edit?.closeNativeGroup();
        check();
        await setReplacement("enabled", "enabled", old.enabled);
        findOriginal();
        await edit?.closeNativeGroup();
        check();
        await adapter.removeSend({
          channel,
          send,
          destination: old.targetChannelId,
        });
        originalRemoved = true;
        check();
        editProject((p) => {
          const layout = p.channels[channel];
          const current = layout.sendSlots;
          layout.sendSlots = originalSlots.map((id) =>
            id === send ? target.send : id,
          );
          const live = new Set(
            store
              .getState()
              .channels.get(channel)
              .sends.map((s) => s.discriminator),
          );
          for (const id of [...layout.sendSlots])
            if (id !== null && !live.has(id))
              layout.sendSlots = removeDisplaySlot(layout.sendSlots, id, -1);
          for (const id of current)
            if (id !== null && live.has(id) && !layout.sendSlots.includes(id)) {
              const gap = layout.sendSlots.indexOf(null);
              if (gap >= 0) layout.sendSlots[gap] = id;
              else layout.sendSlots.push(id);
            }
          if (layout.sendSlots.includes(target.send)) return p;
          const slot =
            originalSlot >= 0 ? originalSlot : layout.sendSlots.indexOf(null);
          if (slot >= 0) layout.sendSlots[slot] = target.send;
          else layout.sendSlots.push(target.send);
          return p;
        });
      } catch (error) {
        if (target && !originalRemoved && !cleanupAttempted) {
          try {
            check();
            // A missing original can mean its removal succeeded despite a lost
            // acknowledgement. Keep the prepared replacement in that case.
            const original = store
              .getState()
              .channels.get(channel)
              ?.sends.find((s) => s.discriminator === send);
            if (original && identity(original) === identity(old))
              await discardReplacement();
          } catch (cleanup) {
            throw Error(
              `${error.message}; replacement cleanup failed: ${cleanup.message}`,
              { cause: error },
            );
          }
        }
        throw error;
      }
    },
    async keyboard(payload, direction, edit) {
      const { adapter, editProject } = mutationTools(edit);
      if (horizontal(payload)) {
        const keys = mixerItems(getProject(), store.getState()).map(
            (i) =>
              `${i.kind}:${i.kind === "channel" ? i.channel.id : i.spacer.id}`,
          ),
          key =
            payload.kind === "track"
              ? `channel:${payload.channel}`
              : `spacer:${payload.id}`,
          index = keys.indexOf(key);
        if (
          index < 0 ||
          index + direction < 0 ||
          index + direction >= keys.length
        )
          return;
        return moveHorizontal(
          payload,
          keys[index + (direction > 0 ? 2 : -1)] || null,
          undefined,
          edit,
        );
      }
      const check = lease(payload);
      check();
      const state = store.getState(),
        c = state.channels.get(payload.channel);
      if (!c) throw Error("Channel is missing");
      const order =
          payload.kind === "effect"
            ? c.effects.map((e) => e.instance)
            : c.sends.map((s) => s.discriminator),
        index = order.indexOf(payload.id),
        target = index + direction;
      if (target < 0 || target >= order.length) return;
      if (payload.order !== JSON.stringify(order))
        throw Error("Track order changed");
      if (payload.kind === "effect") {
        const slots = [...getProject().channels[c.id].fxSlots];
        const from = slots.indexOf(payload.id),
          to = slots.indexOf(order[target]);
        if (from >= 0 && to >= 0) {
          [slots[from], slots[to]] = [slots[to], slots[from]];
          if (await syncFxSlots(c.id, slots, { edit, editProject, check })) return;
        }
        await adapter.moveEffect(
          { channel: c.id, instance: payload.id },
          target,
        );
      } else await adapter.moveSend({ channel: c.id, send: payload.id }, target);
      check();
      // Reconciliation already applies the native order to the occupied slots.
    },
    async drop(payload, node, edit) {
      const { adapter, editProject } = mutationTools(edit);
      const check = lease(payload);
      check();
      const state = store.getState(),
        targetId = node.dataset.channel;
      if (horizontal(payload))
        return moveHorizontal(
          payload,
          keyForNode(state, node),
          alignmentForNode(node),
          edit,
        );
      const source = state.channels.get(payload.channel),
        target = state.channels.get(targetId),
        slot = Number(node.dataset.slot);
      if (!source || !target) throw Error("Channel is missing");
      const property = payload.kind === "effect" ? "fxSlots" : "sendSlots",
        leading = Number(node.dataset.leading || 0),
        slots = [
          ...Array(leading).fill(null),
          ...(getProject().channels[targetId][property] || []),
        ];
      if (payload.kind === "send" && payload.channel !== targetId)
        throw Error("Move sends within the same channel");
      const copy = payload.channel !== targetId,
        order =
          payload.kind === "effect"
            ? target.effects.map((e) => e.instance)
            : target.sends.map((s) => s.discriminator),
        sourceOrder =
          payload.kind === "effect"
            ? source.effects.map((e) => e.instance)
            : source.sends.map((s) => s.discriminator);
      if (
        payload.order !== JSON.stringify(sourceOrder) ||
        node.dataset.order !== JSON.stringify(order)
      )
        throw Error("Track order changed");
      const plan = planSlotDrop(slots, payload.id, slot, order, {
        copy,
        insert: node.dataset.insert,
        direction: payload.kind === "send" ? -1 : 1,
      });
      if (copy) {
        const effect = source.effects.find((e) => e.instance === payload.id);
        if (!effect) throw Error("Effect is missing");
        const existing = new Set(order);
        await adapter.copyEffect(
          { channel: source.id, instance: payload.id },
          target.id,
          plan.index,
        );
        check();
        const copied = await copiedEffect(target.id, existing, effect, check);
        check();
        // Replacing the source sentinel by identity also covers insertion plans shifted by preceding gaps.
        const sentinel = plan.slots.indexOf(payload.id);
        if (sentinel >= 0) plan.slots[sentinel] = copied.instance;
        for (const [index, id] of (
          getProject().channels[targetId][property] || []
        ).entries()) {
          if (
            !id ||
            existing.has(id) ||
            id === copied.instance ||
            plan.slots.includes(id)
          )
            continue;
          const gap =
            plan.slots[index] === null ? index : plan.slots.indexOf(null);
          if (gap >= 0) plan.slots[gap] = id;
          else plan.slots.push(id);
        }
      }
      if (
        payload.kind === "effect" &&
        await syncFxSlots(target.id, plan.slots, { edit, editProject, check })
      )
        return;
      if (!copy && plan.index !== null) {
        if (payload.kind === "effect")
          await adapter.moveEffect(
            { channel: source.id, instance: payload.id },
            plan.index,
          );
        else
          await adapter.moveSend(
            { channel: source.id, send: payload.id },
            plan.index,
          );
        check();
      }
      check();
      editProject((p) =>
        reconcileMixer(
          {
            ...p,
            channels: {
              ...p.channels,
              [targetId]: {
                ...p.channels[targetId],
                [property]:
                  property === "sendSlots"
                    ? plan.slots.slice(
                        Math.max(
                          0,
                          plan.slots.findIndex((id) => id !== null),
                        ),
                      )
                    : plan.slots,
              },
            },
          },
          store.getState(),
        ),
      );
    },
    dispose() {
      for (const cancel of [...waiters]) cancel();
      guard.dispose();
    },
  };
  if (!runEdit) return actions;
  return {
    ...actions,
    ...Object.fromEntries(
      Object.entries(actions)
        .filter(([method]) => !["canDrop", "dispose"].includes(method))
        .map(([method, invoke]) => [
          method,
          (...args) => runEdit((edit) => invoke(...args, edit)),
        ]),
    ),
  };
}
