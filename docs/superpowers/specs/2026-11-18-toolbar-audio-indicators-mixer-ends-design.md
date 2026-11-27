# Toolbar Appearance Controls and Mixer Slot Ends

## Intent

Keep appearance controls close to Audcore Settings, move the live audio readout to the bottom bar, and make the available send/FX insertion space match its intended direction. Preserve the current skin shell and native host state as the authority.

## Goals

- Add one light/dark toggle and separate Coolicons zoom-in/zoom-out buttons immediately before the existing top-toolbar Settings button.
- Use the host's `appearance.setTheme` and `appearance.setScale` APIs. The zoom buttons step through the overall skin scale range already used by the app; the theme control toggles the current host theme and uses one state-aware icon.
- Move the existing live sample-rate, latency, and buffer-frame readout to the far right of the bottom shortcut bar, ordered sample rate, delay, buffer size.
- Ensure the send list has an insertion slot before its first send and does not synthesize an extra empty slot after its last send. Preserve explicit saved send gaps.
- Keep the FX delay indicator adjacent to the last effect by default. When the pointer hovers that adjacent slot, move the indicator to the following FX slot; return it when the pointer leaves. Keep the following slot available so the FX insertion target remains usable.

## Non-goals

- Do not move or recreate the native Settings button, add a second toolbar row, or alter audio-device settings.
- Do not change project storage, theme palette, existing readout values, FX/send ordering semantics, or unrelated mixer layout.
- Do not remove deliberately saved empty send slots.

## Constraints

- The current shell has a top `#toolbar` and bottom `.shortcut-help` strip. The host bridge exposes theme and skin-scale setters; audio-device setting setters are not exposed to the skin.
- Icons are curated under the repository's existing Coolicons asset and license workflow.
- The mixer is virtualized and rebuilt from saved slot state, so the synthetic send insertion slot and temporary delay relocation must not mutate saved layout.
- Existing native appearance notifications remain responsible for updating theme and scale after host acceptance.

## Approaches

- **Reuse the existing top toolbar and bottom shortcut strip (chosen):** Add the three appearance buttons before Settings and place the readout at the footer's right edge. This uses the exact positions requested and existing host APIs without increasing the mixer-height cost.
- **Create a dedicated bottom control bar:** Relocate Settings and appearance controls with the readout. This adds a toolbar row, consumes mixer space, and breaks the requested placement relative to the existing Settings button.
- **Keep the audio readout in the top toolbar:** This minimizes layout change but contradicts the requested bottom-bar placement.

## Implementation Calls

- Use Coolicons line/regular `zoom-in` and `zoom-out` assets; use one theme button whose icon and accessible label indicate the destination theme.
- Treat magnification as the host's overall skin scale, not audio-device configuration. Step through the supported 0.75–2.0 scale range in 0.25 increments, clamp at both ends, and preserve host persistence by using `appearance.setScale`.
- Render one non-persisted send insertion slot before the first send; do not append a generated trailing placeholder. Retain any saved empty send cells.
- Render the delay indicator in the first empty FX slot after the last effect. While the pointer is within that slot, move the indicator into the following empty FX slot without changing the saved FX slots; restore its default position on pointer exit.

## Verification

Add focused browser checks for the theme and zoom host calls, icon/label state, bottom-right readout order, send insertion above the first send with no generated trailing send slot, and delay-indicator movement on hover. Run the unit suite and the relevant mixer/shell browser checks, then inspect the updated surface at normal and narrow widths.
