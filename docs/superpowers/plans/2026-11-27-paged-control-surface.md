# Paged Control Surface Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Fit a paged grid to the panel and let operators author, run and interrupt timed actions in a compact button editor.

**Architecture:** Keep one ordered button collection and scope layout by page ID. A monotonic scheduler owns target timing and cancellation, while the existing history coordinator owns native writes, their acknowledgements and Undo. The editor, recorder and executor consume the same action data.

**Tech Stack:** Existing browser ES modules, CSS Grid, Audcore bridge, Node test runner and Python Playwright preview harness.

**Spec:** [Approved control surface design](../specs/2026-11-27-paged-control-surface-design.md)

## Global constraints

- Keep the grid within the visible panel body in docked, floating and fullscreen modes. Each axis supports 1 through 32 tracks. All pages share these dimensions.
- Use layout A at 360 px. Each recorded action gets one draggable line. Icons are optional and new choices come from the built-in emoji set.
- New continuous actions default to 0 s delay, 0.2 s change time and Linear. A saved zero duration is instantaneous. Legacy actions migrate with 0 s delay and 0 s change time. Discrete changes run once after their delay.
- Preserve stable target IDs, existing project size limits, embedded-document isolation, host capability checks, English, Chinese and Japanese UI strings, toggle pairing and existing native undo safeguards.

## Review focus

1. A delayed acknowledgement arrives after a manual move or document replacement. The old value must never win. Tasks 3 and 4.
2. A second button takes over one parameter while the first button still has unrelated fades and a delayed change to the shared target. Only older work on the shared target expires. Task 3.
3. An imported sparse layout has a tile taller than its saved page or a last tile thousands of rows below the first. Preserve whole buttons without allocating thousands of blank pages. Task 1.
4. A user enters an explicit zero, re-records a target, then edits its generated opposite. Timing, order and pairing survive reload. Tasks 2 and 6.
5. A pointer drag loses capture during resize or page navigation. Other pages and the last committed placement remain intact. Tasks 5 and 6.

## File map

Paths below are relative to the repository root. Production modules live in `control-surface/`.

| Area | Files and responsibility |
|---|---|
| Project data | `project/model.mjs`, `project/codec.mjs`, `project/embedded.mjs`, `project/storage.mjs` for creation, validation and all load paths. New `project/pages.mjs` for bounded placement and page operations. |
| Actions | `operations/catalog.mjs`, `operations/pairing.mjs`, `operations/recorder.mjs`, `editor/model.mjs` for authoring. New `operations/timing.mjs` for shared timing constants/curve math and `operations/scheduler.mjs` for elapsed time and ownership. |
| Host integration | `operations/executor.mjs`, `operations/history.mjs`, `mixer/actions.mjs`, `mixer/view.mjs`, `main.mjs` for press acceptance, manual gestures, linked writes, document lifecycle and undo. Use existing `host/adapter.mjs` capabilities and normalized primary metadata. |
| Surface UI | `panel/layout.mjs`, `panel/view.mjs`, `panel/style.css`, `ui/shell.mjs`, `ui/i18n.mjs` for fitting, navigation and page management. `editor/view.mjs`, `editor/style.css`, `ui/files.mjs` and new `ui/button-icons.mjs` for the inline editor, choices and legacy icon display. |

### Task 1 · Version the saved model and migrate existing surfaces

**Interface.** Add `normalizeProject(raw) -> ProjectV2` to the codec. Write project payload version 2 with ordered `pages: [{id, name}]`, `button.pageId`, optional `emojiId` and `color`, plus action fields `delayMs`, `durationMs`, `curve`. Use nonnegative finite millisecond values and curve IDs `linear`, `ease-in`, `ease-out`, `s-curve`. Keep the legacy PNG `icon` reference separate. Storage envelope versions and keys already have independent meanings.

- [ ] Extend `tests/project.test.mjs`, `tests/embedded-project.test.mjs` and `tests/project-storage.test.mjs` with the same v1 fixture. Assert `gain.durationMs === 0`, IDs and original icon bytes survive, each whole tile fits, and `normalizeProject(normalizeProject(raw))` is deeply equal to its first result. Cover both embedded manifest versions, imports, recovery, a 3-row span on a 2-row page, row 65535, and invalid v2 page IDs, colors, icon IDs, curves or times.
- [ ] Run `node --test tests/project.test.mjs tests/embedded-project.test.mjs tests/project-storage.test.mjs`. Expect new migration cases to fail on the old reader.
- [ ] Validate the v1 structure before migration. Create a deterministic first page ID, grow dimensions enough for the largest span, reuse the sparse packing order and preserve in-bounds positions. Pack overflow in reading order into additional pages with deterministic IDs, skipping empty bands. Keep v2 validation strict. Keep `createButton(type = "normal", pageId = "page-1")` usable by existing callers and pass actual page IDs from production creation paths.
- [ ] Normalize at file import, embedded inline/chunked loads and recovery reads before current-schema validation or save. Recheck byte limits on write and keep the original binding protected if writing fails. Preserve the existing native history stack. Use the history signature checks to reject incompatible persisted skin undo snapshots across migration. Add a history restore regression for a migrated document and a v2 round trip.
- [ ] Run the three suites plus `node --test tests/action-history.test.mjs`. Commit the passing migration and fixtures as `feat: migrate surfaces to paged project data`.

### Task 2 · Author timing consistently

**Interface.** In the catalog add `supportsRamp(op, state) -> boolean`; in timing add `defaultTiming(canRamp) -> {delayMs, durationMs, curve}` and `curveProgress(curve, fraction) -> number`. Add `editorModel.setOperationTiming(id, patch)`; retain existing value-edit and pairing calls.

- [ ] In `tests/operations.test.mjs`, `tests/pairing.test.mjs` and `tests/editor-model.test.mjs`, assert new gain equals `{delayMs:0,durationMs:200,curve:"linear"}`, new mute has zero duration, and re-recording a gain edited to zero preserves zero and its position. Assert a generated opposite inherits timing and editing it explicitly protects it from later partner edits. Check curve values at 0, 0.25 and 1, including S-curve at 0.25 = 0.15625.
- [ ] Run `node --test tests/operations.test.mjs tests/pairing.test.mjs tests/editor-model.test.mjs` and confirm failures exercise authoring, including the recorder path.
- [ ] Apply defaults only when creating a new action. Keep millisecond storage separate from decimal-second display. Match gain, phase, send level, wet and continuous primary targets. Use available host metadata for discrete primary controls and preserve stable primary ID checks. Send taps, switches and names receive only a delay. At execution, resolve current capabilities again. Implement the four formulas in the spec and clamp progress to [0, 1].
- [ ] Run the focused suites and commit as `feat: author timed surface actions`.

### Task 3 · Schedule concurrent fades and target takeover

**Interface.** `createScheduler({now, wakeAfter, read, write, onFailure})` takes a monotonic millisecond clock, a cancellable one-shot wake function, a live target reader and a guarded async writer. Expose `start(pressId, ops, startMs) -> Promise<outcome>`, `takeManual(key)`, `cancelAll(reason)` and `idle()`. The write callback receives the operation plus an ownership check to run immediately before dispatch. The outcome records applied, superseded, skipped and uncertain rows. Keep the executor's public `press(buttonId)`, `cancel`, `idle` and `dispose` entry points.

- [ ] Add `tests/scheduler.test.mjs` with a fake clock and a controllable write acknowledgement. From 0 to −12 dB in 200 ms, assert −6 at 100 ms and −12 at 200 ms. Verify delayed Voice starts from its live value, and a delayed mute emits exactly one write. Cover all curves, same-time row ordering and a zero-time change.
- [ ] Add cases for two presses sharing only Music, an older delayed Music row due after takeover, manual takeover during the newer delay, and same-channel independent controls. Assert no stale writes, Voice's original deadline and fresh-press recovery. Withhold an acknowledgement through a clock jump and assert obsolete samples are dropped, the exact endpoint is delivered, and invalidating the document suppresses queued writes.
- [ ] Run `node --test tests/scheduler.test.mjs` and confirm the new behavior fails before implementing it.
- [ ] Implement scheduling in `operations/scheduler.mjs` using press sequence, row order, stable `operationKey`, per-target ownership generation and elapsed-time sampling. Bound outstanding work by target, service due targets fairly and coalesce intermediate samples. Start a takeover at its own due time. Reconcile an in-flight write before reading the new baseline. Round only to the host's required precision. A failed target cancels remaining work from its press and leaves other presses runnable.
- [ ] Run the scheduler suite. Commit as `feat: schedule interruptible per-control fades`.

### Task 4 · Integrate playback, manual gestures, recording and Undo

**Interface.** Connect the scheduler through `createExecutor`. Extend history with `beginPlaybackSegment() -> {write(work, key), finish()}`, using its existing serialized transaction machinery. Expose `executor.takeManual(op)` before manual bridge writes and a freeze/drain hook for history navigation. A playback segment may contain more than one overlapping press and may close while the scheduler continues. Never hold the global edit queue waiting for a future deadline.

- [ ] Extend `tests/action-history.test.mjs` and `tests/mixer-history.test.mjs` using their actual executor/recorder wiring and fake host. Cover two overlapping toggles, refusal during preflight, loss of target after partial success, an isolated instantaneous press, a late linked-peer patch, external manual takeover, and document replacement. Assert one accepted latch change per press and at most one recorded row per target.
- [ ] Exercise chronological history with a known three-step sequence. Start Music and Voice fades, move Music manually, then let Voice finish. First Undo returns Voice to its manual-edit boundary and leaves Music at the manual value. Second Undo restores Music just before the manual move. Third Undo restores pre-press state. Redo replays these boundaries. Also undo during a delay and verify no subsequent timer changes the host.
- [ ] Run `node --test tests/action-history.test.mjs tests/mixer-history.test.mjs` to establish the failing cases.
- [ ] Preflight and snapshot at acceptance, latch once, then schedule. Reuse history's observed writes, linked-peer matching and acknowledged native operations. Close native groups before yielding to an independent edit. Aggregate completed native steps and skin deltas into a logical playback segment until manual intervention or completion. Avoid one Undo entry per timer tick. Preserve grouped immediate presses even when host writes complete asynchronously.
- [ ] Call takeover on the first manual movement through mixer gestures, keyboard or direct edits. Route authoritative external changes through the same ownership rules after accounting for expected playback echoes and linked peers. Guard queued callbacks again at dispatch. Keep recorder gesture aggregation and accepted partial results. Wire both toolbar and shortcut Undo/Redo, surface replacement, host epoch changes and disposal through cancellation and drain.
- [ ] Run the history, scheduler and native reliability suites. On a disposable native document, exercise simultaneous Music/Voice gain, manual intervention and Undo before building the UI. Compare actual host values and native history order with the assertions above. Commit as `feat: coordinate surface playback with native history`.

### Task 5 · Fit the grid and navigate pages

**Interface.** In `project/pages.mjs`, expose `buttonsOnPage(project, pageId)`, `firstFreeCell(project, pageId, span) -> {row,column} | null` and bounded page-edit operations returning a validated project or a descriptive failure. In `main.mjs` own transient `activePageId`; validate it after Undo, deletion and document replacement. Pass active-page access and navigation to panel and shell.

- [ ] Extend `tests/layout.test.mjs` with 3 × 4 sparse and full pages, identical coordinates on two pages, multi-cell collisions, oversized grid reductions and the last-page deletion guard. Assert an invalid edit leaves the input project identical. Assert add/move selects the first available footprint. Add rendered checks in `tools/verify-paged-surface.py` for empty last-row height, grid bounds and cancellation on page switch.
- [ ] Run `node --test tests/layout.test.mjs`; run the rendered check against `node tools/serve-preview.mjs` on port 54700. Confirm the existing UI fails the new fixed-grid/page assertions.
- [ ] Fit both grid axes to the measured body with fractional CSS tracks. Reduce padding/gaps for tiny viewports, keep content scale independent, and derive drag/resize hit tests from the same tracks. Replace automatic appended rows and the preferred row-height overflow branch. Enforce bounds across all pages when changing shared dimensions. Use stable placement and rollback on pointer cancellation or lost capture.
- [ ] Add previous/next and page indicator to the header in all modes. In Edit surface wire add, rename, remove empty page, move button, and full-page add flow. Keep page navigation out of history and avoid stopping playback. Close or rebind page-scoped editors, menus and drags on navigation. Verify new pages and their button changes round-trip and undo.
- [ ] Run layout and rendered checks in docked, floating and fullscreen modes at multiple host/content scales. Update superseded geometry assertions in `tools/verify-surface-scale.py` and `tools/verify-surface-history-grid.py` while retaining their unrelated coverage. Commit as `feat: fit the control grid and add page navigation`.

### Task 6 · Ship the inline button editor

**Interface.** Extend `setField` for validated emoji/color and add `moveOperationTo(id, index)` for stable insertion within the selected list. Reuse this operation for keyboard and pointer movement. `ui/button-icons.mjs` supplies a fixed registry of emoji IDs, glyphs and localized names used by editor and panel.

- [ ] Extend `tests/editor-model.test.mjs` and the rendered check with multi-position drops and keyboard moves. Assert a nonadjacent move shifts intervening rows, retains selection and commits once. Cover focus during native updates, canceled drags, a multiline legacy label, clearing an icon-only button, theme color reset, toggle visibility, and 360 px single-line rows.
- [ ] Run the editor suite and rendered checks to verify the current editor fails the added cases.
- [ ] Build the compact appearance row and secondary settings. Keep multiline label data through editing. Offer None and the approved built-in choices. Remove the upload entry point and preserve rendering and cleanup of existing PNGs. Keep page, coordinates, appearance, spans and timing through normal/toggle conversion. Render custom tile backgrounds with contrasting foregrounds and separate focus/latch indicators.
- [ ] Align all rows under shared target, delay, change time and curve headings. Keep unavailable discrete fields inert. Commit valid time edits without losing focus or changing an explicit zero. Give truncated labels a full-name affordance, provide accessible removal and keyboard reorder, and retain On/Off, auto-pair, record and manual-add controls. Horizontal overflow below the minimum width scrolls headings with cells. Localize all new strings.
- [ ] Run `node --test tests/editor-model.test.mjs tests/pairing.test.mjs` and `python tools/verify-paged-surface.py`. Commit as `feat: compact button appearance and inline action editing`.

### Task 7 · Verify the complete workflow and package

- [ ] Run `node --test`. The pre-change baseline was 286 passing tests. Require the full suite, including new regressions, to pass.
- [ ] With the preview server running, execute `python tools/verify-paged-surface.py`, `python tools/verify-surface-scale.py`, `python tools/verify-surface-history-grid.py` and the document-storage/transition scripts. Exercise record → edit → reorder → press → manual takeover → Undo → save/reopen. Verify page flipping during a fade and default timing on both an old and a newly created button.
- [ ] Package via `node tools/package-skin.mjs`. On a disposable Audcore document using the packaged skin, measure several intermediate **host** values and endpoints for a 200 ms fade and a longer crossfade. Check native/manual takeover, linked channels, mid-fade Undo, redo, and project-switch cancellation. Preserve the original document and configuration. Record bridge timing/precision limits and any checks that could only run in preview.
- [ ] Record the results and package digest in `docs/verification/control-surface.md`, run `git diff --check`, and commit the acceptance evidence. Deliver the built skin from the existing untracked `artifacts/` output directory.
