# Mixer sends, meters, and track selection implementation plan

> **For agentic workers:** Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task by task. Check off verified steps.

**Goal:** Make send gain and tap positions readable, steady the meters beneath the fader, and place spacers beside the current track.

**Architecture:** Extend the existing mixer view and presentation functions. The adapter translates confirmed Audcore contracts. The view owns transient selection and meter envelopes. The existing project edit path owns spacer history.

**Tech Stack:** JavaScript ES modules, CSS, Node’s test runner, Playwright, and the Audcore WebView bridge.

**Spec:** [Approved mixer design](../specs/2026-11-24-mixer-send-meter-and-selection-design.md)

## Global constraints

- Use −60 dB as the send minimum and 0 or +6 dB as the maximum according to gain limit.
- Use 100 ms rise and 350 ms fall time constants for displayed linear RMS. Preserve peak and clip timing.
- Use one meter subscription. Confirm host setting and command behavior against Audcore.
- Keep selection transient. Spacer insertion remains a project edit with one Undo step.

## Review focus

- An outside control prevents focus movement while a send edit is open. Both the edit and the outside action must land exactly once.
- A plugin alias contains “侧链”. Preserve the alias when removing the host’s sidechain descriptor.
- The loudness setting changes while nonzero loudness data is still cached, or a project reuses a numeric channel ID. Neither should leave stale meter paint.
- Multiple spacers already share a track anchor. The new spacer must be the immediate neighbor on the requested side.
- An FX instance is offline. Its bypass dot must still accept Ctrl+click when the host supports taking it online.

## Files and verification setup

Work from the skin repository. Channel normalization and native calls live in `control-surface/host/adapter.mjs`, subscription ownership in `control-surface/main.mjs`, mixer controls in `control-surface/mixer/`, and the spacer width menu in `control-surface/ui/shell.mjs`. Use existing tests and preview scenarios listed below. For browser checks, start `node tools/serve-preview.mjs` on its default port 54700 in a separate process. Run the Python scripts with the project’s Playwright-enabled interpreter.

### 1. Establish native contracts

- [ ] Inspect the installed bridge’s public surface and observe snapshots and patches in a disposable project. Toggle **Enable loudness meter** off, on, then off while keeping the meter subscription request fixed. The existing live fixture contains `meterOptions.loudness`. Establish whether it follows the user setting, the subscription request, or both.
- [ ] Change REC and a send independently through all three taps. Record the exposed fields and values for pre-effect, after-effect, and after-fader. Normalized sends already expose `send.tap`. Verify where Audcore exposes the recording position.
- [ ] Check for a public per-instance online/offline command. The bundled bridge reference exposes `effect.setBypass` and `menu.openEffect`. If a dedicated command exists, record its arguments, expected identity, and resulting rack patch in each direction. If absent, record the host dependency in the verification results and continue the independent work.
- [ ] Pin confirmed snapshot/patch examples in `tests/live-host.test.mjs` or its existing fixture. Run `node --test tests/live-host.test.mjs`. Update `tools/preview-bridge.mjs` only to reproduce contracts observed on the host. Commit the verified contract coverage.

### 2. Send fill, hit area, and numeric entry

- [ ] In `tests/mixer-routing.test.mjs`, exercise `sendLevelFillFraction(levelDb, maxDb)` against `[-60, 0, 3, 6]` with maximum 6 and expect `[0, 60/66, 63/66, 1]`. With maximum 0 expect `[0, 1, 1, 1]`. Run the test and confirm the positive-gain case fails.
- [ ] Update that function in `mixer/routing.mjs` and pass the active maximum from `bindSendLevel` in `mixer/view.mjs`. In `mixer/style.css`, align the send list with the FX list, keep padding on the contents, and make the right-half level button transparent in its interactive states.
- [ ] Extend `tools/verify-mixer-routing.py` to compare FX and send row bounds within one CSS pixel, inspect fill during a drag through 0 to +6, and exercise click-to-edit from the right half. Extend `tools/verify-mixer-editing.py` to type a valid level and click blank space, a second send, and a control which prevents blur. Assert one level write and the intended outside action. Cover Enter, Escape, and invalid input.
- [ ] In `bindSendLevel`, route outside pointer presses and blur through one idempotent close path. Remove temporary listeners when the editor closes or the mixer unmounts. Preserve the outside click target across any deferred render.
- [ ] Run the routing unit test and both browser scripts. Commit the send changes when all pass.

### 3. Tap markers and sidechain names

- [ ] In `tests/mixer-routing.test.mjs`, assert the observed tap values map to `I`, `E`, and an empty string, and missing taps use an empty string. Assert a sidechain destination whose alias is “侧链 Bus” retains that full alias. Run to reproduce the current missing behavior.
- [ ] In `mixer/presentation.mjs`, add `tapMarker(tap): string` using the verified mapping. Resolve a sidechain’s label by destination instance, preserving the existing missing-target fallback. Normalize the confirmed recording tap in the adapter. In `mixer/view.mjs` and `mixer/style.css`, reuse one fixed-width marker for REC and send names. Keep the REC group badge, sidechain icon, and destination tooltip.
- [ ] Extend `tools/verify-mixer-controls.py` with differing REC/send taps on one track. Assert equal rendered I/E widths, no marker after-fader, and distinct group badge and tap marker bounds. Run the routing test and controls script, then commit.

### 4. Meter response, preference, and fader stacking

- [ ] In `tests/mixer-feedback.test.mjs` cover `smoothRms(previous, target, elapsedMs): number`. A rise from 0 toward 1 for 100 ms gives approximately 0.6321. A fall from 1 toward 0 for 350 ms gives approximately 0.3679. Splitting either interval in half gives the same result within floating-point tolerance. Verify the tests fail before adding the function to `mixer/meters.mjs`.
- [ ] In `mixer/view.mjs`, keep per-channel and per-lane amplitude and timestamps alongside peak-hold state. Update smoothing against elapsed time before display scaling. Clear obsolete envelopes on project or channel replacement. Use instantaneous readings for clipping and peak hold.
- [ ] In `main.mjs` and the adapter, apply the confirmed preference on startup and on changes with the existing subscription. Immediately clear the loudness layer when disabled. In `mixer/style.css`, give loudness the original track color and enabled RMS a lighter tint. Put meters below the translucent fader fill while keeping its handle and the clip control usable.
- [ ] Extend the controls browser script with distinct stereo readings, project replacement, missing loudness, and a setting flip while the prior loudness value is nonzero. Check actual paint and click targets in both themes. Run the feedback test and controls script, then commit.

### 5. Stable shortcut height

- [ ] In `tests/strip-layout.test.mjs` exercise `visibleToolButtons` on either side of the minimum height for Shortcut and REC together. In the controls browser script compare an unbound shortcut with a two-line binding at that height. The neighboring buttons must keep their positions and have a visible gap.
- [ ] Update `mixer/strip-layout.mjs` and `mixer/style.css` to reserve the measured bound shortcut height plus top and bottom spacing, including when the control is unbound. Preserve the current order in which controls hide. Run `node --test tests/strip-layout.test.mjs` and the controls script, then commit.

### 6. Selection and spacer insertion

- [ ] In `tests/mixer-order.test.mjs`, assert the rendered order from `mixerItems` for a new spacer after a left track, before a right track, and at the left group’s end without a selection. Include two spacers at the same anchor and an empty left group. Run and confirm the current append behavior fails the adjacency cases.
- [ ] In `mixer/presentation.mjs`, add `insertTrackSpacer(project, state, selectedChannelId, spacer): Spacer[]`. Derive the insertion index and anchor from visual mixer order, preserving the order of existing neighbors. In `ui/shell.mjs`, send the resulting list through the existing width-menu project edit.
- [ ] In `mixer/view.mjs`, expose `getSelectedChannelId()` and `clearSelection()` from the mounted mixer. Select a strip when its controls receive a primary pointer action, including controls that stop propagation. Draw the inset outline on the selected track’s name button without rebuilding a control under the pointer. Wire panel focus and panel background interaction in `main.mjs`. Clear stale identities on project/track changes.
- [ ] Extend the controls browser script to select a track via a control, an empty slot, and after a rerender. Verify deselection on mixer background and panel focus, retention through the width menu, and one-step spacer Undo independent of selection. Run the order test and controls script, then commit.

### 7. Ctrl+click FX enablement and final verification

- [ ] If Task 1 confirmed the native command, add a targeted adapter/interaction test for online → offline → online. Each Ctrl+click must produce exactly one expected-identity command, no bypass write and no paint gesture. Include an offline dot and an unsupported host.
- [ ] Implement the confirmed adapter call and wire it in `mixer/view.mjs`. Keep ordinary bypass, FX name replacement, and chain bypass behavior. In `mixer/shortcut-help.mjs` and `ui/i18n.mjs`, show localized Ctrl+click help for both supported states. If the host lacks this capability, report it explicitly and leave the gesture unadvertised on that host.
- [ ] Run `node --test`, the three changed Playwright scripts, and `npm run package:skin`. In the disposable native project, verify the send sweep, the loudness preference during playback, the tap markers, and the two FX state transitions where supported. Record preview and native results separately, including any capability gaps. Commit verified implementation changes.
