# Mixer Editing Implementation Plan

> **For agentic workers:** Use the executing-plans workflow with regression tests for each task.

**Goal:** Add edge placement, an ignored-delay marker, and grouped mixer and button-editor undo/redo.

**Architecture:** Keep slot planning in the mixer and the native/skin timeline in `createActionHistory`. Drive the gesture through the existing guarded Audcore setters. No new dependencies or project format changes.

**Spec:** `docs/superpowers/specs/2026-11-18-mixer-editing-design.md`

- [x] Extend `tests/action-history.test.mjs` for local edits, native interleaving, gap restoration and abandoned redo branches. Integrate `recordProject` and `runEdit` with the editor and mixer.
- [x] Cover the delay flag in `tests/sidebar-gestures.test.mjs` and render the blue bolt only next to an existing delay. Route top FX and bottom send insertion through `actions.insert`.
- [x] Exercise mouse painting, single-dot keyboard activation, placement and Undo/Redo in `tools/verify-mixer-editing.py`. Keep pointer cancellation and stale document guards.
- [x] Regression-test button type restoration while the editor is open and the native-order keyboard reconciliation path.
- [x] Run the unit suite, mixer-specific preview checks and the legacy preview suite. Note failures that reproduce on the unchanged checkout.

The legacy scale test still expects `.panel-title`, which is absent on the unchanged baseline too. Native mixer behavior was exercised through the preview bridge, not installed into a live project.
