# Skin-owned mixer link groups

Design for review, November 27, 2026

## Operator intent

A mixer operator can make channels switch together or in opposition and use that same gesture to run a timed mix change. Each participating strip opens the same editable group. Surface buttons keep their own recorded actions and toggle state, including when they deliberately leave linked channels in different states.

## Approaches

We considered detecting a change from Audcore's state feed and dispatching the matching group, or dispatching from the skin control the operator actually used. The operator chose dispatch from the initiating control. State-feed dispatch would also see surface playback and native edits and would need to infer their origin. Direct dispatch gives each gesture one meaning and allows the operator to restore a group after an independent edit.

Use one project-level group shared by all members. Adding a channel that already belongs to another group merges both groups. The operator chose an undoable merge over requiring users to unlink and rebuild existing relationships.

## Setup and ownership

The strip's Link button opens Link Setup for that channel. For an unlinked strip it offers group creation. For a linked strip it opens the existing group, regardless of which member initiated setup. Replace both existing entry points to native link menus on that button. Show group membership on linked strips. Closing and reopening setup from another member must show the same group identity, rows and timing.

Use the toggle editor's On and Off action lists, recording and manual row editing, optional opposite generation, ordering, delay, duration, curves and capability checks. Include the full toggle action catalog, including channel gain, individual effect bypass, whole-rack bypass and sends. Link groups belong to the mixer project independently of surface pages and button layout. Setup edits change the definition without playing either list.

Each channel belongs to at most one skin link group. A channel that owns an action in either list is a member even when all its actions are playback-only. A send action belongs to the strip that owns the send. A global action such as transport has no member strip. Persist one group ID, its sides, last selected side, member channel identities and pairing settings. Derive the reverse lookup from group membership. Opening an editor or switching surface pages has no effect on audio. Older projects load with an empty skin group collection. Embedded save, reopen, whole-project import/export and history restore must preserve the group as a single shared definition.

## Which gesture runs which list

Resolve a direct mixer gesture from the specific operation and value requested against the strip's current reported value. If the touched control is a two-state switch and its operation has two distinct corresponding values on the group's two sides, execute the list matching the requested value exactly once. An FX bypass switch and a rack bypass switch are separate operations. Preserve the control's polarity, including when enabling means clearing mute or bypass. For an inverse member, enabling it can select the group's Off list. A two-position mixer gesture such as phase invert can qualify if both stored values match the positions that gesture selects. Fader moves, continuous parameter edits, one-sided actions and same-value pairs are ordinary direct edits. They may still occur in either list as playback actions.

Dispatch at the mixer command boundary before issuing a host write. A matching list owns the triggering operation too, including its authored delay. A requested side runs even if it was the last side selected. The last side records the most recent group activation. Strip controls continue to show actual Audcore values. A surface button runs its own list and advances only its own toggle. Group playback, surface playback, native-interface edits, host echoes and undo/redo never dispatch additional groups. Capturing actions in Link Setup should allow recording individual controls without firing existing links into the recording.

In an FX or send paint gesture, process each newly touched switch in stroke order. Run a given group's requested side once for successive switches selecting that same side within the stroke. A touched switch selecting the opposite side starts that side immediately. Unpaired switches retain their ordinary paint behavior. Only channel-owned mixer commands can select a group. A transport row is playable from the group, while the transport control retains its own behavior.

During Link Setup recording, capture the operator's direct mixer commands with their resolved target identities and accepted values. Ignore writes caused by playback and unrelated host updates. Manually authoring or recording a row for a channel in another group enters the same merge flow as adding that channel explicitly. Commit the row and any resulting merge together. Canceling side selection discards that proposed edit. Surface button recording continues to use its existing behavior.

Reuse the existing action executor and scheduler for preflight, row order, delays, supported ramps, manual takeover and competing writes to the same target. Rapid retriggering and edits during a fade follow the surface player's timing rules. Project changes and native-link detection cancel outstanding link playback. A missing target reports the affected action using the existing playback error path. Never silently redirect a missing effect to a replacement in the same slot.

## Adding members, merging and undo

Adding unlinked C from A+B extends the group seen from A and B. When the chosen channel already belongs to C+D, the same edit absorbs the whole C+D group. The setup gesture specifies how the selected control lines up with the destination side. For example, placing C enabled on the side where A is enabled brings across whichever C+D list enables C, even if that list was called Off. If that control cannot determine orientation, offer Same sides or Swap sides during the add. Align the other list correspondingly. Preserve explicit and generated rows, their pairing, delays, durations and curves. Keep the destination order, then append incoming rows in their existing order, with both schedules measured from the same activation time.

Use the destination group's identity and last selected side. Commit membership, rows and removal of the absorbed definition as one history edit. Provide Undo through existing skin history. One undo restores both original identities, lists, timings, ordering, memberships and last sides. Redo recreates the merged group. Merging and undoing the setup edit issue no mixer writes. For an identical target on both lists being combined into one side (for example, a global transport action), collapse identical behavior. If the two rows differ, show both settings and let the operator choose the row to keep as part of the merge.

Allow removing a member from the shared setup, removing the rows it owns from both sides in the same edit. Deleting a group removes its definition for every member. Both are undoable setup edits.

Deleting action rows alone preserves membership so a strip can still reopen its setup, including when only global actions remain. Explicitly removing the last member deletes the group in the same undoable edit.

## Native Audcore links

Check authoritative project state on opening, reconnecting, switching projects and receiving link changes. Inspect hidden channels too. Detect configured native groups and assigned channel links, including legacy assignments and separate recording groups. An empty group map, empty assignments or slot-position metadata alone is compatible. While native groups exist, block skin operation and show a modal directing the operator to Audcore's native interface to remove all groups. Keep the route to the native interface usable and recheck the host state. Resume when the project is clear. Removing native links is an operator action in Audcore. Do not create, migrate or clear native groups from the skin.

## Acceptance examples

1. A+B start enabled. A surface toggle disables B+C. Directly disabling A leaves A+B disabled. Directly enabling A enables A+B. Pressing the surface toggle again enables B+C. Neither source advances the other's state.
2. Repeat from the drifted state with a direct enable on B, while the group's last side already says enabled. The entire enabled list runs, including any FX changes and timed fader action. C stays as set by the surface unless that particular link list addresses it.
3. Configure A and B in opposition, a rack bypass as another two-state action, and a timed fader. Each paired switch selects its matching side. A manual fader move leaves all other targets alone. Delayed writes and native updates never retrigger the group.
4. Merge A+B with C+D in opposite orientation. Open Link from D, verify both lists and timings, undo once, check both original groups from their own strips, then redo and reopen the project. Audio values stay put throughout these setup edits.
5. Open a project with only a hidden-channel native link, then one with only a recording group. Each shows the modal. Remove the groups in native Audcore and verify the skin becomes usable. An unlinked older project opens normally.

## Implementation choices for review

The shared editor, project-level storage, explicit side alignment for a merge, treatment of continuous controls, and handling of duplicate global rows provide the defaults above. File boundaries, widget arrangement, localized copy and the codec version are left to the builder. Start with the existing project codec, editor model, operation pairing, executor, scheduler, mixer command paths and skin history. Keep action playback separate from authoring, and retain the surface's existing behavior when the project has no links.
