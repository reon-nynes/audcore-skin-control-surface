/** Product calibration: 100% equals the previous 75% visual density. Never include DPI. */
export const uiScale = (scale) =>
  0.75 * (Number.isFinite(scale) ? Math.max(0.75, Math.min(2, scale)) : 1);
