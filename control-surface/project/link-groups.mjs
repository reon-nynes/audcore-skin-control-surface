import { operationKey } from "../operations/identity.mjs";

export function createLinkGroup(channelId) {
  return {
    id: crypto.randomUUID(),
    type: "toggle",
    members: [channelId],
    state: false,
    autoGenerateOpposite: true,
    on: [],
    off: [],
  };
}

export function groupsForChannel(project, channelId) {
  return (project.linkGroups || []).filter((group) =>
    group.members.includes(channelId),
  );
}

export function groupForChannel(project, channelId) {
  return groupsForChannel(project, channelId)[0];
}

const sides = ["on", "off"];
const opposite = (side) => (side === "on" ? "off" : "on");

export function replaceGroup(project, updated) {
  return {
    ...project,
    linkGroups: project.linkGroups.map((g) =>
      g.id === updated.id ? updated : g,
    ),
  };
}

export function deleteGroup(project, id) {
  return {
    ...project,
    linkGroups: project.linkGroups.filter((g) => g.id !== id),
  };
}

export function addMemberToGroup(project, groupId, channelId) {
  const group = project.linkGroups?.find((g) => g.id === groupId);
  if (!group) throw Error("Link group is missing");
  if (group.members.includes(channelId)) return project;
  return replaceGroup(project, {
    ...group,
    members: [...group.members, channelId],
  });
}

export function syncGroupMembers(group, fallbackChannel) {
  const involved = [];
  for (const row of [...(group.on || []), ...(group.off || [])]) {
    if (row.channel && !involved.includes(row.channel))
      involved.push(row.channel);
  }
  if (involved.length) return { ...group, members: involved };
  const fallback = fallbackChannel || group.members?.[0];
  return fallback ? { ...group, members: [fallback] } : group;
}

export function removeMember(project, id, channel) {
  const group = project.linkGroups.find((g) => g.id === id);
  const members = group.members.filter((c) => c !== channel);
  if (!members.length) return deleteGroup(project, id);
  const keep = (row) => row.channel !== channel;
  return replaceGroup(project, {
    ...group,
    members,
    on: group.on.filter(keep),
    off: group.off.filter(keep),
  });
}

export function planMemberAdd(project, groupId, channelId, anchor) {
  const destination = project.linkGroups.find((g) => g.id === groupId);
  if (!destination) throw Error("Link group is missing");
  const incoming = groupForChannel(project, channelId);
  let orientation;
  if (incoming && anchor) {
    const key = operationKey(anchor.operation);
    const found = sides.filter((side) =>
      incoming[side].some(
        (row) => operationKey(row) === key && row.value === anchor.operation.value,
      ),
    );
    if (found.length === 1)
      orientation = found[0] === anchor.side ? "same" : "swap";
  }
  return { groupId, channelId, destination, incoming, orientation };
}

function sameBehavior(a, b) {
  return (
    a.value === b.value &&
    (a.delayMs ?? 0) === (b.delayMs ?? 0) &&
    (a.durationMs ?? 0) === (b.durationMs ?? 0) &&
    (a.curve ?? "linear") === (b.curve ?? "linear")
  );
}

export function mergeConflicts(proposal, orientation) {
  const { destination, incoming } = proposal;
  const conflicts = [];
  if (!incoming || incoming.id === destination.id) return conflicts;
  for (const side of sides) {
    for (const row of incoming[orientation === "swap" ? opposite(side) : side]) {
      const current = destination[side].find(
        (existing) => operationKey(existing) === operationKey(row),
      );
      if (current && !sameBehavior(current, row))
        conflicts.push({
          side,
          key: side + operationKey(row),
          current,
          incoming: row,
        });
    }
  }
  return conflicts;
}

export function applyMemberAdd(project, proposal, choices = {}) {
  const { destination, incoming, channelId } = proposal;
  const lookup = project.linkGroups.find((g) => g.id === destination.id);
  if (
    JSON.stringify(lookup) !== JSON.stringify(destination) ||
    JSON.stringify(groupForChannel(project, channelId)) !==
      JSON.stringify(incoming)
  )
    throw Error("Link group changed. Reopen setup.");
  if (incoming?.id === destination.id) return project;
  if (!incoming)
    return replaceGroup(project, {
      ...destination,
      members: [...destination.members, channelId],
    });
  const orientation = choices.orientation ?? proposal.orientation;
  if (!["same", "swap"].includes(orientation))
    throw Error("Choose how the link sides align");
  for (const conflict of mergeConflicts(proposal, orientation))
    if (!["current", "incoming"].includes(choices.rows?.[conflict.key]))
      throw Error("Choose which link action to keep");

  const merged = {
    ...destination,
    members: [...new Set([...destination.members, ...incoming.members])],
  };
  const ids = new Set(
    [...destination.on, ...destination.off].map((row) => row.id),
  );
  const pairs = new Map(),
    usedPairs = new Set();
  for (const row of [...destination.on, ...destination.off]) {
    if (row.pairId) {
      pairs.set(operationKey(row), row.pairId);
      usedPairs.add(row.pairId);
    }
  }
  for (const side of sides) {
    const rows = [...destination[side]];
    for (const source of incoming[
      orientation === "swap" ? opposite(side) : side
    ]) {
      const key = operationKey(source);
      const index = rows.findIndex((row) => operationKey(row) === key);
      if (index >= 0 && choices.rows?.[side + key] !== "incoming") continue;
      const row = { ...source };
      if (ids.has(row.id)) row.id = crypto.randomUUID();
      ids.add(row.id);
      if (row.pairId) {
        const pair =
          pairs.get(key) ??
          (usedPairs.has(row.pairId) ? crypto.randomUUID() : row.pairId);
        row.pairId = pair;
        pairs.set(key, pair);
        usedPairs.add(pair);
      }
      if (index < 0) rows.push(row);
      else rows[index] = row;
    }
    merged[side] = rows;
  }
  return replaceGroup(deleteGroup(project, incoming.id), merged);
}

export function matchLinkSide(group, op, gestureKind) {
  if (!group || !op.channel || op.kind === "channel.recording") return;
  const phase = gestureKind === "phase" && op.kind === "channel.phase";
  if (!phase && (gestureKind !== "switch" || typeof op.value !== "boolean"))
    return;
  const target = operationKey(op);
  const on = group.on.find((row) => operationKey(row) === target);
  const off = group.off.find((row) => operationKey(row) === target);
  if (!on || !off || on.value === off.value) return;
  if (phase && ![on.value, off.value].every((value) => value === 0 || value === 180))
    return;
  if (op.value === on.value) return "on";
  if (op.value === off.value) return "off";
}
