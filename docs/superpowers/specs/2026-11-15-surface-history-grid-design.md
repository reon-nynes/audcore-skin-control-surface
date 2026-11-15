# Surface history, free grid, and mixer insertion

The user's five requirements are the authority for this continuation. Continue the approved native implementation workflow in the existing feature checkout.

Each normal or toggle press is one native edit group. A surface history coordinator associates toggle latch transitions with native history transitions, including intervening native edits; ordinary manual parameter changes never derive a latch. Push buttons have no latch. Non-history transport changes are restored explicitly. Failed prefixes remain undoable and edit groups always close. Document transitions cancel queued work and clear page-local history associations.

Buttons may have explicit zero-based row/column positions. Existing packed layouts migrate on first position edit. Moving and resizing prioritize the manipulated tile, push colliding neighbors downward, and retain unrelated gaps. Saved positions survive reload and column narrowing clamps presentation without rewriting desired positions.

Remove the surface name from the header. Layout exposes only independent scale and columns, with recovery/legacy reset commands kept as secondary data commands. Geometry remains adjustable by handles, not numeric fields.

Spacers remain mixer-only presentation data. A toolbar button next to Add channel opens 1/6, 1/5, 1/4, 1/3, 1/2, 1 widths. New spacers append to the left group. Main spacer area drags the host; its bottom grip reorders. Context menu stacks Delete, left/right alignment choices and widths. Right spacers participate in the right-aligned group with no extra automatic margins. Track reordering keeps native chain order semantics.

Hovering seams between occupied FX rows or occupied send rows reveals an add control without consuming height. The native selector creates the item; insertion places it at that seam and pushes only the touching run, stopping at a gap. FX pushes down, sends mirror upward. Cancellation/duplicates do nothing; stale document/chain changes cannot commit placements.

Approach: extend existing vanilla modules, schema, native bridge, and pointer gestures. Do not replace the native history stack or introduce a second audio engine. Existing projects remain valid; only optional placement/alignment fields are added. Native storage remains the single project authority with the existing 1 MiB budget.
