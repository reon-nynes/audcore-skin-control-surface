import {
  getOperationDefinitions,
  operationKey,
  resolveOperation,
} from "../operations/catalog.mjs";
import { resolveChannelControls } from "../mixer/strip-layout.mjs";

export const sourceKey = (s) =>
  s.family === "note" && s.trigger === "off"
    ? JSON.stringify([s.portId, s.channel, s.family, s.number, "off"])
    : JSON.stringify([s.portId, s.channel, s.family, s.number]);
export const targetKey = (ref) =>
  ref.kind === "surface.button"
    ? JSON.stringify([ref.kind, ref.buttonId])
    : operationKey(ref);
const definition = (kind) =>
  getOperationDefinitions().find((d) => d.kind === kind);
export function defaultRange(ref, state) {
  if (ref.kind === "surface.button")
    return { type: "action", min: 0, max: 100, decision: 50 };
  const d = definition(ref.kind);
  if (!d || d.type === "string" || d.scope === "transport")
    throw Error("Unsupported MIDI target");
  if (d.type === "boolean" || ref.kind === "channel.phase")
    return { type: "switch", min: 0, max: 100, decision: 50 };
  const controls = resolveChannelControls(state?.raw);
  let max = d.max,
    step = d.step;
  if (d.kind === "channel.gain") max = controls.faderMaxDb;
  if (d.kind === "send.level") max = controls.sendMaxDb;
  if (d.kind === "effect.primary") {
    const effect = state?.channels
      .get(ref.channel)
      ?.effects.find((e) => e.instance === ref.instance);
    const meta = effect?.primaries.find(
      (p) => p.id === ref.parameter,
    )?.metadata;
    // The host accepts normalized values and applies its own nonlinear parameter curve.
    if (meta?.skew === 1 && meta.step > 0 && meta.maximum > meta.minimum)
      step = Math.min(1, meta.step / (meta.maximum - meta.minimum));
  }
  return { type: "continuous", min: d.min, max, step };
}
export function effectiveRange(range, bounds) {
  if (range.type !== "continuous") return range;
  const snap = (value) => {
    if (value <= bounds.min) return bounds.min;
    if (value >= bounds.max) return bounds.max;
    const steps = Math.round((value - bounds.min) / bounds.step);
    return Math.min(
      bounds.max,
      Number((bounds.min + steps * bounds.step).toPrecision(12)),
    );
  };
  return {
    ...range,
    min: snap(range.min),
    max: snap(range.max),
    step: bounds.step,
  };
}
export function mapValue(range, value) {
  if (range.type !== "continuous") {
    const fraction =
      ((value / 127) * 100 - range.min) / (range.max - range.min);
    return Math.max(0, Math.min(1, fraction)) >= range.decision / 100;
  }
  if (value === 0) return range.min;
  if (value === 127) return range.max;
  const raw = range.min + (value / 127) * (range.max - range.min);
  const rounded = Number(
    (Math.round(raw / range.step) * range.step).toPrecision(12),
  );
  return Math.min(
    Math.max(range.min, range.max),
    Math.max(Math.min(range.min, range.max), rounded),
  );
}
export function operationFor(ref, value) {
  return {
    ...ref,
    id: "midi",
    value: ref.kind === "channel.phase" ? (value ? 180 : 0) : value,
  };
}
export function targetAvailable(ref, project, state) {
  if (ref.kind === "surface.button")
    return project.buttons.some((b) => b.id === ref.buttonId);
  try {
    resolveOperation(
      operationFor(ref, mapValue(defaultRange(ref, state), 0)),
      state,
    );
    return true;
  } catch {
    return false;
  }
}
export function validateMappings(mappings, limit, validateOperation) {
  const check = (ok) => {
    if (!ok) throw Error("Invalid MIDI mapping");
  };
  const bounded = (v, a, b) => Number.isFinite(v) && v >= a && v <= b;
  const id = (v) => typeof v === "string" && v.length > 0 && v.length <= 512;
  check(Array.isArray(mappings) && mappings.length <= limit);
  const sources = new Set();
  let count = 0;
  for (const mapping of mappings) {
    const { source, targets, enabled } = mapping;
    check(enabled === undefined || typeof enabled === "boolean");
    check(
      id(source.portId) &&
        Number.isInteger(source.channel) &&
        bounded(source.channel, 1, 16) &&
        ["cc", "note"].includes(source.family) &&
        Number.isInteger(source.number) &&
        bounded(source.number, 0, 127) &&
        (source.trigger === undefined ||
          (source.family === "note" &&
            (source.trigger === "on" || source.trigger === "off"))),
    );
    const key = sourceKey(source);
    check(!sources.has(key) && Array.isArray(targets) && targets.length > 0);
    sources.add(key);
    count += targets.length;
    check(count <= limit);
    const seen = new Set();
    for (const { ref, range } of targets) {
      const base = defaultRange(ref),
        key = targetKey(ref);
      check(!seen.has(key) && range.type === base.type);
      seen.add(key);
      check(
        bounded(range.min, base.min, base.max) &&
          bounded(range.max, base.min, base.max),
      );
      if (base.type === "continuous")
        check(
          Number.isFinite(range.step) &&
            range.step > 0 &&
            range.step <= base.max - base.min,
        );
      else check(range.min !== range.max && bounded(range.decision, 0, 100));
      if (ref.kind === "surface.button") {
        check(id(ref.buttonId));
        continue;
      }
      const allowed = ["kind", "channel"];
      if (ref.kind.startsWith("effect.")) allowed.push("instance");
      if (ref.kind === "effect.primary") allowed.push("parameter");
      if (ref.kind.startsWith("send."))
        allowed.push("sendDiscriminator", "sendTarget");
      check(Object.keys(ref).every((k) => allowed.includes(k)));
      validateOperation(operationFor(ref, mapValue(range, 0)));
    }
  }
}
