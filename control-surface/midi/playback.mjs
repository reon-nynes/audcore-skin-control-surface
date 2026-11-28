import { mapValue, sourceKey, targetKey } from "./mappings.mjs";

export function createMidiPlayback({
  getMappings,
  writeTarget,
  pressButton,
  isAvailable,
  onError,
}) {
  const ports = new Map(),
    queues = new Map();
  function receive({ source, value }) {
    const key = sourceKey(source);
    const mapping = getMappings().find((m) => sourceKey(m.source) === key);
    if (!mapping) return;
    let port = ports.get(source.portId);
    if (!port) ports.set(source.portId, (port = new Map()));
    let edges = port.get(key);
    if (!edges) port.set(key, (edges = new Set()));
    const work = [];
    for (const { ref, range } of mapping.targets) {
      const id = targetKey(ref),
        mapped = mapValue(range, value);
      if (!isAvailable(ref)) {
        edges.delete(id);
        continue;
      }
      if (range.type === "action") {
        if (!mapped) {
          edges.delete(id);
          continue;
        }
        if (edges.has(id)) continue;
        edges.add(id);
      }
      const owned = () => ports.get(source.portId) === port && isAvailable(ref);
      const next = (queues.get(id) || Promise.resolve())
        .then(() => {
          if (!owned()) return;
          return range.type === "action"
            ? pressButton(ref.buttonId, owned)
            : writeTarget(ref, mapped, owned);
        })
        .catch(onError);
      queues.set(id, next);
      work.push(
        next.finally(() => {
          if (queues.get(id) === next) queues.delete(id);
        }),
      );
    }
    return Promise.all(work);
  }
  return {
    receive,
    forgetPort: (id) => ports.delete(id),
    reset() {
      ports.clear();
    },
  };
}
