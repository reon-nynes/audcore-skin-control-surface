import { serializeProject, normalizeProject, LIMITS } from "./codec.mjs";
export const SURFACE_KEY = "surface.v1";
export const MAX_SURFACE_BYTES = 1024 * 1024 - 4096;
const size = (value) => new TextEncoder().encode(JSON.stringify(value)).length;
export function prepareEmbeddedProject(project) {
  project = normalizeProject(project);
  const used = new Set(
    project.buttons.map((button) => button.icon).filter(Boolean),
  );
  const next = {
    ...project,
    assets: Object.fromEntries(
      Object.entries(project.assets).filter(([id]) => used.has(id)),
    ),
  };
  if (
    size({ version: 2, id: "0".repeat(36), project: next }) > MAX_SURFACE_BYTES
  )
    throw Error(
      "Surface data exceeds audcore's 1 MiB project storage limit. Use smaller or fewer icons.",
    );
  return next;
}
const PREFIX = "surface.blob.v1.",
  CHUNK = 64 * 1024;
const digest = async (text) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
export function createEmbeddedStore(
  storage,
  { isCurrent = () => true, onPrepared = () => {} } = {},
) {
  let lastText,
    lastId,
    cleanupNeeded = true;
  const check = () => {
    if (!isCurrent()) {
      const e = Error("Native project changed");
      e.cancelled = true;
      throw e;
    }
  };
  const invoke = async (method, ...args) => {
    check();
    try {
      const value = await storage[method](...args);
      check();
      return value;
    } catch (error) {
      check();
      throw error;
    }
  };
  const cleanup = async () => {
    if (!cleanupNeeded) return;
    check();
    const keys = await invoke("keys");
    check();
    for (const key of keys)
      if (key.startsWith(PREFIX)) {
        await invoke("remove", key);
        check();
      }
    cleanupNeeded = false;
  };
  const read = async (value) => {
    if (
      !value ||
      !/^[a-f0-9]{64}$/.test(value.hash) ||
      !Number.isInteger(value.parts) ||
      value.parts < 1 ||
      value.parts > 1024 ||
      !Number.isInteger(value.length) ||
      value.length < 0 ||
      value.length > LIMITS.file
    )
      throw Error("Saved surface data is damaged");
    const parts = [];
    for (let i = 0; i < value.parts; i++) {
      check();
      const part = await invoke("get", `${PREFIX}${value.hash}.${i}`);
      check();
      if (typeof part !== "string" || part.length > CHUNK)
        throw Error("Saved surface data is incomplete");
      parts.push(part);
    }
    const text = parts.join("");
    if (text.length !== value.length || (await digest(text)) !== value.hash)
      throw Error("Saved surface integrity check failed");
    check();
    return text;
  };
  return {
    async stamp() {
      check();
      const manifest = await invoke("get", SURFACE_KEY);
      check();
      if (
        manifest !== null &&
        (!manifest ||
          ![1, 2].includes(manifest.version) ||
          typeof manifest.id !== "string" ||
          !manifest.id)
      )
        throw Error("Saved surface data is damaged");
      return manifest?.id ?? null;
    },
    async load() {
      check();
      const manifest = await invoke("get", SURFACE_KEY);
      check();
      if (manifest == null) return null;
      if (manifest.version === 2) {
        if (typeof manifest.id !== "string" || !manifest.id)
          throw Error("Saved surface data is damaged");
        const project = prepareEmbeddedProject(manifest.project);
        lastText = JSON.stringify(manifest.project);
        lastId = manifest.id;
        return project;
      }
      if (
        manifest.version !== 1 ||
        typeof manifest.id !== "string" ||
        !manifest.assets ||
        typeof manifest.assets !== "object" ||
        Array.isArray(manifest.assets) ||
        Object.keys(manifest.assets).length > LIMITS.assets
      )
        throw Error("Saved surface data is damaged");
      const p = JSON.parse(await read(manifest.core));
      p.assets = {};
      for (const [id, asset] of Object.entries(manifest.assets)) {
        if (["__proto__", "prototype", "constructor"].includes(id))
          throw Error("Saved surface data is damaged");
        p.assets[id] = {
          mime: asset.mime,
          encoding: asset.encoding,
          data: await read(asset.data),
        };
      }
      return prepareEmbeddedProject(normalizeProject(p));
    },
    async save(project) {
      const prepared = prepareEmbeddedProject(project),
        text = JSON.stringify(prepared);
      check();
      if (text === lastText && lastId) {
        await cleanup();
        return lastId;
      }
      const value = { version: 2, id: crypto.randomUUID(), project: prepared };
      onPrepared(value.id);
      await invoke("set", SURFACE_KEY, value);
      check();
      lastText = text;
      lastId = value.id;
      // Remove old prototype chunks only after the complete replacement is committed.
      await cleanup();
      return value.id;
    },
  };
}

/** One write queue per native document; each complete value is replaced atomically. */
export function createDocumentPersistence(
  storage,
  { delay = 120, onError = () => {} } = {},
) {
  let context = 0,
    store,
    stamp = null,
    prepared = null,
    blocked = false,
    loading = false,
    pending,
    writing,
    timer,
    tail = Promise.resolve();
  const makeStore = () => {
    const ticket = context;
    return createEmbeddedStore(storage, {
      isCurrent: () => ticket === context,
      onPrepared: (id) => (prepared = id),
    });
  };
  store = makeStore();
  const api = {
    rebind() {
      const interrupted = pending || writing;
      context++;
      clearTimeout(timer);
      pending = undefined;
      blocked = true;
      loading = true;
      store = makeStore();
      return interrupted ? structuredClone(interrupted) : null;
    },
    protect() {
      blocked = true;
      clearTimeout(timer);
      pending = undefined;
    },
    async load() {
      context++;
      clearTimeout(timer);
      pending = undefined;
      prepared = null;
      blocked = true;
      loading = true;
      store = makeStore();
      const ticket = context;
      try {
        const project = await store.load();
        if (ticket !== context) return undefined;
        stamp = await store.stamp();
        blocked = false;
        return project;
      } finally {
        if (ticket === context) loading = false;
      }
    },
    save(project) {
      if (loading) throw Error("Waiting for project storage");
      if (blocked)
        throw Error(
          "Surface storage is protected; import or reset the surface before replacing it",
        );
      pending = structuredClone(prepareEmbeddedProject(project));
      clearTimeout(timer);
      timer = setTimeout(
        () =>
          api.flush().catch((e) => {
            if (!e.cancelled) onError(e);
          }),
        delay,
      );
    },
    async flush() {
      if (blocked)
        throw Error(
          "Surface storage is protected; import or reset the surface before replacing it",
        );
      clearTimeout(timer);
      const ticket = context;
      const run = async () => {
        while (pending && ticket === context) {
          const p = pending;
          pending = undefined;
          writing = p;
          try {
            stamp = await store.save(p);
          } catch (error) {
            if (ticket === context && !pending) pending = p;
            throw error;
          } finally {
            if (writing === p) writing = undefined;
          }
          prepared = null;
        }
      };
      tail = tail.catch(() => {}).then(run);
      await tail;
      if (ticket !== context) {
        const e = Error("Native project changed");
        e.cancelled = true;
        throw e;
      }
    },
    async changed() {
      if (loading) return false;
      const actual = await store.stamp();
      return actual !== stamp && (prepared === null || actual !== prepared);
    },
    allowReplacement() {
      blocked = false;
      loading = false;
    },
    dispose() {
      context++;
      clearTimeout(timer);
      pending = undefined;
    },
  };
  return api;
}
