/** The real bridge forwards message.meters as an array, outside authoritative revisions. */
export function normalizeMeters(frame, state) {
  const levels = new Map();
  if (!state.ready || !Array.isArray(frame)) return levels;
  const channels = new Map(
    [...state.channels.values()].map((c) => [c.identity.id, c.id]),
  );
  for (const meter of frame) {
    const id = channels.get(meter?.id);
    if (
      id === undefined ||
      ![meter.peak, meter.peak_l, meter.peak_r, meter.rms].every(
        (v) => Number.isFinite(v) && v >= 0,
      )
    )
      continue;
    levels.set(id, {
      peak: meter.peak,
      peakL: meter.peak_l,
      peakR: meter.peak_r,
      rms: meter.rms,
    });
  }
  return levels;
}
/** Share the fader's -60..+12 dB scale; silence and sub-floor signals stay dark. */
export function meterFraction(amplitude) {
  if (!Number.isFinite(amplitude) || amplitude <= 0) return 0;
  return Math.max(0, Math.min(1, (20 * Math.log10(amplitude) + 60) / 72));
}
