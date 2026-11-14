# Mixer fidelity implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Continue the user's Native execution preference.

**Goal:** Match original mixer controls and direct manipulation, with reliable native state and calibrated sizing.
**Architecture:** Extend pure mixer models, current host adapter and pointer-driven mixer view. Retain one state producer and absolute macro operations.
**Tech Stack:** Existing JS modules/CSS, node:test, Python Playwright for Edge/WebView2 QA.
**Spec:** ../specs/2026-11-14-mixer-fidelity-design.md

## Global constraints

- Source IDs and fresh expected identity/rack guards for all audio commands; no names/index substitution.
- Scenario buttons never perform structural actions. Direct mixer changes are authorized by this request.
- Full .audctl import/recovery does not execute audio operations. Preserve old version1 files.
- Native menus use measured CSS coordinates. Browser context menu/text selection/HTML drag are suppressed in the mixer.

## Review focus

Epoch change during drag; occupied/stale drop; hidden track ordering; destination rack changes during copy; async copy arriving after surface replacement; hardware output send level control despite macro replay gating; narrow layouts and equal strip widths.

## Task 1: Model and guarded native commands

- [ ] Write failing tests in tests/mixer-interactions.test.mjs for scale1=.75, gap move vs crossed move, copy slot insertion, track reorder with hidden identities, validated send slots/split and guarded native calls using current indices/racks.
- [ ] Run the focused file, confirm failure; implement ui/scale.mjs, mixer/model.mjs, host/adapter.mjs and project/codec.mjs additions. Extend createProject/reconciliation with optional mixer split and send slots. Normalize offline FX.
- [ ] Run focused and full node tests; commit.

## Task 2: Native mixer UI and pointer gestures

- [ ] Add browser regression checks for widths, dim/offline state, native context routes, link/add controls, RMS/peak and hover send level. Confirm the current view fails.
- [ ] Extend mixer view/CSS and ui/dom icons/localized copy; add pointer gestures for slot/track drags, shared splitter and send absolute levels with epoch guards. Scale main stage at .75 baseline; suppress default context menu at document scope.
- [ ] Verify browser workflows, including cross-track FX copy, within-track reorder/gap, track drag, no text selection, send output controls and compact sizing; commit.

## Task 3: Native verification and delivery

- [ ] Package next version and inspect archive/module paths. Test representative menu/drag/copy/levels in disposable native app; restore native state after probes.
- [ ] Run node suite, browser regressions, formatting/static UI audit; record evidence, host boundaries and package digest. Single fresh whole-change review, one evidenced fix pass if needed.
- [ ] Commit delivery, preserve local branch and original data.
