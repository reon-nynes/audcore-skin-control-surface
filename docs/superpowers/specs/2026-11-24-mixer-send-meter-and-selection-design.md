# Mixer sends, metering, and track selection

## Intent and approaches

Make the length of each send fill reflect its available gain, make the signal under the fader readable, and make spacer placement follow the track the user just selected.

The agreed approach keeps the existing mixer strips, send controls, meter frames, and layout model. Matching the FX row geometry fixes the send gutters at their source. Extending only the painted bar would leave its edges outside the interactive row. For RMS, a time-based envelope with different rise and fall times lets an onset register promptly while quiet passages settle gradually. A fixed average over a number of frames would change speed with host delivery cadence.

## Send rows and position markers

- Align the painted send row with the two inside edges of the track, as for FX rows. Keep the icon and label internally padded. Map −60 dB to 0% and the active send maximum to 100%, using the same calculation during initial paint, drag, keyboard adjustment, numeric commit, and settings changes. With the limit off, 0, +3 and +6 dB occupy approximately 91%, 95.5% and 100%. With the limit on, 0 dB fills the row.
- Keep the right half clickable and draggable at all times. On hover or keyboard focus, show the numeric text with a transparent background over the current fill. Keep the destination control on the left. A stationary click on the right opens numeric entry. Commit a valid edit once on Enter, focus loss, or a pointer press elsewhere, including on controls that prevent focus movement. The outside control must still receive its action. Escape cancels. Retain current range validation.
- Use the existing sidechain icon and display the destination name without an added sidechain descriptor. Resolve the destination from host identity when available to preserve user names containing “侧链”. Keep the existing missing-target fallback.
- Read recording and send positions independently. Draw a shared fixed-width I for pre-effect and E for after-effect. After-fader is the default and has no glyph. Place the REC marker at the lower left without covering the recording group number. Prefix each send destination with its own marker. Keep the full destination available in its tooltip.

## Metering, fader, and shortcut space

- Smooth the displayed RMS of each channel and stereo lane independently using elapsed time. Use exponential time constants of 100 ms rising and 350 ms falling, in linear amplitude before conversion to the visual scale. Keep raw peak hold and clip detection responsive. Clear smoothing state when the project or channel identity changes.
- Follow the host's **Enable loudness meter** setting at startup and when changed. When enabled, loudness uses the existing RMS track color and RMS uses a lighter tint. When disabled, hide loudness immediately and give RMS the main track color. Missing loudness data paints no loudness. Keep one host meter subscription and update its loudness request when the bridge supports it.
- Stack the meters below the fader. Make the overlapping fader fill translucent while keeping the fader outline, handle and clip control legible and usable in both themes. Tune the exact opacity and lighter tint in the running mixer.
- Reserve the vertical footprint of a bound shortcut, including modifiers, with a little space above and below. Include that height in the existing decision to hide controls as the strip shrinks. Binding a shortcut should neither shift neighboring controls nor cause overlap with REC or Mute.

## Track selection and spacer placement

- Track one transient channel identity within the skin. Clicking a strip, including one of its controls, selects it and draws a thin inset outline around its track name at the bottom, without moving content. Clear it on an empty mixer-background click, focus entering the control-surface panel, disappearance of the selected track, or project change. An empty FX/send slot inside a track belongs to that track. Focus moving among mixer controls or into the Add spacer menu keeps the insertion target available.
- When the user chooses a spacer width, insert immediately after a selected left-aligned track or immediately before a selected right-aligned track, in that track’s alignment group. Preserve adjacency even when spacers already share the anchor. With no available selection, append to the left-aligned group. Use the existing project spacer order and undoable edit. Selection itself stays out of project storage and Undo/Redo.

## FX bypass gesture and host contract

- Ctrl+click on an individual FX bypass dot toggles that plugin instance online or offline, including restoring an offline instance. Dispatch one command, without starting a bypass-paint gesture. Preserve plain click/drag bypass, Ctrl+click on the FX name to replace, and whole-chain bypass. Add the localized gesture to contextual shortcut help on the dot in both states when supported.
- Verify the host contract before connecting the gesture. The bundled bridge reference documents per-instance bypass and the native FX menu. A direct online/offline setter has yet to be confirmed. Verify the loudness preference and tap-position values against host snapshots and changes as well. The local application config contains `channel_loudness`, which by itself does not establish that the skin can read it. If any required capability is missing, identify the host dependency. A local flag, simulated success, or a preview-only command cannot establish native support.

## Acceptance

Verify both gain limits, right-half hover and drag, and manual entry followed by a click on blank space and on another control. Check all three tap positions, including a sidechain, plus bound and unbound shortcuts at reduced strip height. Exercise meter attack and decay at two frame rates, stereo independence, clip responsiveness, and switching the actual loudness setting while signal is present. Visually check meter layering in light and dark themes. Check spacer placement on each side with existing neighbors, after deselection, and after Undo. Verify the plugin’s online/offline state and ordinary bypass independently in the host. Report which checks ran in the preview and which ran against Audcore.
