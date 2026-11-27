# Skin History and FX Insertion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix FX insertion and make completed mixer and surface actions undoable from one skin timeline without guessing Audcore history.

**Architecture:** The existing history coordinator serializes edits and replay, owns local deltas, and associates only confirmed native steps. Mixer and recorder report action boundaries to it; the footer and shortcuts read its status. Confirm the native contract before deciding which events and outcomes can establish a step.

**Tech Stack:** Existing Audcore bridge, vanilla ES modules, Node test runner, Playwright preview, portable native Audcore.

**Spec:** `docs/superpowers/specs/2026-11-21-skin-history-and-fx-insertion-design.md` (approved; `a592b5b`).

## Global Constraints

- No host/bridge, dependency, project format, or storage quota changes; history is in memory. Preserve existing saved layouts, recorder toggle pairing, and user worktree changes.
- Do not install intermediate builds over the user's skin or probe their running session/project. Use a disposable native instance/project; report when isolation cannot be verified.
- No native history call for skin-only entries; exactly one for a confirmed native step. Do not guess origin, repeat a replay on failure, or fall through into untracked native history.
- On uncertainty leave edits in place and disable skin history, not editing/saving. Warning: **Skin edits can no longer be undone. Restart the skin.** Display left of sample rate. A same-binding resync does not restore history.
- Finish each code task with focused red/green tests and a scoped commit. Do not package the partially migrated coordinator for use.

## Review Focus

- An external change matches a prior graph exactly: no local delta is replayed by matching values alone (Task 2).
- Reopening the same file while an old edit is delayed: no queued old write, local commit, or late group close can affect the new edit group (Task 2).
- A picker resolves before the new rack identity arrives: stay on the selected channel/slot; do not close a confirmed add out of its edit group (Task 3).
- Releasing capture twice or dragging back to the initial value: one finish; preserve native alignment even for net-zero gestures (Task 4).
- Narrow windows or long translations: the warning still precedes the readout, is announced once, and does not hide sample rate, latency, or buffer (Task 5).

---

## File Map

| Area | Files and responsibility |
| --- | --- |
| Native contract and fixture | `docs/verification/skin-history-native.md` records test build, bridge evidence, and limitations; `tests/fixtures/host/` retains a minimal, sanitized failing event sequence only if needed. |
| Ownership and lifetime | `control-surface/operations/history.mjs` owns edit queue, replay, cursor and suspension; `operations/executor.mjs` reports button outcomes; `host/adapter.mjs` and `host/store.mjs` classify observed events; `main.mjs` binds document lifetime. |
| Structural mixer actions | `control-surface/mixer/actions.mjs` owns picker and slot plans; `mixer/model.mjs` reconciles only valid live identities; `mixer/view.mjs` and `mixer/style.css` own hit-testing and dispatch. `main.mjs` validates the candidate before publishing or saving. |
| Live changes and macro edits | `control-surface/mixer/view.mjs` routes controls into groups; `operations/recorder.mjs` buffers and commits a gesture's final recorded values; `operations/catalog.mjs` and `operations/pairing.mjs` remain the source of supported operations and pairing. |
| Warning and verification | `control-surface/ui/{shell,shortcuts,i18n}.mjs`, `control-surface/style.css` and `mixer/shortcut-help.mjs` render and consume status. `tests/` and `tools/verify-*.py` verify the live and simulated paths. |

### Task 1: Establish the Native Contract

**Files:** Create `docs/verification/skin-history-native.md`. Reference `docs/verification/surface-history-grid.md`, `tests/fixtures/host/live-snapshot.json`, and the bundled `audcore-4317-portable.exe`.

**Interfaces:** Produces an evidence table: command/gesture, completion or cancellation signal, entry count, accepted update shape, replay notification shape, and unsupported/unknown cases. Tasks 2-4 consume it; preview event semantics cannot be the proof.

- [ ] Run `node --test tests/action-history.test.mjs tests/execution.test.mjs tests/seam-insertion.test.mjs tests/recording.test.mjs`. Record the baseline outcome.
- [ ] In an isolated portable instance, use a disposable main-mix rack matching the fixture. Reproduce the latency-slot and main-mix failures. Record actual picker result, revision ordering, rack IDs, slot layout, and selected entry point. Confirm both add pickers, cancel/duplicate, copy/reorder/remove, one-shot controls, multi-write and net-zero gestures, and an interrupted group. Use known scratch edits to measure actual native step counts, including adjacent repeated states and native Undo/Redo outside the skin. Verify what distinguishes a real new/open (including same file) from gap/resync. Do not substitute a synthetic missing ID for a live reproduction.
- [ ] Save the observations and commit the evidence file. Gate: if a required normal path cannot be implemented with the observed host contract, state the blocker and evidence before claiming coverage. Do not paper over it with timeouts or fingerprints.

### Task 2: Confirmed History and Document Lifetime

**Files:** Modify `control-surface/operations/{history,executor}.mjs`, `control-surface/host/{adapter,store}.mjs`, `control-surface/main.mjs`, and `control-surface/project/commands.mjs` if the binding signal needs to pass through it. Test in `tests/action-history.test.mjs`, `tests/execution.test.mjs`, and `tools/verify-document-transitions.py`.

**Interfaces:** Keep `createActionHistory(options)`, `recordProject(before, after)`, `undo()` and `redo()`. `runEdit(work)` queues `work(edit)` and returns its promise; `edit.check()` enforces its lease, `edit.native(expectation, invoke)` runs a guarded native mutation, `edit.operation(op)` resolves and executes an existing catalog operation, and `edit.project(update)` applies a tracked validated project update. A native expectation defines the allowed observed changes and a terminal result (`applied`, `no-op`, or still pending), using Task 1's evidence. Expose `getStatus()` returning `{disabled, canUndo, canRedo}`, `bindDocument(binding)` for a confirmed new loaded instance, and `invalidatePending()` to expire leases without clearing the sticky warning. Notify `onStatusChange()` only when the visible state changes.

- [ ] Add `mixed edits and confirmed intervening native edits replay in order`: for skin-only, native-only (including a verified external forward step), and mixed entries, `assert.deepEqual(nativeCalls, ["undo", "undo", "redo", "redo"])` after both full traversals; assert exact initial/final audio and project, no begin/end for a skin-only edit, and cursor stays put until correlated replay confirms. Replace the legacy pre-skin fallback expectation with `assert.equal(nativeCalls.length, 0)` at the untracked boundary.
- [ ] Add `external patch matching a prior graph never replays local deltas`: publish an ambiguous graph patch with a prior graph value, queue Ctrl+Z and redo equivalents; assert `history.getStatus().disabled === true`, zero native replay calls, unchanged project, and sticky suspension after same-binding resync. Also test neutral telemetry, an ambiguous event during a group, a rejected replay, and a native replay followed by a failed local commit. A fresh skin edit after Undo drops redo, even if Audcore retained its own branch.
- [ ] Add `same-file reload isolates old work`: hold one edit and a queued replay, invalidate the leases, bind a new loaded instance of the same file, then release the old promises. Assert no stale native write, local delta, or replay; trace that old group close occurs before any new group open (or the host has retired it), and a canceled open does not reset suspended history. Add `failed button records only its confirmed prefix without toggling`: check the old latch, the restored/reapplied prefix, and disabled status for unknown outcomes.
- [ ] Run `node --test tests/action-history.test.mjs tests/execution.test.mjs`; expect failures for the old cursor/origin and lease behavior.
- [ ] Implement the interfaces. Capture observed evidence before dispatch and keep the listener until the correlated terminal outcome. Open a native group lazily just before the first native mutation; drain and close exactly once in `finally`. Track transport/other reversible non-history values separately from native steps; use the existing latch and extra-value meanings. Pass only owned project deltas through the edit context; do not sweep unrelated project edits into an open transaction. Commit replay cursor only after validated local restore, never automatically compensate on a partial replay. Remove external fingerprint-search replay and native passthrough. Distinguish binding from store epoch; handle busy and resync without treating every snapshot as a new document. Migrate the executor to one queued `runEdit`; remove its independent group and avoid waiting for its own queue from inside an edit. Keep unmigrated mixer calls working until Tasks 3-4; no partial build is a release candidate.
- [ ] Re-run both unit suites and run `python tools/verify-document-transitions.py` with the preview server. Expect zero failures. Commit only history, lifetime, executor and related test changes.

### Task 3: FX Insertion and Sparse Rack Actions

**Files:** Modify `control-surface/mixer/{actions,model,view}.mjs`, `control-surface/mixer/style.css`, and the reconciliation path in `control-surface/main.mjs`; adjust `host/{adapter,store}.mjs` only if required by the observed identity sequence. Test in `tests/{seam-insertion,effect-selection,send-selection,mixer-async,action-history}.test.mjs`, and `tools/verify-toolbar-audio-slots.py`.

**Interfaces:** Use the Task 2 edit context. Pass `edit` into `actions.insert(payload, anchor, edit)` and the other mutating mixer actions, not into `canDrop` or slot planners. Mutating calls use `edit.native` for guarded audio work and `edit.project` for the intended slot/layout write. Existing `planSlotDrop` semantics and stable slot IDs remain the authority for layout.

- [ ] Add `latency row opens FX picker when the next row is clipped` to the browser suite. At a rack height exposing one trailing slot, click the center under the latency label and activate the same indexed add button with keyboard and touch. Assert one chooser call per activation, the selected slot index unchanged, and no extra or displaced slot.
- [ ] Add `main mix accepts the real picker sequence once identities are confirmed`. Use the sanitized Task 1 event sequence and a saved layout like `["xian", null, null]`. If adding at slot 3, assert `assert.deepEqual(fxSlots, ["xian", null, null, "selected"])` after confirmation, exact prior slots and rack after Undo, and exact selected placement after Redo. Delay the post-picker update; assert no invalid storage write or premature group close. Independently inject a commit failure after a confirmed add: assert the last valid layout is retained and one Undo removes the added FX. Cover successful cancellation, duplicate sends, and an unrelated or second arrival while waiting; do not guess which FX to place.
- [ ] Add `gap moves do not open Audcore history` and `order-changing moves restore layout and audio together`. Assert zero `beginEdit`/`endEdit`/Undo/Redo bridge calls on same-order moves, and exactly one native step plus exact old/new FX or send-slot arrays when order changes. Preserve existing send direction, FX edge/seam, cancellation, guarded copy/replacement, and sparse removal tests.
- [ ] Run `node --test tests/seam-insertion.test.mjs tests/effect-selection.test.mjs tests/send-selection.test.mjs tests/mixer-async.test.mjs tests/action-history.test.mjs`. With `node tools/serve-preview.mjs` running separately on loopback, run `python tools/verify-toolbar-audio-slots.py`. Expect the new regressions to fail before the fixes.
- [ ] Implement nonblocking latency hit-testing without relying on the next row; preserve the existing indicator and slot spacing where practical. Preflight slot bounds before native work. Reconcile from confirmed identities, never commit provisional/incomplete layouts, and avoid an unrelated layout overwrite while a picker is open. Recheck the channel, placement lease and expected order before each move or commit. Keep native additions undoable when only the chosen placement fails; do not throw away the confirmed step or attempt a guessed rollback. Migrate structural calls and skip the native group entirely for skin-only movements.
- [ ] Re-run the targeted unit/browser commands. Repeat the exact main-mix repro and round-trip on the disposable host; do not infer success from the preview. Commit the slot handling and regression tests.

### Task 4: Live Gestures and Macro Recording

**Files:** Modify `control-surface/operations/{history,recorder}.mjs`, `control-surface/mixer/view.mjs`, and `control-surface/main.mjs`. Test in `tests/{action-history,recording}.test.mjs` and `tools/verify-surface-history-grid.py`.

**Interfaces:** Add `history.beginGesture()` returning `{write(work), finish()}`. `write` queues `(edit) => Promise<void>` using the Task 2 context; `finish()` is idempotent and drains allowed pending writes before closing the edit. `recorder.beginGesture()` returns `{commit(edit), discard()}` for the current recording session. During that group the recorder buffers only confirmed, owned recordable updates. Use `commit(edit)` once before history finalization and discard on invalidated binding or an obsolete recording session.

- [ ] Add `recorded slider drag restores live gain and macro as one step`: begin with `-12` dB, confirm writes `-10`, `-8`, `-6`, and assert live gain follows accepted values. Before finish assert the macro has no intermediate commit; after finish assert the recorded final value is `-6` with initial paired baseline `-12`. Assert one native begin/end and one Undo/Redo call each, restoring then reapplying both live gain and the authored macro. Replay must not append macro operations. Preserve existing first-baseline and selected on/off list tests.
- [ ] Add `lost capture and release finish the same gesture once`: queue writes, deliver both end signals, then assert `(beginCount, endCount, historySteps)` is `(1, 1, 1)` for a confirmed edit and `(0, 0, 0)` before the first write. A drag to the initial value must follow Task 1's measured native step count; after a no-op local gesture preserve the redo branch. Cover repeated arrow keys up to blur, hide/cancel after an accepted prefix, and an Undo requested before the last write settles.
- [ ] Run `node --test tests/action-history.test.mjs tests/recording.test.mjs` and the new browser gesture via `python tools/verify-surface-history-grid.py` against the preview. Expect the new grouping assertions to fail first.
- [ ] Implement the gesture interfaces, replacing the mixer's independent group queue. Use the same path for pointer/key-repeat gain and send level. Route single-write controls and bypass paint through declared actions. Leave surface-only geometry changes as one `recordProject` commit per completed gesture. Capture confirmed transitions at the action boundary; feed existing `authorOperation` only the first baseline and final value by target. If native wet/primary editors expose usable group boundaries per Task 1, consume those; otherwise document the limitation instead of inferring mouse gestures with a debounce timer or adding controls. Stop active recording when history runs and keep regular recording/editing usable when history is disabled.
- [ ] Re-run unit/browser cases and verify a multi-write drag and a recorded gesture round-trip in the disposable native host. Commit coordinated gestures and recorder capture.

### Task 5: Restart Warning and End-to-End Acceptance

**Files:** Modify `control-surface/ui/{shell,shortcuts,i18n}.mjs`, `control-surface/style.css`, `control-surface/mixer/shortcut-help.mjs`, and the status wiring in `control-surface/main.mjs`. Create `tools/verify-skin-history.py`; update the obsolete history passthrough check in `tools/verify-embedded-polish.py`. Add final results to `docs/verification/skin-history-native.md`.

**Interfaces:** Read `actionHistory.getStatus()` from Task 2; derive toolbar disabled state and the persistent `.history-warning` in `#shortcut-help` from it. Observe status changes through the existing render scheduler. Keep the history command names and existing shortcuts.

- [ ] Add `unverified history remains disabled until a fresh binding`. After a local edit and a simulated external Undo/Redo, assert the exact English warning, `.history-warning` immediately before `.sample-rate`, and no native history calls for toolbar or keyboard replay attempts. Assert a held key is consumed without submitting repeated commands; a text field still gets normal text undo. Confirm editing, recording and Save still work; the warning survives a resync and leaves after restart or confirmed reopen. Verify a canceled open does not dismiss it.
- [ ] Add `history warning and audio readout fit at narrow widths`: verify English, Simplified Chinese, and Japanese at 1100 px and the skin's minimum supported width. Assert one warning node, `warning.right <= readout.left`, and visible rate, latency and buffer with hovered shortcut hints. A telemetry update must not recreate the live announcement. Keep the disabled toolbar controls keyboard-accessible through their normal labeling semantics.
- [ ] Run `python tools/verify-skin-history.py` against the preview before adding the UI; expect warning/shortcut assertions to fail. Implement the warning as a stable status element, localized via `i18n.mjs`, not the dismissible error popup. Reserve the right-aligned audio readout; wrap the warning as needed in the remaining footer space. Report unavailable history through disabled controls and consume both history directions outside editable controls without touching the bridge; preserve other shortcut behavior.
- [ ] Run `npm test` and, against the preview server at `http://127.0.0.1:54700`, run `python tools/verify-skin-history.py`, `python tools/verify-toolbar-audio-slots.py`, `python tools/verify-surface-history-grid.py`, `python tools/verify-document-transitions.py`, and `python tools/verify-embedded-polish.py`. Expect zero failures; do not commit incidental screenshots or generated results outside the plan. Stop the temporary server when done.
- [ ] Run `npm run package:skin -- .runtime/control-surface-history-qa.skin.audcore` and exercise the resulting test package only in the isolated native instance. Verify main-mix insertion, latency-slot insertion, native/local interleaving, recorded drag undo/redo, and the warning/reset behavior. Refresh the evidence table with results and residual host observability limits. Run `git diff --check` and commit the UI, test and acceptance changes; do not ship over a failed native acceptance or replace the installed skin.
