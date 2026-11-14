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
  }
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
