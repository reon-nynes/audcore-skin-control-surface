function nativeFxSlotsMoved(prev, next) {
  if (!prev) return false;
  if (prev.slotsLinked && !next.slotsLinked) return true;
  const oldPos = prev.nativeFxSlotPositions;
  const newPos = next.nativeFxSlotPositions;
  if (!oldPos && !newPos) return false;
  if (!newPos) return Boolean(oldPos && next.effects.length > 0);
  for (const { instance } of next.effects) {
    if (oldPos?.get(instance) !== newPos.get(instance)) return true;
  }
  return false;
}

export function reconcileMixer(project, hostState, previousHostState) {
  const next = structuredClone(project);
  for (const [id, c] of hostState.channels) {
    // A picker can publish the new rack before assigning its persistent UUID.
    if (c.effectIdentityPending && next.channels[id]) continue;
    const liveOrder = c.effects.map((e) => e.instance);
    const existed = Object.hasOwn(next.channels, id);
    const layout = (next.channels[id] ??= {
      fxSlots: [...(c.nativeFxSlots ?? liveOrder)],
    });
    const prev = previousHostState?.channels?.get(id);
    if (c.slotsLinked) {
      layout.fxSlots = [...(c.nativeFxSlots ?? liveOrder)];
      layout.fxSlotsNative = true;
      delete layout.fxSlotsRemoved;
    } else if (!existed) {
      delete layout.fxSlotsNative;
    } else if (nativeFxSlotsMoved(prev, c)) {
      layout.fxSlots = [...(c.nativeFxSlots ?? liveOrder)];
      delete layout.fxSlotsNative;
      delete layout.fxSlotsRemoved;
    } else {
      delete layout.fxSlotsNative;
      const effectIds = new Set(liveOrder);
      for (const instance of [...layout.fxSlots])
        if (instance !== null && !effectIds.has(instance))
          removeLayoutItem(layout, "fxSlots", instance);
      for (const effect of c.effects) {
        const slots = layout.fxSlots;
        if (slots.includes(effect.instance)) continue;
        if (restoreLayoutItem(layout, "fxSlots", effect.instance, liveOrder))
          continue;
        const gap = slots.indexOf(null);
        if (gap >= 0) slots[gap] = effect.instance;
        else slots.push(effect.instance);
      }
      let position = 0;
      layout.fxSlots = layout.fxSlots.map((id) =>
        effectIds.has(id) ? liveOrder[position++] : id,
      );
    }
    layout.visible = !c.hidden;
    layout.sendSlots ??= [];
    for (const send of c.sends || []) {
      if (
        send.fallbackDiscriminator &&
        send.discriminator !== send.fallbackDiscriminator
      )
        layout.sendSlots = layout.sendSlots.map((id) =>
          id === send.fallbackDiscriminator
            ? layout.sendSlots.includes(send.discriminator)
              ? null
              : send.discriminator
            : id,
        );
    }
    const sendIds = new Set((c.sends || []).map((s) => s.discriminator));
    for (const send of [...layout.sendSlots])
      if (send !== null && !sendIds.has(send))
        removeLayoutItem(layout, "sendSlots", send, -1);
    for (const send of c.sends || []) {
      if (layout.sendSlots.includes(send.discriminator)) continue;
      if (
        restoreLayoutItem(
          layout,
          "sendSlots",
          send.discriminator,
          [...sendIds],
          -1,
        )
      )
        continue;
      const gap = layout.sendSlots.indexOf(null);
      if (gap >= 0) layout.sendSlots[gap] = send.discriminator;
      else layout.sendSlots.push(send.discriminator);
    }
    const sendOrder = (c.sends || []).map((s) => s.discriminator),
      sends = new Set(sendOrder);
    let sendPosition = 0;
    layout.sendSlots = layout.sendSlots.map((id) =>
      sends.has(id) ? sendOrder[sendPosition++] : id,
    );
    while (layout.sendSlots[0] === null) layout.sendSlots.shift();
  }
  return next;
}
export function planSlotDrop(
  slots,
  id,
  slot,
  order,
  { copy = false, insert, direction = 1 } = {},
) {
  if (!Number.isInteger(slot) || slot < 0 || slot > 127)
    throw Error("Invalid display slot");
  const next = [...slots];
  while (next.length <= slot) next.push(null);
  const from = copy ? -1 : next.indexOf(id);
  if (!copy && from < 0) throw Error("Dragged item is missing");
  if (insert && next[slot] !== null) {
    if (from === slot) return { slots: next, index: null };
    let destination =
      slot +
      (direction === 1
        ? insert === "after"
          ? 1
          : 0
        : insert === "before"
          ? -1
          : 0);
    if (from >= 0) next[from] = null;
    let gap = destination;
    while (gap >= 0 && gap < next.length && next[gap] !== null)
      gap += direction;
    if (gap < 0 || gap >= next.length) {
      if (next.length >= 128 || destination >= 128)
        throw Error("Too many display slots");
      if (direction === -1) {
        next.unshift(null);
        destination++;
        gap = 0;
      } else {
        while (next.length <= gap) next.push(null);
      }
    }
    if (next.length > 128) throw Error("Too many display slots");
    for (let pos = gap; pos !== destination; pos -= direction)
      next[pos] = next[pos - direction];
    next[destination] = id;
    const index = next.filter((x) => x === id || order.includes(x)).indexOf(id);
    return {
      slots: next,
      index: !copy && index === order.indexOf(id) ? null : index,
    };
  }
  if (next[slot] !== null && from !== slot) throw Error("Choose an empty slot");
  const known = new Set(order);
  const crossed =
    from >= 0 &&
    next
      .slice(Math.min(from, slot) + 1, Math.max(from, slot))
      .some((x) => known.has(x));
  if (from >= 0) next[from] = null;
  next[slot] = id;
  return {
    slots: next,
    index:
      copy || crossed
        ? next.filter((x) => x === id || known.has(x)).indexOf(id)
        : null,
  };
}
/** Close only the contiguous run adjoining a deleted item; gaps are boundaries. */
export function removeDisplaySlot(slots, id, direction = 1) {
  const next = [...slots];
  let hole = next.indexOf(id);
  if (hole < 0) return next;
  next[hole] = null;
  for (
    let i = hole + direction;
    i >= 0 && i < next.length && next[i] !== null;
    i += direction
  ) {
    next[hole] = next[i];
    next[i] = null;
    hole = i;
  }
  return next;
}
/** Placement history stays outside visible slots, so native Undo cannot consume another gap. */
export function removeLayoutItem(layout, key, id, direction = 1) {
  const slots = layout[key] || [],
    index = slots.indexOf(id);
  if (index < 0) return;
  const historyKey = `${key}Removed`,
    history = layout[historyKey] || [];
  if (!history.some((entry) => entry.id === id))
    layout[historyKey] = [
      ...history,
      { id, slot: direction === 1 ? index : slots.length - 1 - index },
    ].slice(-128);
  layout[key] = removeDisplaySlot(slots, id, direction);
}
function restoreLayoutItem(layout, key, id, order, direction = 1) {
  const historyKey = `${key}Removed`,
    history = layout[historyKey] || [],
    entry = history.find((item) => item.id === id);
  if (!entry) return false;
  const slots = [...layout[key]];
  if (direction === -1) while (slots.length <= entry.slot) slots.unshift(null);
  const slot = direction === 1 ? entry.slot : slots.length - 1 - entry.slot;
  layout[key] = planSlotDrop(slots, id, slot, order, {
    copy: true,
    insert: direction === 1 ? "before" : "after",
    direction,
  }).slots;
  layout[historyKey] = history.filter((item) => item.id !== id);
  if (!layout[historyKey].length) delete layout[historyKey];
  return true;
}
export function reorderTracks(order, source, target, position) {
  const from = order.indexOf(source),
    to = order.indexOf(target);
  if (from < 0 || to < 0) throw Error("Track is missing");
  const next = order.filter((id) => id !== source);
  if (source === target) return [...order];
  next.splice(
    position ? next.indexOf(target) + (position === "after" ? 1 : 0) : to,
    0,
    source,
  );
  return next;
}
export function placeEffect(project, { channelId, instance, slot }) {
  if (
    !Number.isInteger(slot) ||
    slot < 0 ||
    slot > 127 ||
    !Object.hasOwn(project.channels, channelId)
  )
    throw Error("Invalid display slot");
  const next = structuredClone(project),
    slots = next.channels[channelId].fxSlots;
  while (slots.length <= slot) slots.push(null);
  if (instance !== null) {
    const old = slots.indexOf(instance);
    if (old >= 0) slots[old] = null;
  }
  const displaced = slots[slot];
  slots[slot] = instance;
  if (displaced !== null && displaced !== instance) {
    const gap = slots.findIndex(
      (value, index) => value === null && index !== slot,
    );
    if (gap >= 0) slots[gap] = displaced;
    else slots.push(displaced);
  }
  return next;
}
