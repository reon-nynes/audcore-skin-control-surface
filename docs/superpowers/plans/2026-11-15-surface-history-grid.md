# Surface history and free grid implementation plan

> Use executing-plans in the already selected native workflow.

**Goal:** Complete the five requested history, grid, layout, spacer, and insertion changes.
**Architecture:** Extend executor with a native history coordinator, grid with optional saved coordinates, mixer presentation with spacer groups and guarded insertion.
**Tech stack:** Existing ES modules, CSS, Node tests and Python Playwright against native4110.
**Spec:** ../specs/2026-11-15-surface-history-grid-design.md

## Global constraints

- Keep stable skin ID, embedded project storage and backward compatible optional fields.
- Preserve user's supplied API document and current native test project.
- Group all press operations, close history edits on error/cancel, never infer toggle state from manual controls.
- No new dependencies, no main branch, no merge/push.

## Review focus

- Multiple identical presses and intervening native edits preserve correct latch history.
- Failed prefix and project changes never leave history edit open or write stale latch.
- Sparse spans and narrowed columns do not overlap or lose desired coordinates.
- Mixed right/left groups and multiple consecutive spacers reorder deterministically.
- Native selector cancellation, duplicates and concurrent edits cannot displace saved slots.

## Tasks

- [ ] 1. Add failing executor/history tests; implement bundled native edits, latch history and transport replay; unit and native verification.
- [ ] 2. Add failing sparse placement tests; implement coordinate codec, collision resolution, tile move gesture and minimal header/layout; browser verification.
- [ ] 3. Add failing spacer alignment/drop tests; implement mixer spacer toolbar menu/context/grouping and bottom reorder; browser verification.
- [ ] 4. Add guarded seam insertion action tests; implement hover add affordance and native selection placement with bounded push; browser/native verification.
- [ ] 5. Run full suite, review complete changes, fix important findings, package/install and record acceptance evidence.
