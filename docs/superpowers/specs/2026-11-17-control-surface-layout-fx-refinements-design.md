# Control Surface Layout and FX Refinements

## Intent

Make the floating control surface use its available width and height predictably, with internal scale affecting button text and icons rather than the grid geometry. Complete the related layout-menu and mixer FX bypass/replacement interactions without changing audio state when an FX picker is canceled.

## Goals

- Keep button cells within the control surface viewport; show a vertical scrollbar only when the minimum button content height cannot fit.
- Apply the internal scale to button text and icons, not cell dimensions or the toolbar controls.
- Give the panel's top controls a small visual margin.
- Close Layout settings when the user clicks outside its popover while retaining repositioning as a floating panel moves or resizes.
- Render bypassed FX and disabled sends as hollow circles with gray outlines.
- Ctrl-click an FX name to open the native effect picker; only replace the old FX after exactly one new FX is confirmed.
- Preserve horizontal wheel scrolling on ordinary mixer track areas and vertical scrolling in overflowing FX/send lists.

## Non-goals

- Changing the host's global Audcore scale or the sizing of toolbar controls outside the control surface.
- Changing normal FX editor activation, send selection, mixer track order, or FX/send overflow behavior.
- Removing an existing effect before the user completes the replacement selection.

## Approaches

- **Preserve grid geometry and scale its contents (chosen):** Keep cells based on the panel viewport and apply the internal scale to text and icons only. Update minimum-height fitting so the grid scrolls vertically only when its minimum content cannot fit. This directly addresses the screenshot's overflow while preserving the existing grid and placement model.
- **Scale the entire grid and compensate the viewport:** Continue transforming the whole grid while calculating inverse dimensions and offsets. This retains larger buttons, which conflicts with the requested fixed cell geometry and adds compensation around scrolling and hit testing.
- **Remove the old FX before opening the picker:** This is simpler but can leave an empty slot if the picker is canceled, so it is not suitable.

For FX replacement, use the existing native add-effect picker, detect and validate the single inserted effect, then remove the original only after confirmation. Cancel, ambiguous additions, or a changed original must leave the existing FX in place.

## Constraints and Implementation Calls

- Reuse the existing panel layout and mixer action/view boundaries; no new dependency is needed.
- Outside-click dismissal must not treat the Layout settings trigger itself as an outside click that immediately closes the newly opened menu.
- Keep the existing geometry callback responsible for tracking Layout settings during floating-panel movement and resizing.
- Support Ctrl-click on the FX name while leaving ordinary click/double-click behavior intact.

## Verification

Add focused unit and browser checks for scale-vs-cell geometry, minimum-height overflow, top-control spacing, outside-click dismissal, hollow bypass indicators, FX-picker cancellation/replacement, wheel routing, and popover tracking during floating movement. Run the full test suite and the relevant browser verification scripts.
