// The skin owns the undo/redo timeline as an ordered list of Action Groups.
// Each Action Group contains one or more actions:
// - "native": an Audcore-managed history step (replayed via bridge.history.undo/redo)
// - "extra"/"solo": direct Audcore values outside native history
// - "skin": embedded surface project delta (buttons, layout, latches, spacers, sparse slots)
import {
  operationKey,
  readOperationValue,
  resolveOperation,
} from "./catalog.mjs";
import { clampOperationValue } from "../mixer/strip-layout.mjs";

const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const round = (v) => (Number.isFinite(v) ? Math.round(v * 1e4) / 1e4 : v);
const sameValue = (a, b) =>
  typeof a === "number" && typeof b === "number"
    ? Math.abs(a - b) < 1e-4
    : a === b;

const IGNORED_PANEL_FIELDS = new Set([
  "floating",
  "dockWidth",
  "mode",
  "visible",
  "showGrid",
  "activePageId",
  "windows",
]);
const IGNORED_MIXER_FIELDS = new Set([
  "fxRatio",
  "lowerHeight",
  "controls",
  "zenControls",
]);
const HISTORY_STORAGE_KEY = "control-surface.history.v1";

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) out[key] = canonicalize(value[key]);
    }
    return out;
  }
  return value;
}

function projectHistorySignature(project) {
  if (!project || typeof project !== "object") return "";
  const panel = {};
  for (const [key, value] of Object.entries(project.panel || {})) {
    if (!IGNORED_PANEL_FIELDS.has(key)) panel[key] = value;
  }
  const mixer = {};
  for (const [key, value] of Object.entries(project.mixer || {})) {
    if (!IGNORED_MIXER_FIELDS.has(key)) mixer[key] = value;
  }
  const snapshot = { ...project, panel, mixer };
  if (!snapshot.linkGroups?.length) delete snapshot.linkGroups;
  return JSON.stringify(canonicalize(snapshot));
}

function peerMatchesValue(peer, value) {
  if (!peer) return false;
  if (Array.isArray(peer.expectedValues))
    return peer.expectedValues.some((expected) => sameValue(value, expected));
  return false;
}

function serializeAction(action) {
  if (action.kind === "solo" && action.changes instanceof Map)
    return { ...action, changes: [...action.changes.entries()] };
  return action;
}

function deserializeAction(action) {
  if (!action || typeof action !== "object" || typeof action.kind !== "string")
    return null;
  if (action.kind === "solo") {
    if (!Array.isArray(action.changes)) return null;
    return { ...action, changes: new Map(action.changes) };
  }
  return action;
}

function serializeGroups(groups) {
  return groups.map((group) => ({
    actions: group.actions.map(serializeAction),
  }));
}

function deserializeGroups(raw) {
  if (!Array.isArray(raw)) return null;
  const result = [];
  for (const group of raw) {
    if (!group || !Array.isArray(group.actions) || !group.actions.length)
      return null;
    const actions = [];
    for (const item of group.actions) {
      const parsed = deserializeAction(item);
      if (!parsed) return null;
      actions.push(parsed);
    }
    result.push({ actions });
  }
  return result;
}

function changedFields(before, after) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((key) => !equal(before[key], after[key]))
    .map((key) => ({ key, before: before[key], after: after[key] }));
}

function projectChange(before, after) {
  const fields = changedFields(before, after).filter(
    ({ key }) => key !== "channels" && key !== "panel" && key !== "mixer",
  );
  const channels = changedFields(before.channels, after.channels);
  const panel = changedFields(before.panel || {}, after.panel || {}).filter(
    ({ key }) => !IGNORED_PANEL_FIELDS.has(key),
  );
  const mixer = changedFields(before.mixer || {}, after.mixer || {}).filter(
    ({ key }) => !IGNORED_MIXER_FIELDS.has(key),
  );
  return fields.length || channels.length || panel.length || mixer.length
    ? { fields, channels, panel, mixer }
    : undefined;
}

function applyFields(current, changes, side) {
  const next = { ...current };
  for (const change of changes) {
    if (change[side] === undefined) delete next[change.key];
    else next[change.key] = change[side];
  }
  return next;
}

function linkGroupsSnapshot(state) {
  const linkGroups = state.raw?.graph?.link_groups;
  if (!linkGroups || typeof linkGroups !== "object") return [];
  return Object.keys(linkGroups)
    .sort()
    .filter((key) => linkGroups[key] && typeof linkGroups[key] === "object")
    .map((key) => {
      const config = linkGroups[key];
      return [
        key,
        config.mute !== false,
        config.gain === true,
        config.fx === true,
        config.slots === true,
        config.solo === true,
      ];
    });
}

function graph(state) {
  const linkGroups = state.raw?.graph?.link_groups;
  return [...state.channels.values()].map((c) => {
    const muteGroup = c.identity.mute_group ?? null;
    const groupConfig = muteGroup ? linkGroups?.[muteGroup] : undefined;
    const legacyLink = c.identity.link_group;
    return {
      id: c.id,
      uuid: c.identity.chain_uuid,
      name: c.identity.name,
      mode: c.identity.channel_mode,
      link: legacyLink,
      muteLink: muteGroup
        ? groupConfig?.mute !== false
          ? muteGroup
          : null
        : (legacyLink ?? null),
      gainLink:
        muteGroup && groupConfig?.gain === true
          ? muteGroup
          : (legacyLink ?? null),
      fxLink:
        muteGroup && groupConfig?.fx === true
          ? muteGroup
          : (legacyLink ?? null),
      slotsLink:
        muteGroup && groupConfig?.slots === true
          ? muteGroup
          : (legacyLink ?? null),
      soloLink:
        muteGroup && groupConfig?.solo === true
          ? muteGroup
          : (legacyLink ?? null),
      muteGroup,
      muteShortcut: c.identity.mute_shortcut || null,
      recordingGroup: c.identity.recording_group || null,
      recordingTap: c.identity.recording_tap ?? null,
      source: c.identity.source_uuid,
      icon: c.identity.icon,
      color: c.identity.color,
      muted: c.muted,
      gain: round(c.gainDb),
      hidden: c.hidden,
      phase: c.phase,
      bypass: c.fxBypass,
      ignoreLatency: c.identity.ignore_latency,
      right: c.alignRight,
      inputs: c.identity.inputs,
      fxSlots: c.nativeFxSlots ?? c.effects.map((e) => e.instance),
      effects: c.effects.map((e) => [
        e.instance,
        e.bypass,
        round(e.wet),
        // Default primaries may arrive after the rack patch, have float32 jitter,
        // or be absent on redo. Ignore values within tolerance of defaultNormalized.
        (e.primaries || [])
          .filter(
            (p) =>
              !Number.isFinite(p.defaultNormalized) ||
              Math.abs(p.normalized - p.defaultNormalized) > 1e-4,
          )
          .map((p) => [p.id, round(p.normalized)]),
        e.offline,
        e.identity.alias ?? null,
        e.identity.bypass_shortcut || null,
      ]),
      sends: c.sends.map((s) => [
        s.discriminator,
        s.targetChannelId,
        round(s.levelDb),
        s.enabled,
        s.tap,
      ]),
    };
  });
}

const snapshot = (state) => ({
  channels: graph(state),
  linkGroups: linkGroupsSnapshot(state),
});
const fingerprint = (state) => JSON.stringify(snapshot(state));
function clampFingerprintPositiveGains(fp) {
  const data = JSON.parse(fp);
  for (const row of data.channels) {
    if (typeof row.gain === "number" && row.gain > 0) row.gain = 0;
    if (Array.isArray(row.sends)) {
      for (const s of row.sends) {
        if (typeof s[2] === "number" && s[2] > 0) s[2] = 0;
      }
    }
  }
  return JSON.stringify(data);
}
const hasPendingEffectIdentity = (state) =>
  [...state.channels.values()].some((c) => c.effectIdentityPending);
const authoritative = (event) =>
  [
    "channel",
    "channel_batch",
    "effect_batch",
    "graph_patch",
    "structure",
    "patch",
    "order",
    "primary",
    "snapshot",
  ].includes(event?.type);

export function effectMenuExpectation({ channel, instance }) {
  return {
    // Native menu actions publish before the menu reply; dismissal has no patch.
    noop: () => true,
    inspect(before, after, event) {
      if (!authoritative(event)) return "unexpected";
      if (hasPendingEffectIdentity(after)) return "pending";
      const prior = fingerprint(before),
        next = fingerprint(after);
      if (prior === next) return "pending";
      // Allow any valid native edit triggered from the effect context menu
      // (bypass, offline, online, remove, alias/rename, duplicate, wet, primary).
      const prevChannel = graph(before).find((c) => c.id === channel);
      const nextChannel = graph(after).find((c) => c.id === channel);
      if (!prevChannel || !nextChannel) return "unexpected";
      const prevFx = prevChannel.effects.find(([id]) => id === instance);
      if (!prevFx) return "unexpected";
      return "applied";
    },
  };
}

export function rackExpectation(
  channel,
  key,
  action,
  id,
  index,
  picker = false,
) {
  return {
    waitWhenDisabled: true,
    noop: picker
      ? (result, _, after) =>
          result?.selected !== true &&
          !after.channels.get(channel)?.effectIdentityPending
      : undefined,
    inspect(before, after) {
      const prior = graph(before),
        next = graph(after);
      const source = prior.find((c) => c.id === channel),
        target = next.find((c) => c.id === channel);
      if (!source || !target) return "unexpected";
      const old = source[key],
        fresh = target[key];
      delete source[key];
      delete target[key];
      if (key === "effects") {
        delete source.fxSlots;
        delete target.fxSlots;
        if (source.slotsLink) {
          for (const row of prior)
            if (row.slotsLink === source.slotsLink) delete row.fxSlots;
          for (const row of next)
            if (row.slotsLink === source.slotsLink) delete row.fxSlots;
        }
        if (action === "remove") {
          // Removing an effect also cascades away any incoming sidechain sends
          // targeting that exact effect; unrelated sends/channels stay guarded.
          const removedFx = before.channels
            .get(channel)
            ?.effects.find((e) => e.instance === id);
          const removedSidechains = new Set([`sidechain:${id}`]);
          if (removedFx?.identity?.instance !== undefined)
            removedSidechains.add(`sidechain:${removedFx.identity.instance}`);
          for (const row of prior) {
            if (Array.isArray(row.sends)) {
              row.sends = row.sends.filter(
                (send) => !removedSidechains.has(send[1]),
              );
            }
          }
        }
      }
      if (!equal(linkGroupsSnapshot(before), linkGroupsSnapshot(after)))
        return "unexpected";
      if (!equal(prior, next)) return "unexpected";
      if (equal(old, fresh)) return "pending";
      if (
        key === "effects" &&
        after.channels.get(channel).effectIdentityPending
      )
        return "pending";
      if (action === "add") {
        const ids = new Set(old.map(([key]) => key));
        const additions = fresh.filter(([key]) => !ids.has(key));
        return additions.length === 1 &&
          equal(
            old,
            fresh.filter(([key]) => ids.has(key)),
          ) &&
          (index === undefined || fresh[index]?.[0] === additions[0][0])
          ? "applied"
          : "unexpected";
      }
      const expected = [...old],
        from = expected.findIndex(([key]) => key === id);
      if (from < 0) return "unexpected";
      const [item] = expected.splice(from, 1);
      if (action === "move") expected.splice(index, 0, item);
      return equal(expected, fresh) ? "applied" : "unexpected";
    },
  };
}

export function effectSlotExpectation(channel, slots) {
  return {
    waitWhenDisabled: true,
    inspect(before, after) {
      const prior = graph(before), next = graph(after);
      const source = prior.find((row) => row.id === channel);
      const target = next.find((row) => row.id === channel);
      if (!source || !target) return "unexpected";
      const original = source.fxSlots ?? source.effects.map(([id]) => id);
      const actual = target.fxSlots ?? target.effects.map(([id]) => id);
      if (equal(prior, next)) return "pending";
      delete source.fxSlots;
      delete target.fxSlots;
      // A slot move can also change processing order. The effects themselves
      // and other channels must stay the same.
      const oldEffects = new Map(source.effects.map((effect) => [effect[0], effect]));
      if (
        source.effects.length !== target.effects.length ||
        target.effects.some((effect) => !equal(effect, oldEffects.get(effect[0])))
      )
        return "unexpected";
      target.effects = source.effects;
      if (!equal(linkGroupsSnapshot(before), linkGroupsSnapshot(after)))
        return "unexpected";
      if (!equal(prior, next)) return "unexpected";
      if (equal(actual, slots)) return "applied";
      return equal(actual, original) ? "pending" : "unexpected";
    },
  };
}

export function trackOrderExpectation(order) {
  return {
    inspect(before, after) {
      if (fingerprint(before) === fingerprint(after)) return "pending";
      const current = graph(after),
        previous = new Map(graph(before).map((c) => [c.id, c]));
      return equal(linkGroupsSnapshot(before), linkGroupsSnapshot(after)) &&
        equal(
        current,
        order.map((id) => previous.get(id)),
      )
        ? "applied"
        : "unexpected";
    },
  };
}

function muteGroupPrefix(group) {
  return typeof group === "string" && /^[A-Z]\d+$/.test(group)
    ? group[0]
    : null;
}

function linkedMuteValue(target, value) {
  // Audcore's numbered mute groups sharing a letter prefix (A1/A2/A3, etc.)
  // are mutually exclusive on unmute when both groups have mute linking enabled.
  const prefix = !value ? muteGroupPrefix(target?.muteLink) : null;
  return (row) => {
    if (
      row.id === target?.id ||
      (target?.muteLink && row.muteLink === target.muteLink)
    )
      return value;
    if (
      prefix &&
      row.muteLink &&
      row.muteLink !== target.muteLink &&
      muteGroupPrefix(row.muteLink) === prefix
    )
      return true;
    return row.muted;
  };
}

function reconcilePendingPeers(
  priorRows,
  nextRows,
  pendingPeers,
  seenPeers,
  event,
) {
  if (!pendingPeers?.size) return true;
  for (const [key, peer] of pendingPeers) {
    const prior = priorRows.find((row) => row.id === peer.channel);
    const next = nextRows.find((row) => row.id === peer.channel);
    if (!prior || !next) continue;
    if (peer.kind === "channel") {
      if (prior[peer.field] === undefined && next[peer.field] === undefined)
        continue;
      if (sameValue(prior[peer.field], next[peer.field])) {
        if (seenPeers.has(key)) return false;
      } else {
        if (!authoritative(event) || !peerMatchesValue(peer, next[peer.field]))
          return false;
        seenPeers.add(key);
        next[peer.field] = prior[peer.field];
      }
    } else if (peer.kind === "effect") {
      const priorFx = prior.effects.find(([id]) => id === peer.instance);
      const nextFx = next.effects.find(([id]) => id === peer.instance);
      if (!priorFx || !nextFx) continue;
      if (
        priorFx[peer.slotField] === null &&
        nextFx[peer.slotField] === null
      )
        continue;
      if (priorFx[peer.slotField] === nextFx[peer.slotField]) {
        if (seenPeers.has(key)) return false;
      } else {
        if (
          !authoritative(event) ||
          nextFx[peer.slotField] !== peer.expected
        )
          return false;
        seenPeers.add(key);
        nextFx[peer.slotField] = priorFx[peer.slotField];
        if (peer.slotField === 4) nextFx[3] = priorFx[3];
      }
    } else if (peer.kind === "effectPrimary") {
      const priorFx = prior.effects.find(([id]) => id === peer.instance);
      const nextFx = next.effects.find(([id]) => id === peer.instance);
      if (!priorFx || !nextFx || !Array.isArray(priorFx[3]) || !Array.isArray(nextFx[3]))
        continue;
      const priorEntry = priorFx[3].find(([id]) => id === peer.parameter);
      const nextEntry = nextFx[3].find(([id]) => id === peer.parameter);
      const priorVal = priorEntry?.[1];
      const nextVal = nextEntry?.[1];
      if (priorVal === nextVal) continue;
      if (!authoritative(event)) return false;
      const tol = peer.tolerance ?? 1e-3;
      const withinExpected =
        nextVal === undefined || Math.abs(nextVal - peer.expected) <= tol;
      const movedToward =
        priorVal !== undefined &&
        nextVal !== undefined &&
        (nextVal - priorVal) * (peer.expected - priorVal) > 0 &&
        Math.abs(nextVal - peer.expected) <= Math.abs(peer.expected - priorVal) + tol;
      if (!withinExpected && !movedToward) return false;
      const nextIdx = nextFx[3].findIndex(([id]) => id === peer.parameter);
      if (priorEntry) {
        if (nextIdx >= 0) nextFx[3][nextIdx] = priorEntry;
        else nextFx[3].push(priorEntry);
      } else if (nextIdx >= 0) {
        nextFx[3].splice(nextIdx, 1);
      }
    } else if (peer.kind === "effectWet") {
      const priorFx = prior.effects.find(([id]) => id === peer.instance);
      const nextFx = next.effects.find(([id]) => id === peer.instance);
      if (!priorFx || !nextFx || priorFx[2] === null || nextFx[2] === null)
        continue;
      if (sameValue(priorFx[2], nextFx[2])) continue;
      if (!authoritative(event)) return false;
      const tol = peer.tolerance ?? 0.015;
      const withinExpected = Math.abs(nextFx[2] - peer.expected) <= tol;
      const movedToward =
        (nextFx[2] - priorFx[2]) * (peer.expected - priorFx[2]) > 0 &&
        Math.abs(nextFx[2] - peer.expected) <= Math.abs(peer.expected - priorFx[2]) + tol;
      if (!withinExpected && !movedToward) return false;
      nextFx[2] = priorFx[2];
    }
  }
  return true;
}

function muteExpectation(op, pendingPeers) {
  const seen = new Set();
  const seenPeers = new Set();
  return {
    native: true,
    inspect(before, after, event) {
      const initial = graph(before),
        next = graph(after);
      const desiredMute = linkedMuteValue(
        initial.find((c) => c.id === op.channel),
        op.value,
      );
      let remaining = false;
      if (initial.length !== next.length) return "unexpected";
      for (const [i, row] of initial.entries()) {
        const current = next[i];
        const desired = desiredMute(row);
        if (current.muted === row.muted) {
          if (seen.has(row.id)) return "unexpected";
          remaining ||= desired !== row.muted;
        } else {
          if (current.muted !== desired || !authoritative(event))
            return "unexpected";
          seen.add(row.id);
        }
        current.muted = row.muted;
      }
      if (!reconcilePendingPeers(initial, next, pendingPeers, seenPeers, event))
        return "unexpected";
      if (!equal(linkGroupsSnapshot(before), linkGroupsSnapshot(after)))
        return "unexpected";
      if (!equal(initial, next)) return "unexpected";
      if (!seen.size) return "pending";
      return remaining ? "progress" : "applied";
    },
  };
}

const CHANNEL_HISTORY_FIELDS = new Map([
  ["muted", "muted"],
  ["gainDb", "gain"],
  ["phase", "phase"],
  ["fxBypass", "bypass"],
  ["hidden", "hidden"],
  ["name", "name"],
  ["ignore_latency", "ignoreLatency"],
  ["align_right", "right"],
]);

function channelHistoryChange(event, before, after) {
  const fields =
    event?.type === "channel"
      ? [event.field]
      : event?.type === "channel_batch"
        ? event.changes.flatMap((change) => Object.keys(change.fields || {}))
        : [];
  const field = CHANNEL_HISTORY_FIELDS.get(fields[0]);
  if (
    !field ||
    fields.some((key) => CHANNEL_HISTORY_FIELDS.get(key) !== field)
  )
    return;
  return channelFieldChange(field, before, after);
}

function channelFieldChange(field, before, after) {
  if (before.length !== after.length) return;
  const ids = [];
  for (const [i, row] of before.entries()) {
    const next = after[i];
    if (!equal(row, { ...next, [field]: row[field] })) return;
    if (row[field] !== next[field]) ids.push(row.id);
  }
  if (ids.length) return { field, ids };
}

function channelLink(row, field) {
  if (field === "gain") return row.gainLink;
  if (field === "bypass") return row.fxLink;
  if (field === "muted") return row.muteLink;
  return row.link;
}

function linkedUndoStart(groups, cursor, step, restored) {
  const field = step.channelChange?.field;
  if (!field || step.channelChange.owned) return -1;
  // A native replay can confirm that distinct notifications came from one edit.
  // An owned edit can account for late peer notifications, but only at the
  // start of the range. Standalone skin edits and repeated unowned rows are boundaries.
  const ids = new Set();
  let boundary = step.after;
  for (let i = cursor - 1; i >= 0; i--) {
    const { actions } = groups[i];
    const previous = actions[0];
    const change = previous.channelChange;
    if (
      i < cursor - 1 &&
      previous.kind === "native" &&
      previous.pendingPeers?.length &&
      !actions.slice(1).some((action) => action.kind === "native") &&
      previous.after === boundary &&
      previous.before === restored
    ) {
      const afterData = JSON.parse(step.after);
      const matchesPending = [...ids].every((id) => {
        const peer = previous.pendingPeers.find(
          (entry) =>
            entry.kind === "channel" &&
            entry.channel === id &&
            entry.field === field,
        );
        const row = afterData.channels.find((entry) => entry.id === id);
        return Boolean(peer && row && peerMatchesValue(peer, row[field]));
      });
      if (matchesPending) return i;
    }
    if (
      change?.field !== field ||
      (actions.length !== 1 &&
        (!change.owned || actions.slice(1).some((action) => action.kind === "native"))) ||
      previous.after !== boundary ||
      previous.before === previous.after ||
      (!change.owned && change.ids.some((id) => ids.has(id)))
    )
      return -1;
    for (const id of change.ids) ids.add(id);
    boundary = previous.before;
    if (i === cursor - 1 || boundary !== restored) {
      if (change.owned) return -1;
      continue;
    }

    const beforeData = JSON.parse(restored);
    const afterData = JSON.parse(step.after);
    if (!equal(beforeData.linkGroups, afterData.linkGroups)) return -1;
    const before = beforeData.channels;
    const affected = before.filter((row) => ids.has(row.id));
    if (field !== "muted") {
      const link = channelLink(affected[0], field);
      return link && affected.every((row) => channelLink(row, field) === link) ? i : -1;
    }
    const after = afterData.channels;
    const matchesMute = before.some((row, index) => {
      const desired = linkedMuteValue(row, after[index].muted);
      return before.every((channel, j) => desired(channel) === after[j].muted);
    });
    return matchesMute ? i : -1;
  }
  return -1;
}

function isLinkGroupMuteSplit(beforeFp, midFp, afterFp) {
  const before = JSON.parse(beforeFp);
  const mid = JSON.parse(midFp);
  const after = JSON.parse(afterFp);
  if (
    before.channels.length !== mid.channels.length ||
    mid.channels.length !== after.channels.length ||
    !equal(mid.linkGroups, after.linkGroups)
  )
    return false;
  let muteDiff = false;
  let linkDiff = !equal(before.linkGroups, mid.linkGroups);
  for (let i = 0; i < mid.channels.length; i++) {
    const b = before.channels[i],
      m = mid.channels[i],
      a = after.channels[i];
    if (!equal(m, { ...a, muted: m.muted })) return false;
    if (m.muted !== a.muted) muteDiff = true;
    if (b.muted !== m.muted) return false;
    if (b.muteGroup !== m.muteGroup) linkDiff = true;
  }
  return muteDiff && linkDiff;
}

function primaryParamMeta(op, state) {
  if (op?.kind !== "effect.primary" || !state?.channels) return null;
  const effect = state.channels
    .get(op.channel)
    ?.effects.find((e) => e.instance === op.instance);
  return (
    effect?.primaries.find((p) => p.id === op.parameter)?.metadata ?? null
  );
}

function primaryStepTolerance(op, state) {
  const meta = primaryParamMeta(op, state);
  if (!meta) return 0;
  if (meta.step > 0 && meta.maximum > meta.minimum) {
    return Math.min(1, meta.step / (meta.maximum - meta.minimum));
  }
  if (meta.step_count > 0) return Math.min(1, 1 / meta.step_count);
  return 0;
}

function snapLinearPrimary(op, state) {
  const meta = primaryParamMeta(op, state);
  if (!meta || meta.skew !== 1 || !(meta.step > 0) || !(meta.maximum > meta.minimum))
    return undefined;
  const normStep = Math.min(1, meta.step / (meta.maximum - meta.minimum));
  const clamped = Math.max(0, Math.min(1, op.value));
  const u = meta.inverted ? 1 - clamped : clamped;
  const snappedU = Math.max(0, Math.min(1, Math.round(u / normStep) * normStep));
  return meta.inverted ? 1 - snappedU : snappedU;
}

function operationExpectation(
  op,
  read = (state) => readOperationValue(op, state),
  pendingPeers,
  allowTakeover = false,
) {
  if (op.kind === "channel.mute") return muteExpectation(op, pendingPeers);
  const native = ![
    "transport.playing",
    "channel.recording",
    "channel.solo",
    "channel.soloSafe",
  ].includes(op.kind);
  const channelField = {
    "channel.gain": "gain",
    "channel.phase": "phase",
    "channel.fxBypass": "bypass",
    "channel.hidden": "hidden",
    "channel.name": "name",
  }[op.kind];
  const seenPeers = new Set();
  function mask(state) {
    const rows = graph(state);
    const channel = rows.find((c) => c.id === op.channel);
    if (!channel) return rows;
    if (channelField) {
      const linkGroup = channelLink(channel, channelField);
      for (const row of rows)
        if (row.id === op.channel || (linkGroup && channelLink(row, channelField) === linkGroup))
          delete row[channelField];
    }
    const fx = channel.effects.find(([id]) => id === op.instance);
    if (op.kind === "effect.bypass") {
      if (fx) fx[1] = null;
      if (channel.slotsLink) {
        const slotIndex = channel.fxSlots.indexOf(op.instance);
        if (slotIndex >= 0) {
          for (const row of rows) {
            if (row.slotsLink !== channel.slotsLink) continue;
            const peerId = row.fxSlots[slotIndex];
            const peerFx =
              peerId && row.effects.find(([id]) => id === peerId);
            if (peerFx) peerFx[1] = null;
          }
        }
      }
    }
    if (op.kind === "effect.offline") {
      if (fx) {
        fx[4] = null;
        // Audcore refreshes or clears primary parameter state when toggling offline.
        fx[3] = null;
      }
      if (channel.slotsLink) {
        const slotIndex = channel.fxSlots.indexOf(op.instance);
        if (slotIndex >= 0) {
          for (const row of rows) {
            if (row.slotsLink !== channel.slotsLink) continue;
            const peerId = row.fxSlots[slotIndex];
            const peerFx =
              peerId && row.effects.find(([id]) => id === peerId);
            if (peerFx) {
              peerFx[4] = null;
              peerFx[3] = null;
            }
          }
        }
      }
    }
    if (op.kind === "effect.wet" && fx) fx[2] = null;
    if (op.kind === "effect.primary" && fx)
      fx[3] = fx[3]?.filter(([id]) => id !== op.parameter);
    const send = channel.sends.find(
      ([id, target]) => id === op.sendDiscriminator && target === op.sendTarget,
    );
    const slot = { "send.level": 2, "send.enabled": 3, "send.tap": 4 }[op.kind];
    if (slot && send) send[slot] = null;
    return rows;
  }
  return {
    native,
    channelField,
    noOpOnTimeout: op.kind === "effect.primary",
    timeoutMs: op.kind === "effect.primary" ? 250 : undefined,
    inspect(before, after, event) {
      const prior = read(before),
        current = read(after);
      const priorRows = mask(before),
        nextRows = mask(after);
      if (
        !reconcilePendingPeers(
          priorRows,
          nextRows,
          pendingPeers,
          seenPeers,
          event,
        ) ||
        !equal(linkGroupsSnapshot(before), linkGroupsSnapshot(after)) ||
        !equal(priorRows, nextRows)
      )
        return "unexpected";
      if (sameValue(current, prior)) return "pending";
      if (sameValue(current, op.value)) return "applied";
      if (
        op.kind === "effect.primary" &&
        typeof current === "number" &&
        Number.isFinite(current) &&
        current >= 0 &&
        current <= 1
      ) {
        const stepTol = primaryStepTolerance(op, after);
        const movedToward = (current - prior) * (op.value - prior) > 0;
        const nearTarget =
          Math.abs(current - op.value) <= Math.max(1e-3, stepTol * 2);
        if (!allowTakeover && (movedToward || nearTarget)) return "applied";
        if (
          allowTakeover &&
          (nearTarget ||
            (movedToward &&
              Math.abs(current - op.value) <= Math.max(0.02, stepTol * 2)))
        )
          return "applied";
      }
      if (
        op.kind === "effect.wet" &&
        !allowTakeover &&
        typeof current === "number" &&
        Number.isFinite(current) &&
        current >= 0 &&
        current <= 1 &&
        (current - prior) * (op.value - prior) > 0 &&
        Math.abs(current - op.value) <= 0.015
      )
        return "applied";
      return allowTakeover ? "intervened" : "unexpected";
    },
  };
}

const SOLO_HISTORY = Symbol("solo history");

export function createActionHistory({
  adapter,
  store,
  getProject,
  commitProject,
  onStatusChange = () => {},
  beginRecording = () => undefined,
  idle = async () => {},
  beforeNavigate = () => {},
  freezePlayback = () => {},
  playbackActive = () => false,
  restoreProject = commitProject,
  storage,
  timeoutMs = 4000,
}) {
  // Ordered list of Action Groups; each group is `{ actions: [...] }`.
  let groups = [],
    cursor = 0,
    active,
    replaying,
    tail = Promise.resolve(),
    generation = 0,
    disposed = false,
    disabled = false,
    binding,
    gesture,
    published = "",
    pendingIdentityBefore,
    pendingDraftBefore,
    capturedGroup,
    persistDirty = false,
    persistTimer = null,
    persistPromise = null;

  const writePersisted = async () => {
    if (!storage) return;
    while (persistDirty) {
      persistDirty = false;
      const state = store.getState();
      const shouldClear = disabled || !groups.length || !state.ready;
      try {
        if (shouldClear) {
          await storage.remove(HISTORY_STORAGE_KEY);
        } else {
          const project = getProject();
          const payload = JSON.stringify({
            version: 1,
            documentName: state.raw?.document?.name ?? null,
            projectId: project?.id ?? null,
            projectSignature: projectHistorySignature(project),
            stateFingerprint: fingerprint(state),
            cursor,
            groups: serializeGroups(groups),
          });
          await storage.set(HISTORY_STORAGE_KEY, payload);
        }
      } catch {
        // Persistence errors must never interfere with live editing or history.
      }
    }
  };

  const startPersist = () => {
    clearTimeout(persistTimer);
    persistTimer = null;
    if (!storage || disposed || !persistDirty || persistPromise) return;
    persistPromise = Promise.resolve()
      .then(writePersisted)
      .finally(() => {
        persistPromise = null;
        if (persistDirty && !disposed) schedulePersist();
      });
  };

  const schedulePersist = () => {
    if (!storage || disposed) return;
    persistDirty = true;
    if (persistPromise) return;
    if (playbackActive()) {
      if (!persistTimer)
        persistTimer = setTimeout(startPersist, 120);
      return;
    }
    startPersist();
  };

  const getStatus = () => ({
    disabled,
    canUndo: !disabled && (cursor > 0 || playbackActive()),
    canRedo: !disabled && cursor < groups.length,
  });

  const notify = () => {
    const status = getStatus(),
      next = JSON.stringify(status);
    if (next === published) return;
    published = next;
    onStatusChange(status);
  };

  const suspend = () => {
    if (disposed || disabled) return;
    disabled = true;
    schedulePersist();
    notify();
  };

  const append = (group, playback) => {
    if (disabled || disposed || !group?.actions?.length) return;
    groups.splice(cursor);
    const previous = groups.at(-1);
    if (playback && previous?.playback === playback) previous.actions.push(...group.actions);
    else groups.push(playback ? {...group, playback} : group);
    cursor = groups.length;
    schedulePersist();
    notify();
  };

  const restoreOperation = async (op, check) => {
    check();
    if (!sameValue(readOperationValue(op, store.getState()), op.value))
      await observe(
        operationExpectation(op),
        () => adapter.execute(op, resolveOperation(op, store.getState())),
        replaying,
        check,
      );
  };

  const restoreSolo = async (entry, to, check) => {
    // Preserve solo values from outside this edit, even if the replay setter
    // changes them as a side effect.
    const desired = new Map(
      [...store.getState().channels].map(([id, channel]) => [id, channel.solo]),
    );
    for (const [id, change] of entry.changes) {
      if (change.before !== change.after) desired.set(id, change[to]);
    }
    const target = entry.op.channel;
    await restoreOperation({ ...entry.op, value: desired.get(target) }, check);
    for (const [channel, value] of desired) {
      if (
        channel !== target &&
        store.getState().channels.get(channel)?.solo !== value
      )
        await restoreOperation({ ...entry.op, channel, value }, check);
    }
    if (
      [...desired].some(([id, value]) => store.getState().channels.get(id)?.solo !== value)
    )
      throw Error("Solo state was not restored");
  };

  const restore = async (entry, to, check) => {
    const undo = to === "before";
    const extras = entry.actions.filter(
      (a) => a.kind === "extra" || a.kind === "solo",
    );
    for (const extra of undo ? extras.reverse() : extras) {
      if (extra.kind === "solo") await restoreSolo(extra, to, check);
      else await restoreOperation({ ...extra.op, value: extra[to] }, check);
    }
    check();
    const skins = entry.actions.filter((a) => a.kind === "skin");
    if (skins.length) {
      let next = getProject();
      let changedId = false;
      for (const skin of undo ? [...skins].reverse() : skins) {
        if (skin.fields?.some((change) => change.key === "id")) changedId = true;
        next = {
          ...applyFields(next, skin.fields, to),
          channels: applyFields(next.channels, skin.channels, to),
          panel: applyFields(next.panel || {}, skin.panel || [], to),
        };
        if (skin.mixer?.length) {
          const appliedMixer = applyFields(next.mixer || {}, skin.mixer, to);
          if (Object.keys(appliedMixer).length) next.mixer = appliedMixer;
          else delete next.mixer;
        }
      }
      restoreProject(next);
      if (changedId) check.syncProjectId?.();
    }
  };

  const stop = store.subscribe(({ before, after, hostEvent }) => {
    if (before.ready && !after.ready) {
      if (after.identityPending) {
        // Transient channel-UUID wait (e.g. AddChannel): hold the pre-gap state.
        pendingIdentityBefore ??= before;
        return;
      }
      // Non-transient gap (connection/revision loss): cancel in-flight ops.
      pendingIdentityBefore = undefined;
      pendingDraftBefore = undefined;
      (active || replaying)?.pending?.cancel(Error("Host state resynchronizing"));
      return;
    }
    if (!before.ready) {
      if (!after.ready || !pendingIdentityBefore) return;
      before = pendingIdentityBefore;
      pendingIdentityBefore = undefined;
    }
    const owner = active || replaying;
    const beforeSnap = snapshot(before),
      afterSnap = snapshot(after),
      a = JSON.stringify(beforeSnap),
      b = JSON.stringify(afterSnap),
      draft = hasPendingEffectIdentity(after);

    if (owner?.pending) {
      if (a !== b || draft || owner.pending.observeExtras)
        owner.pending.receive(after, hostEvent);
      return;
    }

    const evidence = adapter.classifyHistoryEvent?.(hostEvent, before, after);
    if (evidence === "neutral") return;
    if (evidence === "external" || evidence === "ambiguous") {
      suspend();
      return;
    }
    // Wait for provisional effect additions to receive their persistent UUID.
    if (draft) {
      pendingDraftBefore ??= a;
      return;
    }
    const startFp = pendingDraftBefore ?? a;
    pendingDraftBefore = undefined;
    // Ignore non-mutating events (meters, latency, labels, default primaries).
    if (startFp === b) return;
    if (
      !owner &&
      after.raw?.channelControls?.gainLimit === true &&
      clampFingerprintPositiveGains(startFp) === b
    ) {
      for (const group of groups) {
        for (const action of group.actions) {
          if (action.kind !== "native") continue;
          action.before = clampFingerprintPositiveGains(action.before);
          action.after = clampFingerprintPositiveGains(action.after);
          action.path = (action.path || []).map(clampFingerprintPositiveGains);
        }
      }
      schedulePersist();
      return;
    }
    // If an explicit classifier rejected this event (returned undefined/false on a
    // host that provides classifyHistoryEvent), treat it as unverified.
    if (adapter.classifyHistoryEvent && evidence !== "forward") {
      suspend();
      return;
    }
    // Otherwise, the skin owns Ctrl+Z/Y and this settled host change is a forward
    // native edit (e.g. from native menus, ChannelSettings, EffectEditor, or hotkeys).
    if (!owner) {
      const channelChange =
        startFp === a && equal(beforeSnap.linkGroups, afterSnap.linkGroups)
          ? channelHistoryChange(hostEvent, beforeSnap.channels, afterSnap.channels)
          : undefined;
      const group = {
        actions: [
          { kind: "native", before: startFp, after: b, path: [], channelChange },
        ],
      };
      append(group);
      capturedGroup = group;
      queueMicrotask(() => {
        if (capturedGroup === group) capturedGroup = undefined;
      });
    }
  });

  async function observe(expectation, invoke, owner, check) {
    const before = store.getState();
    const beforeFp = fingerprint(before);
    let outcome = "pending",
      timer,
      settle,
      fail;
    const confirmation = new Promise((resolve, reject) => {
      settle = resolve;
      fail = reject;
    });
    confirmation.catch(() => {});
    owner.pending = {
      cancel: fail,
      observeExtras: expectation.native === false,
      receive(after, event) {
        if (outcome === "unexpected") return;
        try {
          const next = expectation.inspect(before, after, event);
          if (next === "intervened") return;
          if (next === "pending" && outcome === "pending") return;
          if (next === "progress" && outcome === "pending") {
            owner.pending.accepted = true;
            return;
          }
          outcome = next === "applied" ? next : "unexpected";
        } catch {
          outcome = "unexpected";
        }
        if (outcome === "applied") {
          owner.pending.accepted = true;
          settle(outcome);
        } else if (owner?.untracked) {
          // Untracked edits (MIDI / external links) prune native history in finally
          // and must never permanently disable skin history on concurrent or quantized events.
          outcome = "applied";
          owner.pending.accepted = true;
          settle(outcome);
        } else {
          suspend();
          fail(Error("History state was not confirmed"));
        }
      },
    };
    try {
      const response = await invoke();
      check();
      if (
        outcome === "pending" &&
        expectation.noop?.(response, before, store.getState())
      )
        return { response, applied: false };
      if (outcome === "pending") {
        const waitMs =
          expectation.timeoutMs !== undefined
            ? Math.min(timeoutMs, expectation.timeoutMs)
            : timeoutMs;
        timer = setTimeout(() => {
          if (expectation.takenOver?.()) {
            outcome = "applied";
            settle(outcome);
            return;
          }
          if (
            (expectation.noOpOnTimeout || owner?.untracked) &&
            store.getState().ready &&
            fingerprint(store.getState()) === beforeFp
          ) {
            outcome = "noop";
            settle(outcome);
            return;
          }
          const error = Error("History state was not confirmed");
          error.timedOut = true;
          fail(error);
        }, waitMs);
      }
      await confirmation;
      check();
      if (outcome === "noop") return { response, applied: false };
      if (outcome !== "applied") throw Error("History state was not confirmed");
      return { response, applied: true };
    } catch (error) {
      // Only suspend if host state actually diverged or mutated unexpectedly;
      // a rejected bridge call before any state change leaves history healthy.
      const stateChanged =
        store.getState().ready &&
        fingerprint(store.getState()) !== beforeFp;
      const shouldSuspend =
        !owner?.untracked &&
        check.current?.() !== false &&
        !expectation.rejected?.(error, outcome) &&
        (outcome === "unexpected" || owner.pending?.accepted || stateChanged);
      if (shouldSuspend) suspend();
      throw error;
    } finally {
      clearTimeout(timer);
      owner.pending = undefined;
    }
  }

  const enqueue = (action) => {
    let projectId = getProject().id;
    const ticket = generation,
      ready = store.getState().ready;
    const check = () => {
      if (
        disposed ||
        !ready ||
        (!store.getState().ready && !store.getState().identityPending) ||
        generation !== ticket ||
        projectId !== getProject().id
      )
        throw Error("Native project changed");
    };
    check.current = () => !disposed && generation === ticket;
    check.syncProjectId = () => {
      if (generation === ticket) projectId = getProject().id;
    };
    const run = async () => {
      check();
      await idle();
      check();
      return action(check);
    };
    const result = tail.catch(() => {}).then(run);
    tail = result;
    return result;
  };

  const playbackBaselines = new WeakMap();
  const navigate = (direction, frozen) =>
    enqueue(async (check) => {
      if (disabled) return;
      const undo = direction === "undo",
        entry = groups[undo ? cursor - 1 : cursor],
        from = undo ? "after" : "before",
        to = undo ? "before" : "after";
      if (!entry) return;
      if (undo && frozen && playbackBaselines.get(frozen) === entry) return;
      beforeNavigate();
      const verify = () => {
        check();
        if (disabled) throw Error("History state was not confirmed");
      };
      verify.current = check.current;
      verify.syncProjectId = check.syncProjectId;
      replaying = {};
      try {
        let linkedStart = -1;
        const completedSteps = [];
        const nativeSteps = entry.actions.filter((a) => a.kind === "native");
        const orderedSteps = undo ? [...nativeSteps].reverse() : nativeSteps;
        const replayNativeStep = async (step, dir) => {
          const stepFrom = dir === "undo" ? "after" : "before";
          const stepTo = dir === "undo" ? "before" : "after";
          if (step[stepFrom] !== fingerprint(store.getState()))
            throw Error("History state was not confirmed");
          if (step[stepFrom] === step[stepTo]) {
            await adapter.bridge.history[dir]();
            verify();
            if (fingerprint(store.getState()) !== step[stepTo])
              throw Error("History state was not confirmed");
            return { splitMid: undefined };
          }
          const path = dir === "undo" ? [...step.path].reverse() : step.path;
          let progress = -1;
          let splitMid;
          await observe(
            {
              inspect(_, after, event) {
                const current = fingerprint(after);
                if (current === step[stepFrom])
                  return progress < 0 ? "pending" : "unexpected";
                if (!authoritative(event)) return "unexpected";
                if (current === step[stepTo])
                  return hasPendingEffectIdentity(after)
                    ? "pending"
                    : "applied";
                const index = path.indexOf(current, Math.max(0, progress));
                if (index < 0) {
                  // Assigning a channel to a mute-linked group executes
                  // ApplyGraphDiff followed immediately by SetMute. If both
                  // arrived in one coalesced host update, undo restores SetMute
                  // first and requires a second native undo for ApplyGraphDiff.
                  if (
                    dir === "undo" &&
                    !hasPendingEffectIdentity(after) &&
                    !step.channelChange?.owned &&
                    !step.path.length &&
                    isLinkGroupMuteSplit(step.before, current, step.after)
                  ) {
                    splitMid = current;
                    return "applied";
                  }
                  // Require a single authoritative update that restored all of
                  // the linked rows together. Individual updates stay separate.
                  if (
                    dir === "undo" &&
                    [
                      "patch",
                      "channel_batch",
                      "effect_batch",
                      "graph_patch",
                      "structure",
                    ].includes(event.type) &&
                    !hasPendingEffectIdentity(after)
                  ) {
                    linkedStart = linkedUndoStart(
                      groups, cursor, step, current,
                    );
                    if (linkedStart >= 0) return "applied";
                  }
                  return "unexpected";
                }
                progress = index;
                return "pending";
              },
            },
            () => adapter.bridge.history[dir](),
            replaying,
            verify,
          );
          return { splitMid };
        };

        let exhaustedNativeUndo = false;
        for (const step of orderedSteps) {
          let splitMid;
          try {
            ({ splitMid } = await replayNativeStep(step, direction));
          } catch (error) {
            const hasPriorNativeUndo =
              completedSteps.length > 0 ||
              groups
                .slice(cursor)
                .some((g) => g.actions.some((a) => a.kind === "native"));
            if (
              undo &&
              error?.timedOut &&
              !disabled &&
              hasPriorNativeUndo &&
              fingerprint(store.getState()) === step.after
            ) {
              exhaustedNativeUndo = true;
              break;
            }
            throw error;
          }
          if (splitMid !== undefined) {
            const secondHalf = {
              kind: "native",
              before: splitMid,
              after: step.after,
              path: [],
            };
            const firstHalf = {
              kind: "native",
              before: step.before,
              after: splitMid,
              path: [],
            };
            completedSteps.push(secondHalf);
            try {
              await replayNativeStep(firstHalf, "undo");
            } catch (error) {
              if (
                error?.timedOut &&
                !disabled &&
                fingerprint(store.getState()) === splitMid
              ) {
                exhaustedNativeUndo = true;
                break;
              }
              throw error;
            }
            completedSteps.push(firstHalf);
            const actionIndex = entry.actions.indexOf(step);
            entry.actions.splice(actionIndex, 1, firstHalf, secondHalf);
          } else {
            completedSteps.push(step);
          }
        }
        if (exhaustedNativeUndo) {
          // Roll back any already-undone substeps of this compound entry so we
          // never leave partial native state behind, then drop the unreachable
          // prefix while preserving all redoable entries above cursor.
          for (const doneStep of [...completedSteps].reverse()) {
            await replayNativeStep(doneStep, "redo");
          }
          verify();
          groups.splice(0, cursor);
          cursor = 0;
          schedulePersist();
          notify();
          return;
        }
        let restored = entry;
        if (linkedStart >= 0) {
          const range = groups.slice(linkedStart, cursor);
          const steps = range.map((group) => group.actions[0]);
          const latest = steps.pop();
          const linked = {
            kind: "native",
            before: steps[0].before,
            after: latest.after,
            path: [
              ...steps.flatMap((step) => [...step.path, step.after]),
              ...latest.path,
            ],
          };
          restored = { actions: [linked, ...range[0].actions.slice(1)] };
        }
        await restore(restored, to, verify);
        verify();
        if (linkedStart >= 0) {
          groups.splice(linkedStart, cursor - linkedStart, restored);
          cursor = linkedStart;
        } else cursor += undo ? -1 : 1;
        schedulePersist();
        notify();
      } catch (error) {
        if (check.current()) suspend();
        throw error;
      } finally {
        replaying = undefined;
      }
    });

  const transact = (work, playback) =>
    enqueue(async (check) => {
      const transaction = (active = {
        playback,
        intervening: [],
        project: { fields: [], channels: [], panel: [], mixer: [] },
        pendingPeers: new Map(),
      });
      const extras = new Map(),
        actions = [];
      let group;

      function prunePendingPeers(state) {
        if (!transaction.pendingPeers.size) return;
        const rows = graph(state);
        for (const [key, peer] of transaction.pendingPeers) {
          const row = rows.find((entry) => entry.id === peer.channel);
          if (!row) {
            transaction.pendingPeers.delete(key);
            continue;
          }
          if (peer.kind === "channel") {
            if (peerMatchesValue(peer, row[peer.field]))
              transaction.pendingPeers.delete(key);
          } else if (peer.kind === "effect") {
            const fx = row.effects.find(([id]) => id === peer.instance);
            if (!fx || fx[peer.slotField] === peer.expected)
              transaction.pendingPeers.delete(key);
          } else if (peer.kind === "effectPrimary") {
            const fx = row.effects.find(([id]) => id === peer.instance);
            const param = fx?.[3]?.find(([id]) => id === peer.parameter);
            if (!fx || (param && sameValue(param[1], peer.expected)))
              transaction.pendingPeers.delete(key);
          } else if (peer.kind === "effectWet") {
            const fx = row.effects.find(([id]) => id === peer.instance);
            if (!fx || sameValue(fx[2], peer.expected))
              transaction.pendingPeers.delete(key);
          }
        }
      }

      function clearSupersededPeers(op, state) {
        if (!transaction.pendingPeers.size) return;
        const rows = graph(state);
        const channel = rows.find((entry) => entry.id === op.channel);
        if (!channel) return;
        const channelField = {
          "channel.gain": "gain",
          "channel.fxBypass": "bypass",
        }[op.kind];
        if (channelField) {
          const linkGroup = channelLink(channel, channelField);
          for (const row of rows) {
            if (
              row.id === op.channel ||
              (linkGroup && channelLink(row, channelField) === linkGroup)
            )
              transaction.pendingPeers.delete(`ch:${row.id}:${channelField}`);
          }
        }
        if (op.kind === "effect.primary") {
          transaction.pendingPeers.delete(
            `fxp:${op.channel}:${op.instance}:${op.parameter}`,
          );
        }
        if (op.kind === "effect.wet") {
          transaction.pendingPeers.delete(
            `fxw:${op.channel}:${op.instance}`,
          );
        }
        if (op.kind === "effect.bypass" || op.kind === "effect.offline") {
          const slotField = op.kind === "effect.bypass" ? 1 : 4;
          transaction.pendingPeers.delete(
            `fx:${op.channel}:${op.instance}:${slotField}`,
          );
          if (channel.slotsLink) {
            const slotIndex = channel.fxSlots.indexOf(op.instance);
            if (slotIndex >= 0) {
              for (const row of rows) {
                if (row.slotsLink !== channel.slotsLink) continue;
                const peerId = row.fxSlots[slotIndex];
                if (peerId)
                  transaction.pendingPeers.delete(
                    `fx:${row.id}:${peerId}:${slotField}`,
                  );
              }
            }
          }
        }
      }

      function recordPendingPeers(op, beforeState, afterState, priorValue) {
        prunePendingPeers(afterState);
        const beforeRows = graph(beforeState);
        const afterRows = graph(afterState);
        const target = beforeRows.find((entry) => entry.id === op.channel);
        if (!target) return;
        if (op.kind === "channel.gain" || op.kind === "channel.fxBypass") {
          const field = op.kind === "channel.gain" ? "gain" : "bypass";
          const linkGroup = channelLink(target, field);
          if (!linkGroup) return;
          for (const peerBefore of beforeRows) {
            if (
              peerBefore.id === op.channel ||
              channelLink(peerBefore, field) !== linkGroup
            )
              continue;
            const peerAfter = afterRows.find(
              (entry) => entry.id === peerBefore.id,
            );
            if (!peerAfter || !sameValue(peerAfter[field], peerBefore[field]))
              continue;
            let expectedValues;
            if (field === "gain") {
              const absTarget = round(op.value);
              let relTarget = round(peerBefore.gain + (op.value - priorValue));
              if (
                afterState.raw?.channelControls?.gainLimit === true &&
                relTarget > 0
              )
                relTarget = 0;
              expectedValues = sameValue(absTarget, relTarget)
                ? [absTarget]
                : [absTarget, relTarget];
            } else {
              expectedValues = [op.value];
            }
            const peer = {
              kind: "channel",
              channel: peerBefore.id,
              field,
              expectedValues,
            };
            if (peerMatchesValue(peer, peerAfter[field])) continue;
            transaction.pendingPeers.set(`ch:${peerBefore.id}:${field}`, peer);
          }
        } else if (
          (op.kind === "effect.bypass" || op.kind === "effect.offline") &&
          target.slotsLink
        ) {
          const slotField = op.kind === "effect.bypass" ? 1 : 4;
          const slotIndex = target.fxSlots.indexOf(op.instance);
          if (slotIndex < 0) return;
          for (const peerBefore of beforeRows) {
            if (
              peerBefore.id === op.channel ||
              peerBefore.slotsLink !== target.slotsLink
            )
              continue;
            const peerId = peerBefore.fxSlots[slotIndex];
            const pFxBefore =
              peerId && peerBefore.effects.find(([id]) => id === peerId);
            const peerAfter = afterRows.find(
              (entry) => entry.id === peerBefore.id,
            );
            const pFxAfter =
              peerId && peerAfter?.effects.find(([id]) => id === peerId);
            if (
              !pFxBefore ||
              !pFxAfter ||
              pFxAfter[slotField] !== pFxBefore[slotField] ||
              pFxAfter[slotField] === op.value
            )
              continue;
            transaction.pendingPeers.set(
              `fx:${peerBefore.id}:${peerId}:${slotField}`,
              {
                kind: "effect",
                channel: peerBefore.id,
                instance: peerId,
                slotField,
                expected: op.value,
              },
            );
          }
        } else if (op.kind === "effect.primary") {
          let current;
          try {
            current = readOperationValue(op, afterState);
          } catch {
            return;
          }
          if (!sameValue(current, op.value)) {
            transaction.pendingPeers.set(
              `fxp:${op.channel}:${op.instance}:${op.parameter}`,
              {
                kind: "effectPrimary",
                channel: op.channel,
                instance: op.instance,
                parameter: op.parameter,
                expected: round(op.value),
                tolerance: Math.max(1e-3, primaryStepTolerance(op, afterState) * 2),
              },
            );
          }
        } else if (op.kind === "effect.wet") {
          let current;
          try {
            current = readOperationValue(op, afterState);
          } catch {
            return;
          }
          if (!sameValue(current, op.value)) {
            transaction.pendingPeers.set(
              `fxw:${op.channel}:${op.instance}`,
              {
                kind: "effectWet",
                channel: op.channel,
                instance: op.instance,
                expected: round(op.value),
                tolerance: 0.015,
              },
            );
          }
        }
      }

      async function closeGroup() {
        if (!group) return;
        const { before, path, channelField } = group;
        group = undefined;
        try {
          await adapter.endEdit();
        } catch (error) {
          if (check.current()) suspend();
          throw error;
        }
        check();
        if (!path.length) return;
        const currentState = store.getState();
        prunePendingPeers(currentState);
        const after = fingerprint(currentState);
        // Net-zero edit groups produce no native history step.
        if (before !== after) {
          const change = channelField
            ? channelFieldChange(
                channelField,
                JSON.parse(before).channels,
                JSON.parse(after).channels,
              )
            : undefined;
          const nativePeers = [...transaction.pendingPeers.values()].filter(
            (peer) => peer.kind === "channel" || peer.kind === "effect",
          );
          const remainingPeers = nativePeers.length ? nativePeers : undefined;
          actions.push({
            kind: "native",
            before,
            after,
            path: path.slice(0, -1),
            channelChange: change && { ...change, owned: true },
            pendingPeers: remainingPeers,
          });
        }
      }

      const edit = {
        check,
        closeNativeGroup: closeGroup,
        async native(expectation, invoke) {
          check();
          if (!group && expectation.native !== false) {
            const before = fingerprint(store.getState());
            try {
              await adapter.beginEdit();
              group = { before, path: [] };
            } catch (error) {
              if (check.current()) suspend();
              throw error;
            }
            check();
          }
          if (disabled && !expectation.waitWhenDisabled) return invoke();
          const result = await observe(expectation, invoke, transaction, check);
          if (expectation.native !== false && result.applied) {
            if (!group.path.length) group.channelField = expectation.channelField;
            else if (group.channelField !== expectation.channelField)
              group.channelField = undefined;
            group.path.push(fingerprint(store.getState()));
          }
          return result.response;
        },
        async operation(op, owned = () => true, takenOver) {
          check();
          const before = store.getState();
          const effectiveOp = clampOperationValue(op, before);
          const prior = readOperationValue(effectiveOp, before);
          if (sameValue(prior, effectiveOp.value)) return;
          const snapped = snapLinearPrimary(effectiveOp, before);
          if (snapped !== undefined && sameValue(prior, snapped)) return;
          prunePendingPeers(before);
          clearSupersededPeers(effectiveOp, before);
          const expectation = operationExpectation(
            effectiveOp,
            undefined,
            transaction.pendingPeers,
            !!takenOver,
          );
          expectation.takenOver = takenOver;
          await edit.native(expectation, () => {
            if (!owned()) throw Error("Playback control was superseded");
            return adapter.execute(
              effectiveOp,
              resolveOperation(effectiveOp, store.getState()),
            );
          });
          if (expectation.native !== false)
            recordPendingPeers(effectiveOp, before, store.getState(), prior);
          if (effectiveOp.kind === "channel.solo") {
            const changes = extras.get(SOLO_HISTORY)?.changes ?? new Map();
            const current = store.getState().channels;
            for (const [id, channel] of before.channels) {
              const after = current.get(id)?.solo;
              if (after !== channel.solo) {
                changes.set(id, {
                  before: changes.get(id)?.before ?? channel.solo,
                  after,
                });
              }
            }
            extras.set(SOLO_HISTORY, { kind: "solo", op: effectiveOp, changes });
          } else if (!expectation.native) {
            const key = operationKey(effectiveOp);
            extras.set(key, {
              op: effectiveOp,
              before: extras.get(key)?.before ?? prior,
              after: readOperationValue(effectiveOp, store.getState()),
            });
          }
        },
        async sendValue(target, field, value) {
          const op = {
            kind: `send.${field}`,
            channel: target.channel,
            sendDiscriminator: target.send,
            sendTarget: target.destination,
            value,
          };
          const read = (state) => {
            const send = state.channels
              .get(target.channel)
              ?.sends.find(
                (s) =>
                  s.discriminator === target.send &&
                  s.targetChannelId === target.destination,
              );
            if (!send) throw Error("Send is missing or its route changed");
            return send[field === "level" ? "levelDb" : field];
          };
          const before = store.getState();
          if (!sameValue(read(before), value)) {
            prunePendingPeers(before);
            await edit.native(
              operationExpectation(op, read, transaction.pendingPeers),
              () => adapter.setSendValue(target, field, value),
            );
          }
        },
        project(update) {
          check();
          const prior = getProject();
          commitProject(update(structuredClone(prior)));
          mergeProject(transaction.project, projectChange(prior, getProject()));
        },
      };

      const recording = beginRecording(
        () => transaction.pending?.accepted || disabled,
      );
      try {
        return await work(edit);
      } finally {
        let recordingError;
        try {
          await closeGroup();
        } finally {
          active = undefined;
          try {
            check();
            recording?.commit(edit);
          } catch (error) {
            recordingError = error;
          } finally {
            recording?.discard();
          }
        }
        check();
        for (const extra of extras.values()) {
          if (extra.kind === "solo") {
            if (
              [...extra.changes.values()].some(({ before, after }) => before !== after)
            )
              actions.push(extra);
          } else if (!sameValue(extra.before, extra.after))
            actions.push({ kind: "extra", ...extra });
        }
        const skin = compactProject(transaction.project);
        if (skin) actions.push({ kind: "skin", ...skin });
        if (actions.length) append({ actions }, playback);
        for (const entry of transaction.intervening)
          append({ actions: [entry.action] }, entry.playback);
        if (recordingError) throw recordingError;
      }
    });

  function beginGesture() {
    gesture?.finish();
    let closed = false,
      wake,
      result;
    const writes = [];
    const group = {
      write(work, key) {
        if (closed) return;
        if (key !== undefined) {
          const index = writes.findIndex((item) => item.key === key);
          if (index >= 0) writes.splice(index, 1);
        }
        writes.push({ key, work });
        result ??= transact(async (edit) => {
          while (!closed || writes.length) {
            if (writes.length) await writes.shift().work(edit);
            else
              await new Promise((resolve) => {
                wake = resolve;
              });
          }
        }).finally(() => {
          closed = true;
          if (gesture === group) gesture = undefined;
        });
        wake?.();
        return result;
      },
      finish() {
        closed = true;
        if (gesture === group) gesture = undefined;
        wake?.();
        return result;
      },
    };
    return (gesture = group);
  }

  function invalidatePending() {
    generation++;
    pendingIdentityBefore = undefined;
    pendingDraftBefore = undefined;
    capturedGroup = undefined;
    (active || replaying)?.pending?.cancel(Error("Native project changed"));
    gesture?.finish();
  }

  function bindDocument(next) {
    if (next === binding) return;
    invalidatePending();
    binding = next;
    groups = [];
    cursor = 0;
    disabled = false;
    schedulePersist();
    notify();
  }

  async function restorePersisted() {
    if (!storage || disposed || disabled || groups.length) return false;
    const state = store.getState();
    if (!state.ready) return false;
    let raw;
    try {
      raw = await storage.get(HISTORY_STORAGE_KEY);
    } catch {
      return false;
    }
    if (typeof raw !== "string" || !raw) return false;
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      storage.remove(HISTORY_STORAGE_KEY).catch(() => {});
      return false;
    }
    const project = getProject();
    const deserialized = deserializeGroups(parsed?.groups);
    const valid =
      parsed?.version === 1 &&
      deserialized !== null &&
      Number.isInteger(parsed.cursor) &&
      parsed.cursor >= 0 &&
      parsed.cursor <= deserialized.length &&
      parsed.documentName === (state.raw?.document?.name ?? null) &&
      parsed.projectId === (project?.id ?? null) &&
      parsed.projectSignature === projectHistorySignature(project) &&
      parsed.stateFingerprint === fingerprint(state);
    if (!valid || disposed || disabled || groups.length) {
      if (!valid) storage.remove(HISTORY_STORAGE_KEY).catch(() => {});
      return false;
    }
    groups = deserialized;
    cursor = parsed.cursor;
    notify();
    return true;
  }

  const runUntracked = (work, options = {}) =>
    enqueue(async (check) => {
      const beforeFp = fingerprint(store.getState());
      const transaction = (active = {
        untracked: true,
        owner: options?.owner,
        intervening: [],
        project: { fields: [], channels: [], panel: [], mixer: [] },
        pendingPeers: new Map(),
      });
      const edit = {
        async operation(op, owned = () => true, takenOver) {
          check();
          const before = store.getState();
          const effectiveOp = clampOperationValue(op, before);
          const prior = readOperationValue(effectiveOp, before);
          if (sameValue(prior, effectiveOp.value)) return;
          const snapped = snapLinearPrimary(effectiveOp, before);
          if (snapped !== undefined && sameValue(prior, snapped)) return;
          const expectation = operationExpectation(
            effectiveOp,
            undefined,
            transaction.pendingPeers,
            !!takenOver,
          );
          expectation.takenOver = takenOver;
          if (disabled) {
            if (!owned()) throw Error("Playback control was superseded");
            return adapter.execute(
              effectiveOp,
              resolveOperation(effectiveOp, store.getState()),
            );
          }
          await observe(
            expectation,
            () => {
              if (!owned()) throw Error("Playback control was superseded");
              return adapter.execute(
                effectiveOp,
                resolveOperation(effectiveOp, store.getState()),
              );
            },
            transaction,
            check,
          );
        },
      };
      try {
        return await work(edit);
      } finally {
        active = undefined;
        const afterFp = fingerprint(store.getState());
        if (beforeFp !== afterFp && !disabled) {
          let changed = false;
          const redoNative = groups
            .slice(cursor)
            .findIndex((g) => g.actions.some((a) => a.kind === "native"));
          if (redoNative >= 0) {
            groups.splice(cursor + redoNative);
            changed = true;
          }
          let lastUndoNative = -1;
          for (let i = cursor - 1; i >= 0; i--) {
            if (groups[i].actions.some((a) => a.kind === "native")) {
              lastUndoNative = i;
              break;
            }
          }
          if (lastUndoNative >= 0) {
            groups.splice(0, lastUndoNative + 1);
            cursor -= lastUndoNative + 1;
            changed = true;
          }
          if (changed) {
            schedulePersist();
            notify();
          }
        }
      }
    });

  return {
    getStatus,
    isOwnedChange: (excludeOwner) =>
      Boolean(replaying || (active && (!excludeOwner || active.owner !== excludeOwner))),
    invalidatePending,
    bindDocument,
    restorePersisted,
    async idle() {
      gesture?.finish();
      await tail.catch(() => {});
      if (persistDirty) startPersist();
      if (persistPromise) await persistPromise;
    },
    recordProject(before, after) {
      if (replaying) return;
      const skin = projectChange(before, after);
      if (!skin) return;
      if (active?.untracked) append({ actions: [{ kind: "skin", ...skin }] });
      else if (active?.playback)
        active.intervening.push({ action: { kind: "skin", ...skin } });
      else if (active) mergeProject(active.project, skin);
      else append({ actions: [{ kind: "skin", ...skin }] });
    },
    recordDerived(before, after) {
      const delta = projectChange(before, after);
      if (!delta) return;
      if (active && !active.untracked) {
        mergeProject(active.project, delta);
      } else if (capturedGroup) {
        let skin = capturedGroup.actions.find((a) => a.kind === "skin");
        if (!skin) {
          skin = { kind: "skin", fields: [], channels: [], panel: [], mixer: [] };
          capturedGroup.actions.push(skin);
        }
        mergeProject(skin, delta);
        schedulePersist();
      }
    },
    recordPlaybackProject(playback, before, after) {
      const skin = projectChange(before, after);
      if (!skin) return;
      const action = { kind: "skin", ...skin };
      if (active?.playback) active.intervening.push({ action, playback });
      else append({ actions: [action] }, playback);
    },
    startPlayback(playback) {
      playbackBaselines.set(playback, groups[cursor - 1]);
    },
    runPlaybackEdit(playback, work) {
      gesture?.finish();
      return transact(work, playback);
    },
    runUntracked(work, options) {
      gesture?.finish();
      return runUntracked(work, options);
    },
    runEdit(work) {
      gesture?.finish();
      return transact(work);
    },
    beginGesture() {
      if (!playbackActive()) return beginGesture();
      // Yield between manual samples so a different control can continue fading.
      const group = {};
      let last;
      return {
        write(work) {return last = transact(work, group);},
        finish() {return last;},
      };
    },
    undo() {
      const frozen = freezePlayback();
      gesture?.finish();
      return navigate("undo", frozen);
    },
    redo() {
      freezePlayback();
      gesture?.finish();
      return navigate("redo");
    },
    clear: () => bindDocument({}),
    dispose() {
      clearTimeout(persistTimer);
      persistTimer = null;
      if (persistDirty && storage) writePersisted();
      disposed = true;
      invalidatePending();
      stop();
      groups = [];
      active = undefined;
    },
  };
}

function mergeProject(delta, next) {
  if (!next) return;
  for (const section of ["fields", "channels", "panel", "mixer"])
    for (const change of next[section] || []) {
      delta[section] ??= [];
      const existing = delta[section].find((field) => field.key === change.key);
      if (existing) existing.after = change.after;
      else delta[section].push(change);
    }
}

function compactProject(delta) {
  const fields = (delta.fields || []).filter(
    ({ before, after }) => !equal(before, after),
  );
  const channels = (delta.channels || []).filter(
    ({ before, after }) => !equal(before, after),
  );
  const panel = (delta.panel || []).filter(
    ({ before, after }) => !equal(before, after),
  );
  const mixer = (delta.mixer || []).filter(
    ({ before, after }) => !equal(before, after),
  );
  return fields.length || channels.length || panel.length || mixer.length
    ? { fields, channels, panel, mixer }
    : undefined;
}
