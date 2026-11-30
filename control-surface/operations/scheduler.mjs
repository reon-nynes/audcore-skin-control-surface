import { operationKey } from "./catalog.mjs";
import { curveProgress } from "./timing.mjs";

const timer = (delay, callback) => {
  if (delay <= 20 && typeof requestAnimationFrame === "function") {
    const id = requestAnimationFrame(() => callback());
    return () => cancelAnimationFrame(id);
  }
  const id = setTimeout(callback, Math.min(2147483647, delay));
  return () => clearTimeout(id);
};

// Sampling elapsed time after each accepted batch avoids a backlog of stale writes.
export function createScheduler({ now, wakeAfter = timer, read, runBatch }) {
  const jobs = new Set();
  let stopTimer,
    busy = false,
    sequence = 0,
    trackedSession,
    untrackedSession;
  const rows = () => [...jobs].flatMap((job) => job.rows);
  function schedule() {
    stopTimer?.();
    stopTimer = undefined;
    if (busy) return;
    for (const job of jobs) {
      if (job.rows.some((row) => !row.done)) continue;
      jobs.delete(job);
      if (job.error) job.reject(job.error);
      else
        job.resolve({
          applied: job.applied,
          total: job.rows.length,
          superseded: job.rows.length - job.applied,
        });
    }
    if (![...jobs].some((job) => !job.untracked)) trackedSession = undefined;
    if (![...jobs].some((job) => job.untracked)) untrackedSession = undefined;
    if (!jobs.size) return;
    const due = Math.min(
      ...rows()
        .filter((r) => !r.done)
        .map((r) =>
          r.started ? Math.min(r.due + r.duration, r.last + 8) : r.due,
        ),
    );
    stopTimer = wakeAfter(Math.max(0, due - now()), tick);
  }
  function fail(job, cause) {
    job.error = Object.assign(
      new Error(
        cause.message +
          " (" +
          job.applied +
          "/" +
          job.rows.length +
          " accepted)",
        { cause },
      ),
      { applied: job.applied, total: job.rows.length },
    );
    for (const row of job.rows) row.done = true;
  }
  async function tick() {
    if (busy) return;
    busy = true;
    const current = rows()
      .filter((row) => !row.done && row.due <= now())
      .sort(
        (a, b) => a.due - b.due || a.job.seq - b.job.seq || a.index - b.index,
      );
    const batches = [];
    for (const row of current) {
      let batch = batches.find((b) => b.session === row.job.session);
      if (!batch) batches.push((batch = { session: row.job.session, rows: [] }));
      batch.rows.push(row);
    }
    try {
      for (const batch of batches) {
        await runBatch(batch.session, async (write) => {
          for (const row of batch.rows) {
            if (row.done) continue;
            try {
              if (!row.started) {
                for (const other of rows()) {
                  if (
                    other.key === row.key &&
                    (other.job.seq < row.job.seq ||
                      (other.job === row.job && other.started))
                  )
                    other.done = true;
                }
                row.from = read(row.op);
                row.started = true;
              }
              const elapsed = Math.max(0, now() - row.due);
              const final = elapsed >= row.duration;
              row.last = now();
              if (!final && elapsed === 0) continue;
              let value = final
                ? row.op.value
                : row.from +
                  (row.op.value - row.from) *
                    curveProgress(row.op.curve, elapsed / row.duration);
              if (!final && row.op.kind === "channel.phase")
                value = Math.round(value);
              if (!final && row.lastSent !== undefined && typeof value === "number") {
                const minDelta =
                  row.op.kind === "channel.phase"
                    ? 1
                    : row.op.kind === "channel.gain" ||
                        row.op.kind === "send.level"
                      ? 0.01
                      : 1e-3;
                if (Math.abs(value - row.lastSent) < minDelta) continue;
              }
              row.lastSent = value;
              await write({ ...row.op, value }, () => !row.done);
              if (final && !row.done) {
                row.done = true;
                row.job.applied++;
              }
            } catch (error) {
              if (!row.done) fail(row.job, error);
            }
          }
        });
      }
    } catch (error) {
      for (const job of new Set(current.map((row) => row.job)))
        fail(job, error);
    } finally {
      busy = false;
      schedule();
    }
  }
  return {
    get active() {
      return jobs.size > 0;
    },
    get trackedActive() {
      return [...jobs].some((job) => !job.untracked);
    },
    get session() {
      return (trackedSession ??= {});
    },
    get untrackedSession() {
      return (untrackedSession ??= {});
    },
    start(ops, startMs, { untracked = false, ownerId = null } = {}) {
      const jobSession = untracked
        ? (untrackedSession ??= {})
        : (trackedSession ??= {});
      const job = {
        seq: ++sequence,
        applied: 0,
        untracked: Boolean(untracked),
        ownerId,
        session: jobSession,
      };
      const result = new Promise((resolve, reject) =>
        Object.assign(job, { resolve, reject }),
      );
      job.rows = ops.map((op, index) => ({
        op,
        index,
        job,
        key: operationKey(op),
        due: startMs + (op.delayMs ?? 0),
        duration: op.durationMs ?? 0,
      }));
      jobs.add(job);
      schedule();
      return result;
    },
    watching(key) {
      return rows().some((row) => !row.done && row.key === key);
    },
    takeManual(key) {
      for (const row of rows()) if (row.key === key) row.done = true;
      schedule();
    },
    cancelOwner(ownerId) {
      if (ownerId === undefined || ownerId === null) return;
      let changed = false;
      for (const job of jobs) {
        if (job.ownerId !== ownerId) continue;
        for (const row of job.rows) {
          if (!row.done) {
            row.done = true;
            changed = true;
          }
        }
      }
      if (changed) schedule();
    },
    freeze() {
      const frozen = trackedSession;
      for (const row of rows()) row.done = true;
      schedule();
      return frozen;
    },
    cancelAll(reason) {
      for (const job of jobs) fail(job, Error(reason));
      schedule();
    },
  };
}
