# Skin-owned mixer link groups implementation plan

> **For agentic workers:** Use `superpowers:subagent-driven-development` or `superpowers:executing-plans` to implement this plan task by task. Steps use checkboxes for tracking.

**Goal:** Let an operator author one shared, two-sided mix change from any member strip and play it by operating a paired switch.

**Architecture:** Store groups in the skin project alongside surface buttons. Share toggle authoring, action capture, scheduling and history. Resolve group triggers only at the direct mixer command boundary. Audcore owns recording and reports the actual state displayed on each strip.

**Tech stack:** Existing JavaScript ES modules, DOM views, Audcore 4405 bridge, Node test runner and Python browser verification harness.

**Spec:** [Approved skin link groups design](../specs/2026-11-27-skin-link-groups-design.md). Baseline on the design branch at `90da626` was 303 passing tests.

## Global constraints

- Each channel belongs to at most one skin link group. Loading, authoring, merging and undoing a setup edit leave the audio state alone.
- A direct mixer gesture requests an explicit side. Each surface button plays its own list. Native events and playback echoes never activate links.
- Audio REC, recording groups, their badge and menu, and existing surface recording commands stay native. Link Setup excludes `channel.recording`.
- FX actions persist channel identity and effect-instance UUID. Display slot numbers are one-based hints. Bypass, offline and whole-rack bypass are distinct controls.
- Preserve the existing timing curves, scheduler conflict rules, undo/redo behavior, packaged skin format and embedded size checks. Support previously saved skin projects.

## Review focus

1. A surface button leaves a member out of sync while the requested group side is already latched. Replay the whole requested list. Tasks 4 and 7.
2. A delayed effect action survives a document change or native mixer link appearing. Stop old work before another host write. Tasks 3 and 4.
3. A reordered or replaced effect has the same name or occupies the old slot. Follow only the saved UUID. Tasks 4 and 7.
4. A canceled merge or undo loses incoming row timing, generated partners or original group IDs. Stage the decision and commit once. Tasks 2 and 5.
5. A recording group on a hidden member accidentally blocks the skin or a native REC echo becomes a link action. Tasks 3, 5 and 7.

## File map

Paths below are relative to the repository root. Add `control-surface/project/link-groups.mjs` for group membership, merge and side matching, and `control-surface/editor/link-setup.mjs` for the group-specific controls. Extend `project/model.mjs` and `project/codec.mjs` for creation and persistence. The existing `operations/{pairing,recorder,executor,scheduler,history}.mjs` own action behavior. The editor model and view own row editing. The mixer view and actions own direct gestures. `main.mjs` wires these modules together and owns project lifecycle. Keep the host compatibility predicate in `host/adapter.mjs` and the modal in the shell. Each task lists its test and integration files.

### Task 1. Persist shared groups

**Files:** `control-surface/project/{model,codec,link-groups}.mjs`, `control-surface/operations/history.mjs`, `tests/{project,embedded-project,action-history}.test.mjs`.

**Interface:** `createLinkGroup(channelId) -> {id, members, state, autoGenerateOpposite, on, off}`. `members` is an array of stable channel IDs. `groupForChannel(project, channelId) -> group | undefined`. Canonical projects expose `project.linkGroups`. The list is independent of panel grid capacity and active page.

- [ ] Add failing round-trip, legacy load and validation cases. Include `assert.deepEqual(parseProject(serializeProject(p)).linkGroups, p.linkGroups)` and `assert.deepEqual(normalizeProject(legacy).linkGroups, [])` for both supported historical versions. Assert invalid overlapping memberships, orphan channel-owned rows, repeated operation keys within a side and group REC rows fail validation. A missing live channel is a valid saved identity. A surface REC row remains valid.
- [ ] Run `node --test tests/project.test.mjs tests/embedded-project.test.mjs tests/action-history.test.mjs`. Confirm the new cases fail on missing group behavior.
- [ ] Extend the current v2 format with an optional serialized collection, normalized on load. Create new groups with one member, empty sides, state false and opposite generation enabled. Validate operation shapes with the existing codec and count group rows toward its operation budget. Exercise embedded and file paths. Canonicalize missing and empty groups equivalently in history comparisons, including previously persisted history signatures where needed. Exercise a legacy undo after load.
- [ ] Rerun the same command. Confirm round-trip, old documents, native embedded limits and history pass. Commit the data model and tests.

### Task 2. Edit and merge memberships atomically

**Files:** `control-surface/project/link-groups.mjs`, `control-surface/operations/pairing.mjs`, new `tests/link-groups.test.mjs`, `tests/action-history.test.mjs`.

**Interfaces:** `planMemberAdd(project, groupId, channelId, anchor) -> proposal`. The optional anchor is the requested destination side and operation key/value. `applyMemberAdd(project, proposal, choices) -> nextProject` takes side orientation and chosen duplicate rows. `removeMember(project, groupId, channelId)` and `deleteGroup(project, groupId)` return updated projects. Reuse existing row identity and pairing utilities.

- [ ] Write a failing inverse-merge test with A+B and C+D. Assert `groupForChannel(merged, "D").id === ab.id`, destination rows precede incoming rows, original delays, durations and curves survive, and On can absorb incoming Off. Assert one skin Undo restores the entire previous project and Redo restores the merged project with zero bridge writes.
- [ ] Run `node --test tests/link-groups.test.mjs tests/action-history.test.mjs tests/pairing.test.mjs`. Verify the new cases fail.
- [ ] Calculate the proposal without mutating the project. Preserve destination ID and latch. Derive orientation from the chosen incoming action, or request Same sides / Swap sides. Deduplicate equivalent behavior by operation key, value and timing, ignoring authoring IDs. Present conflicting behavior per side for operator choice. Preserve explicit/generated metadata and repair colliding IDs or pair references on import. Reject a stale proposal if the two definitions changed during the decision. Accept the final result in one existing `editProject` call.
- [ ] Add cases for cancel, same group added twice, competing global transport rows, playback-only members, removal of the final row versus the final member, and deleting a group from any member. Rerun the task command and commit on green.

### Task 3. Gate native mixer links and preserve native REC

**Files:** `control-surface/host/adapter.mjs`, `control-surface/main.mjs`, `control-surface/ui/{shell,i18n,shortcuts}.mjs`, `control-surface/style.css`, `tests/{host-store,startup}.test.mjs`.

**Interface:** `hasNativeMixerLinks(state) -> boolean` consumes a ready host snapshot. The existing startup and loading state handles unavailable snapshots separately.

- [ ] Add table-driven checks with `assert.equal(hasNativeMixerLinks(state), expected)`. Expected true for a nonempty native mixer-group map or a current/legacy mixer assignment on a hidden or visible channel. Expected false for only `recording_group`, only `link_slots`, or empty assignments. Include the transition from mixed groups to recording-only.
- [ ] Run `node --test tests/host-store.test.mjs tests/startup.test.mjs` and confirm the new cases fail.
- [ ] Check initial snapshot, project replacement, resync and live group changes. Integrate the compatibility lock with rendering, keyboard shortcuts and command entry. Cancel pending playback and capture when the lock engages. Keep the modal's native settings route operable via the existing settings bridge. Explain which mixer links to remove and that recording groups can stay. Release the lock when host state confirms removal. Reuse the localizer and modal focus conventions.
- [ ] Rerun the task command and commit on green. Retain legacy native-link adapter/history unit coverage. For later browser checks, use a mixer-link-free copy of the preview fixture where the scenario needs ordinary access to the skin.

### Task 4. Execute an explicitly selected side

**Files:** `control-surface/project/link-groups.mjs`, `control-surface/operations/{executor,catalog}.mjs`, `tests/{link-groups,execution,scheduler,action-history}.test.mjs`.

**Interfaces:** `matchLinkSide(group, operation, gestureKind) -> "on" | "off" | undefined`. `gestureKind` distinguishes a direct switch, phase-invert switch and continuous edit. `executor.activateLink(groupId, side)` returns the existing playback result promise. Preserve `executor.press(buttonId)`.

- [ ] Add failing tests for same-side replay after drift, inverse pairs, distinct FX instances, phase invert at 0/180, and absolute send-enable polarity. Assert no match for REC, transport, a continuous edit, a one-sided row or equal values. Include an FX reorder followed by replacement. The moved UUID resolves and the replaced UUID fails preflight before writes.
- [ ] Run `node --test tests/link-groups.test.mjs tests/execution.test.mjs tests/scheduler.test.mjs tests/action-history.test.mjs`. Verify failures reach the missing dispatch behavior.
- [ ] Match by the existing `operationKey` and exact requested switch value on the paired sides. Extract shared list execution from `press`, retaining queued button presses, timing, preflight, manual takeover, error reporting and history accounting. A group activation snapshots the selected list and updates only that group's latch. Resolve the owner's current project before committing the latch so a queued edit cannot resurrect an absorbed group. Route all playback directly to the current executor write path.
- [ ] Test rapid opposite activations, delayed triggering rows, a missing later row, project replacement and a new native lock during a delay. Assert zero additional writes after cancellation, no premature triggering-row write, and independent button/group latches under undo/redo. Rerun the task command and commit on green.

### Task 5. Author a group from any member strip

**Files:** `control-surface/editor/{model,view,link-setup}.mjs`, `control-surface/editor/style.css`, `control-surface/operations/{pairing,recorder}.mjs`, `control-surface/mixer/{view,presentation}.mjs`, `control-surface/ui/i18n.mjs`, `control-surface/main.mjs`, `tests/{editor-model,recording,pairing,native-refinement}.test.mjs`.

**Interfaces:** `editorModel.openLink(channelId)` opens creation or the shared group. Use an owner reference `{kind: "button" | "linkGroup", id}` when the existing editor/recorder must resolve action lists. Keep current button-facing methods callable. Task 2 supplies merges, Task 4 supplies operation identity and side semantics.

- [ ] Add failing model tests. Opening A then B resolves the same group ID and edited rows. Canceling creation leaves the project alone. Adding a cross-slot effect on B makes B a member. The picker labels both equal-name instances using their channel and current slot. Assert a recorder session captures the owned gesture's accepted value once, ignores native REC, unrelated host updates and playback, and never activates a group while authoring.
- [ ] Run `node --test tests/editor-model.test.mjs tests/recording.test.mjs tests/pairing.test.mjs tests/native-refinement.test.mjs`. Confirm new tests fail as expected.
- [ ] Reuse the toggle row editor for On/Off, pairing, recording, reorder, values and timing. Provide member management, orientation and conflict choices in Link Setup. Omit button placement and appearance fields there. Retain missing rows for repair. Show link membership on the strip and route both Link button entry points to setup. Preserve the separate native REC badge and menu.
- [ ] Extend the recorder's existing host-diff/baseline mechanism with link capture ownership keyed to the intended mixer operation and project generation. Stage captured additions that need merge decisions and apply the row and merge as one project edit. Closing setup, switching documents or canceling a merge clears the pending capture. Test an FX reorder and a native REC echo during capture. Rerun the task command and commit on green.

### Task 6. Route direct mixer gestures, including FX paint

**Files:** `control-surface/mixer/{view,actions}.mjs`, `control-surface/main.mjs`, `tests/{mixer-interactions,mixer-async,execution}.test.mjs`.

**Interface:** `dispatchMixerOperation(op, gestureKind, stroke?)` applies the matching link side or invokes the existing direct edit. Pass only eligible skin mixer gestures through it. The optional stroke tracks the last selected side per group for one pointer stroke.

- [ ] Add failing tests for the exact A+B link and B+C surface sequence. Assert the intermediate mixer values after each gesture and that pressing the button again enables B+C. Start from the drifted state in a second case and directly enable B. Assert all group rows run even when A is already enabled. Instrument the host writer to check one execution of the touched row.
- [ ] Run `node --test tests/mixer-interactions.test.mjs tests/mixer-async.test.mjs tests/execution.test.mjs`. Confirm the drift case fails on the unmodified mixer path.
- [ ] Wire the ordinary strip sender and separate bypass/send paint, keyboard, touch and FX offline paths before history opens a direct host edit. Resolve from the gesture's absolute value. Avoid reentering an existing history edit or holding the history queue while awaiting scheduled playback. Route continuous/manual takeover and native REC through existing direct paths. Preserve existing cancellation and same-strip paint constraints. Clear per-stroke state on finish, lost capture, project change or lock.
- [ ] Test stroke side sequence On, On, Off, On. Expect activations On, Off, On in order, with ordinary unpaired switches applied once. A delayed side may be superseded without waiting for the fade to finish. Undo, native events and surface playback produce zero group dispatches. Rerun the command and commit on green.

### Task 7. Verify the shipped interaction

**Files:** new `tools/verify-skin-links.py`, `tools/preview-bridge.mjs` if needed for deterministic setup, `docs/verification/control-surface.md`. Use existing `tools/serve-preview.mjs`, `tools/package-skin.mjs` and the portable Audcore 4405 host.

**Inputs and outputs:** Drive the real strip, editor, panel, native REC and file actions. Record observed states, final test totals and any host-only limitations in the verification notes.

- [ ] Set up one browser fixture with skin groups only, one with native mixer and recording groups on a hidden member, and one old project. Start `node tools/serve-preview.mjs` and run `python tools/verify-skin-links.py`. Assert all six acceptance examples from the spec, both Link entry points, capture/merge cancellation, and normal keyboard/focus recovery when the native modal clears. Run affected existing preview checks on their intended fixture.
- [ ] On a disposable Audcore 4405 project, create a cross-slot pair through Link Setup. Trigger it from both effects, reorder one, save and reopen, replace it and check the missing-target error. Repeat for same-strip effects, opposite polarity and supported offline operations. Exercise the recording-only project and the modal's actual route to native settings. Observe native recording-group response independently of skin membership. Recheck merge, Undo, Redo and independent surface playback from the strips.
- [ ] Run `npm test` and `npm run package:skin -- .runtime/skin-link-groups.skin.audcore`. Expect zero failed tests, a loadable package, and the same behavior when opened in the disposable host. Record results and commit the verification coverage.
