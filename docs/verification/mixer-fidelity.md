# Mixer fidelity verification

This is the historical1.4.2 report. Current1.5.0 changes and evidence are in [native refinement verification](native-refinement.md).

2026-11-14. Delivery revision1.4.2 extends the initial control surface. Audcore test executable0.0.3737; live MOTU Gen5 ASIO. All probes use the existing disposable copy and preserve the supplied original data/project.

## Interaction changes

The calibrated visual stage is `0.75 × audcore scale`. At100%, all nine strips measure82.5 CSS pixels (fixed110 logical pixels), matching the former75% density. OS DPI remains separate. Muted channels darken as a whole; offline FX have a red tint and stop icon. Links, add-FX and add-send are available by default. A shared draggable/keyboard-adjustable FX/send separator and send display slots are persisted in optional version1 `.audctl` fields.

FX names open editors on double-click. Pointer gestures do not select text or use HTML drag images. Moving through gaps is display-only; crossing FX changes the native chain. Dropping on occupied FX/send rows inserts using a blue line. Track footer drags use blue edge lines, including before/after placement. Cross-track FX drops copy the instance. Alt+Up/Down reorders FX/sends; Alt+Left/Right reorders tracks. Empty drop slots retain blue tint, including the send + row. Relative FX/send order follows native state while empty cells stay saved.

Channel/background menus use native channel/add-channel requests; browser context menus are suppressed. Link clicks open native link selection, with the link menu on right click. Send names use native destination selection and replace the old route while retaining absolute level, enable, tap and display position. The host bridge lacks a setSendTarget command, so replacement uses its guarded add/move/remove facilities and gets a new send UUID. Scenario operations referencing the old UUID remain unresolved, protecting against silently rebinding to another destination.

The right half of each send shows its level on hover/focus/drag. A click opens a number field that waits for Enter or blur, with Escape cancellation. Native probes established exact accepted bounds **-60…+6 dB**; -60.1,+6.1,-72,-80,-90,-96,-120,+12 were rejected. New controls and operation authoring use the measured bounds. Old files can still be parsed; an out-of-host-range operation fails whole-list preflight.

Meters show an RMS fill and a distinct peak marker. Silence and sub-floor levels do not show synthetic activity. All existing global language, panel modes, icons, toggle latches and absolute recording behavior remain.

## Evidence

- **67 Node tests passed**. Added coverage includes actual order deltas, native guard tuple, same-track gap vs crossing, occupied insertion, hidden track ordering, send slot migration, send selector replacement, measured send bounds, null primary metadata, and deferred copy/move interleavings.
- **18 browser workflow groups passed**: seven mixer, six follow-up interactions, five prior panel/language/scale/file workflows. The bridge used here is explicitly simulated and excluded from packaging.
- Actual native pointer gestures passed: FX reorder/copy, send reorder/level/enable, track reorder and live RMS. Original native audio and surface state were restored after the probe. See [native pointer report](mixer-native.json).
- Native typed editing sent no level setter while text was being entered and committed on Enter. A hardware-output send drag produced about-1.8 dB and restored its prior value, proving direct controls remain available while hardware-route macro replay is gated. See [send control report](mixer-send-controls.json).
- Native import/reload recovery emitted0/0 audio setters, preserved six icon references, and restored the seven-button user surface. Older `.audctl` files gain optional send display slots and their visible relative ordering reconciles to the current chain. See [file QA](mixer-file-qa.json).
- Strict production UI audit:0 findings. See [audit](mixer-audit.json).
- Final native destination-picker/primary-event follow-up is pending the user's current test; no unsupported primary variant is claimed reproduced yet.

## Native protocol findings

A real track reorder emits `{type:'order',ids,revision}`. Its `setOrder` expected guard is an array of tuples `[id,{chain_uuid,source_uuid},hidden,align_right]`, not a raw channel array or bare IDs. This was established from shipped-binary static LLVM inspection after REA's deep provider was unavailable, then confirmed by a guarded native no-op and actual pointer reorder. FX moves use the current source and target effect identities. FX copies use current source identity, destination channel and full destination rack. `moveSend` expects the full send list and current channel, rather than one send entry.

The single fresh review found two Important async races, no Critical/Minor findings. Both entered one fix pass: deferred native continuations retain a host lease and surface generation through every await, and copy candidates must match plugin identity uniquely; ambiguous additions are not guessed and concurrent layout entries are preserved. The reproducing tests were observed failing against the old code and passing after the fixes.

## Reproduce

Run `node --test`, start `node tools/serve-preview.mjs`, then use Python Playwright with installed Edge to run `tools/verify-mixer.py`, `tools/verify-mixer-feedback.py`, and `tools/verify-preview.py --case all`. Native file QA uses `tools/verify-host.py --help` against the explicitly started disposable WebView2 debugger. Repackage with `tools/package-skin.ps1`. Production package contains no preview bridge, tests, debugger scripts, or local recovery data.

![Mixer in the actual audcore copy](assets/native-mixer-1.4.png)
