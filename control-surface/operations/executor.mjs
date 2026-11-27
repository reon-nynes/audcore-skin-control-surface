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
  onError = () => {},
}) {
  let tail = Promise.resolve(),
    generation = 0,
    cancelReason = "Canceled",
    disposed = false;
  const expected = new Map();
  const timed = new Set();
  const scheduler = createScheduler({
    now,
    wakeAfter,
    read: (op) => readOperationValue(op, store.getState()),
    runBatch: (session, run) => {
      const work = (edit) =>
        run(async (op, owned) => {
          if (!owned()) return;
          const state = store.getState();
          const target = resolveOperation(op, state);
          const effective = clampOperationValue(op, state);
          const key = operationKey(op);
          expected.set(key, effective.value);
          try {
            if (edit) await edit.operation(effective, owned);
            else if (owned()) await adapter.execute(effective, target);
          } finally {
            expected.delete(key);
          }
        });
      return actionHistory
        ? actionHistory.runPlaybackEdit(session, work)
        : work();
    },
  });
  const cancel = (reason) => {
    generation++;
    cancelReason = reason || "Canceled";
    scheduler.cancelAll(cancelReason);
  };
  const unsubscribe = store.subscribe(({ before, after }) => {
    if (!after.ready || before.epoch !== after.epoch)
      cancel("Audcore project or state changed");
    else if (scheduler.active) {
      for (const change of diffRecordable(before, after)) {
        if (!scheduler.watching(change.key)) continue;
        const value = expected.get(change.key);
        if (
          Object.is(value, change.after) ||
          (typeof value === "number" && Math.abs(value - change.after) < 1e-4)
        )
          continue;
        scheduler.takeManual(change.key);
      }
    }
  });
  return {
    press(buttonId) {
      const project = getProject(),
        button = structuredClone(
          project.buttons.find((b) => b.id === buttonId),
        );
      const projectId = project.id,
        epoch = store.getState().epoch,
        ticket = generation;
      const check = () => {
        if (
          disposed ||
          ticket !== generation ||
          getProject().id !== projectId ||
          store.getState().epoch !== epoch ||
          !store.getState().ready
        )
          throw Error(cancelReason);
      };
      const ops =
        button?.type === "toggle"
          ? button.state
            ? button.off
            : button.on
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
          if (button.type === "toggle") {
            const next = {
              ...project,
              buttons: project.buttons.map((b) =>
                b.id === buttonId ? { ...b, state: !button.state } : b,
              ),
            };
            commitProject(next);
            actionHistory?.recordPlaybackProject(
              scheduler.session,
              project,
              next,
            );
          }
          const result = scheduler.start(ops, now()).catch((error) => {
            onError(error);
            throw error;
          });
          timed.add(result);
          result.then(
            () => timed.delete(result),
            () => timed.delete(result),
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
          const current = getProject().buttons.find((b) => b.id === buttonId);
          if (!current) throw Error("Button is missing");
          const nextState = !current.state;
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
          if (!edit) {
            await adapter.beginEdit?.();
            opened = true;
          }
          for (const op of ops) {
            check();
            const target = resolveOperation(op, store.getState());
            unknown = 1;
            if (edit) await edit.operation(op);
            else await adapter.execute(op, target);
            unknown = 0;
            applied++;
          }
          check();
          if (button.type === "toggle") {
            const latch = (project) => ({
              ...project,
              buttons: project.buttons.map((b) =>
                b.id === buttonId ? { ...b, state: nextState } : b,
              ),
            });
            if (edit) edit.project(latch);
            else commitProject(latch(getProject()));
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
      const result = actionHistory
        ? actionHistory.runEdit(run)
        : tail.catch(() => {}).then(() => run());
      tail = result;
      return result;
    },
    cancel,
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
