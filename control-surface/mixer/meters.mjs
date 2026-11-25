/** The real bridge forwards message.meters as an array, outside authoritative revisions. */
export const PEAK_HOLD_MS = 650;
export const PEAK_DECAY_PER_SEC = 24 / 72; // 24 dB/s across the default -60..+12 dB meter span

export function smoothRms(previous, target, elapsedMs) {
  const timeConstant = target > previous ? 100 : 350;
  return target + (previous - target) * Math.exp(-Math.max(0, elapsedMs) / timeConstant);
}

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
    const loudness = Number.isFinite(meter.loudness) ? meter.loudness : null;
    const hasStereoLoudness =
      Array.isArray(meter.stereo_loudness) &&
      meter.stereo_loudness.length >= 2 &&
      Number.isFinite(meter.stereo_loudness[0]) &&
      Number.isFinite(meter.stereo_loudness[1]);
    const loudnessL = hasStereoLoudness ? meter.stereo_loudness[0] : loudness;
    const loudnessR = hasStereoLoudness ? meter.stereo_loudness[1] : loudness;
    levels.set(id, {
      peak: meter.peak,
      peakL: meter.peak_l,
      peakR: meter.peak_r,
      rms: meter.rms,
      rmsL,
      rmsR,
      loudness,
      loudnessL,
      loudnessR,
    });
  }
  return levels;
}

/** Map a dB / LUFS value onto the -60..maxDb meter rail; sub-floor signals stay dark. */
export function dbMeterFraction(db, maxDb = 12) {
  if (!Number.isFinite(db) || db <= -60) return 0;
  const span = maxDb + 60;
  if (!(span > 0)) return 0;
  return Math.max(0, Math.min(1, (db + 60) / span));
}

/** Share the fader's -60..maxDb scale; silence and sub-floor signals stay dark. */
export function meterFraction(amplitude, maxDb = 12) {
  if (!Number.isFinite(amplitude) || amplitude <= 0) return 0;
  return dbMeterFraction(20 * Math.log10(amplitude), maxDb);
}

/** Advance a classic DAW peak-hold indicator: instant attack, brief hold, smooth falloff. */
export function stepPeakHold(
  hold,
  peakAmplitude,
  barFraction,
  now,
  maxDb = 12,
) {
  const peakFraction = meterFraction(peakAmplitude, maxDb);
  const floor = Math.max(peakFraction, barFraction);
  const clipThreshold = meterFraction(1, maxDb);
  const decayPerSec = 24 / Math.max(1, maxDb + 60);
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
    level = Math.max(floor, level - decayPerSec * dt);
    if (level < clipThreshold) clipping = false;
  }
  if (level <= 0) {
    level = 0;
    holdUntil = 0;
    clipping = false;
  }
  return { level, clipping, holdUntil, updatedAt: now };
}
