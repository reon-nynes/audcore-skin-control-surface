# Audcore Control Surface Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Deliver a usable audcore web skin with a faithful mixer, responsive scenario buttons, global change recording, paired absolute toggle values, and portable `.audctl` projects.

**Architecture:** Extend `control-surface/` with native JavaScript modules around a single authoritative host store. Keep audio state, persistent surface state, and transient UI state separate. A shared operation catalog connects manual editing, recording, validation, and ordered execution; `.audctl` and local recovery contain the surface and embedded icons.

**Tech Stack:** HTML, CSS Grid, JavaScript ES modules, injected `window.audcore`, WebView2, localStorage, IndexedDB, Node.js `node:test` and `node:assert/strict`, PowerShell skin packaging. No production framework, npm dependency, or build step is needed. The available development Node version is v26.12.1; current Node 26 test-runner documentation was checked through Context7.

**Spec:** [Approved design](../specs/2026-11-14-audcore-control-surface-design.md). Read both documents; the screenshot and approved mockup are referenced in the design.

## Global Constraints

- “No separate desktop window or external companion service; no WebSocket replacement for the real skin bridge.”
- “Button operations never insert, delete, duplicate, reorder, or move channels, effects, or sends.”
- “Opening/importing/recovering `.audctl` must not execute button operations or restore saved audio values into audcore.”
- “Temporary mixer changes must not automatically change a toggle button's remembered position.”
- “An effect display-slot edit must not move an effect in the native chain.”
- “All persisted and recorded changes are absolute assignments: dB gain, normalized parameter value, wet value, explicit boolean, or other concrete target value.”
- “Automatic opposite-list generation is enabled by default and can be disabled for independently authored lists.”
- “For a boolean control, the selected list stores the chosen value and the paired default stores the opposite boolean.”
- “For faders and other numeric or multi-valued controls, the selected list stores the new absolute value, and the paired default stores the value immediately before authoring/recording that adjustment.”
- “Use localStorage for the last active surface ID and source filename/display metadata.”
- “Store the full recoverable project, including icon data, in IndexedDB to avoid putting image payloads into localStorage.”
- “Retain the current stable skin ID for this project and package assets beneath the manifest into `.skin.audcore`.” The existing ID is `control.surface.skin`.
- Current production entry files are `control-surface/manifest.json`, `index.html`, `main.mjs`, and `style.css`. Mockups under `.superpowers/` remain disposable references.
- Execution amendment: the user explicitly requested a new Git repository with local identity reon-nynes <reon.nynes@gmail.com>. Work uses feat/audcore-control-surface in the current fresh checkout.
- Use the supplied executable and disposable test-project copies for live verification. Preserve the original `.audcore` project, data, and device configuration. Native browser mock success is not host integration evidence.

## Review Focus

1. A host-project replacement or revision gap during recording/execution must invalidate pending work rather than apply changes to a different project; pinned in Tasks 2, 4, and 5.
2. A corrupt/future `.audctl`, failed recovery transaction, or storage quota error must preserve the current surface and leave Export usable; pinned in Tasks 3 and 8.
3. Interleaved fader changes must retain the original paired baseline, final absolute values, and explicitly edited counterparts; pinned in Task 5.
4. An extremely short/narrow window or icon-only button must retain readable fallback text and reachable controls without destroying saved spans/geometry; pinned in Task 7.
5. Same-name replacement effects, reused/ambiguous send positions, or changed input lists must never be rebound by a stale index or display name; pinned in Tasks 1, 4, and 6.

## File map and shared contracts

All paths below are relative to `D:/Dev/audcore-skin-dev-v5/`. Browser modules use `.mjs`. Tests import pure modules directly; a development fixture bridge is never included in the installed skin.

| Files                                                                   | Responsibility                                                                                                       |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `tools/host-probe/{manifest.json,index.html,main.mjs}`                  | Disposable diagnostic skin: inspect bridge capabilities, state events, controls, and browser file/storage facilities |
| `tools/package-skin.ps1`                                                | Package an explicit skin directory into a `.skin.audcore` with its manifest at archive root                          |
| `docs/verification/host-compatibility.md`, `tests/fixtures/host/*.json` | Actual host observations, schemas, capture coverage, and replayable test traces                                      |
| `control-surface/host/{adapter,store,startup}.mjs`                      | Host-only calls, normalization, revision handling, identity lookup, and first-frame startup                          |
| `control-surface/project/{model,codec,storage}.mjs`                     | Surface schema/defaults/updates, import/export validation, recovery persistence                                      |
| `control-surface/operations/{catalog,executor,pairing,recorder}.mjs`    | Shared property definitions, target validation, queued execution, paired authoring, global recording                 |
| `control-surface/mixer/{model,view}.mjs`, `mixer/style.css`             | Surface visibility/FX slots, faithful mixer DOM and host-driven values/meters                                        |
| `control-surface/panel/{layout,view}.mjs`, `panel/style.css`            | Grid placement, adaptive dimensions, three modes, pointer/keyboard resizing                                          |
| `control-surface/editor/{model,view}.mjs`, `editor/style.css`           | Button/list editing, property picker, pairing controls, recording destination                                        |
| `control-surface/ui/{shell,files}.mjs`                                  | Compact application chrome, track/project controls, file input/download, errors                                      |
| `control-surface/{index.html,main.mjs,style.css,manifest.json}`         | Composition, lifecycle, base styling, manifest                                                                       |
| `tools/{serve-preview,preview-bridge}.mjs`                              | Loopback-only development preview using real captured fixture shapes and explicit simulation                         |
| `tests/*.test.mjs`, `docs/verification/control-surface.md`              | Focused model/adapter tests and browser/live-host evidence                                                           |

### Canonical normalized types

Define these JSDoc contracts once in the owning modules. Module consumers use the names and fields here; raw host shapes are established in Task 1, not invented from the mockup.

- `HostState`: `{revision, epoch, ready, playing, channels, display}`. `epoch` is a runtime project/identity generation, never a persisted replacement for a host ID. `channels` is a Map of normalized `Channel` objects.
- `Channel`: `{id, name, hidden, displayColor, input, muted, solo, soloSafe, gainDb, recording, phase, fxBypass, effects, sends, identity}`. Raw identity material stays opaque and runtime-only.
- `Effect`: `{instance, name, bypass, wet, primaries, identity}`; each primary is `{id, name, normalized, defaultNormalized?}`.
- `Send`: `{targetChannelId, discriminator?, index, levelDb, enabled, tap, identity}`. An index is runtime location, not persistent identity. Only durably distinguishable sends enter the catalog.
- `Project`: `{format:'audctl', version:1, id, name, channels, panel, buttons, assets}`. Match the approved design's top-level structure. `channels` is a JSON object keyed by channel ID; its entries include `visible` and `fxSlots`.
- `Button`: `{id, text, icon, display, columnSpan, rowSpan, type, state?, autoGenerateOpposite?, actions?, on?, off?}`. Normal buttons use `actions`; toggles use `on`/`off`, `state`, and `autoGenerateOpposite:true` by default.
- `Operation`: `{id, kind, channel?, instance?, sendTarget?, sendDiscriminator?, parameter?, value, pairId?, origin?}`. Values are concrete booleans/numbers/strings. `origin` is `explicit` or `generated`. A property's stable key includes operation kind and the complete persistent target identity.
- `Asset`: `{mime:'image/png', encoding:'base64', data}`. Normalize accepted raster uploads into inert PNG image bytes before embedding. Initial limits: 2 MiB per encoded icon source, 256 assets, and 32 MiB `.audctl` input; reject excess with a useful error rather than replacing the current project. These resource limits are implementation choices.
- `Change`: `{key, kind, target, before, after, epoch}`; only cataloged property transitions become recordable changes.
- Composition callbacks have consistent signatures: `getProject: () => Project`, `commitProject: (next: Project) => void`, and `editProject: (update: (current: Project) => Project) => void`. Only composition saves/re-renders after a committed edit; model functions stay pure. `updateProject(project, edit)` takes that same `(current) => next` updater and validates the result.
- Test snippets below pin named cases and their exact assertions. Their arranged variables are described in the corresponding step; use `import test from 'node:test'` and `import assert from 'node:assert/strict'`. Shared fixture/fake setup belongs in the test files and must not leak into production.

## Task 1: Establish real host compatibility and capture fixtures

**Files:** Create the diagnostic skin, packaging tool, `docs/verification/host-compatibility.md`, and `tests/fixtures/host/{snapshot,channel-change,effect-change,primary-change,send-change,resync,project-change}.json` as actual observations permit. A fixture name does not imply the host supports that event.

**Interfaces:**

- Produces: verified raw state/event fixtures, bridge capability inventory, identity/parameter/input/send mappings, and an explicit list of supported recordable properties.
- Produces: `tools/package-skin.ps1 -SourceDirectory <absolute-directory> -Destination <absolute-file.skin.audcore>`; it fails if the manifest or entry is missing and packages only the specified source directory.

- [x] **1. Build the diagnostic skin and package it.** Reuse the documented one-state-subscription lifecycle and startup-cover protocol. Display/export bounded raw events and available method names. Include explicit diagnostics for file input/download, localStorage/IndexedDB recovery, and `window.startDrag()`. Do not add a second subscription to an already running skin.
- [x] **2. Verify isolation before test interactions.** Use a disposable copy of `test.audcore`. If a separate portable-app copy is needed, first verify which data directory it uses; do not assume unsupported command-line flags. Confirm the original project and live configuration will not be overwritten.
- [x] **3. Load the probe using audcore's documented skin installation/settings flow.** Capture an initial snapshot and native changes to mute, gain, effect bypass/wet, and a primary parameter. Record the executable version, event shapes, revisions, and current identity fields. Keep fixture exports limited to test controls and schemas.
- [x] **4. Check identity and external recording coverage.** Save/reopen the disposable project; load a different disposable project; edit an effect through its native window; inspect sends and input options. Establish whether IDs are durable and globally distinguishable enough for `.audctl` references. Do not silently substitute names, list indices, or a fabricated project ID.
- [x] **5. Record the compatibility result.** For each operation type, state observable, replayable, identity-safe, and tested/unavailable. A parameter that emits no observable event is explicitly outside confirmed coverage. If the host reuses identities across projects without enough context to prevent incorrect binding, or lacks essential file/storage access, stop dependent implementation and present the concrete gap. Other independent model/layout work may continue.
- [x] **6. Verify the probe package.** Run `./tools/package-skin.ps1 -SourceDirectory "$PWD/tools/host-probe" -Destination "$PWD/artifacts/host-probe.skin.audcore"` in PowerShell. Inspect archive entries for root `manifest.json` and its declared entry. The report must distinguish real host observations from unavailable features.
- [x] **7. Save a Task 1 changed-file/evidence record.** Commit only if the workspace has become a Git checkout. Keep probe artifacts out of the final production package.

## Task 2: Normalize authoritative host state and startup lifecycle

**Files:** Create `control-surface/host/{adapter,store,startup}.mjs`, `tests/{host-store,startup}.test.mjs`. Modify `main.mjs` only enough to compose this foundation later.

**Interfaces:**

- `createHostAdapter(bridge, fixtureVerifiedMappings) -> adapter`: `subscribe(listener) -> Promise<stop>`, `resync()`, `readEvent(raw, previous) -> decoded`, `execute(operation, resolvedTarget) -> Promise<void>`, meter/notification/window wrappers, `capabilities`.
- `createHostStore(adapter) -> store`: `start()`, `getState() -> HostState`, `subscribe(listener) -> stop`, `stop()`. Subscribers receive `{before, after, reason}`; reason is `snapshot`, `change`, `gap`, or `project`.
- `startSurface({adapter,store,renderFirstFrame}) -> Promise<stop>` waits for a usable snapshot and an actual rendered frame before handoff.

- [x] **1. Write failing store/lifecycle tests using Task 1 fixtures.** Assert ordered revisions update the right ID, a gap sets `ready=false` and requests exactly one resync, resync creates no synthetic user changes, project replacement increments epoch, and queued old-epoch notifications cannot overwrite the new state. Assert at most one state subscription and teardown calls its disposer once.

  Pin test `revision_gap_suspends_once`: arrange a ready store at revision 7, feed a verified-shaped revision 9 event, then another later event before resync.

  ```js
  assert.equal(store.getState().ready, false);
  assert.equal(resyncCalls.length, 1);
  assert.equal(recordedChanges.length, 0);
  ```

- [x] **2. Run `node --test tests/host-store.test.mjs tests/startup.test.mjs`.** Expected before implementation: failures identifying missing modules/behavior.
- [x] **3. Implement normalization and the store.** Only Task 1 verified mappings decode raw events. Keep identity payloads runtime-only. An unsupported event schema suspends readiness and requests a verified resync rather than guessing its shape. If the host lacks a distinct project-change signal, use the conservative snapshot/epoch policy documented by Task 1; never infer project identity from names alone.
- [x] **4. Implement startup and resource cleanup.** Add tests proving `presentFrame` is not called until the injected render-frame promise resolves, errors call `startupFailed`, and meter/notification resources are disposed. Close active edit gestures on page hide; avoid treating downloaded resources as a rendered first frame.
- [x] **5. Run the two test files again.** Expected: all tests pass; the store can replay the captured trace into the expected final normalized state.
- [x] **6. Save the Task 2 changed-file record or scoped commit.**

## Task 3: Define `.audctl`, embedded assets, and recovery persistence

**Files:** Create `control-surface/project/{model,codec,storage}.mjs`, `tests/{project,project-storage}.test.mjs`.

**Interfaces:**

- `createProject(hostState, {id,name}) -> Project`; defaults come from the current host, without audio commands.
- `updateProject(project, edit) -> Project`; immutable surface edits and identity-keyed defaults.
- `parseProject(text) -> Project`, `serializeProject(project) -> string`; validation errors contain a user-facing reason.
- `createRecoveryStore({metadataStorage, projectDatabase}) -> {loadActive(),save(project,sourceName),flush(),close()}`; adapters permit pure tests, and the browser database implementation uses IndexedDB.

- [x] **1. Write failing project tests.** Assert a round trip retains PNG bytes, `null` FX slots, visibility overrides, all three modes, spans, absolute operation values, toggle state, and generated/explicit pairing metadata. Reject future versions, malformed assets, relative operation kinds/values, invalid dimensions, duplicate operation IDs, and files above the declared limits.

  Pin test `surface_round_trip_is_lossless`: arrange a valid project with a null FX cell, an embedded PNG, and an Off toggle with explicit/generated pairs.

  ```js
  assert.deepEqual(parseProject(serializeProject(project)), project);
  assert.throws(() => parseProject('{"format":"audctl","version":999}'));
  ```

- [x] **2. Write storage tests.** Assert localStorage receives only active ID/source metadata, the full project/assets go to the project database, a failed write retains the previous valid recovery generation, and load/import paths issue zero host calls. Model an out-of-order pair of asynchronous saves and require the newest generation to win.
- [x] **3. Run `node --test tests/project.test.mjs tests/project-storage.test.mjs`.** Expected: failing imports/assertions before implementation.
- [x] **4. Implement the model/codec and storage adapter.** Use version 1 with absolute operations and internal PNG assets. Validate imports before replacing current state. Normal buttons have `actions`; toggle On/Off arrays are independently serializable with pairing metadata. Source names are display metadata, not disk-access paths. Debounce regular edits and provide explicit flush for completed resize/toggle operations.
- [x] **5. Run both test files.** Expected: round trips, failed transactions, invalid imports, and latest-save wins all pass. Actual IndexedDB/file download support is verified in Tasks 8–9, not inferred from an in-memory adapter.
- [x] **6. Save the Task 3 changed-file record or scoped commit.**

## Task 4: Implement the shared operation catalog and execution queue

**Files:** Create `control-surface/operations/{catalog,executor}.mjs`, `tests/{operations,execution}.test.mjs`.

**Interfaces:**

- `getOperationDefinitions(capabilities) -> Definition[]`; each definition has `kind`, value bounds/type, target requirements, read/write mapping, and recordability.
- `operationKey(operation) -> string`; the same property key is used by pairing and recording.
- `readOperationValue(operation,hostState) -> absoluteValue`.
- `resolveOperation(operation,hostState) -> resolvedTarget`; throws before execution when unsupported, missing, ambiguous, or wrong-epoch.
- `diffRecordable(before,after,definitions) -> Change[]` excludes structure/defaults/telemetry.
- `createExecutor({adapter,store,getProject,commitProject,onError}) -> {press(buttonId),cancel(reason),dispose()}`; `press` resolves after its serialized list finishes or rejects with an applied-prefix report.

- [x] **1. Write catalog tests.** Enumerate transport playing; channel mute/solo/solo-safe/gain/recording/phase/FX-bypass/input/name; existing send level/enabled/tap; effect bypass/wet/primary. Only verified properties are enabled. Assert the structural/visibility/window/project/menu/reset commands never enter the replay catalog. A reset observation becomes a concrete parameter value.
- [x] **2. Write resolver/queue tests.** Assert every normal press executes even when repeated, consecutive toggle presses alternate in queue order, and host changes never modify the saved toggle latch. A missing effect with the same display name as another instance refuses the entire list before any write. An ambiguous send or unstable input mapping refuses instead of using a bare index.
- [x] **3. Add failure/identity tests.** Simulate a rejection after operation 2: the executor reports the accepted prefix, issues no rollback/retry, leaves the old toggle latch, and skips later operations. Replace the project or cause a revision gap while a call is pending: already-issued work cannot be recalled, but all remaining work/queued presses are canceled. Fresh identity guards must come from the latest host state on each subsequent call.

  Pin test `missing_id_refuses_entire_press`: arrange a button targeting a missing effect and another effect with the same name, and an adapter with a call log.

  ```js
  await assert.rejects(executor.press(button.id));
  assert.equal(calls.length, 0);
  assert.equal(getProject().buttons[0].state, false);
  ```

- [x] **4. Run `node --test tests/operations.test.mjs tests/execution.test.mjs`.** Expected: failures before implementation.
- [x] **5. Implement the catalog and serialized executor.** Keep value assignment absolute. Validate all targets before starting and re-resolve each target before its call. Commit/persist a toggle latch only after all commands are accepted; continue rendering audio from host pushes. Do not call a pending command “canceled” if it was already sent; the error result distinguishes accepted/unknown/skipped operations.
- [x] **6. Run both test files.** Expected: all pass, including the stale-target and in-flight project-change tests. Save the task record or scoped commit.

## Task 5: Implement paired authoring and global recording

**Files:** Create `control-surface/operations/{pairing,recorder}.mjs`, `tests/{pairing,recording}.test.mjs`.

**Interfaces:**

- `authorOperation(project,{buttonId,list,operation,before,source,sessionId}) -> Project`, where list is `actions`, `on`, or `off`, and source is `manual` or `recorded`.
- `editOperation(project,{buttonId,list,operationId,value}) -> Project` marks that row explicit; `removeOperation(...) -> Project` follows the paired-deletion rule.
- `createRecorder({store,definitions,getProject,commitProject,onStatus}) -> {start({buttonId,list}),stop(reason),dispose()}`. Start snapshots the baseline without issuing host commands.

- [x] **1. Write paired-boolean tests.** A manual or recorded On `effect.bypass=false` produces Off `true`; recording into Off reverses the destination assignment. Disabling `autoGenerateOpposite` creates no counterpart. Explicitly edited counterparts are not overwritten, and deleting a row deletes only its untouched generated partner.
- [x] **2. Write absolute-fader tests with exact values.** Starting at -12 dB, recording On at -8, then -3 yields one On row at -3 and an Off row at -12. A different property's change between the fader updates does not alter the -12 baseline. Starting at -6 and recording Off at -18 produces Off=-18 and On=-6. Repeated playback does not accumulate gain. Manual numeric authoring uses the live value when that property is first authored.

  Pin test `interleaved_gain_keeps_absolute_pair`: arrange the -12 → -8 → other-property → -3 trace, stop recording, and inspect the gain rows.

  ```js
  assert.equal(onGainRows.length, 1);
  assert.equal(onGainRows[0].value, -3);
  assert.equal(offGainRows[0].value, -12);
  ```

  Pin test `off_tab_is_the_recording_destination` for the -6 → -18 trace.

  ```js
  assert.equal(offGainRows[0].value, -18);
  assert.equal(onGainRows[0].value, -6);
  ```

- [x] **3. Write global/boundary tests.** Feed fixture-derived host updates directly through the store without invoking any skin click handler; they must record. Assert meters, transport time, new-object defaults, order changes, and telemetry produce no operations. Switching the selected editor list stops the old session; a resync snapshot never synthesizes changes; project replacement stops recording. Existing destination rows are updated by key and keep their established counterpart baseline.
- [x] **4. Run `node --test tests/pairing.test.mjs tests/recording.test.mjs`.** Expected: failures before implementation.
- [x] **5. Implement the pairing and recorder functions.** Upsert one final absolute value per property/session in first-change order; snapshot the before-value once. Preserve explicit partner edits and pair provenance. Coalesce rendering without losing the final observed host value, and flush on Stop. Record all observable supported sources; do not infer unobservable plugin changes or replay UI gestures.
- [x] **6. Run both test files.** Expected: all paired, interleaved, imported-existing-row, and global-update cases pass. Save the task record or scoped commit.

## Task 6: Reproduce the mixer with independent visibility and FX slots

**Files:** Create `control-surface/mixer/{model,view}.mjs`, `mixer/style.css`, `tests/mixer-model.test.mjs`. Use the copied screenshot under `docs/superpowers/specs/assets/`.

**Interfaces:**

- `reconcileMixer(project,hostState) -> Project` adds host-default visibility/placements for new IDs without overwriting existing surface choices.
- `placeEffect(project,{channelId,instance,slot}) -> Project` is surface-only and enforces one appearance per effect/channel.
- `mountMixer(root,{store,getProject,editProject,adapter}) -> {render(),dispose()}` uses the store for live values and the adapter for controls/native menu/editor entry points. The adapter owns `history.beginEdit()/endEdit()`, `openMenu(kind,{target,anchor})`, and `openEffectEditor({channel,instance})` wrappers, with current guards populated from the resolver.

- [x] **1. Write failing mixer-model tests.** Assert initial visibility matches host, subsequent host-hidden changes leave a surface override intact, showing a host-hidden track makes no `setHidden` call, and empty FX slots remain aligned. Removing/replacing an effect retains its unresolved slot and never rebinds by name. New effects fill available slots without moving the host chain; duplicate display references are rejected.

  Pin test `slot_assignment_is_surface_only`: arrange a channel with `fxSlots:[null,'fx-A']`, move its existing instance to slot 0, and retain the fake host call log.

  ```js
  const next = placeEffect(project, { channelId, instance: "fx-A", slot: 0 });
  assert.deepEqual(next.channels[channelId].fxSlots, ["fx-A", null]);
  assert.equal(hostCalls.length, 0);
  ```

- [x] **2. Run `node --test tests/mixer-model.test.mjs`.** Expected: failures before implementation.
- [x] **3. Implement the surface mixer model.** Use ID-keyed reconciliation. Preserve slot gaps and distinguish a genuinely empty slot from an unresolved saved instance. The existing native send order/identity comes from actual host state, not the mockup labels.
- [x] **4. Build the mixer view against the native reference.** Reproduce input/FX/send/fader/meter/record/shortcut/footer structure and proportions, using verified host color/label/value fields. Remove link controls and do not retain the mockup's number input or placeholder glyphs. Use native menus with current identity and measured anchors; direct surface slot editing only selects existing instances. Group continuous fader drags with host history begin/end when verified, closing the edit on hide/error.
- [x] **5. Verify the model tests and browser rendering.** Test native-like fader dragging, effect bypass/editor entry, track visibility, and empty slot reassignment. At short heights, FX/send content stays within its scroll region instead of covering faders. Check a fixed-size screenshot beside the native reference, with actual native parity finalized in Task 9.
- [x] **6. Save the Task 6 changed-file record or scoped commit.**

## Task 7: Implement the adaptive grid and three panel modes

**Files:** Create `control-surface/panel/{layout,view}.mjs`, `panel/style.css`, `tests/layout.test.mjs`.

**Interfaces:**

- `packButtons(buttons,columns) -> {placements,rowCount}` uses deterministic row-major packing and effective column-span clamping.
- `fitGrid({placements,availableWidth,availableHeight,textSizes,editing}) -> {cellHeight,hideIcons,overflow}` measures text and reserves essential edit controls; no fixed arbitrary button height forces unnecessary scrolling.
- `clampFloating(desiredRect,clientRect) -> effectiveRect` preserves desired saved geometry.
- `resizeButton({button,startPointer,currentPointer,cellSize,startPlacement,columns}) -> {columnSpan,rowSpan}` snaps whole cells.
- `mountPanel(root,{store,getProject,editProject,executor,adapter,onEditButton}) -> {render(),dispose()}`.

- [x] **1. Write layout tests.** Assert spans pack without overlap, a saved span of 4 displays within 2 columns without losing saved 4, dragging a corner changes row and column spans, and dock/floating constraints never create negative sizes or put mode controls out of reach. Restoring a larger client area restores the desired floating geometry.

  Pin test `narrow_layout_preserves_authored_span`: arrange one button with `columnSpan:4,rowSpan:1` and pack it into two columns. Placement records expose `columnSpan`/`rowSpan` for effective spans, plus zero-based `row`/`column`.

  ```js
  const { placements } = packButtons(buttons, 2);
  assert.equal(placements[0].columnSpan, 2);
  assert.equal(buttons[0].columnSpan, 4);
  ```

- [x] **2. Pin adaptive-height behavior.** With sufficient height all text/icons fit with no overflow; when space shrinks icons hide first; when minimum wrapped text cannot fit, overflow is allowed. An icon-only button uses its configured text as the compact fallback. Include multiline Chinese and long English labels, mixed row spans, a 320×240 client, and zero usable body height during a transient resize.
- [x] **3. Run `node --test tests/layout.test.mjs`.** Expected: failures before implementation.
- [x] **4. Implement geometry and the panel.** Right-docked mode has a draggable divider plus numeric edit settings. Floating mode has internal move/resize gestures. Fullscreen fills content rather than changing OS fullscreen. Pointer and keyboard resize handles snap spans; retain deterministic button order and constrain resize to the available columns. Use ResizeObserver on the available container, scheduling child-layout updates without a resize feedback loop.
- [x] **5. Wire interaction exclusions and rendering.** Fullscreen left-button background press alone calls `adapter.window.startDrag`; buttons/forms/scrollbars/editor/resize gestures never do. Render state and configured text/icon without “Docked,” “TOGGLE,” “PRESS,” toggle counts, instructional footers, or mockup commentary. Persist completed gestures; resizing never executes a button list.
- [x] **6. Verify tests and actual browser pointer behavior.** Drag the dock divider, float/resize the panel, change all modes, drag a button corner to 2×2, and repeatedly shrink/grow height. Inspect content height versus client height for the fit/no-fit cases. Confirm icon fallback and state readability; preserve mode controls and Import/Export access.
- [x] **7. Save the Task 7 changed-file record or scoped commit.**

## Task 8: Compose the button editor, files, local recovery, and startup

**Files:** Create `control-surface/editor/{model,view}.mjs`, `editor/style.css`, `control-surface/ui/{shell,files}.mjs`, `tools/{serve-preview,preview-bridge}.mjs`, `tests/editor-model.test.mjs`. Modify `control-surface/{main.mjs,index.html,style.css,manifest.json}`.

**Interfaces:**

- `createEditorModel({getProject,editProject,store,recorder}) -> {open(buttonId),selectList(list),close(),setField(field,value),addOperation(definition,target),editOperation(id,value),removeOperation(id),setRecording(enabled)}` delegates operation authoring to Task 5.
- `mountEditor(root,{model,catalog,onIconUpload,onError}) -> {render(),dispose()}`.
- `createFileActions({getProject,replaceProject,recovery,onError}) -> {importFile(file),exportProject(),newProject(hostState),importIcon(file)}`.
- `mountShell(root,{fileActions,editorModel,getProject,editProject}) -> {render(),dispose()}`; chrome remains accessible in all panel modes.
- `serve-preview.mjs` serves only the explicit preview/source roots on loopback. `preview-bridge.mjs` uses Task 1 trace shapes for simulation and is development-only.

- [x] **1. Write editor-model tests.** Assert recording destination follows the selected On/Off tab rather than remembered button state; normal buttons have one list; switching/closing/importing stops recording and flushes final values. A new toggle initializes from matching live targets, falling back to Off, and restoring an existing toggle does not recompute its latch.

  Pin test `record_uses_selected_off_tab`: arrange a remembered-On toggle, open it, choose Off, and use a recorder fake whose `start` appends its arguments to `starts`.

  ```js
  model.open(button.id);
  model.selectList("off");
  model.setRecording(true);
  assert.deepEqual(starts[0], { buttonId: button.id, list: "off" });
  assert.equal(getProject().buttons[0].state, true);
  ```

- [x] **2. Run `node --test tests/editor-model.test.mjs`.** Expected: failure before implementation.
- [x] **3. Implement the editor and complete operation picker.** Offer every enabled catalog definition with appropriate target/value controls, validation, reorder/remove, pairing enabled by default, explicit counterpart editing, text/icon display choices, and spans. Use a movable editor that does not block mixer gestures. Beginning recording in fullscreen temporarily floats the panel; stopping returns to the saved prior mode without losing geometry.
- [x] **4. Implement file and icon actions.** Import validates before replacement; Export writes the current complete `.audctl` including PNG bytes and remembered state. Raster icon imports normalize to bounded PNG assets. New uses live defaults. Failed import/storage does not replace the current project and leaves Export working. Do not store or display a fake absolute filesystem path as an accessible source path.
- [x] **5. Compose production lifecycle.** Wait for a usable host snapshot, recover the project or create live defaults, mount/render, then complete the first-frame startup protocol. Wire one shared store/recorder/executor, error notification handling, recovery saves, and disposal. Keep the stable skin ID, dark declaration, Chinese native-style labels, and documented scale behavior. The manifest must permit usable resizing; start with a 960×640 default and 320×240 minimum, adjusting only if actual host/menu constraints require it.
- [x] **6. Verify browser integration.** Start `node tools/serve-preview.mjs`, open the exact printed URL, and exercise the complete path: edit toggle → choose Off → Record → change native-shaped fixture values → Stop → inspect paired absolute On/Off → press twice → export → import → reload. Confirm the normal button still runs every time, temporary mixer edits leave latches unchanged, icons survive a full file round trip, and import/recovery produce no audio commands. Simulate invalid files and a denied database write, and verify the current surface remains usable.
- [x] **7. Run `node --test` from the workspace root.** Expected: all focused model tests pass. Keep screenshots/evidence from representative layout and recording checks. Save the task record or scoped commit.

## Task 9: Package and verify the complete skin in audcore

**Files:** Finalize `docs/verification/control-surface.md`, `control-surface/manifest.json`, and `artifacts/control-surface.skin.audcore`. Update production files only to fix evidenced integration issues.

**Interfaces:** Consumes the composed skin and Task 1 host observations. Produces the installable package, the supported operation/recording coverage report, and real-host acceptance evidence.

- [x] **1. Run the focused test suite.** `node --test` must report zero failures. Repeat tests after any relevant integration fix, not as an unrelated broad test loop.
- [x] **2. Package the production directory.** Run `./tools/package-skin.ps1 -SourceDirectory "$PWD/control-surface" -Destination "$PWD/artifacts/control-surface.skin.audcore"`. Inspect root manifest/entry/module paths and ensure tests, preview simulation, diagnostic probe, local recovery data, and `.superpowers/` are absent.
- [x] **3. Install into the verified test environment.** Confirm actual startup cover handoff, no subscription duplication, native menus/focus/anchors, effect editor behavior, meters, fader gestures, and theme/scale/DPI at matching screenshot dimensions. Compare the native reference and skin; correct the original mockup shortcuts and visual approximations.
- [x] **4. Verify real scenario buttons and global recording.** In disposable projects, test normal repeat presses, toggle On/Off transitions, temporary native edits, manual pairing, recording into either tab, boolean opposites, -12→-3 dB paired values, effect/wet/primary/send changes where supported, and zero relative values after export. Native-menu and native-effect-window edits must record without passing through skin handlers. Report the exact boundary for unobservable plugin controls.
- [x] **5. Verify state and failure transitions.** Check same-project save/reopen ID durability, different-project unresolved references, deleted effects, externally changed send/input lists, resync during recording, and mid-list failure with honest accepted-prefix reporting. No same-name or bare-index substitution is allowed.
- [x] **6. Verify responsive modes and persistence in the real host.** Drag the right divider and button corners, float/resize, fullscreen and background-drag audcore, resize repeatedly, export/import with icons, close/reopen audcore, and confirm surface state/positions return without applying audio commands. Check browser storage survives the actual skin reload/update path to the extent the host guarantees it.
- [x] **7. Finish evidence and delivery.** Record tested executable/package versions, supported capture operations, any host limits, test results, screenshots, and final package path. A required feature still blocked by the host is reported as incomplete with concrete evidence; do not equate preview success with completion. Preserve the supplied test inputs and leave the original live project untouched. Save the final task record or scoped commit.

## Self-review and execution handoff

- Spec coverage maps to Tasks 1–9: host discovery (1), lifecycle/state (2), `.audctl`/icons/recovery (3,8), operations/failures (4), paired global recording (5,8), mixer/visibility/slots (6), responsive modes/resizing (7), and package/native acceptance (9).
- The shared contracts above use the same `Project`, `Button`, operation keys, HostState epoch, and selected-list identifiers throughout. No task assumes an undocumented raw host field.
- Review Focus conditions have explicit regression assertions or live acceptance checks in their owning tasks. Resize behavior and native plugin recording are tested in the real environments where they matter.
- This is one integrated skin, so keep one plan and implement in order. The host report and fixture-backed contracts are dependencies, not separate speculative features.
- Recommended execution method: **Native**, with tasks implemented in this chat and one independent review after implementation. The store, catalog, recorder, and UI depend closely on shared verified host mappings, making per-task context handoffs less useful here.
- Execution selected and approved: Native. Tasks 1–9 were implemented in this chat; the independent whole-branch review and Important fix pass are recorded in docs/verification/implementation-record.md. Host boundaries and the deferred minor are documented in the verification report.
