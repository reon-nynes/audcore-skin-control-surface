# Control Surface Layout and FX Refinements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep control-surface cells within their viewport while scaling only their text and icons, and finish layout-menu and FX replacement interactions.

**Architecture:** Preserve the existing panel grid, mixer action/view split, and native effect picker. Apply content scaling inside button cells, dismiss layout settings from the shell's existing outside-click handler, and add an effect action that commits replacement only after a single new effect is confirmed.

**Tech Stack:** Dependency-free JavaScript ES modules and CSS; Node's built-in test runner; Python Playwright browser checks against the local preview.

**Spec:** `docs/superpowers/specs/2026-11-17-control-surface-layout-fx-refinements-design.md`

## Global Constraints

- Internal scaling changes button text and icon size, not button cell geometry or panel toolbar sizing.
- The vertical scrollbar appears only when minimum button content height cannot fit; ordinary mixer wheel input remains horizontal while overflowing FX/send lists retain vertical scrolling.
- Outside-click dismissal preserves clicks inside the popover and on its Layout settings trigger.
- FX replacement opens the native picker before removing the old effect; cancel or an ambiguous addition leaves the old effect intact.
- Preserve the existing floating-panel geometry callback so Layout settings tracks movement and resizing.
- Do not add dependencies, alter host/global scaling, or commit the already-dirty worktree.

## Review Focus

- Narrow panels with many columns and internal scale at 0.5x and 2x: cells remain panel-sized and no horizontal scrollbar appears. Test in Task 1's browser matrix.
- Short panels where scaled icons no longer fit but text does, and panels where even the minimum text height cannot fit: hide icons in the first case and show vertical overflow only in the second. Test in Task 1's unit and browser checks.
- Pointer-down on the Layout trigger versus inside and outside the popover: opening remains stable, inside interaction remains open, outside interaction closes. Test in Task 2's browser check.
- FX picker cancellation, ambiguous additions, or a changed original effect: do not remove the original. Test in Task 3's action tests.
- Successful replacement when the same plugin is chosen or display slots contain gaps: replace the exact effect identity, retain its native and display position, and preserve unrelated gaps. Test in Task 3's action tests.

---

### Task 1: Panel Cell Geometry and Content Scaling

**Files:**
- Modify: `control-surface/panel/layout.mjs`
- Modify: `control-surface/panel/view.mjs`
- Modify: `control-surface/panel/style.css`
- Test: `tests/layout.test.mjs`
- Test: `tools/verify-surface-scale.py`

**Interfaces:**
- Consumes: `fitGrid({ placements, availableHeight, textSizes, editing, preferredHeight })` and the persisted `panel.scale` value in the range 0.5-2.
- Produces: `fitGrid({ ..., contentScale = 1 })`, retaining the `{ cellHeight, hideIcons, overflow }` result; `.button-grid` exposes the content scale to text/icon styles without a grid transform.

- [x] **Step 1: Write failing fit tests**

Add `fitGrid accounts for scaled icons before reaching the text-only overflow threshold` to `tests/layout.test.mjs`. At `contentScale: 2`, assert icons are hidden when the scaled icon minimum exceeds available height, `overflow` remains false when minimum text fits, and `overflow` is true when minimum text does not fit.

- [x] **Step 2: Run the fit test to verify it fails**

Run: `node --test tests/layout.test.mjs`
Expected: the new scale-sensitive assertion fails because current `fitGrid` uses a fixed icon minimum and has no `contentScale` input.

- [x] **Step 3: Implement panel content-only scaling**

Update `fitGrid` to account for `contentScale` in the icon minimum while using text measurements at the scaled font size. Set a grid custom property for content scale; size `.key-text` and `.key-icon` from that property; remove whole-grid transforms and scale-adjusted canvas dimensions. Keep the grid width equal to the body viewport, disable horizontal body overflow, and let the body's vertical overflow follow the grid's true minimum height. Remove nested text scrolling so a too-tall text minimum scrolls at the panel level. Give top header controls a 2px gap and 2px inset margin.

- [x] **Step 4: Run unit and browser checks**

Run: `node --test tests/layout.test.mjs`
Expected: all layout tests pass.

Run with the preview server active: `python tools/verify-surface-scale.py`
Expected: button cell dimensions remain unchanged at internal scales 0.5x, 1x, and 2x; text/icon scale changes; a fitting minimum has no vertical scrollbar; a too-short minimum remains scrollable; host scaling still changes the whole surface independently.

### Task 2: Layout Popover Dismissal and Tracking

**Files:**
- Modify: `control-surface/ui/shell.mjs`
- Test: `tools/verify-surface-history-grid.py`
- Test: `tools/verify-topbar-slots.py`

**Interfaces:**
- Consumes: `toggleLayout()` and `repositionPopover()` from the shell view, plus the existing `onGeometryChange` callback from the panel view.
- Produces: document-level pointer dismissal for the layout popover that excludes the popover subtree and `.panel-layout` trigger; movement and resize positioning remain unchanged.

- [x] **Step 1: Add the failing outside-click browser assertions**

Extend the layout-menu browser scenario to assert a click inside Layout settings keeps it open, clicking the trigger opens it without immediate dismissal, and clicking outside hides it.

- [x] **Step 2: Run the browser check to verify it fails**

Run with the preview server active: `python tools/verify-surface-history-grid.py`
Expected: the outside-click assertion fails because only spacer context menus currently dismiss on document pointer-down.

- [x] **Step 3: Implement layout-menu outside dismissal**

Extend the existing capture-phase pointer-down handler to dismiss Layout settings when the target is outside the popover and outside `.panel-layout`. Keep spacer context-menu dismissal behavior and the current panel geometry callback.

- [x] **Step 4: Run popover and movement checks**

Run with the preview server active: `python tools/verify-surface-history-grid.py`
Expected: layout menu stays open for internal clicks, closes for outside clicks, and the spacer menu behavior remains green.

Run with the preview server active: `python tools/verify-topbar-slots.py`
Expected: Layout settings continues to track the floating panel during drag and resize; mixer wheel behavior remains horizontal outside overflowing FX/send lists.

### Task 3: Hollow Bypass Indicators and Ctrl-Click FX Replacement

**Files:**
- Modify: `control-surface/mixer/actions.mjs`
- Modify: `control-surface/mixer/view.mjs`
- Modify: `control-surface/mixer/style.css`
- Create: `tests/effect-selection.test.mjs`
- Test: `tools/verify-surface-history-grid.py`

**Interfaces:**
- Consumes: `adapter.addEffect(channel)`, `adapter.moveEffect({ channel, instance }, index)`, `adapter.removeEffect({ channel, instance })`, effect identities from `store.getState()`, and `getProject().channels[channel].fxSlots`.
- Produces: `actions.selectEffect({ channel, instance })`; Ctrl-click on `.effect-name` invokes it, while ordinary double-click still opens the effect editor.

- [x] **Step 1: Write failing effect replacement action tests**

Create `tests/effect-selection.test.mjs` with `selectEffect replaces the chosen effect at its original rack index and display slot` and `cancelled, ambiguous, or stale FX selection preserves the original effect`. Assert the original is removed only after exactly one new runtime instance is found, the replacement occupies the original native index and `fxSlots` position, unrelated gaps remain, and cancellation/ambiguity/original mutation never removes the original.

- [x] **Step 2: Run the action tests to verify they fail**

Run: `node --test tests/effect-selection.test.mjs`
Expected: tests fail because `createMixerActions` has no `selectEffect` method.

- [x] **Step 3: Implement guarded `selectEffect`**

Implement `selectEffect({ channel, instance })` in `mixer/actions.mjs` using the native `adapter.addEffect` picker, a captured epoch/generation lease, the original effect identity/index, and before/after runtime-instance sets. On one confirmed addition, move the new effect to the original native index, remove the unchanged original, and replace its ID only in the original display slot. A cancel is a no-op; ambiguous/stale results preserve the original and clean up only a confirmed addition when safe.

- [x] **Step 4: Run action tests**

Run: `node --test tests/effect-selection.test.mjs tests/send-selection.test.mjs`
Expected: all new FX replacement cases and existing guarded send replacement cases pass.

- [x] **Step 5: Add failing browser interaction checks**

Extend `tools/verify-surface-history-grid.py` to assert Ctrl-click opens the native effect picker without opening the editor, successful selection replaces the same visible FX slot, and bypassed FX/send buttons have transparent backgrounds and gray outlines.

- [x] **Step 6: Run the browser check to verify it fails**

Run with the preview server active: `python tools/verify-surface-history-grid.py`
Expected: the new Ctrl-click and hollow-style assertions fail before the view/CSS changes.

- [x] **Step 7: Implement the FX gesture and bypass styles**

Route Ctrl-click from `.effect-name` to `actions.selectEffect` without changing ordinary double-click editor behavior. Style `.effect-dot.bypassed` as transparent with a gray border for both FX and sends, including its hover state.

- [x] **Step 8: Run browser interaction checks**

Run with the preview server active: `python tools/verify-surface-history-grid.py`
Expected: Ctrl-click replacement and both hollow bypass states pass; existing spacer/menu regressions remain green.

### Final Verification

- [x] Run: `node --test`
  Expected: all unit tests pass.
- [x] Run with the preview server active: `python tools/verify-surface-scale.py`, `python tools/verify-surface-history-grid.py`, and `python tools/verify-topbar-slots.py`.
  Expected: each browser suite exits successfully; horizontal mixer scrolling and floating popover tracking remain intact.
