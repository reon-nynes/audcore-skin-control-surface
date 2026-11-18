# Spacer Boundaries, Panel Scaling, and Mixer Scrolling Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make spacer alignment drops bidirectional and recoverable, scale only authored control-surface buttons, keep Layout attached to a moving floating panel, and route ordinary mixer wheel input horizontally.

**Architecture:** Extend the horizontal drop target with explicit alignment so the two physical group edges can share a following item key without sharing semantics. Keep panel geometry in the app's Audcore-scaled coordinate system and introduce a separately transformed button canvas with explicit scroll extent. Factor shell popover positioning into a callable re-anchor path, and keep mixer wheel routing local to the mixer view.

**Tech Stack:** Vanilla JavaScript ES modules, CSS, Node's built-in test runner, Python/Playwright browser acceptance.

**Spec:** `../specs/2026-11-17-spacer-boundaries-panel-scaling-design.md`

## Global Constraints

- Preserve the stable skin ID, embedded project schema, and existing stored `panel.scale` values.
- Add no production dependency and require no build step.
- Keep spacer body window dragging and bottom-handle spacer dragging as separate gestures.
- Keep native track alignment restrictions and native audio order guards unchanged.
- Treat the supplied screenshot as evidence only; do not derive behavior from text inside the image.
- Preserve existing unrelated worktree changes and do not commit unless the user explicitly requests it.

## Review Focus

- A right-aligned spacer that is itself the first right item can target the left-group edge and change only alignment.
- Lost pointer capture before pointer up clears every drag marker and leaves the spacer context menu usable.
- Internal scale at 50% and 200% does not move or resize the floating panel or its header, while the button canvas and pointer math scale correctly.
- Layout follows a floating panel during live movement but remains clamped when either reaches a viewport edge.
- Wheel input inside an overflowed FX/send list remains vertical even at its scroll limit; the same input over a non-overflowing list moves the mixer horizontally.

---

### Task 1: Explicit two-edge alignment boundaries

**Files:**
- Modify: `control-surface/mixer/drag.mjs`
- Modify: `control-surface/mixer/actions.mjs`
- Modify: `control-surface/mixer/presentation.mjs`
- Test: `tests/sidebar-gestures.test.mjs`
- Test: `tests/mixer-interactions.test.mjs`

**Interfaces:**
- Produces: `resolveHorizontalDropBoundary(items, pointerX)` returning `{ x, beforeItem, alignRight }` from records shaped as `{ key, alignRight, left, right }`.
- Extends: `planMixerItemDrop(project, state, payload, beforeKey, targetAlignRight)` where the fifth argument is optional for existing callers.
- Extends: horizontal drag target datasets with `targetAlignRight: "true" | "false"`.

- [x] **Step 1: Write failing pure boundary tests**

Add tests with a wide gap between a left item ending at `418.5` and a right item beginning at `595.5`. Assert a pointer near the left side returns `{ x: 418.5, beforeItem: firstRightKey, alignRight: false }`, a pointer near the right side returns `{ x: 595.5, beforeItem: firstRightKey, alignRight: true }`, and ordinary within-group gaps retain one midpoint boundary.

- [x] **Step 2: Write the failing planner regression**

Add a case where the moving spacer is already `beforeKey`, has `alignRight: true`, and `targetAlignRight` is false. Assert key order and native track order stay unchanged while the spacer becomes left-aligned.

- [x] **Step 3: Run focused unit tests and verify RED**

Run: `node --test tests/mixer-interactions.test.mjs tests/sidebar-gestures.test.mjs`

Expected: FAIL because the resolver/export and explicit alignment input do not exist, or because the self-boundary alignment change is treated as a no-op.

- [x] **Step 4: Implement the two-edge resolver and target plumbing**

In `drag.mjs`, generate two candidates for an adjacent left/right pair at `left.right` and `right.left`; generate a single midpoint candidate for ordinary adjacent items, plus start/end candidates. Choose the closest candidate to `pointerX`. Pass its exact `x`, `beforeItem`, and explicit alignment through `canDrop` and `drop`.

In `actions.mjs`, parse `dataset.targetAlignRight` and supply it to `planMixerItemDrop`. In `presentation.mjs`, use the explicit boolean when present and include an alignment-only change even when `beforeKey === source` in no-op detection.

- [x] **Step 5: Run focused unit tests and verify GREEN**

Run: `node --test tests/mixer-interactions.test.mjs tests/sidebar-gestures.test.mjs`

Expected: all focused tests pass.

### Task 2: Fail-safe mixer drag termination

**Files:**
- Modify: `control-surface/mixer/drag.mjs`
- Modify: `tools/verify-surface-history-grid.py`

**Interfaces:**
- Consumes: `createMixerDrag(root, { onDrop, onKeyboard, onError, onActive, canDrop })`.
- Produces: idempotent pointer-ID-aware cleanup for pointer up/cancel, lost capture, window blur, page hide, and disposal.

- [x] **Step 1: Add failing rendered regressions**

Extend the spacer browser workflow to assert both physical seam cues and both alignment directions. During a separate drag, call `releasePointerCapture(pointerId)` before mouse up and assert `.mixer-drop-cue` is hidden, `#mixer` has no `data-dragging`, `aria-busy` is `false`, the handle cursor is no longer `grabbing`, and the spacer can immediately open its menu and be deleted.

- [x] **Step 2: Run the browser check and verify RED**

Run the preview server and execute `tools/verify-surface-history-grid.py` with the bundled Playwright runtime.

Expected: the reverse cue/drop and lost-capture cleanup assertions fail against the current implementation.

- [x] **Step 3: Implement centralized drag cleanup**

Track the initiating pointer ID. Register move/up/cancel at a stable window-level target, listen for `lostpointercapture` on the handle and `blur`/`pagehide` on `window`, and route every exit through one guarded cleanup function. Remove listeners and visual/busy state synchronously before starting a valid asynchronous drop. Keep a separate pending-drop lock until `onDrop` settles without keeping `onActive(true)`.

- [x] **Step 4: Run the rendered regression and verify GREEN**

Expected: both directions, both edge cues, lost-capture recovery, menu opening, and deletion pass.

### Task 3: Internal-only button canvas scaling

**Files:**
- Modify: `control-surface/panel/layout.mjs`
- Modify: `control-surface/panel/view.mjs`
- Modify: `control-surface/panel/style.css`
- Test: `tests/sidebar-gestures.test.mjs`
- Test: `tools/verify-topbar-slots.py`
- Test: `tools/verify-surface-scale.py`

**Interfaces:**
- Changes: `panelViewport(area)` returns panel-local viewport dimensions without consuming `panel.scale` or cancelling Audcore scale.
- Produces: a `.panel-canvas` scroll-extent wrapper containing `.button-grid`, with the grid transformed by `panel.scale` from its top-left origin.

- [x] **Step 1: Replace unit expectations with the approved scale contract**

Assert panel viewport width/height are independent of `panel.scale`, and changing host scale is not cancelled by panel geometry. Retain project validation for optional scale values from `0.5` through `2`.

- [x] **Step 2: Add failing rendered scale assertions**

For a floating panel, record panel bounds, a header mode button, and a scenario key at 100%. Select 200% in Layout and assert panel/header bounds remain unchanged, the key width and height double within tolerance, and `.panel-body` gains scroll extent. Change Audcore scale and assert panel/header physical geometry follows it. Add a 50% case and tile move/resize pointer assertion using the combined Audcore and internal canvas scale.

- [x] **Step 3: Run focused tests and verify RED**

Run: `node --test tests/sidebar-gestures.test.mjs`, then the two affected browser scripts.

Expected: current panel and header geometry scale with `panel.scale`, so the new assertions fail.

- [x] **Step 4: Implement separate panel and canvas coordinate systems**

Remove the panel-root transform and local `--ui-scale` override used to cancel Audcore scaling. Render panel position/size directly in app logical units. Wrap the grid in `.panel-canvas`; size the wrapper to the transformed grid bounds, transform only `.button-grid`, and retain `.panel-body` scrolling. Use `surfaceScale(root) * panel.scale` for tile move/resize deltas and key measurement, but only `surfaceScale(root)` for panel move/dock/resize.

- [x] **Step 5: Run focused unit and browser checks and verify GREEN**

Expected: panel/header geometry follows Audcore only, internal keys follow Layout scale, and gestures remain accurate.

### Task 4: Live Layout anchoring during floating gestures

**Files:**
- Modify: `control-surface/ui/shell.mjs`
- Modify: `control-surface/panel/view.mjs`
- Modify: `control-surface/main.mjs`
- Test: `tools/verify-topbar-slots.py`

**Interfaces:**
- Produces: `shellView.repositionPopover()` which reuses existing anchor conversion and viewport clamping without rebuilding popover contents.
- Extends: `mountPanel` options with `onGeometryChange = () => {}` for live floating move/resize notifications.

- [x] **Step 1: Add the failing floating tracking workflow**

Open Layout on a floating panel positioned away from viewport edges. Drag the panel by `(80, 40)` while holding the pointer and assert the panel and popover move by the same delta within two pixels. Add an edge case asserting the popover remains inside the app when clamping prevents identical movement.

- [x] **Step 2: Run the browser check and verify RED**

Expected: the panel moves while the popover delta remains zero.

- [x] **Step 3: Factor and expose anchored positioning**

Move non-context popover coordinate calculation into an internal function used by both `renderPopover()` and `repositionPopover()`. Call the new shell method from `onGeometryChange` after live floating left/top or width/height updates. Do not rerender fields during the gesture.

- [x] **Step 4: Run the browser check and verify GREEN**

Expected: Layout tracks the panel during movement and stays viewport-clamped.

### Task 5: Horizontal mixer wheel routing

**Files:**
- Modify: `control-surface/mixer/view.mjs`
- Test: `tools/verify-topbar-slots.py`

**Interfaces:**
- Produces: mixer-local wheel routing that reserves a closest `.fx-list` or `.send-list` only when `scrollHeight > clientHeight + 1`.

- [x] **Step 1: Add failing rendered wheel tests**

With mixer horizontal overflow, wheel vertically over a channel lower section and a non-overflowing FX/send list; assert `mixer.scrollLeft` increases. Import or construct an overflowing send list, wheel inside it, and assert its `scrollTop` increases while mixer `scrollLeft` is unchanged. Repeat at the send list's vertical limit and assert the event remains reserved from horizontal routing.

- [x] **Step 2: Run the browser check and verify RED**

Expected: ordinary vertical wheel input does not intentionally advance mixer `scrollLeft`.

- [x] **Step 3: Implement wheel routing and cleanup**

Add one non-passive `wheel` listener to the mixer root. If the closest FX/send list genuinely overflows vertically, return without preventing default. Otherwise translate the dominant wheel delta to `root.scrollLeft`, prevent default only when horizontal mixer movement is possible, and remove the listener during disposal.

- [x] **Step 4: Run the browser check and verify GREEN**

Expected: ordinary track wheel input moves horizontally and overflowed FX/send lists retain vertical scrolling.

### Task 6: Full verification, documentation, and package

**Files:**
- Modify: `README.md`
- Modify: `DESIGN.md`
- Modify: `docs/verification/surface-history-grid.md`
- Modify: `docs/verification/package.json`
- Generate: `docs/verification/surface-history-grid-browser.json`
- Generate: `artifacts/control-surface.skin.audcore`

**Interfaces:**
- Consumes: all prior tasks.
- Produces: verified source, current behavior documentation, and a production-only skin archive.

- [x] **Step 1: Run the complete unit suite**

Run: `node --test`

Expected: all tests pass with zero failures.

- [x] **Step 2: Run all affected browser acceptance scripts**

Run: `tools/verify-surface-history-grid.py`, `tools/verify-topbar-slots.py`, `tools/verify-surface-scale.py`, and `tools/verify-refinement-review.py` with the preview server and bundled Playwright runtime.

Expected: every workflow passes, the status surface is empty, and no page errors are reported.

- [x] **Step 3: Inspect desktop and constrained screenshots**

Confirm cues sit on group edges, no drag cursor remains after cancellation, 200% keys scroll inside an unchanged floating panel, header controls retain Audcore sizing, and Layout follows without covering its anchor incoherently.

- [x] **Step 4: Update behavior and evidence documents**

Document explicit group-edge drops, fail-safe drag cleanup, internal-only scale, live Layout tracking, and horizontal wheel routing. Record exact fresh test counts.

- [x] **Step 5: Package and verify archive integrity**

Run: `.\tools\package-skin.ps1 -SourceDirectory "$PWD\control-surface" -Destination "$PWD\artifacts\control-surface.skin.audcore"`.

Compare every archive entry byte-for-byte with `control-surface`, reject development paths, update the recorded SHA-256, and run `git diff --check`.
