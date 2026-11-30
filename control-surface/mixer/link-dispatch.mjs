import {
  computeRelativeLinkStep,
  groupsForChannel,
  isRealValuedLinkKind,
  matchLinkSide,
} from "../project/link-groups.mjs";
import {
  diffRecordable,
  getOperationDefinitions,
  operationKey,
  resolveOperation,
} from "../operations/catalog.mjs";
import { clampOperationValue } from "./strip-layout.mjs";

export function createMixerDispatcher({
  getProject,
  activate,
  capturing,
  disabled = () => false,
}) {
  return (operation, gestureKind, stroke, options = {}) => {
    if (!operation || options.bypassLink || disabled() || capturing()) return;
    const matches = [];
    for (const group of groupsForChannel(getProject(), operation.channel)) {
      const side = matchLinkSide(group, operation, gestureKind);
      if (side) matches.push({ group, side });
    }
    if (!matches.length) return;
    const toRun = [];
    for (const match of matches) {
      if (stroke?.get(match.group.id) === match.side) continue;
      stroke?.set(match.group.id, match.side);
      toRun.push(match);
    }
    if (!toRun.length) return { run: () => {} };
    return {
      run: async () => {
        for (const { group, side } of toRun) await activate(group.id, side);
      },
    };
  };
}

export function createRelativeLinkDispatcher({
  getProject,
  getState,
  capturing,
  disabled = () => false,
}) {
  return (operation, prevValue, requestedValue, options = {}) => {
    if (!operation || options.bypassLink || disabled() || capturing()) {
      return { sourceValue: requestedValue, blocked: false, updates: [] };
    }
    return computeRelativeLinkStep(
      getProject(),
      operation,
      prevValue,
      requestedValue,
      getState(),
      options.trackedValues ?? null,
    );
  };
}

export function createExternalLinkFollower({
  store,
  adapter,
  getProject,
  runWrite = null,
  blocked = () => false,
  disabled = () => false,
  capturing = () => false,
  isOwnedChange = () => false,
  onPreview = () => {},
  onError = () => {},
  now = () => performance.now(),
  echoWindowMs = 2500,
}) {
  const definitions = getOperationDefinitions(adapter?.capabilities).filter(
    (d) => isRealValuedLinkKind(d.kind),
  );
  const externalOwner = Symbol("external-link");
  const queues = new Map();
  const trackedValues = new Map();
  const sentEchoes = new Map();
  let generation = 0;

  const echoTolerance = (kind, target, state) => {
    if (kind === "effect.primary") {
      const fx = state?.channels
        ?.get(target?.channel)
        ?.effects?.find((e) => e.instance === target?.instance);
      const meta = fx?.primaries?.find(
        (p) => p.id === target?.parameter,
      )?.metadata;
      let stepTol = 0;
      if (meta) {
        if (meta.step > 0 && meta.maximum > meta.minimum) {
          stepTol = Math.min(1, meta.step / (meta.maximum - meta.minimum));
        } else if (meta.step_count > 0) {
          stepTol = Math.min(1, 1 / meta.step_count);
        }
      }
      return Math.max(2e-3, stepTol * 2);
    }
    if (kind === "effect.wet") return 0.015;
    if (kind === "channel.gain" || kind === "send.level") return 0.05;
    return 1e-3;
  };

  const reset = () => {
    generation++;
    for (const entry of queues.values()) entry.pending = null;
    queues.clear();
    trackedValues.clear();
    sentEchoes.clear();
  };

  const pruneEchoes = (t) => {
    for (const [key, list] of sentEchoes) {
      const active = list.filter((item) => item.expiresAt >= t);
      if (active.length) sentEchoes.set(key, active);
      else {
        sentEchoes.delete(key);
        if (!queues.has(key)) trackedValues.delete(key);
      }
    }
    if (!queues.size && !sentEchoes.size) trackedValues.clear();
  };

  const pushEcho = (key, kind, target, from, value, state, t) => {
    if (!Number.isFinite(value)) return;
    const list = sentEchoes.get(key) || [];
    list.push({
      from: Number.isFinite(from) ? from : value,
      value,
      tol: echoTolerance(kind, target, state),
      createdAt: t,
      expiresAt: t + echoWindowMs,
    });
    if (list.length > 32) list.splice(0, list.length - 32);
    sentEchoes.set(key, list);
  };

  const consumeEcho = (change, state, t) => {
    const { key, kind, target, before, after } = change;
    const list = sentEchoes.get(key);
    if (!list?.length) return false;
    const dynTol = echoTolerance(kind, target, state);
    const index = list.findIndex(
      (item) => Math.abs(item.value - after) <= Math.max(item.tol, dynTol),
    );
    if (index >= 0) {
      const remaining = list.slice(index + 1);
      if (remaining.length) sentEchoes.set(key, remaining);
      else {
        sentEchoes.delete(key);
        if (!queues.has(key)) trackedValues.delete(key);
        if (!queues.size && !sentEchoes.size) trackedValues.clear();
      }
      return true;
    }
    for (const item of list) {
      if (!queues.has(key) && t - item.createdAt > 500) continue;
      const tol = Math.max(item.tol, dynTol);
      const lo = Math.min(item.from, item.value) - tol;
      const hi = Math.max(item.from, item.value) + tol;
      const movingToward = (after - before) * (item.value - item.from) > 0;
      if (movingToward && after >= lo && after <= hi) return true;
    }
    return false;
  };

  const enqueueWrite = (update, ticket) => {
    const { key, op } = update;
    let entry = queues.get(key);
    if (!entry) {
      entry = { running: null, pending: null };
      queues.set(key, entry);
    }
    entry.pending = { op, ticket };
    if (!entry.running) {
      entry.running = Promise.resolve()
        .then(async () => {
          while (entry.pending) {
            const job = entry.pending;
            entry.pending = null;
            if (
              job.ticket !== generation ||
              blocked() ||
              disabled() ||
              capturing()
            )
              continue;
            const state = store.getState();
            if (!state.ready) continue;
            const effectiveOp = clampOperationValue(job.op, state);
            let resolved;
            try {
              resolved = resolveOperation(effectiveOp, state);
            } catch {
              continue;
            }
            try {
              if (runWrite) {
                await runWrite((edit) => edit.operation(effectiveOp), {
                  owner: externalOwner,
                });
              } else {
                await adapter.execute(effectiveOp, resolved);
              }
            } catch (error) {
              if (job.ticket === generation) onError(error);
            }
          }
        })
        .finally(() => {
          entry.running = null;
          if (queues.get(key) === entry && !entry.pending) {
            queues.delete(key);
            if (!sentEchoes.has(key)) trackedValues.delete(key);
            if (!queues.size && !sentEchoes.size) trackedValues.clear();
          }
        });
    }
  };

  const stop = store.subscribe(({ before, after, reason }) => {
    if (!after.ready || before.epoch !== after.epoch) {
      reset();
      return;
    }
    if (
      reason !== "change" ||
      !before.ready ||
      blocked() ||
      disabled() ||
      capturing()
    )
      return;
    const t = now();
    pruneEchoes(t);
    const changes = diffRecordable(before, after, definitions);
    if (!changes.length) return;
    if (isOwnedChange(externalOwner)) {
      for (const change of changes) {
        if (!isRealValuedLinkKind(change.kind)) continue;
        consumeEcho(change, after, t);
        if (!queues.has(change.key)) trackedValues.delete(change.key);
      }
      return;
    }
    const project = getProject();
    if (!project?.linkGroups?.some((g) => g.enabled !== false && g.type === "relative")) return;
    const ticket = generation;
    for (const change of changes) {
      if (!isRealValuedLinkKind(change.kind)) continue;
      if (consumeEcho(change, after, t)) continue;
      const prevValue =
        queues.has(change.key) && trackedValues.has(change.key)
          ? trackedValues.get(change.key)
          : change.before;
      if (!queues.has(change.key)) {
        sentEchoes.delete(change.key);
        trackedValues.delete(change.key);
      }
      const delta = change.after - prevValue;
      if (!Number.isFinite(delta) || delta === 0) continue;
      const sourceOp = { kind: change.kind, ...change.target, value: change.after };
      const step = computeRelativeLinkStep(
        project,
        sourceOp,
        prevValue,
        change.after,
        after,
        trackedValues,
      );
      const writes = [...step.updates];
      if (step.blocked && Math.abs(step.sourceValue - change.after) > 1e-4) {
        writes.unshift({
          key: change.key,
          op: { id: "link", kind: change.kind, ...change.target, value: step.sourceValue },
          value: step.sourceValue,
          previous: change.after,
        });
      }
      for (const update of writes) {
        pushEcho(
          update.key,
          update.op.kind,
          update.op,
          update.previous,
          update.value,
          after,
          t,
        );
        onPreview(update.op, update.value);
        enqueueWrite(update, ticket);
      }
    }
  });

  return {
    reset,
    suppressEcho(op, previousValue) {
      if (!op || !isRealValuedLinkKind(op.kind) || !Number.isFinite(op.value))
        return;
      const state = store.getState();
      if (!state?.ready) return;
      pushEcho(
        operationKey(op),
        op.kind,
        op,
        previousValue,
        op.value,
        state,
        now(),
      );
    },
    dispose() {
      reset();
      stop();
    },
  };
}
