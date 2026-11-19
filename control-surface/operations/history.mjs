// Audcore owns graph history, not embedded surface data. Track surface changes
// alongside native transitions so gaps and button latches can be replayed with them.
import { readOperationValue, resolveOperation } from "./catalog.mjs";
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
function fingerprint(state) {
  return JSON.stringify(
    [...state.channels.values()].map((c) => ({
      id: c.id,
      uuid: c.identity.chain_uuid,
      name: c.identity.name,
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
    })),
  );
}
export function createActionHistory({
  adapter,
  store,
  getProject,
  commitProject,
  onError = () => {},
  idle = async () => {},
  beforeNavigate = () => {},
  restoreProject = commitProject,
}) {
  let entries = [],
    cursor = 0,
    nativeRedoDiscarded = false,
    active,
    replaying = false,
    tail = Promise.resolve(),
    generation = 0,
    disposed = false;
  const latch = (id, state) => {
    const p = getProject();
    if (!p.buttons.some((b) => b.id === id && b.type === "toggle")) return;
    commitProject({
      ...p,
      buttons: p.buttons.map((b) => (b.id === id ? { ...b, state } : b)),
    });
  };
  const append = (entry) => {
    if (entries.splice(cursor).some((entry) => entry.native))
      nativeRedoDiscarded = true;
    entries.push(entry);
    if (entries.length > 256) entries.shift();
    cursor = entries.length;
  };
  const restore = async (entry, to) => {
    const ticket = generation;
    if (entry.playing && store.getState().playing !== entry.playing[to])
      await adapter.bridge.transport.setPlaying(entry.playing[to]);
    for (const extra of entry.extras || []) {
      if (ticket !== generation) throw Error("Native project changed");
      const op = { ...extra.op, value: extra[to] };
      if (readOperationValue(op, store.getState()) !== op.value)
        await adapter.execute(op, resolveOperation(op, store.getState()));
    }
    if (ticket !== generation) throw Error("Native project changed");
    if (entry.project) {
      const p = getProject();
      restoreProject({
        ...applyFields(p, entry.project.fields, to),
        channels: applyFields(p.channels, entry.project.channels, to),
      });
    }
    if (entry.buttonId)
      latch(
        entry.buttonId,
        to === "before" ? entry.beforeLatch : entry.afterLatch,
      );
  };
  const stop = store.subscribe(({ before, after, hostEvent }) => {
    if (!before.ready || !after.ready || before.epoch !== after.epoch) return;
    if (active || replaying) return;
    const a = fingerprint(before),
      b = fingerprint(after);
    if (a === b) return;
    // Native Undo/Redo restores the graph in one authoritative patch. A manual
    // channel/effect update is always a new edit, even when its values coincide.
    if (hostEvent?.type === "patch" && hostEvent.changes?.graph) {
      if (entries[cursor - 1]?.after === a) {
        for (let i = cursor - 1; i >= 0; i--)
          if (entries[i].before === b) {
            for (let j = cursor - 1; j >= i; j--)
              if (entries[j].surface)
                restore(entries[j], "before").catch(onError);
            cursor = i;
            return;
          }
      }
      if (entries[cursor]?.before === a) {
        for (let i = cursor; i < entries.length; i++)
          if (entries[i].after === b) {
            for (let j = cursor; j <= i; j++)
              if (entries[j].surface)
                restore(entries[j], "after").catch(onError);
            cursor = i + 1;
            return;
          }
      }
    }
    append({ before: a, after: b, native: true });
  });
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
      beforeNavigate();
      const epoch = store.getState().epoch;
      const entry = entries[direction === "undo" ? cursor - 1 : cursor],
        from = direction === "undo" ? "after" : "before",
        to = direction === "undo" ? "before" : "after";
      if (!entry && direction === "redo" && nativeRedoDiscarded) return;
      if (!entry && direction === "undo") {
        // Audcore may have older history from before this surface was opened.
        // Discover it without truncating the surface entries already undone.
        const before = fingerprint(store.getState());
        replaying = true;
        try {
          await adapter.bridge.history.undo();
          check();
          const after = fingerprint(store.getState());
          if (before !== after)
            entries.unshift({ before: after, after: before, native: true });
        } finally {
          replaying = false;
        }
        return;
      }
      if (!entry?.surface) return adapter.bridge.history[direction]();
      if (entry.native && entry[from] !== fingerprint(store.getState()))
        throw Error("History state was not confirmed");
      replaying = true;
      try {
        if (entry.native) {
          let finish;
          const confirmed = new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
              unsubscribe();
              reject(Error("History state was not confirmed"));
            }, 4000);
            const unsubscribe = store.subscribe(({ after }) => {
              if (after.epoch !== epoch || !after.ready) {
                clearTimeout(timer);
                unsubscribe();
                reject(Error("Native project changed"));
              } else if (fingerprint(after) === entry[to]) {
                clearTimeout(timer);
                unsubscribe();
                resolve();
              }
            });
            finish = () => {
              clearTimeout(timer);
              unsubscribe();
            };
          });
          confirmed.catch(() => {});
          try {
            await adapter.bridge.history[direction]();
            await confirmed;
          } finally {
            finish();
          }
        }
        check();
        await restore(entry, to);
        cursor += direction === "undo" ? -1 : 1;
      } finally {
        replaying = false;
      }
    });
  const runEdit = (edit) =>
    enqueue(async (check) => {
      if (active) throw Error("Another history edit is in progress");
      const before = fingerprint(store.getState()),
        beforeProject = getProject();
      const transaction = (active = { mixerEdit: true });
      try {
        await adapter.beginEdit();
        try {
          check();
          return await edit(check);
        } finally {
          await adapter.endEdit();
        }
      } finally {
        if (active === transaction) {
          active = undefined;
          check();
          const after = fingerprint(store.getState());
          const project = projectChange(beforeProject, getProject());
          if (before !== after || project)
            append({
              before,
              after,
              native: before !== after,
              surface: true,
              project,
            });
        }
      }
    });
  return {
    recordProject(before, after) {
      if (disposed || active?.mixerEdit || replaying) return;
      const project = projectChange(before, after);
      if (!project) return;
      const state = fingerprint(store.getState());
      append({ before: state, after: state, surface: true, project });
    },
    runEdit,
    beginBundle(button, ops = []) {
      if (active || replaying)
        throw Error("Another history edit is in progress");
      return (active = {
        before: fingerprint(store.getState()),
        playing: store.getState().playing,
        epoch: store.getState().epoch,
        buttonId: button.type === "toggle" ? button.id : null,
        beforeLatch: button.state,
        extras: ops
          .filter(
            (op, i) =>
              op.kind === "channel.recording" &&
              ops.findIndex(
                (x) => x.kind === op.kind && x.channel === op.channel,
              ) === i,
          )
          .map((op) => ({
            op,
            before: readOperationValue(op, store.getState()),
          })),
      });
    },
    endBundle(bundle) {
      if (active !== bundle) return;
      active = undefined;
      if (bundle.epoch !== store.getState().epoch || !store.getState().ready)
        return;
      const after = fingerprint(store.getState()),
        b = getProject().buttons.find((b) => b.id === bundle.buttonId),
        playing = store.getState().playing;
      const extras = bundle.extras.map((extra) => ({
        ...extra,
        after: readOperationValue(extra.op, store.getState()),
      }));
      if (
        after !== bundle.before ||
        playing !== bundle.playing ||
        extras.some((e) => e.before !== e.after) ||
        b?.state !== bundle.beforeLatch
      )
        append({
          ...bundle,
          surface: true,
          after,
          native: after !== bundle.before,
          afterLatch: b?.state,
          extras,
          playing: { before: bundle.playing, after: playing },
        });
    },
    undo: () => navigate("undo"),
    redo: () => navigate("redo"),
    clear() {
      generation++;
      entries = [];
      cursor = 0;
      nativeRedoDiscarded = false;
      active = undefined;
    },
    dispose() {
      disposed = true;
      generation++;
      stop();
      entries = [];
      active = undefined;
    },
  };
}
