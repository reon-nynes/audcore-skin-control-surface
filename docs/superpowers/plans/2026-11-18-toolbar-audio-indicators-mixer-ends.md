# Toolbar Appearance Controls and Mixer Slot Ends Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add host-backed theme and scale controls, move audio readouts to the bottom bar, and correct send/FX end-slot behavior.

**Architecture:** Reuse the top toolbar, bottom shortcut strip, host appearance APIs, existing icon loader, and mixer slot renderer. Keep temporary send and delay-indicator positions in rendered DOM state only; do not mutate the saved mixer layout for hover or the guaranteed send insertion affordance.

**Tech Stack:** Native ES modules, DOM/CSS, Node.js test suite, Python Playwright verification scripts.

**Spec:** `docs/superpowers/specs/2026-11-18-toolbar-audio-indicators-mixer-ends-design.md`

## Global Constraints

- Use the host's `appearance.setTheme` and `appearance.setScale` APIs.
- Step through the supported 0.75–2.0 scale range in 0.25 increments, clamp at both ends.
- Move the existing live sample-rate, latency, and buffer-frame readout to the far right of the bottom shortcut bar, ordered sample rate, delay, buffer size.
- Render one non-persisted send insertion slot before the first send; do not append a generated trailing placeholder. Retain any saved empty send cells.
- Render the delay indicator in the first empty FX slot after the last effect; while the pointer is within that slot, move it into the following empty FX slot, and restore its default position on pointer exit.
- Do not change project storage, theme palette, existing readout values, FX/send ordering semantics, or unrelated mixer layout.

## Review Focus

- Scale below 0.75 or above 2.0 must clamp and still call the host API. Test minimum/maximum button calls in Task 1.
- Theme changes may be asynchronous and host-confirmed. Test that the button requests the opposite current theme and reflects the subscribed host state, not an optimistic local override.
- A channel with no sends still needs an insertion affordance, while non-empty channels must have no generated trailing placeholder. Test empty and populated channels in Task 1.
- Persisted send gaps must remain visible and insertion targets; test a send-slot array with an explicit interior and trailing null in Task 1.
- FX hover must not alter saved slot data or leave the delay misplaced after pointer exit/re-render. Test both DOM placement and unchanged saved FX slots in Task 1.

---

### Task 1: Toolbar Readouts and Mixer Slot Ends

**Files:**
- Modify: `control-surface/ui/shell.mjs` (theme/scale buttons and readout placement)
- Modify: `control-surface/ui/dom.mjs` (register the four new icon asset names with the existing loader)
- Modify: `control-surface/mixer/view.mjs` (send leading affordance and hover-relocated delay)
- Modify: `control-surface/mixer/style.css` (bottom readout and adjacent delay presentation)
- Modify: `control-surface/style.css` (toolbar/footer fit at narrow widths, only if required)
- Modify: `control-surface/ui/i18n.mjs` (localized accessible labels)
- Modify: `assets/README.md` and add Coolicons `line/regular/zoom-in.svg`, `zoom-out.svg`, `sun.svg`, and `moon.svg` as `assets/zoom-in.svg`, `zoom-out.svg`, `sun.svg`, and `moon.svg`
- Modify: `tools/verify-topbar-slots.py` or a focused existing mixer browser verification script (assertions for host appearance calls, bottom readout order, send slot boundaries, and delay hover movement)

**Interfaces:**
- Consumes: `adapter.bridge.appearance.setTheme(theme)` and `setScale(scale)`; current `store.getState().raw.appearance`; existing `iconButton`, `el`, and `loadIcons` APIs.
- Produces: top-bar theme/zoom commands; a bottom-bar readout ordered sample rate, latency, buffer frames; a rendered-only leading send insertion affordance; and an FX delay element that relocates on adjacent-slot hover without changing `p.channels[c.id].fxSlots`.

- [x] **Step 1: Add focused failing browser assertions** for theme target and host-confirmed icon state, zoom steps/clamps, bottom readout order and placement, zero-send and populated-send boundaries, explicit saved nulls, and FX delay relocation/restoration with unchanged saved FX slots.
- [x] **Step 2: Run the focused browser verification** with `python tools/verify-topbar-slots.py` and the relevant mixer verification script; confirm each new assertion fails for the expected missing behavior.
- [x] **Step 3: Implement the toolbar/readout changes** in `shell.mjs`, `dom.mjs`, `style.css`, and `i18n.mjs`; register the four local Coolicons assets and preserve the existing fixed-right toolbar controls.
- [x] **Step 4: Implement the mixer slot changes** in `view.mjs` and `mixer/style.css`; provide a leading send insertion slot without a generated trailing slot, preserve saved gaps, and move the delay indicator between adjacent empty FX slots on hover and pointer exit without persisting layout changes.
- [x] **Step 5: Run focused browser checks and the full unit suite** with the relevant `tools/verify-*.py` scripts and `npm test`; confirm all assertions pass.
- [x] **Step 6: Inspect the diff and verify the active checkout is `main`**; keep unrelated pre-existing working-tree changes untouched and do not create a worktree or commit them.
