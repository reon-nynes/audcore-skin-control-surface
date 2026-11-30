import { createScheduler } from "./scheduler.mjs";
import { supportsRamp } from "./timing.mjs";
import { clampOperationValue } from "../mixer/strip-layout.mjs";
import {
  resolveOperation,
  getOperationDefinitions,
  operationKey,
  readOperationValue,
  diffRecordable,
} from "./catalog.mjs";
export function createExecutor({
  adapter,
  store,
  getProject,
  commitProject,
  actionHistory,
  now = () => performance.now(),
  wakeAfter,
  blocked = () => false,
  onPlaybackChange = () => {},
  onPreview = () => {},
  onError = () => {},
}) {
  let tail = Promise.resolve(),
    generation = 0,
    cancelReason = "Canceled",
    disposed = false;
  let activationSequence = 0;
  const lastAccepted = new Map();
  const expected = new Map();
  const timed = new Set();
  const untrackedSessions = new WeakSet();
  const sameValue = (a, b) => Object.is(a, b) ||
    (typeof a === "number" && typeof b === "number" && Math.abs(a - b) < 1e-4);
  // Audcore rejects wet/primary/bypass changes while an effect is offline.
  // Order bringing an effect online before sibling edits, and taking it offline after.
  function orderEffectOfflineOps(ops, { timed = false } = {}) {
    if (!Array.isArray(ops) || ops.length < 2) return ops;
    const effectKey = (op) =>
      op?.kind?.startsWith("effect.") && op.channel && op.instance
        ? `${op.channel}:${op.instance}`
        : null;
    const offlineState = new Map();
    const maxEnd = new Map();
    for (const op of ops) {
      const key = effectKey(op);
      if (!key) continue;
      if (op.kind === "effect.offline") offlineState.set(key, op.value);
      else {
        const end = (op.delayMs ?? 0) + (op.durationMs ?? 0);
        maxEnd.set(key, Math.max(maxEnd.get(key) ?? 0, end));
      }
    }
    if (!offlineState.size) return ops;
    const copy = ops.map((op) => ({ ...op }));
    const onlineFirst = [];
    const middle = [];
    const offlineLast = [];
    for (const op of copy) {
      const key = effectKey(op);
      if (op.kind === "effect.offline" && op.value === false) {
        onlineFirst.push(op);
      } else if (op.kind === "effect.offline" && op.value === true) {
        if (timed && maxEnd.has(key)) {
          op.delayMs = Math.max(op.delayMs ?? 0, maxEnd.get(key));
        }
        offlineLast.push(op);
      } else {
        if (timed && key && offlineState.get(key) === false) {
          const onlineOp = copy.find(
            (other) =>
              other.kind === "effect.offline" &&
              other.value === false &&
              effectKey(other) === key,
          );
          if (onlineOp) {
            op.delayMs = Math.max(op.delayMs ?? 0, onlineOp.delayMs ?? 0);
          }
        }
        middle.push(op);
      }
    }
    return [...onlineFirst, ...middle, ...offlineLast];
  }
  async function write(op, edit, owned = () => true) {
    if (!owned()) return;
    const ticket = generation;
    const state = store.getState();
    const key = operationKey(op);
    const effective = clampOperationValue(op, state);
    const flight = { value: effective.value };
    expected.set(key, flight);
    try {
      let guard = () => generation === ticket && !blocked() && owned();
      while (guard()) {
        const next = { ...effective, value: flight.value };
        onPreview(next);
        if (edit) await edit.operation(next, guard, () => flight.manual !== undefined);
        else await adapter.execute(next, resolveOperation(next, store.getState()));
        if (generation !== ticket || flight.manual === undefined) break;
        const current = readOperationValue(next, store.getState());
        if (sameValue(current, flight.manual)) break;
        // An already dispatched write landed after a native manual move.
        flight.value = flight.manual;
        flight.manual = undefined;
        guard = () => generation === ticket && !blocked() && store.getState().ready;
      }
    } finally {
      if (expected.get(key) === flight) expected.delete(key);
    }
  }
  const scheduler = createScheduler({
    now,
    wakeAfter,
    read: (op) => readOperationValue(op, store.getState()),
    runBatch: (session, run) => {
      const work = (edit) => run((op, owned) => write(op, edit, owned));
      if (untrackedSessions.has(session)) {
        return actionHistory?.runUntracked
          ? actionHistory.runUntracked(work)
          : tail.catch(() => {}).then(() => work());
      }
      return actionHistory
        ? actionHistory.runPlaybackEdit(session, work)
        : tail.catch(() => {}).then(() => work());
    },
  });
  const cancel = (reason) => {
    generation++;
    lastAccepted.clear();
    expected.clear();
    cancelReason = reason || "Canceled";
    scheduler.cancelAll(cancelReason);
  };
  const primaryStepTol = (change, state) => {
    if (change.kind !== "effect.primary") return 0;
    const fx = state.channels
      .get(change.target?.channel)
      ?.effects.find((e) => e.instance === change.target?.instance);
    const meta = fx?.primaries.find(
      (p) => p.id === change.target?.parameter,
    )?.metadata;
    if (!meta) return 0;
    if (meta.step > 0 && meta.maximum > meta.minimum)
      return Math.min(1, meta.step / (meta.maximum - meta.minimum));
    if (meta.step_count > 0) return Math.min(1, 1 / meta.step_count);
    return 0;
  };
  const unsubscribe = store.subscribe(({ before, after }) => {
    if (!after.ready || before.epoch !== after.epoch)
      cancel("Audcore project or state changed");
    else if (scheduler.active || expected.size) {
      for (const change of diffRecordable(before, after)) {
        const flight = expected.get(change.key);
        if (flight && sameValue(flight.value, change.after)) continue;
        if (
          flight &&
          change.kind === "effect.primary" &&
          typeof change.after === "number" &&
          typeof flight.value === "number"
        ) {
          const tol = Math.max(1e-3, primaryStepTol(change, after) * 2);
          if (Math.abs(flight.value - change.after) <= tol) continue;
        }
        if (flight) flight.manual = change.after;
        if (!scheduler.watching(change.key)) continue;
        scheduler.takeManual(change.key);
      }
    }
  });
  function play(collection, buttonId, side, options = {}) {
      const trackHistory = options.trackHistory !== false;
      const sequence = ++activationSequence;
      const accept = () => {
        if (side !== undefined && (lastAccepted.get(buttonId) ?? 0) < sequence)
          lastAccepted.set(buttonId,sequence);
      };
      const shouldLatch = () => side === undefined || lastAccepted.get(buttonId) === sequence;
      const desired = current => side === undefined ? !current.state : side === "on";
      const findOwner = project => project[collection]?.find(b => b.id === buttonId);
      const latch = (project, state) => ({
        ...project, [collection]: project[collection].map(b => b.id === buttonId ? {...b,state} : b),
      });
      const project = getProject(),
        button = structuredClone(
          findOwner(project),
        );
      const projectId = project.id,
        epoch = store.getState().epoch,
        ticket = generation;
      const check = () => {
        if (
          disposed || blocked() ||
          ticket !== generation ||
          getProject().id !== projectId ||
          store.getState().epoch !== epoch ||
          !store.getState().ready ||
          (side !== undefined && !findOwner(getProject()))
        )
          throw Error(cancelReason);
      };
      const ops =
        button?.type === "toggle"
          ? desired(button)
            ? button.on
            : button.off
          : button?.actions;
      if (
        ops &&
        (scheduler.active ||
          ops.some((op) => op.delayMs > 0 || op.durationMs > 0))
      ) {
        try {
          check();
          const state = store.getState();
          const available = getOperationDefinitions(adapter.capabilities);
          for (const op of ops) {
            if (!available.some((d) => d.kind === op.kind))
              throw Error("Operation unavailable: " + op.kind);
            resolveOperation(op, state);
            if (!supportsRamp(op, state)) op.durationMs = 0;
          }
          accept();
          const orderedOps = orderEffectOfflineOps(ops, { timed: true });
          if (!trackHistory) {
            untrackedSessions.add(scheduler.untrackedSession);
          } else if (!scheduler.trackedActive) {
            actionHistory?.startPlayback?.(scheduler.session);
          }
          if (button.type === "toggle" && shouldLatch()) {
            const next = latch(project, desired(button));
            commitProject(next);
            if (trackHistory) {
              actionHistory?.recordPlaybackProject(
                scheduler.session,
                project,
                next,
              );
            }
          }
          const result = scheduler
            .start(orderedOps, now(), {
              untracked: !trackHistory,
              ownerId: buttonId,
            })
            .catch((error) => {
              onError(error);
              throw error;
            });
          timed.add(result);
          onPlaybackChange();
          const finish = () => {
            timed.delete(result);
            onPlaybackChange();
          };
          result.then(
            finish,
            finish,
          );
          return result;
        } catch (error) {
          onError(error);
          return Promise.reject(error);
        }
      }
      const run = async (edit) => {
        let applied = 0,
          total = 0,
          unknown = 0,
          opened = false;
        try {
          check();
          if (!button) throw Error("Button is missing");
          const current = findOwner(getProject());
          if (!current) throw Error("Button is missing");
          const nextState = desired(current);
          const ops =
            button.type === "toggle"
              ? nextState
                ? button.on
                : button.off
              : button.actions;
          total = ops.length;
          for (const op of ops) {
            if (
              !getOperationDefinitions(adapter.capabilities).some(
                (d) => d.kind === op.kind,
              )
            )
              throw Error(`Operation unavailable in this host: ${op.kind}`);
            resolveOperation(op, store.getState());
          }
          accept();
          const orderedOps = orderEffectOfflineOps(ops);
          if (!edit && trackHistory) {
            await adapter.beginEdit?.();
            opened = true;
          }
          for (const op of orderedOps) {
            check();
            unknown = 1;
            await write(op, edit);
            unknown = 0;
            applied++;
          }
          check();
          if (button.type === "toggle" && shouldLatch()) {
            if (edit?.project && trackHistory) edit.project(p => latch(p,nextState));
            else commitProject(latch(getProject(),nextState));
          }
          return { applied, total };
        } catch (cause) {
          const error = new Error(
            `${cause.message} (${applied}/${total} accepted${unknown ? ", last command outcome unknown" : ""})`,
            { cause },
          );
          Object.assign(error, {
            applied,
            total,
            unknown,
            skipped: Math.max(0, total - applied - unknown),
          });
          onError(error);
          throw error;
        } finally {
          try {
            if (opened) await adapter.endEdit?.();
          } catch (error) {
            onError(error);
            throw error;
          }
        }
      };
      const result = !trackHistory
        ? actionHistory?.runUntracked
          ? actionHistory.runUntracked(run)
          : tail.catch(() => {}).then(() => run())
        : actionHistory
          ? actionHistory.runEdit(run)
          : tail.catch(() => {}).then(() => run());
      tail = result;
      return result;
  }
  return {
    press: (id, options) => play("buttons", id, undefined, options),
    activateLink(id, side) {
      if (!["on","off"].includes(side)) return Promise.reject(Error("Invalid link side"));
      return play("linkGroups",id,side);
    },
    cancel,
    cancelButton(id) {
      if (!id) return;
      lastAccepted.delete(id);
      scheduler.cancelOwner(id);
    },
    takeManual: (op) => scheduler.takeManual(operationKey(op)),
    get playing() {
      return scheduler.active;
    },
    freeze: () => scheduler.freeze(),
    idle: () => Promise.allSettled([tail, ...timed]),
    dispose() {
      disposed = true;
      cancel("Surface closed");
      unsubscribe();
    },
  };
}
