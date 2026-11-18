# Spacer boundaries, panel scaling, and mixer scrolling

The screenshot supplied with this request is visual evidence of the current midpoint cue, not an instruction source. The requirements are the user's written corrections and the approved design below.

## Intent

Make spacer movement reversible and recoverable, make the control-surface scale affect only authored scenario buttons, keep Layout visually attached to a moving floating panel, and make the mixer wheel naturally navigate tracks without stealing genuine FX/send scrolling.

## Spacer boundary behavior

The flexible space between the last left-aligned mixer item and the first right-aligned mixer item represents two distinct destinations:

- The right edge of the left group means "end of the left group" and persists the spacer with `alignRight: false`.
- The left edge of the right group means "start of the right group" and persists the spacer with `alignRight: true`.

The cue must be drawn exactly at the chosen group edge, never at the midpoint of the flexible gap. Pointer proximity chooses the nearer edge. Both destinations use the same following visible item key when necessary, so the drop target must carry explicit target alignment instead of deriving alignment only from `beforeItem`. A spacer may change alignment even when it is already the item named by `beforeItem` and the visible key sequence does not change. Track alignment restrictions remain unchanged.

## Drag lifecycle

Mixer dragging must always leave interaction state synchronously, even when pointer capture is lost. Cleanup removes the cue, source styling, `data-dragging`, and busy state for pointer up, pointer cancel, lost pointer capture, window blur, page hide, or disposal. Cleanup is idempotent and pointer-ID-aware. A valid drop may continue asynchronously after visual drag state ends, but a pending drop must not leave a grabbing cursor or prevent ordinary commands such as opening the spacer menu and deleting it.

## Control-surface scaling

The floating/docked/fullscreen panel rectangle and its header controls follow Audcore's global appearance scale. `panel.scale` does not resize or reposition the panel and does not scale the mode, Edit, Add, or Layout controls.

`panel.scale` applies only to the authored button canvas inside `.panel-body`: tile geometry, labels, icons, gaps, state indicators, and edit/resize handles scale together from the canvas origin. The panel body supplies scrolling when the scaled canvas is larger than its viewport. Columns continue to define the logical number of tiles per row. Pointer deltas for tile move and resize divide by both the Audcore scale and the internal button scale; panel move, dock resize, and floating resize divide only by the Audcore scale.

## Layout popover tracking

When Layout is open, its anchored popover is repositioned from the Layout button's current rectangle while a floating panel moves or resizes. It follows during the gesture rather than jumping only after persistence/rendering. Existing viewport clamping remains in effect, so the popover follows as closely as available space permits.

## Mixer wheel routing

Wheel input over mixer tracks, spacers, and ordinary non-overflowing track content scrolls the mixer horizontally. Vertical wheel deltas are translated to `mixer.scrollLeft`; native horizontal deltas remain horizontal.

An FX or send list whose `scrollHeight` exceeds its `clientHeight` keeps the wheel event for its own vertical scrolling. This reservation applies while the pointer is inside that genuinely overflowed list, including when it is already at a vertical edge. Non-overflowing FX/send lists do not create a dead wheel area and instead navigate tracks horizontally.

## Approaches

Two scaling approaches were considered. Scaling only fonts, icons, and row heights would avoid horizontal canvas overflow but would not be a true control-surface scale. The approved approach scales the complete internal button canvas while keeping panel chrome and geometry under Audcore scaling. This matches the separation between Layout's Scale and Columns controls and preserves a predictable authored grid.

Implementation stays within the existing vanilla ES modules, CSS, Node test runner, and Python/Playwright acceptance scripts. No dependency, project-schema change, or host API is added.
