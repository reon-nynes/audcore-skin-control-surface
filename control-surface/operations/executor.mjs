import { resolveOperation, getOperationDefinitions } from "./catalog.mjs";
export function createExecutor({
  adapter,
  store,
  getProject,
  commitProject,
  actionHistory,
  onError = () => {},
}) {
  let tail = Promise.resolve(),
    generation = 0,
    cancelReason = "Canceled",
    disposed = false;
  const cancel = (reason) => {
    generation++;
    cancelReason = reason || "Canceled";
  };
  const unsubscribe = store.subscribe(({ before, after }) => {
    if (!after.ready || before.epoch !== after.epoch)
      cancel("Audcore project or state changed");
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
    idle: () => tail.catch(() => {}),
    dispose() {
      disposed = true;
      cancel("Surface closed");
      unsubscribe();
    },
  };
}
