export const curves = {
  linear: (t) => t,
  "ease-in": (t) => t * t,
  "ease-out": (t) => t * (2 - t),
  "s-curve": (t) => t * t * (3 - 2 * t),
};
export function curveProgress(curve, progress) {
  return curves[curve ?? "linear"](Math.max(0, Math.min(1, progress)));
}
export function supportsRamp(op, state) {
  if (op.kind === "effect.primary") {
    const effect = state?.channels
      .get(op.channel)
      ?.effects.find((e) => e.instance === op.instance);
    const meta = effect?.primaries.find((p) => p.id === op.parameter)?.metadata;
    const range = meta?.maximum - meta?.minimum;
    return !(meta?.step_count > 0 || meta?.is_discrete || (range > 0 && meta?.step >= range));
  }
  return ["channel.gain", "channel.phase", "send.level", "effect.wet"].includes(
    op.kind,
  );
}
export function defaultTiming(canRamp) {
  return { delayMs: 0, durationMs: canRamp ? 200 : 0, curve: "linear" };
}
