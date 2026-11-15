# Sidebar and window gestures

Implements the user's eight corrections to1.5.0. Use the supplied screenshots as visual references, not instructions. Preserve the current native project and audio state.

Recreate the narrow original sidebar: colored mixer/menu glyph, native Add channel, filled play/pause, compact sample rate/buffer-frame/latency readouts, outline settings and eye visibility glyphs. Retain quick visibility list and portable files as icon buttons with localized accessible labels. Use shared28px logical icons/40px hit areas for sidebar, channel link and panel controls. Narrow windows scroll controls rather than losing them.

After the FX add control, show active chain latency only when positive; format milliseconds compactly, red at or above10ms. Derive samples from current effectInfo and sample rate, excluding offline/bypassed effects and channel FX bypass. Do not invent unavailable audio values.

Resolve horizontal track/spacer drop positions to a single canonical boundary among displayed mixer items; both sides of the same boundary have one cue and one result. Spacers drag by their bottom handle, and reorder as surface objects without creating audio channels. Keep UUID anchors, widths and hidden/missing anchors compatible. Track moves update affected spacer anchors so visible mixed-item order matches the cue. Native track order remains guarded.

Blank mixer/FX/send/gap/spacer areas and panel background drag the application window. Controls, resize/divider handles, tile buttons and scrollbar gutters retain their own gestures. Floating panel title still moves that panel. Spacer bottom click/context menu opens configuration.

User confirmed panel scale is independent of audcore global scale. Store optional panel.scale (0.5..2, default1) in .audctl; expose percentage in Layout. Keep panel geometry and tile spans in panel-local units, transform pointer coordinates consistently, clamp to actual available viewport, and reserve the correct dock width. Import/recovery applies no native audio or visibility setters.
