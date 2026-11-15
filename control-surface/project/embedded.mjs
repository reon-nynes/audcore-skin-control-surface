import { serializeProject, validateProject, LIMITS } from "./codec.mjs";
export const SURFACE_KEY = "surface.v1";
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
  const verified = new Set();
  const check = () => {
    if (!isCurrent()) {
      const e = Error("Native project changed");
      e.cancelled = true;
      throw e;
    }
  };
  const write = async (text) => {
    const hash = await digest(text);
    check();
    const parts = Math.max(1, Math.ceil(text.length / CHUNK));
    if (!verified.has(hash))
      for (let i = 0; i < parts; i++) {
        check();
        await storage.set(
          `${PREFIX}${hash}.${i}`,
          text.slice(i * CHUNK, (i + 1) * CHUNK),
        );
        check();
      }
    verified.add(hash);
    return { hash, parts, length: text.length };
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
      const part = await storage.get(`${PREFIX}${value.hash}.${i}`);
      check();
      if (typeof part !== "string" || part.length > CHUNK)
        throw Error("Saved surface data is incomplete");
      parts.push(part);
    }
    const text = parts.join("");
    if (text.length !== value.length || (await digest(text)) !== value.hash)
      throw Error("Saved surface integrity check failed");
    check();
    verified.add(value.hash);
    return text;
  };
  return {
    async stamp() {
      check();
      const manifest = await storage.get(SURFACE_KEY);
      check();
      return manifest?.id ?? null;
    },
    async load() {
      check();
      const manifest = await storage.get(SURFACE_KEY);
      check();
      if (manifest == null) return null;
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
      validateProject(p);
      serializeProject(p);
      return p;
    },
    async save(project) {
      serializeProject(project);
      check();
      const assets = Object.create(null);
      for (const [id, asset] of Object.entries(project.assets))
        assets[id] = {
          mime: asset.mime,
          encoding: asset.encoding,
          data: await write(asset.data),
        };
      const core = await write(JSON.stringify({ ...project, assets: {} })),
        manifest = { version: 1, id: crypto.randomUUID(), core, assets };
      check();
      onPrepared(manifest.id);
      await storage.set(SURFACE_KEY, manifest);
      check();
      return manifest.id;
    },
  };
}

/** One write queue per native document; the manifest is always committed last. */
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
      context++;
      clearTimeout(timer);
      pending = undefined;
      loading = false;
      store = makeStore();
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
      if (loading) return;
      if (blocked)
        throw Error(
          "Surface storage is protected; import or reset the surface before replacing it",
        );
      pending = structuredClone(project);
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
          try {
            stamp = await store.save(p);
          } catch (error) {
            if (ticket === context && !pending) pending = p;
            throw error;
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
      return actual !== stamp && actual !== prepared;
    },
    allowReplacement() {
      blocked = false;
    },
    dispose() {
      context++;
      clearTimeout(timer);
      pending = undefined;
    },
  };
  return api;
}
