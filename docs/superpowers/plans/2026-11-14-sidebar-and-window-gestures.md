# Sidebar and window gestures implementation

Use executing-plans, Native continuation in current feature checkout. Base1a7ac56. Spec: ../specs/2026-11-14-sidebar-and-window-gestures-design.md.

## Task 1: Presentation and mixed-item model

- [ ] RED tests for active FX latency/threshold formatting, canonical mixed-item reorder/spacer anchors, optional independent panel scale and geometry.
- [ ] Implement pure helpers, compatible schema and sidebar icons/readouts. No native setters during import.
- [ ] Full unit tests and commit.

## Task 2: Gestures and independent panel scale

- [ ] RED browser checks for sidebar reference controls, delay, empty-area/window gestures, shared track boundary, spacer bottom dragging, independent scale/persistence and transformed pointer sizing.
- [ ] Implement shared empty-area handler, canonical cues/actions, spacer handle and panel-local geometry. Preserve scrollbars and existing controls.
- [ ] Full browser/unit verification and commit.

## Task 3: Native package and final review

- [ ] Package1.6.0, source/import/exclusion checks, update disposable app and read-only native latency/geometry/IPC validation. Preserve user's new FX and surface.
- [ ] Single fresh whole-change review; one RED→GREEN fix pass for Important/Critical; final evidence, digest and local commits.

Review focus: canonical boundaries around hidden/aligned tracks and multiple spacers; preserve missing UUID anchors; same-order visual-only moves; epoch changes during native reorder; scale0.5..2 at global0.75..2 and narrow viewports; draft focus; scrollbar gutters; drag handlers must not steal native menus, faders, FX, sends or tiles; live effectInfo/sample-rate changes; import/recovery zero setters.
