export function createEpochGuard(store) {
  let generation = 0,
    disposed = false;
  const stop = store.subscribe(({ before, after }) => {
    if (!after.ready || before.epoch !== after.epoch) generation++;
  });
  return {
    capture() {
      const { epoch, ready } = store.getState(),
        ticket = generation;
      return () =>
        !disposed &&
        ready &&
        store.getState().ready &&
        store.getState().epoch === epoch &&
        ticket === generation;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      generation++;
      stop();
    },
  };
}
export function createHostStore(
  adapter,
  { onError = (error) => globalThis.reportError?.(error) } = {},
) {
  let state = {
    ready: false,
    revision: 0,
    epoch: 0,
    channels: new Map(),
    playing: false,
    display: {},
    raw: null,
  };
  let started,
    stopHost,
    stopped = false,
    resyncing = false;
  const listeners = new Set();
  function publish(next, reason, error, hostEvent) {
    const before = state;
    state = next;
    for (const listener of listeners) {
      try {
        listener({ before, after: state, reason, error, hostEvent });
      } catch (failure) {
        onError(failure);
      }
    }
  }
  function suspend(error) {
    if (resyncing) return;
    resyncing = true;
    publish({ ...state, ready: false }, "gap", error);
    try {
      Promise.resolve(adapter.resync()).catch((e) =>
        publish({ ...state, ready: false }, "gap", e),
      );
    } catch (e) {
      publish({ ...state, ready: false }, "gap", e);
    }
  }
  function isSameDocumentSnapshot(event, raw) {
    if (
      event.type !== "snapshot" ||
      !state.ready ||
      resyncing ||
      event.documentLoaded === true ||
      event.revision !== state.revision + 1
    )
      return false;
    const prevDoc = state.raw?.document;
    const nextDoc = raw?.document;
    if (
      (prevDoc?.name ?? null) !== (nextDoc?.name ?? null) ||
      (prevDoc?.path ?? null) !== (nextDoc?.path ?? null) ||
      (prevDoc?.id ?? null) !== (nextDoc?.id ?? null)
    )
      return false;
    const prevChannels = state.raw?.channels || [];
    const nextChannels = raw?.channels || [];
    if (!prevChannels.length && !nextChannels.length) return true;
    const prevUuids = new Set(
      prevChannels.map((c) => c?.chain_uuid).filter(Boolean),
    );
    return nextChannels.some((c) => c?.chain_uuid && prevUuids.has(c.chain_uuid));
  }
  function receive(event) {
    if (stopped || !event || event.revision <= state.revision) return;
    if (
      event.type !== "snapshot" &&
      ((!state.ready && !state.identityPending) ||
        event.revision !== state.revision + 1)
    ) {
      suspend(Error("Host state is being resynchronized"));
      return;
    }
    let raw;
    try {
      raw = adapter.readEvent(event, state.raw);
      const snapshot = event.type === "snapshot";
      const continuitySnapshot = snapshot && isSameDocumentSnapshot(event, raw);
      const boundarySnapshot = snapshot && !continuitySnapshot;
      const next = adapter.normalize(
        raw,
        event.revision,
        state.epoch + (boundarySnapshot ? 1 : 0),
      );
      resyncing = false;
      publish(next, boundarySnapshot ? "snapshot" : "change", undefined, event);
    } catch (error) {
      if (error.transient && raw) {
        const firstPending = !state.identityPending;
        publish(
          {
            ...state,
            raw,
            revision: event.revision,
            epoch: state.epoch + (event.type === "snapshot" ? 1 : 0),
            ready: false,
            identityPending: true,
          },
          "gap",
          error,
        );
        if (event.type === "snapshot") resyncing = false;
        else if (firstPending && !resyncing) {
          resyncing = true;
          Promise.resolve(adapter.resync()).catch((failure) =>
            onError(failure),
          );
        }
        return;
      }
      suspend(error);
    }
  }
  return {
    start() {
      return (started ??= Promise.resolve(adapter.subscribe(receive)).then(
        (stop) => {
          if (stopped) stop();
          else stopHost = stop;
        },
      ));
    },
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    stop() {
      if (stopped) return;
      stopped = true;
      stopHost?.();
      listeners.clear();
    },
  };
}
