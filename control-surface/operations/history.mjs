// The skin owns the undo/redo timeline as an ordered list of Action Groups.
// Each Action Group contains one or more actions:
// - "native": an Audcore-managed history step (replayed via bridge.history.undo/redo)
// - "extra": a direct non-history Audcore value (e.g. transport.playing, channel.recording)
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

const IGNORED_PANEL_FIELDS = new Set(["floating", "dockWidth", "mode", "visible"]);
const IGNORED_MIXER_FIELDS = new Set(["fxRatio", "lowerHeight"]);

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

function graph(state) {
  return [...state.channels.values()].map((c) => ({
    id: c.id,
    uuid: c.identity.chain_uuid,
    name: c.identity.name,
    mode: c.identity.channel_mode,
    link: c.identity.link_group,
    muteGroup: c.identity.mute_group,
    recordingGroup: c.identity.recording_group,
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
      e.identity.alias,
    ]),
    sends: c.sends.map((s) => [
      s.discriminator,
      s.targetChannelId,
      round(s.levelDb),
      s.enabled,
      s.tap,
    ]),
  }));
}

const fingerprint = (state) => JSON.stringify(graph(state));
function clampFingerprintPositiveGains(fp) {
  const rows = JSON.parse(fp);
  for (const row of rows) {
    if (typeof row.gain === "number" && row.gain > 0) row.gain = 0;
    if (Array.isArray(row.sends)) {
      for (const s of row.sends) {
        if (typeof s[2] === "number" && s[2] > 0) s[2] = 0;
      }
    }
  }
  return JSON.stringify(rows);
}
const hasPendingEffectIdentity = (state) =>
  [...state.channels.values()].some((c) => c.effectIdentityPending);
const authoritative = (event) =>
  ["channel", "channel_batch", "patch", "order", "primary", "snapshot"].includes(
    event?.type,
  );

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

export function trackOrderExpectation(order) {
  return {
    inspect(before, after) {
      if (fingerprint(before) === fingerprint(after)) return "pending";
      const current = graph(after),
        previous = new Map(graph(before).map((c) => [c.id, c]));
      return equal(
        current,
        order.map((id) => previous.get(id)),
      )
        ? "applied"
        : "unexpected";
    },
  };
}

function muteExpectation(op) {
  const seen = new Set();
  return {
    native: true,
    inspect(before, after, event) {
      const initial = graph(before),
        next = graph(after);
      const targetRow = initial.find((c) => c.id === op.channel);
      const group = targetRow?.muteGroup;
      const linkGroup = targetRow?.link;
      // Audcore's paired mute groups (A1/A2, etc.) are exclusive on unmute.
      const pair = /^([A-Z])([12])$/.exec(group);
      const opposite =
        !op.value && pair ? pair[1] + (pair[2] === "1" ? "2" : "1") : null;
      let remaining = false;
      if (initial.length !== next.length) return "unexpected";
      for (const [i, row] of initial.entries()) {
        const current = next[i];
        const linked =
          (group && row.muteGroup === group) ||
          (linkGroup && row.link === linkGroup);
        const exclusive = opposite && row.muteGroup === opposite;
        const desired =
          row.id === op.channel || linked
            ? op.value
            : exclusive
              ? true
              : row.muted;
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
      if (!equal(initial, next)) return "unexpected";
      if (!seen.size) return "pending";
      return remaining ? "progress" : "applied";
    },
  };
}

function operationExpectation(
  op,
  read = (state) => readOperationValue(op, state),
) {
  if (op.kind === "channel.mute") return muteExpectation(op);
  const native = ![
    "transport.playing",
    "channel.recording",
    "channel.solo",
    "channel.soloSafe",
  ].includes(op.kind);
  function mask(state) {
    const rows = graph(state);
    const channel = rows.find((c) => c.id === op.channel);
    if (!channel) return rows;
    const field = {
      "channel.gain": "gain",
      "channel.phase": "phase",
      "channel.fxBypass": "bypass",
      "channel.hidden": "hidden",
      "channel.name": "name",
    }[op.kind];
    if (field) {
      const linkGroup = channel.link;
      for (const row of rows)
        if (row.id === op.channel || (linkGroup && row.link === linkGroup))
          delete row[field];
    }
    const fx = channel.effects.find(([id]) => id === op.instance);
    if (op.kind === "effect.bypass" && fx) fx[1] = null;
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
    inspect(before, after) {
      const prior = read(before),
        current = read(after);
      if (!equal(mask(before), mask(after))) return "unexpected";
      if (sameValue(current, prior)) return "pending";
      return sameValue(current, op.value) ? "applied" : "unexpected";
    },
  };
}

export function createActionHistory({
  adapter,
  store,
  getProject,
  commitProject,
  onStatusChange = () => {},
  beginRecording = () => undefined,
  idle = async () => {},
  beforeNavigate = () => {},
  restoreProject = commitProject,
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
    capturedGroup;

  const getStatus = () => ({
    disabled,
    canUndo: !disabled && cursor > 0,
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
    notify();
  };

  const append = (group) => {
    if (disabled || disposed || !group?.actions?.length) return;
    groups.splice(cursor);
    groups.push(group);
    if (groups.length > 256) groups.shift();
    cursor = groups.length;
    notify();
  };

  const restore = async (entry, to, check) => {
    const undo = to === "before";
    const extras = entry.actions.filter((a) => a.kind === "extra");
    for (const extra of undo ? [...extras].reverse() : extras) {
      check();
      const op = { ...extra.op, value: extra[to] };
      if (!sameValue(readOperationValue(op, store.getState()), op.value))
        await observe(
          operationExpectation(op),
          () => adapter.execute(op, resolveOperation(op, store.getState())),
          replaying,
          check,
        );
    }
    check();
    const skins = entry.actions.filter((a) => a.kind === "skin");
    if (skins.length) {
      let next = getProject();
      for (const skin of undo ? [...skins].reverse() : skins) {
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
    const a = fingerprint(before),
      b = fingerprint(after),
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
      const group = {
        actions: [{ kind: "native", before: startFp, after: b, path: [] }],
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
      if (outcome === "pending")
        timer = setTimeout(
          () => fail(Error("History state was not confirmed")),
          4000,
        );
      await confirmation;
      check();
      if (outcome !== "applied") throw Error("History state was not confirmed");
      return { response, applied: true };
    } catch (error) {
      // Only suspend if host state actually diverged or mutated unexpectedly;
      // a rejected bridge call before any state change leaves history healthy.
      const stateChanged =
        store.getState().ready &&
        fingerprint(store.getState()) !== beforeFp;
      const shouldSuspend =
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
    const projectId = getProject().id,
      ticket = generation,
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

  const navigate = (direction) =>
    enqueue(async (check) => {
      if (disabled) return;
      const undo = direction === "undo",
        entry = groups[undo ? cursor - 1 : cursor],
        from = undo ? "after" : "before",
        to = undo ? "before" : "after";
      if (!entry) return;
      beforeNavigate();
      const verify = () => {
        check();
        if (disabled) throw Error("History state was not confirmed");
      };
      verify.current = check.current;
      replaying = {};
      try {
        const nativeSteps = entry.actions.filter((a) => a.kind === "native");
        for (const step of undo ? [...nativeSteps].reverse() : nativeSteps) {
          if (step[from] !== fingerprint(store.getState()))
            throw Error("History state was not confirmed");
          if (step[from] === step[to]) {
            await adapter.bridge.history[direction]();
            verify();
            if (fingerprint(store.getState()) !== step[to])
              throw Error("History state was not confirmed");
            continue;
          }
          const path = undo ? [...step.path].reverse() : step.path;
          let progress = -1;
          await observe(
            {
              inspect(_, after, event) {
                const current = fingerprint(after);
                if (current === step[from])
                  return progress < 0 ? "pending" : "unexpected";
                if (!authoritative(event)) return "unexpected";
                if (current === step[to])
                  return hasPendingEffectIdentity(after)
                    ? "pending"
                    : "applied";
                const index = path.indexOf(current, Math.max(0, progress));
                if (index < 0) return "unexpected";
                progress = index;
                return "pending";
              },
            },
            () => adapter.bridge.history[direction](),
            replaying,
            verify,
          );
        }
        await restore(entry, to, verify);
        verify();
        cursor += undo ? -1 : 1;
        notify();
      } catch (error) {
        if (check.current()) suspend();
        throw error;
      } finally {
        replaying = undefined;
      }
    });

  const transact = (work) =>
    enqueue(async (check) => {
      const transaction = (active = {
        project: { fields: [], channels: [], panel: [], mixer: [] },
      });
      const extras = new Map(),
        actions = [];
      let group;

      async function closeGroup() {
        if (!group) return;
        const { before, path } = group;
        group = undefined;
        try {
          await adapter.endEdit();
        } catch (error) {
          if (check.current()) suspend();
          throw error;
        }
        check();
        if (!path.length) return;
        const after = fingerprint(store.getState());
        // Net-zero edit groups produce no native history step.
        if (before !== after)
          actions.push({
            kind: "native",
            before,
            after,
            path: path.slice(0, -1),
          });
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
            group.path.push(fingerprint(store.getState()));
          }
          return result.response;
        },
        async operation(op) {
          check();
          const effectiveOp = clampOperationValue(op, store.getState());
          const prior = readOperationValue(effectiveOp, store.getState());
          if (sameValue(prior, effectiveOp.value)) return;
          const expectation = operationExpectation(effectiveOp);
          await edit.native(expectation, () =>
            adapter.execute(
              effectiveOp,
              resolveOperation(effectiveOp, store.getState()),
            ),
          );
          if (!expectation.native) {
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
          if (!sameValue(read(store.getState()), value))
            await edit.native(operationExpectation(op, read), () =>
              adapter.setSendValue(target, field, value),
            );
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
        for (const extra of extras.values())
          if (!sameValue(extra.before, extra.after))
            actions.push({ kind: "extra", ...extra });
        const skin = compactProject(transaction.project);
        if (skin) actions.push({ kind: "skin", ...skin });
        if (actions.length) append({ actions });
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
    notify();
  }

  return {
    getStatus,
    invalidatePending,
    bindDocument,
    async idle() {
      gesture?.finish();
      await tail.catch(() => {});
    },
    recordProject(before, after) {
      if (replaying) return;
      const skin = projectChange(before, after);
      if (!skin) return;
      if (active) mergeProject(active.project, skin);
      else append({ actions: [{ kind: "skin", ...skin }] });
    },
    recordDerived(before, after) {
      const delta = projectChange(before, after);
      if (!delta) return;
      if (active) {
        mergeProject(active.project, delta);
      } else if (capturedGroup) {
        let skin = capturedGroup.actions.find((a) => a.kind === "skin");
        if (!skin) {
          skin = { kind: "skin", fields: [], channels: [], panel: [], mixer: [] };
          capturedGroup.actions.push(skin);
        }
        mergeProject(skin, delta);
      }
    },
    runEdit(work) {
      gesture?.finish();
      return transact(work);
    },
    beginGesture,
    undo() {
      gesture?.finish();
      return navigate("undo");
    },
    redo() {
      gesture?.finish();
      return navigate("redo");
    },
    clear: () => bindDocument({}),
    dispose() {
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
