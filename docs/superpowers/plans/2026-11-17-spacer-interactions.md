# Spacer Interaction Refinement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make mixer spacers discoverable, native-feeling, viewport-safe, and draggable across alignment groups while removing duplicate panel layout controls.

**Architecture:** Keep mixer ordering in `mixer/presentation.mjs`, pointer hit-testing in `mixer/drag.mjs`, spacer rendering in `mixer/view.mjs`, and menu rendering in `ui/shell.mjs`. Add pure geometry and boundary helpers where deterministic unit coverage is useful, then exercise the complete behavior in the existing browser acceptance script.

**Tech Stack:** Vanilla JavaScript ES modules, CSS, Node's built-in test runner, Python/Playwright browser acceptance.

**Spec:** `../specs/2026-11-17-spacer-interactions-design.md`

## Global Constraints

- Preserve the stable skin ID, current project schema, and embedded document storage behavior.
- Add no production dependency and require no build step.
- Keep blank spacer area mapped to native window dragging; reorder only from the bottom handle.
- Tracks keep native alignment semantics; only spacers cross alignment groups.
- Keep scale and columns editable in Layout and remove only their duplicate header controls.

## Review Focus

- A left spacer dropped immediately before the first right channel changes to the right group even if its item sequence is unchanged.
- A right spacer can return to the left group without disturbing hidden spacer anchors or native track order.
- Pointer positions in the flexible gap resolve to a stable boundary instead of a no-op dead zone.
- A context menu near every viewport edge remains fully reachable and chooses upward placement when there is insufficient room below.
- Small and high-scale panels retain mode, Edit, Add, and Layout controls after duplicate controls are removed.

---

### Task 1: Alignment-aware spacer drop planning

**Files:**
- Modify: `control-surface/mixer/presentation.mjs`
- Test: `tests/sidebar-gestures.test.mjs`

**Interfaces:**
- Consumes: `planMixerItemDrop(project, state, payload, beforeKey)` and `mixerItems(project, state)`.
- Produces: spacer plans whose `alignRight` is derived from the requested boundary even when visible key order is unchanged.

- [ ] **Step 1: Write failing unit tests**

Add tests for left-to-right boundary crossing with unchanged key order, right-to-left crossing, and preservation of track order and other spacers.

- [ ] **Step 2: Run the focused test**

Run: `node --test tests/sidebar-gestures.test.mjs`

Expected: the new left-to-right boundary test fails because `alignRight` remains false.

- [ ] **Step 3: Implement alignment-aware planning**

Update `planMixerItemDrop` so spacer no-op detection includes the requested target alignment. Derive alignment from the boundary's following item, or the final visible group at the end, without relaxing the track alignment validation.

- [ ] **Step 4: Run the focused test**

Run: `node --test tests/sidebar-gestures.test.mjs`

Expected: all sidebar gesture tests pass.

### Task 2: Stable horizontal drag boundaries and handle hint

**Files:**
- Modify: `control-surface/mixer/drag.mjs`
- Modify: `control-surface/mixer/view.mjs`
- Modify: `control-surface/mixer/style.css`
- Test: `tools/verify-surface-history-grid.py`

**Interfaces:**
- Consumes: `[data-mixer-item]` render order and `actions.canDrop(payload, target)`.
- Produces: canonical boundary targets across flexible alignment gaps and a permanently discoverable `.spacer-handle`.

- [ ] **Step 1: Extend browser acceptance with the failing direction**

Add an assertion that a newly created left spacer can be dragged into the right group at the first right-aligned channel, including a visible cue before release.

- [ ] **Step 2: Run the browser check to verify it fails**

Run the preview server, then run: `python tools/verify-surface-history-grid.py`

Expected: the new cue/alignment assertion fails.

- [ ] **Step 3: Implement stable boundary hit-testing**

Choose the nearest visible mixer boundary from item rectangles, including the large flexible gap, and pass its exact `beforeItem` key to `canDrop` and `drop`. Keep the cue at the same boundary used by the planner.

- [ ] **Step 4: Add the handle hint styling**

Keep the grip visible at low opacity, add a restrained bottom-edge background or separator, and strengthen it on spacer hover, keyboard focus, and drag source state without intercepting the main spacer area.

- [ ] **Step 5: Run the browser check**

Expected: both crossing directions, the cue, the main-area window drag, and the visible handle pass.

### Task 3: Native-style adaptive spacer context menu

**Files:**
- Modify: `control-surface/ui/shell.mjs`
- Modify: `control-surface/style.css`
- Test: `tests/mixer-interactions.test.mjs`
- Test: `tools/verify-surface-history-grid.py`

**Interfaces:**
- Produces: `placeContextMenu(anchor, menuSize, viewport, gap)` returning clamped `{ left, top, direction }` geometry; spacer menu markup with checked alignment and width items.

- [ ] **Step 1: Write failing geometry tests**

Cover below placement, upward placement near the bottom, and horizontal clamping near both edges.

- [ ] **Step 2: Run the focused test**

Run: `node --test tests/mixer-interactions.test.mjs`

Expected: FAIL because the placement helper is not exported.

- [ ] **Step 3: Implement the context-menu variant**

Render spacer edit actions without the settings header/close button, use menu rows with checked states and separators, measure after rendering, then apply `placeContextMenu`. Keep Layout, Tracks, and Add spacer on the existing popover presentation.

- [ ] **Step 4: Extend browser acceptance**

Assert native-style menu classes, active checks, upward opening near the lower edge, width update, alignment update, and Delete.

- [ ] **Step 5: Run focused unit and browser checks**

Expected: geometry and complete spacer menu behavior pass.

### Task 4: Remove duplicate panel header controls

**Files:**
- Modify: `control-surface/panel/view.mjs`
- Modify: `control-surface/panel/style.css`
- Modify: `tools/verify-topbar-slots.py`
- Modify: `tools/verify-surface-history-grid.py`

**Interfaces:**
- Consumes: `onLayout()` and existing Layout scale/columns fields.
- Produces: a panel header containing mode controls, Edit, Add button, and Layout only.

- [ ] **Step 1: Change browser assertions to require no header scale/columns**

Keep assertions that Layout exposes exactly the scale and columns selects and that a tiny high-scale panel remains usable.

- [ ] **Step 2: Run the affected browser checks to verify failure**

Expected: assertions fail while `.panel-columns` and `.panel-scale` still exist.

- [ ] **Step 3: Remove duplicate controls and obsolete focus guards/styles**

Delete header construction and event handling for `.panel-columns` and `.panel-scale`. Preserve Layout persistence and grid relayout through the existing project render path.

- [ ] **Step 4: Run affected browser checks**

Expected: Layout remains reachable and both values still update the panel.

### Task 5: Full verification and package

**Files:**
- Modify: `docs/verification/surface-history-grid.md`
- Modify: `README.md` if the visible behavior summary needs updating.
- Generate: `artifacts/control-surface.skin.audcore`

**Interfaces:**
- Consumes: all prior tasks.
- Produces: verified source, updated acceptance record, and packaged skin artifact.

- [ ] **Step 1: Run all unit tests**

Run: `node --test`

Expected: all tests pass with no skipped regression relevant to this change.

- [ ] **Step 2: Run focused browser acceptance**

Run the preview server and execute `tools/verify-surface-history-grid.py` and `tools/verify-topbar-slots.py` with the bundled browser runtime.

Expected: all checks pass and status remains empty.

- [ ] **Step 3: Inspect desktop and narrow screenshots**

Verify the grip is legible but quiet, the context menu resembles native menus, the menu stays inside the viewport, and panel header controls do not overlap.

- [ ] **Step 4: Package the skin**

Run: `./tools/package-skin.ps1 -SourceDirectory "$PWD/control-surface" -Destination "$PWD/artifacts/control-surface.skin.audcore"`

Expected: package completes successfully and includes only production skin files.

- [ ] **Step 5: Record verification evidence**

Update the verification document with exact passing counts and any remaining host-only validation boundary.
