import { groupsForChannel, matchLinkSide } from "../project/link-groups.mjs";

export function createMixerDispatcher({ getProject, activate, capturing }) {
  return (operation, gestureKind, stroke) => {
    if (!operation || capturing()) return;
    const matches = [];
    for (const group of groupsForChannel(getProject(), operation.channel)) {
      const side = matchLinkSide(group, operation, gestureKind);
      if (side) matches.push({ group, side });
    }
    if (!matches.length) return;
    const toRun = [];
    for (const match of matches) {
      if (stroke?.get(match.group.id) === match.side) continue;
      stroke?.set(match.group.id, match.side);
      toRun.push(match);
    }
    if (!toRun.length) return { run: () => {} };
    return {
      run: async () => {
        for (const { group, side } of toRun) await activate(group.id, side);
      },
    };
  };
}
