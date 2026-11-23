/** The real bridge forwards message.meters as an array, outside authoritative revisions. */
export const PEAK_HOLD_MS = 650;
export const PEAK_DECAY_PER_SEC = 24 / 72; // 24 dB/s across the -60..+12 dB meter span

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
    const hasStereoRms =
      Number.isFinite(meter.rms_l) &&
      meter.rms_l >= 0 &&
      Number.isFinite(meter.rms_r) &&
      meter.rms_r >= 0;
    let rmsL, rmsR;
    if (hasStereoRms) {
      rmsL = meter.rms_l;
      rmsR = meter.rms_r;
    } else {
      const maxPeak = Math.max(meter.peak_l, meter.peak_r);
      if (maxPeak > 0) {
        rmsL = meter.rms * (meter.peak_l / maxPeak);
        rmsR = meter.rms * (meter.peak_r / maxPeak);
      } else {
        rmsL = meter.rms;
        rmsR = meter.rms;
      }
    }
    levels.set(id, {
      peak: meter.peak,
      peakL: meter.peak_l,
      peakR: meter.peak_r,
      rms: meter.rms,
      rmsL,
      rmsR,
    });
  }
  return levels;
}

/** Share the fader's -60..+12 dB scale; silence and sub-floor signals stay dark. */
export function meterFraction(amplitude) {
  if (!Number.isFinite(amplitude) || amplitude <= 0) return 0;
  return Math.max(0, Math.min(1, (20 * Math.log10(amplitude) + 60) / 72));
}

/** Advance a classic DAW peak-hold indicator: instant attack, brief hold, smooth falloff. */
export function stepPeakHold(hold, peakAmplitude, barFraction, now) {
  const peakFraction = meterFraction(peakAmplitude);
  const floor = Math.max(peakFraction, barFraction);
  const clipThreshold = meterFraction(1);
  if (!hold) {
    return {
      level: floor,
      clipping: peakAmplitude >= 1,
      holdUntil: floor > 0 ? now + PEAK_HOLD_MS : 0,
      updatedAt: now,
    };
  }
  let level = hold.level;
  let holdUntil = hold.holdUntil;
  let clipping = hold.clipping;
  if (floor >= level && floor > 0) {
    level = floor;
    holdUntil = now + PEAK_HOLD_MS;
    clipping = peakAmplitude >= 1;
  } else if (level > floor && now > holdUntil) {
    const dt = Math.max(
      0,
      (now - Math.max(hold.updatedAt, holdUntil)) / 1000,
    );
    level = Math.max(floor, level - PEAK_DECAY_PER_SEC * dt);
    if (level < clipThreshold) clipping = false;
  }
  if (level <= 0) {
    level = 0;
    holdUntil = 0;
    clipping = false;
  }
  return { level, clipping, holdUntil, updatedAt: now };
}
