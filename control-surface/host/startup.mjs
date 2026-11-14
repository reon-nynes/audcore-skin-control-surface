export function createResourceScope(onError = () => {}) {
  const disposers = new Set();
  let closed = false;
  function release(dispose) {
    try {
      Promise.resolve(dispose()).catch(onError);
    } catch (error) {
      onError(error);
    }
  }
  return {
    async add(resource) {
      const dispose = await resource;
      if (typeof dispose !== "function")
        throw Error("Host subscription did not return a disposer");
      if (closed) release(dispose);
      else disposers.add(dispose);
      return dispose;
    },
    dispose() {
      if (closed) return;
      closed = true;
      for (const dispose of disposers) release(dispose);
      disposers.clear();
    },
  };
}
export async function startSurface({ adapter, store, renderFirstFrame }) {
  let stopped = false,
    unlisten;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    unlisten?.();
    store.stop();
  };
  try {
    const cover = adapter.window.requiresStartup?.();
    if (cover) await adapter.window.showUnderCover();
    await store.start();
    if (!store.getState().ready)
      await new Promise((resolve) => {
        unlisten = store.subscribe(({ after }) => {
          if (after.ready) {
            unlisten();
            resolve();
          }
        });
      });
    await renderFirstFrame();
    if (cover) await adapter.window.presentFrame();
    return stop;
  } catch (error) {
    stop();
    adapter.window.startupFailed?.();
    throw error;
  }
}
