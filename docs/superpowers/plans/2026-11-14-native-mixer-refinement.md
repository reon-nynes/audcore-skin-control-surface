# Native mixer refinement implementation plan

> **For agentic workers:** Use executing-plans; continue Native implementation in the existing checkout.

**Goal:** Correct drag feedback and slot stability, synchronize visibility, and match original mixer/sidebar controls and panel editing.
**Architecture:** Pure presentation/model helpers and one drag overlay; native host remains audio/visibility authority. Extend existing shell/panel views and add a transient-notice view. Persist only surface spacers and placements.
**Tech Stack:** Existing JS modules/CSS, node:test, Edge/WebView2 Playwright QA.
**Spec:** ../specs/2026-11-14-native-mixer-refinement-design.md

## Constraints and review focus

Import/recovery sends no audio/visibility setters. No structural actions in scenario bundles. No duplicated drag DOM or layout changes while hovering. Preserve raw UUIDs, stable pending-operation leases, saved gaps, existing file compatibility and language/scale behavior. Review hidden spacer anchors, invalid fractions, cue clipping under scaling/scroll, no-op insertion edges, native group/stopping deltas, notice replacement/expiry and focused inline inputs.

## Task 1: Stable models and drag feedback

- [x] Add tests that fail for same-track insertion row growth, host visibility authority, spacer widths/anchors/validation, decimal formatting and notification replacement/expiry.
- [x] Fix insertion plans and implement presentation/notice helpers; replace clone/pseudo drag cues with one fixed overlay, with no-op cues hidden. Render send+ adjacent to first populated send and preserve its drop target.
- [x] Run focused and full tests, browser hover geometry/cue tests; commit.

## Task 2: Native controls, sidebar and panel

- [x] Test sidebar, sample rate, direct settings, group/REC presentation, dot hover colors, tile-only editing/columns/state lamps, synced track list and saved notice expiry in the browser.
- [x] Implement shell/panel/mixer/main/adapter/localization/CSS changes, spacer configuration and backward-compatible project fields.
- [x] Run full unit/browser checks at narrow/normal dimensions, scales and languages; commit.

## Task 3: Native verification and delivery

- [x] Package1.5.0, verify production-only archive and imports. Install/update disposable copy; inspect actual controls, native state/group/recording deltas, saved notice listener and file recovery without audio writes. Do not overwrite current user surface or routing.
- [x] One fresh whole-change review, one regression-tested fix pass for Important/Critical findings, then finalize report, package digest and local commit. Native recording itself is not triggered automatically.
