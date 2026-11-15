import { planSlotDrop } from "./model.mjs";
import { createEpochGuard } from "../host/store.mjs";
import { mixerItems, planMixerItemDrop } from "./presentation.mjs";
const pluginKey = (e) =>
  JSON.stringify([
    e?.identity.path,
    e?.identity.fuid,
    e?.identity.cid,
    e?.identity.name,
  ]);
export function createMixerActions({
  store,
  adapter,
  getProject,
  editProject,
  getGeneration,
}) {
  const guard = createEpochGuard(store),
    waiters = new Set();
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
  async function moveHorizontal(payload, beforeKey) {
    const check = lease(payload);
    check();
    const state = store.getState(),
      previous = getProject().mixer?.spacers || [],
      plan = planMixerItemDrop(getProject(), state, payload, beforeKey);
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
          })),
        },
      }));
    }
  }
  return {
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
          { copy: id !== payload.channel, insert: node.dataset.insert },
        );
        return JSON.stringify(plan.slots) !== JSON.stringify(slots);
      } catch {
        return false;
      }
    },
    async selectSend({ channel, send }, anchor) {
      const initial = store.getState(),
        source = initial.channels.get(channel),
        old = source?.sends.find((s) => s.discriminator === send);
      if (!old) throw Error("Send is missing");
      const originalSlot =
        getProject().channels[channel].sendSlots.indexOf(send);
      const check = lease({
          epoch: initial.epoch,
          generation: getGeneration(),
        }),
        before = new Set(source.sends.map((s) => s.discriminator)),
        destinations = new Set(source.sends.map((s) => s.targetChannelId));
      check();
      await adapter.openMenu("AddSend", { target: channel, anchor });
      check();
      const current = store.getState().channels.get(channel),
        additions = current.sends.filter((s) => !before.has(s.discriminator));
      if (!additions.length) return;
      if (additions.length !== 1)
        throw Error("Multiple sends changed; choose one destination at a time");
      const freshOld = current.sends.find((s) => s.discriminator === send);
      if (!freshOld || freshOld.targetChannelId !== old.targetChannelId)
        throw Error("Send is missing or its route changed");
      const replacement = additions[0],
        target = {
          channel,
          send: replacement.discriminator,
          destination: replacement.targetChannelId,
        };
      if (destinations.has(replacement.targetChannelId)) {
        await adapter.removeSend(target);
        check();
        return;
      }
      for (const [field, property] of [
        ["level", "levelDb"],
        ["enabled", "enabled"],
        ["tap", "tap"],
      ]) {
        if (replacement[property] !== old[property]) {
          await adapter.setSendValue(target, field, old[property]);
          check();
        }
      }
      const oldNow = store
        .getState()
        .channels.get(channel)
        ?.sends.find((s) => s.discriminator === send);
      if (!oldNow || oldNow.targetChannelId !== old.targetChannelId)
        throw Error("Send is missing or its route changed");
      await adapter.moveSend(target, oldNow.index);
      check();
      await adapter.removeSend({
        channel,
        send,
        destination: old.targetChannelId,
      });
      check();
      editProject((p) => {
        const layout = p.channels[channel];
        layout.sendSlots = layout.sendSlots.map((id) =>
          id === send || id === replacement.discriminator ? null : id,
        );
        const slot =
          originalSlot >= 0 ? originalSlot : layout.sendSlots.indexOf(null);
        if (slot >= 0) layout.sendSlots[slot] = replacement.discriminator;
        else layout.sendSlots.push(replacement.discriminator);
        return p;
      });
    },
    async keyboard(payload, direction) {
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
        );
      }
      const check = lease(payload);
      check();
      const state = store.getState(),
        c = state.channels.get(payload.channel);
      if (!c) throw Error("Channel is missing");
      const key = payload.kind === "effect" ? "fxSlots" : "sendSlots",
        order =
          payload.kind === "effect"
            ? c.effects.map((e) => e.instance)
            : c.sends.map((s) => s.discriminator),
        index = order.indexOf(payload.id),
        target = index + direction;
      if (target < 0 || target >= order.length) return;
      if (payload.order !== JSON.stringify(order))
        throw Error("Track order changed");
      if (payload.kind === "effect")
        await adapter.moveEffect(
          { channel: c.id, instance: payload.id },
          target,
        );
      else await adapter.moveSend({ channel: c.id, send: payload.id }, target);
      check();
      editProject((p) => {
        const slots = p.channels[c.id][key],
          a = slots.indexOf(payload.id),
          b = slots.indexOf(order[target]);
        if (a >= 0 && b >= 0) [slots[a], slots[b]] = [slots[b], slots[a]];
        return p;
      });
    },
    async drop(payload, node) {
      const check = lease(payload);
      check();
      const state = store.getState(),
        targetId = node.dataset.channel;
      if (horizontal(payload))
        return moveHorizontal(payload, keyForNode(state, node));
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
      } else if (plan.index !== null) {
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
      editProject((p) => ({
        ...p,
        channels: {
          ...p.channels,
          [targetId]: { ...p.channels[targetId], [property]: plan.slots },
        },
      }));
    },
    dispose() {
      for (const cancel of [...waiters]) cancel();
      guard.dispose();
    },
  };
}
