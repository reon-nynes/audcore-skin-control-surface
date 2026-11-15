export function createProjectCommands({
  document,
  flush,
  load,
  onBusy = () => {},
}) {
  let active;
  return {
    flush: () => flush(),
    get busy() {
      return !!active;
    },
    run(kind) {
      if (active) return active;
      if (!["new", "open", "save"].includes(kind))
        return Promise.reject(Error("Unknown project action"));
      onBusy(true, kind);
      active = (async () => {
        await flush(kind);
        await document[kind]();
        if (kind !== "save") await load();
      })().finally(() => {
        active = undefined;
        onBusy(false, kind);
      });
      return active;
    },
  };
}
