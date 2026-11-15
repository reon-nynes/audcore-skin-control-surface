# Top toolbar and direct slot editing implementation plan

> Execute inline with executing-plans. One fresh review at the end.

Goal: implement the user-specified toolbar, panel gestures and contiguous-run slot editing.
Spec: docs/superpowers/specs/2026-11-15-top-toolbar-and-slots-design.md
Base:31ac34b. Existing feature checkout. Keep native4110, no dependencies, no routing/audio changes during acceptance; storage contract remains pending.

## Task 1: Slot pushes and guarded deletion
- [ ] RED: unit examples for insertion/deletion in both directions with adjacent source, internal gaps, bounds and stale leases; browser Alt+click.
- [ ] Implement shared bounded slot planners, adapter/actions removal and Alt event handling, preserve copy/empty-drop semantics.
- [ ] Unit suite and relevant browser regressions; commit.

## Task 2: Top toolbar and panel header
- [ ] RED: browser geometry/order and native command calls, visibility restoration, panel-local Layout and scale.
- [ ] Move toolbar horizontally, add native New/Undo/Redo; remembered panel visibility, independent dropdown and correct popover anchoring.
- [ ] Verify320x240 through wide sizes, scales, themes, locales and focused fields; commit.

## Task 3: Internal blank drag and live grid packing
- [ ] RED: browser floating blank drag stays internal, other modes move native window; live resize reflows neighbors before release.
- [ ] Implement draft packing during resize and proper cancellation, route blank gestures by mode and exclude scrollbar gutters.
- [ ] Full suite/browser/native4110 acceptance, package verification and one fresh review of31ac34b..HEAD. One RED->GREEN fix pass for Important/Critical, record minors. Commit.

Review focus: bounded128 slots and send leading virtual padding; deletion during native resync/failed removal; cross-track copies and stale identities; pointer capture/cancellation and scale changes; minimum toolbar/header reachability and popovers independent scale; pending document storage remains outside acceptance.
