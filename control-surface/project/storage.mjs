import { parseProject, serializeProject } from "./codec.mjs";
const ACTIVE = "audctl.active.v1";
/** A failed read must never turn the temporary fallback into an automatic overwrite. */
export function createRecoveryGate(recovery) {
  let allowed = false;
  return {
    ...recovery,
    async loadActive() {
      try {
        const saved = await recovery.loadActive();
        allowed = true;
        return saved;
      } catch (error) {
        allowed = false;
        throw error;
      }
    },
    save(project, sourceName) {
      return allowed
        ? recovery.save(project, sourceName)
        : Promise.reject(
            Error(
              "Automatic recovery is paused to protect the saved surface. Export this surface, or explicitly choose Import or New surface.",
            ),
          );
    },
    allowReplacement() {
      allowed = true;
    },
  };
}
export function createRecoveryStore({
  metadataStorage,
  projectDatabase,
  delay = 120,
}) {
  let timer,
    pending,
    tail = Promise.resolve(),
    closed = false;
  function drain() {
    clearTimeout(timer);
    timer = undefined;
    if (!pending) return tail;
    const job = pending;
    pending = undefined;
    const task = tail
      .catch(() => {})
      .then(async () => {
        const previous = metadataStorage.getItem(ACTIVE);
        const recoveryKey = `${job.project.id}:${crypto.randomUUID()}`;
        await projectDatabase.put(recoveryKey, job.project);
        metadataStorage.setItem(
          ACTIVE,
          JSON.stringify({
            id: job.project.id,
            sourceName: job.sourceName,
            recoveryKey,
          }),
        );
        if (previous) {
          try {
            const old = JSON.parse(previous);
            await projectDatabase.delete?.(old.recoveryKey);
          } catch {
            /* cleanup failure leaves the valid active generation */
          }
        }
      });
    tail = task;
    task.then(
      () => job.waiters.forEach((w) => w.resolve()),
      (e) => job.waiters.forEach((w) => w.reject(e)),
    );
    return task;
  }
  return {
    async loadActive() {
      const value = metadataStorage.getItem(ACTIVE);
      if (!value) return null;
      const metadata = JSON.parse(value);
      const project = await projectDatabase.get(metadata.recoveryKey);
      if (!project)
        throw Error("Saved surface is unavailable; import your .audctl file");
      return {
        project: parseProject(serializeProject(project)),
        sourceName: metadata.sourceName,
      };
    },
    save(project, sourceName = "") {
      if (closed) return Promise.reject(Error("Recovery store is closed"));
      const safe = parseProject(serializeProject(project));
      return new Promise((resolve, reject) => {
        const waiters = pending?.waiters || [];
        waiters.push({ resolve, reject });
        pending = { project: safe, sourceName, waiters };
        clearTimeout(timer);
        timer = setTimeout(() => {
          drain().catch(() => {});
        }, delay);
      });
    },
    flush: drain,
    async close() {
      await drain();
      closed = true;
      await projectDatabase.close?.();
    },
  };
}
export function createBrowserDatabase(indexedDB) {
  let opening;
  const open = () =>
    (opening ??= new Promise((resolve, reject) => {
      const r = indexedDB.open("audctl.recovery", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("projects");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.onblocked = () =>
        reject(Error("Close other audctl windows to update recovery storage"));
    }));
  async function transaction(mode, action) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("projects", mode);
      const req = action(tx.objectStore("projects"));
      let value;
      req.onsuccess = () => (value = req.result);
      tx.oncomplete = () => resolve(value);
      tx.onerror = () => reject(tx.error || req.error);
      tx.onabort = () =>
        reject(tx.error || Error("Recovery transaction aborted"));
    });
  }
  return {
    get: (id) => transaction("readonly", (s) => s.get(id)),
    put: (id, p) => transaction("readwrite", (s) => s.put(p, id)),
    delete: (id) => transaction("readwrite", (s) => s.delete(id)),
    async close() {
      if (opening) (await opening).close();
    },
  };
}
