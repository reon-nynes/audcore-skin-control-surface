# Mixer slots, bypass painting, and Undo/Redo

The mixer keeps both directions of insertion: add FX below the rack or at its top edge; add sends above the bank or at its bottom edge. Edge insertion uses the same placement rules as between-row insertion, whether the edge slot is already occupied or empty. Only a visible positive FX delay gets a blue bolt when channel delay compensation is ignored.

Dragging the small bypass/enable dots paints both lists on the starting channel. The first dot's opposite state chooses enable or bypass for all crossed dots; each is visited once, and offline FX are skipped. Commit the changes together on release. Cancellation leaves audio alone. A click or keyboard activation still affects just one dot.

## History approach

A modifier for switching explicitly between two stacks is simpler internally, but makes users decide which stack owns an action and can separate a native reorder from the sparse layout that goes with it. Instead, keep Audcore as the owner of audio changes and extend the existing session-local history coordinator with skin project deltas. Toolbar Undo/Redo and their global shortcuts traverse the same timeline. A mixer edit that touches both systems gets one entry, with native confirmation before restoring its skin data. Button authoring is tracked separately from running buttons; native text editing shortcuts remain available while a field has focus.

History does not persist across project loads or skin reloads. There is no native cursor exposed by this bridge, so fallback to history from before the current skin session relies on native state updates.
