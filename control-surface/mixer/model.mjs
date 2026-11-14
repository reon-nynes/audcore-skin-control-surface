export function reconcileMixer(project, hostState) {
  const next = structuredClone(project);
  for (const [id, c] of hostState.channels) {
    if (!Object.hasOwn(next.channels, id))
      next.channels[id] = {
        visible: !c.hidden,
        fxSlots: c.effects.map((e) => e.instance),
      };
    else
      for (const effect of c.effects) {
        const slots = next.channels[id].fxSlots;
        if (slots.includes(effect.instance)) continue;
        const gap = slots.indexOf(null);
        if (gap >= 0) slots[gap] = effect.instance;
        else slots.push(effect.instance);
      }
    const layout = next.channels[id];
    layout.sendSlots ??= [];
    for (const send of c.sends || []) {
      if (layout.sendSlots.includes(send.discriminator)) continue;
      const gap = layout.sendSlots.indexOf(null);
      if (gap >= 0) layout.sendSlots[gap] = send.discriminator;
      else layout.sendSlots.push(send.discriminator);
    }
  }
  return next;
}
export function planSlotDrop(slots, id, slot, order, { copy = false } = {}) {
  if (!Number.isInteger(slot) || slot < 0 || slot > 127)
    throw Error("Invalid display slot");
  const next = [...slots];
  while (next.length <= slot) next.push(null);
  const from = copy ? -1 : next.indexOf(id);
  if (!copy && from < 0) throw Error("Dragged item is missing");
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
export function reorderTracks(order, source, target) {
  const from = order.indexOf(source),
    to = order.indexOf(target);
  if (from < 0 || to < 0) throw Error("Track is missing");
  const next = order.filter((id) => id !== source);
  next.splice(to, 0, source);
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
