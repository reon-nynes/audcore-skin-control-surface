import { operationKey } from "../operations/identity.mjs";
import { readOperationValue } from "../operations/catalog.mjs";

export const REAL_VALUED_LINK_KINDS = new Set([
  "channel.gain",
  "send.level",
  "effect.wet",
  "effect.primary",
]);

export const TOGGLE_LINK_KINDS = new Set([
  "transport.playing",
  "channel.mute",
  "channel.hidden",
  "channel.solo",
  "channel.soloSafe",
  "channel.phase",
  "channel.fxBypass",
  "effect.bypass",
  "effect.offline",
  "send.enabled",
]);

export function isRealValuedLinkKind(kind) {
  return REAL_VALUED_LINK_KINDS.has(kind);
}

export function isToggleLinkKind(kind) {
  return TOGGLE_LINK_KINDS.has(kind);
}

export function createLinkGroup(channelId, type = "toggle") {
  if (type === "relative") {
    return {
      id: crypto.randomUUID(),
      type: "relative",
      members: [channelId],
      targets: [],
    };
  }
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
  const rows =
    group.type === "relative"
      ? group.targets || []
      : [...(group.on || []), ...(group.off || [])];
  for (const row of rows) {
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
  if (group.type === "relative") {
    return replaceGroup(project, {
      ...group,
      members,
      targets: (group.targets || []).filter(keep),
    });
  }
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
  if (
    !group ||
    group.enabled === false ||
    group.type !== "toggle" ||
    !op.channel ||
    op.kind === "channel.recording"
  )
    return;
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

export function realValuedRange(kind, state) {
  const limited = state?.raw?.channelControls?.gainLimit === true;
  if (kind === "channel.gain") return [-60, limited ? 0 : 12];
  if (kind === "send.level") return [-60, limited ? 0 : 6];
  if (kind === "effect.wet" || kind === "effect.primary") return [0, 1];
  return null;
}

export function realValuedUnitScale(kind, state) {
  const limited = state?.raw?.channelControls?.gainLimit === true;
  if (kind === "channel.gain" || kind === "send.level") return limited ? 60 : 72;
  if (kind === "effect.wet" || kind === "effect.primary") return 1;
  return null;
}

export function stripTargetForOp(target, value) {
  const { multiplier, id, ...rest } = target;
  return { id: "link", ...rest, value };
}

export function roundMultiplier(value) {
  if (!Number.isFinite(value)) return value;
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function computeRelativeLinkStep(
  project,
  sourceOp,
  prevValue,
  requestedValue,
  state,
  trackedValues = null,
) {
  const sourceRange = sourceOp ? realValuedRange(sourceOp.kind, state) : null;
  const sourceScale = sourceOp ? realValuedUnitScale(sourceOp.kind, state) : null;
  if (
    !project ||
    !sourceOp ||
    !sourceRange ||
    !sourceScale ||
    !Number.isFinite(prevValue) ||
    !Number.isFinite(requestedValue) ||
    !isRealValuedLinkKind(sourceOp.kind)
  ) {
    return { sourceValue: requestedValue, blocked: false, updates: [] };
  }
  const [srcMin, srcMax] = sourceRange;
  const clampedPrev = Math.max(srcMin, Math.min(srcMax, prevValue));
  const clampedReq = Math.max(srcMin, Math.min(srcMax, requestedValue));
  const rawDelta = clampedReq - clampedPrev;
  if (!Number.isFinite(rawDelta) || Math.abs(rawDelta) < 1e-9) {
    return { sourceValue: clampedPrev, blocked: false, updates: [] };
  }
  const sourceKey = operationKey(sourceOp);
  const seen = new Set([sourceKey]);
  const peers = [];
  for (const group of project.linkGroups || []) {
    if (
      group.enabled === false ||
      group.type !== "relative" ||
      !Array.isArray(group.targets)
    )
      continue;
    const sourceTarget = group.targets.find(
      (row) => operationKey(row) === sourceKey,
    );
    if (!sourceTarget) continue;
    const sourceMult = sourceTarget.multiplier;
    if (!Number.isFinite(sourceMult) || sourceMult === 0) continue;
    for (const target of group.targets) {
      const key = operationKey(target);
      if (seen.has(key)) continue;
      if (!Number.isFinite(target.multiplier)) continue;
      const range = realValuedRange(target.kind, state);
      const peerScale = realValuedUnitScale(target.kind, state);
      if (!range || !peerScale) continue;
      if (target.kind === "effect.wet" || target.kind === "effect.primary") {
        const fx = state?.channels
          ?.get(target.channel)
          ?.effects?.find((e) => e.instance === target.instance);
        if (fx?.offline) continue;
      }
      const [min, max] = range;
      let baseValue;
      if (trackedValues?.has(key)) {
        baseValue = trackedValues.get(key);
      } else {
        try {
          baseValue = readOperationValue(stripTargetForOp(target, min), state);
        } catch {
          continue;
        }
      }
      if (!Number.isFinite(baseValue)) continue;
      baseValue = Math.max(min, Math.min(max, baseValue));
      seen.add(key);
      peers.push({
        key,
        target,
        ratio: (target.multiplier / sourceMult) * (peerScale / sourceScale),
        min,
        max,
        baseValue,
      });
    }
  }
  if (!peers.length) {
    return { sourceValue: clampedReq, blocked: false, updates: [] };
  }

  const dir = rawDelta > 0 ? 1 : -1;
  const srcHeadroom =
    dir > 0 ? Math.max(0, srcMax - clampedPrev) : Math.max(0, clampedPrev - srcMin);
  let maxAllowed = Math.min(Math.abs(rawDelta), srcHeadroom);
  for (const peer of peers) {
    if (!Number.isFinite(peer.ratio) || peer.ratio === 0) continue;
    const peerDir = dir * Math.sign(peer.ratio);
    const peerHeadroom =
      peerDir > 0
        ? Math.max(0, peer.max - peer.baseValue)
        : Math.max(0, peer.baseValue - peer.min);
    maxAllowed = Math.min(maxAllowed, peerHeadroom / Math.abs(peer.ratio));
  }

  const effDelta = dir * maxAllowed;
  const round6 = (v) => {
    const r = Math.round(v * 1e6) / 1e6;
    return Object.is(r, -0) ? 0 : r;
  };
  const effSourceValue = round6(
    Math.max(srcMin, Math.min(srcMax, clampedPrev + effDelta)),
  );
  const blocked = Math.abs(effSourceValue - clampedReq) > 1e-6;
  trackedValues?.set(sourceKey, effSourceValue);
  if (Math.abs(effDelta) < 1e-9) {
    return { sourceValue: round6(clampedPrev), blocked: true, updates: [] };
  }

  const updates = [];
  for (const peer of peers) {
    if (!Number.isFinite(peer.ratio) || peer.ratio === 0) continue;
    const nextValue = round6(
      Math.max(peer.min, Math.min(peer.max, peer.baseValue + effDelta * peer.ratio)),
    );
    trackedValues?.set(peer.key, nextValue);
    if (Math.abs(nextValue - peer.baseValue) < 1e-6) continue;
    updates.push({
      key: peer.key,
      op: stripTargetForOp(peer.target, nextValue),
      value: nextValue,
      previous: peer.baseValue,
    });
  }
  return { sourceValue: effSourceValue, blocked, updates };
}

export function computeRelativeLinkUpdates(
  project,
  sourceOp,
  delta,
  state,
  trackedValues = null,
) {
  if (!sourceOp || !Number.isFinite(delta) || delta === 0) return [];
  const range = realValuedRange(sourceOp.kind, state);
  if (!range) return [];
  const requested = Number.isFinite(sourceOp.value)
    ? sourceOp.value
    : (() => {
        try {
          return readOperationValue(stripTargetForOp(sourceOp, range[0]), state);
        } catch {
          return range[0];
        }
      })();
  const prev = requested - delta;
  return computeRelativeLinkStep(
    project,
    sourceOp,
    prev,
    requested,
    state,
    trackedValues,
  ).updates;
}
