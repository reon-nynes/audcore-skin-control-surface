import { mapValue, sourceKey, targetKey } from "./mappings.mjs";

export function createMidiPlayback({
  getMappings,
  writeTarget,
  pressButton,
  isAvailable,
  rangeFor = (target) => target.range,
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
    let bindings = port.get(key);
    if (!bindings) port.set(key, (bindings = new Map()));
    const work = [];
    for (const target of mapping.targets) {
      const { ref } = target,
        range = rangeFor(target);
      const id = targetKey(ref),
        mapped = mapValue(range, value);
      if (!isAvailable(ref)) {
        bindings.delete(id);
        continue;
      }
      let binding = bindings.get(id);
      if (!binding) {
        binding = { range: target.range, active: false };
        bindings.set(id, binding);
      }
      const owned = () =>
        ports.get(source.portId) === port &&
        bindings.get(id) === binding &&
        isAvailable(ref);
      if (range.type === "action") {
        if (!mapped) {
          binding.active = false;
          continue;
        }
        if (binding.active) continue;
        binding.active = true;
        // Presses enter the executor in receipt order. Its scheduler owns overlapping macros.
        work.push(
          Promise.resolve()
            .then(() => owned() && pressButton(ref.buttonId, owned))
            .catch(onError),
        );
        continue;
      }
      const next = (queues.get(id) || Promise.resolve())
        .then(() => {
          if (!owned()) return;
          return writeTarget(ref, mapped, owned);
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
    refreshMappings() {
      const mappings = new Map(
        getMappings().map((m) => [sourceKey(m.source), m.targets]),
      );
      for (const port of ports.values())
        for (const [source, bindings] of port) {
          const current = new Map(
            (mappings.get(source) || []).map((t) => [
              targetKey(t.ref),
              t.range,
            ]),
          );
          for (const [id, binding] of bindings) {
            if (
              JSON.stringify(current.get(id)) !== JSON.stringify(binding.range)
            )
              bindings.delete(id);
          }
          if (!bindings.size) port.delete(source);
        }
    },
    forgetPort: (id) => ports.delete(id),
    reset() {
      ports.clear();
    },
  };
}
