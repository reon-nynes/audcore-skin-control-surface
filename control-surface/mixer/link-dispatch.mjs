import {groupForChannel, matchLinkSide} from "../project/link-groups.mjs";

export function createMixerDispatcher({getProject, activate, capturing}) {
  return (operation, gestureKind, stroke) => {
    if (!operation || capturing()) return;
    const group = groupForChannel(getProject(),operation.channel);
    const side = matchLinkSide(group,operation,gestureKind);
    if (!side) return;
    if (stroke?.get(group.id) === side) return {run: () => {}};
    stroke?.set(group.id,side);
    return {run: () => activate(group.id,side)};
  };
}
