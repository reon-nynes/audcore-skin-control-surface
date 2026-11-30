import { mapValue, sourceKey, targetKey } from "./mappings.mjs";

export function createMidiPlayback({
  getMappings,
  writeTarget,
  pressButton,
  isAvailable,
  rangeFor = (target) => target.range,
  matchesCurrent = () => true,
  onError,
}) {
  const ports = new Map(),
    queues = new Map(),
    continuous = new Map(),
    lastSwitch = new Map();
  let cachedList,
    mappingIndex = new Map();

  function lookupMapping(key) {
    const list = getMappings();
    if (list !== cachedList) {
      cachedList = list;
      mappingIndex = new Map(list.map((m) => [sourceKey(m.source), m]));
    }
    return mappingIndex.get(key);
  }

  function dispatchMapping(source, key, mapping, value, work) {
    if (!mapping || mapping.enabled === false) return;
    let port = ports.get(source.portId);
    if (!port) ports.set(source.portId, (port = new Map()));
    let bindings = port.get(key);
    if (!bindings) port.set(key, (bindings = new Map()));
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
      if (range.type === "continuous") {
        let entry = continuous.get(id);
        if (!entry) {
          entry = { running: null, pending: null };
          continuous.set(id, entry);
        }
        entry.pending = { ref, mapped, owned };
        if (!entry.running) {
          entry.running = Promise.resolve()
            .then(async () => {
              while (entry.pending) {
                const job = entry.pending;
                entry.pending = null;
                if (!job.owned()) continue;
                try {
                  await writeTarget(job.ref, job.mapped, job.owned, "continuous");
                } catch (error) {
                  onError(error);
                }
              }
            })
            .finally(() => {
              entry.running = null;
              if (continuous.get(id) === entry && !entry.pending)
                continuous.delete(id);
            });
        }
        work.push(entry.running);
        continue;
      }
      // Switch targets: skip consecutive identical mapped states from the same source so
      // CC sweeps across a decision point never queue dozens of redundant host RPCs.
      const prev = lastSwitch.get(id);
      if (
        prev &&
        prev.portId === source.portId &&
        prev.key === key &&
        prev.value === mapped &&
        (queues.has(id) || matchesCurrent(ref, mapped))
      ) {
        continue;
      }
      lastSwitch.set(id, { portId: source.portId, key, value: mapped });
      const next = (queues.get(id) || Promise.resolve())
        .then(() => {
          if (!owned()) return;
          return writeTarget(ref, mapped, owned, range.type);
        })
        .catch(onError);
      queues.set(id, next);
      work.push(
        next.finally(() => {
          if (queues.get(id) === next) queues.delete(id);
        }),
      );
    }
  }

  function receive({ source, value }) {
    const work = [];
    if (source.family === "note") {
      const onKey = sourceKey(source);
      const onMapping = lookupMapping(onKey);
      if (onMapping) dispatchMapping(source, onKey, onMapping, value, work);
      const offKey = sourceKey({ ...source, trigger: "off" });
      const offMapping = lookupMapping(offKey);
      if (offMapping) {
        dispatchMapping(
          source,
          offKey,
          offMapping,
          value === 0 ? 127 : 0,
          work,
        );
      }
    } else {
      const key = sourceKey(source);
      const mapping = lookupMapping(key);
      if (mapping) dispatchMapping(source, key, mapping, value, work);
    }
    if (!work.length) return;
    return Promise.all(work);
  }
  return {
    receive,
    refreshMappings() {
      cachedList = undefined;
      lastSwitch.clear();
      const mappings = new Map(
        getMappings()
          .filter((m) => m.enabled !== false)
          .map((m) => [sourceKey(m.source), m.targets]),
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
      for (const [id, entry] of continuous) {
        if (entry.pending && !entry.pending.owned()) entry.pending = null;
      }
    },
    forgetPort: (id) => {
      ports.delete(id);
      for (const [tid, prev] of lastSwitch)
        if (prev.portId === id) lastSwitch.delete(tid);
    },
    reset() {
      ports.clear();
      lastSwitch.clear();
      for (const entry of continuous.values()) entry.pending = null;
    },
  };
}
