// Audcore owns graph history, not embedded surface data. Track surface changes
// alongside native transitions so gaps and button latches can be replayed with them.
import {
  operationKey,
  readOperationValue,
  resolveOperation,
} from "./catalog.mjs";
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function changedFields(before, after) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((key) => !equal(before[key], after[key]))
    .map((key) => ({ key, before: before[key], after: after[key] }));
}
function projectChange(before, after) {
  const fields = changedFields(before, after).filter(
    ({ key }) => key !== "channels",
  );
  const channels = changedFields(before.channels, after.channels);
  return fields.length || channels.length ? { fields, channels } : undefined;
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
    source: c.identity.source_uuid,
    icon: c.identity.icon,
    color: c.identity.color,
    muted: c.muted,
    gain: c.gainDb,
    hidden: c.hidden,
    solo: c.solo,
    safe: c.soloSafe,
    phase: c.phase,
    bypass: c.fxBypass,
    ignoreLatency: c.identity.ignore_latency,
    right: c.alignRight,
    inputs: c.identity.inputs,
    effects: c.effects.map((e) => [
      e.instance,
      e.bypass,
      e.wet,
      e.primaries?.map((p) => [p.id, p.normalized]),
    ]),
    sends: c.sends.map((s) => [
      s.discriminator,
      s.targetChannelId,
      s.levelDb,
      s.enabled,
      s.tap,
    ]),
  }));
}
const fingerprint = (state) => JSON.stringify(graph(state));
const authoritative = (event) =>
  ["channel", "channel_batch", "patch", "order", "primary"].includes(
    event?.type,
  );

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
        return "unexpected";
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

// An expectation may ignore only the precise field the command owns.
function operationExpectation(
  op,
  read = (state) => readOperationValue(op, state),
) {
  const native = !["transport.playing", "channel.recording"].includes(op.kind);
  function mask(state) {
    const rows = graph(state);
    const channel = rows.find((c) => c.id === op.channel);
    if (!channel) return rows;
    const field = {
      "channel.gain": "gain",
      "channel.mute": "muted",
      "channel.solo": "solo",
      "channel.soloSafe": "safe",
      "channel.phase": "phase",
      "channel.fxBypass": "bypass",
      "channel.hidden": "hidden",
      "channel.name": "name",
    }[op.kind];
    if (field) delete channel[field];
    const fx = channel.effects.find(([id]) => id === op.instance);
    if (op.kind === "effect.bypass" && fx) fx[1] = null;
    if (op.kind === "effect.wet" && fx) fx[2] = null;
    if (op.kind === "effect.primary" && fx)
      fx[3] = fx[3]?.map(([id, value]) => [
        id,
        id === op.parameter ? null : value,
      ]);
    const send = channel.sends.find(
      ([id, target]) => id === op.sendDiscriminator && target === op.sendTarget,
    );
    const slot = { "send.level": 2, "send.enabled": 3, "send.tap": 4 }[op.kind];
    if (slot && send) send[slot] = null;
    return rows;
  }
  return {
    native,
    netZero: op.kind === "channel.gain",
    inspect(before, after) {
      const prior = read(before),
        current = read(after);
      if (!equal(mask(before), mask(after))) return "unexpected";
      if (current === prior) return "pending";
      return (
        typeof current === "number" && typeof op.value === "number"
          ? Math.abs(current - op.value) < 0.0001
          : current === op.value
      )
        ? "applied"
        : "unexpected";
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
  let entries = [],
    cursor = 0,
    active,
    replaying,
    tail = Promise.resolve(),
    generation = 0,
    disposed = false,
    disabled = false,
    binding,
    gesture,
    published = "";
  const getStatus = () => ({
    disabled,
    canUndo: !disabled && cursor > 0,
    canRedo: !disabled && cursor < entries.length,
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
  const append = (entry) => {
    if (disabled || disposed) return;
    entries.splice(cursor);
    entries.push(entry);
    if (entries.length > 256) entries.shift();
    cursor = entries.length;
    notify();
  };
  const restore = async (entry, to, check) => {
    for (const extra of entry.extras || []) {
      check();
      const op = { ...extra.op, value: extra[to] };
      if (readOperationValue(op, store.getState()) !== op.value)
        await observe(
          operationExpectation(op),
          () => adapter.execute(op, resolveOperation(op, store.getState())),
          replaying,
          check,
        );
    }
    check();
    if (entry.project) {
      const p = getProject();
      restoreProject({
        ...applyFields(p, entry.project.fields, to),
        channels: applyFields(p.channels, entry.project.channels, to),
      });
    }
  };
  const stop = store.subscribe(({ before, after, hostEvent }) => {
    if (!before.ready) return;
    if (!after.ready || before.epoch !== after.epoch) {
      suspend();
      (active || replaying)?.pending?.cancel(Error("Native project changed"));
      return;
    }
    const a = fingerprint(before),
      b = fingerprint(after);
    const owner = active || replaying;
    const draft = [...after.channels.values()].some(
      (c) => c.effectIdentityPending,
    );
    const graphPatch =
      hostEvent?.type === "patch" &&
      ["channels", "graph", "primary"].some((key) =>
        Object.hasOwn(hostEvent.changes || {}, key),
      );
    const candidate = a !== b || graphPatch || draft;
    if (owner?.pending && (candidate || owner.pending.observeExtras)) {
      owner.pending.receive(after, hostEvent);
      return;
    }
    const evidence = adapter.classifyHistoryEvent?.(hostEvent, before, after);
    if (evidence === "neutral") return;
    if (!candidate) return;
    if (!owner && evidence === "forward" && a !== b)
      append({ before: a, after: b, native: true });
    else suspend();
  });
  async function observe(expectation, invoke, owner, check) {
    const before = store.getState();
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
      if (
        check.current?.() !== false &&
        !expectation.rejected?.(error, outcome)
      )
        suspend();
      throw error;
    } finally {
      clearTimeout(timer);
      owner.pending = undefined;
    }
  }
  const enqueue = (action) => {
    const epoch = store.getState().epoch,
      projectId = getProject().id,
      ticket = generation,
      ready = store.getState().ready;
    const check = () => {
      if (
        disposed ||
        !ready ||
        !store.getState().ready ||
        generation !== ticket ||
        epoch !== store.getState().epoch ||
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
      const entry = entries[direction === "undo" ? cursor - 1 : cursor],
        from = direction === "undo" ? "after" : "before",
        to = direction === "undo" ? "before" : "after";
      if (!entry) return;
      beforeNavigate();
      const verify = () => {
        check();
        if (disabled) throw Error("History state was not confirmed");
      };
      verify.current = check.current;
      replaying = {};
      try {
        if (entry.native) {
          if (entry[from] !== fingerprint(store.getState()))
            throw Error("History state was not confirmed");
          const path =
            direction === "undo"
              ? [...(entry.path || [])].reverse()
              : entry.path || [];
          let progress = -1;
          await observe(
            {
              inspect(_, after, event) {
                const current = fingerprint(after);
                if (current === entry[from] && current !== entry[to])
                  return progress < 0 ? "pending" : "unexpected";
                if (!authoritative(event)) return "unexpected";
                if (current === entry[to]) return "applied";
                const step = path.indexOf(current, Math.max(0, progress));
                if (step < 0) return "unexpected";
                progress = step;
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
        cursor += direction === "undo" ? -1 : 1;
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
      const transaction = (active = { project: { fields: [], channels: [] } });
      const before = fingerprint(store.getState()),
        extras = new Map(),
        path = [];
      let opened = false,
        native = false,
        netZeroKnown = true;
      const edit = {
        check,
        async native(expectation, invoke) {
          check();
          if (!opened && expectation.native !== false) {
            try {
              await adapter.beginEdit();
              opened = true;
            } catch (error) {
              if (check.current()) suspend();
              throw error;
            }
            check();
          }
          if (disabled && !expectation.waitWhenDisabled) return invoke();
          const result = await observe(expectation, invoke, transaction, check);
          if (expectation.native !== false && result.applied) {
            native = true;
            netZeroKnown &&= expectation.netZero === true;
            path.push(fingerprint(store.getState()));
          }
          return result.response;
        },
        async operation(op) {
          check();
          const prior = readOperationValue(op, store.getState());
          if (prior === op.value) return;
          const expectation = operationExpectation(op);
          await edit.native(expectation, () =>
            adapter.execute(op, resolveOperation(op, store.getState())),
          );
          if (!expectation.native) {
            const key = operationKey(op);
            extras.set(key, {
              op,
              before: extras.get(key)?.before ?? prior,
              after: readOperationValue(op, store.getState()),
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
          if (read(store.getState()) !== value)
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
          // Keep the old close ahead of any new begin on this same queue.
          if (opened) await adapter.endEdit();
        } catch (error) {
          if (check.current()) suspend();
          throw error;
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
        const after = fingerprint(store.getState());
        const project = compactProject(transaction.project);
        const values = [...extras.values()].filter((e) => e.before !== e.after);
        // Without a native step count this case cannot be replayed safely.
        if (native && before === after) {
          if (!netZeroKnown) suspend();
          native = false;
        }
        if (native || project || values.length)
          append({
            before,
            after,
            native,
            project,
            extras: values,
            path: path.slice(0, -1),
          });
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
      write(work) {
        if (closed) return;
        writes.push(work);
        result ??= transact(async (edit) => {
          while (!closed || writes.length) {
            if (writes.length) await writes.shift()(edit);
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
    (active || replaying)?.pending?.cancel(Error("Native project changed"));
    gesture?.finish();
  }
  function bindDocument(next) {
    if (next === binding) return;
    invalidatePending();
    binding = next;
    entries = [];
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
      if (replaying) {
        suspend();
        return;
      }
      const project = projectChange(before, after);
      if (project) append({ project });
    },
    recordDerived(before, after) {
      if (active?.pending)
        mergeProject(active.project, projectChange(before, after));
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
      entries = [];
      active = undefined;
    },
  };
}

function mergeProject(delta, next) {
  if (!next) return;
  for (const section of ["fields", "channels"])
    for (const change of next[section]) {
      const existing = delta[section].find((field) => field.key === change.key);
      if (existing) existing.after = change.after;
      else delta[section].push(change);
    }
}

function compactProject(delta) {
  const fields = delta.fields.filter(
    ({ before, after }) => !equal(before, after),
  );
  const channels = delta.channels.filter(
    ({ before, after }) => !equal(before, after),
  );
  return fields.length || channels.length ? { fields, channels } : undefined;
}
