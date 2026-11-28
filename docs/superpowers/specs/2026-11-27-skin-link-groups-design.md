# Skin-owned mixer link groups

Approved November 27, 2026. [Implementation plan](../plans/2026-11-27-skin-link-groups.md)

## Operator intent

A mixer operator can make channels switch together or in opposition and use that same gesture to run a timed mix change. Each participating strip opens the same editable group. Surface buttons keep their own recorded actions and toggle state, including when they deliberately leave linked channels in different states.

## Approaches

We considered detecting a change from Audcore's state feed and dispatching the matching group, or dispatching from the skin control the operator actually used. The operator chose dispatch from the initiating control. State-feed dispatch would also see surface playback and native edits and would need to infer their origin. Direct dispatch gives each gesture one meaning and allows the operator to restore a group after an independent edit.

Use one project-level group shared by all members. Adding a channel that already belongs to another group merges both groups. The operator chose an undoable merge over requiring users to unlink and rebuild existing relationships.

## Setup and ownership

The strip's Link button opens Link Setup for that channel. For an unlinked strip it offers group creation. For a linked strip it opens the existing group, regardless of which member initiated setup. Replace both existing entry points to native link menus on that button. Show group membership on linked strips. Closing and reopening setup from another member must show the same group identity, rows and timing.

Use the toggle editor's On and Off action lists, action capture and manual row editing, optional opposite generation, ordering, delay, duration, curves and capability checks. Use the toggle action catalog for channel gain, individual effect bypass, whole-rack bypass, sends and other supported actions. Reserve channel audio recording for Audcore. Omit `channel.recording` from Link Setup's action picker, capture and playback. The strip REC button, its group badge, its context menu and existing surface recording commands continue to use Audcore's recording mechanism.

An individual FX row stores the owning channel and the effect instance's stable UUID. Operators can link effects in different slots, on the same strip or across strips, with the same or opposite polarity. List each target by channel and effect name with its current slot as a location hint. A reorder within the rack preserves the link. A replacement in the old slot has a different UUID and cannot inherit it. Preserve the distinct meanings of effect bypass, online/offline where the host supports it, and whole-rack bypass. Link groups belong to the mixer project independently of surface pages and button layout. Setup edits change the definition without playing either list.

Each channel belongs to at most one skin link group. A channel that owns an action in either list is a member even when all its actions are playback-only. A send action belongs to the strip that owns the send. A global action such as transport has no member strip. Persist one group ID, its sides, last selected side, member channel identities and pairing settings. Derive the reverse lookup from group membership. Opening an editor or switching surface pages has no effect on audio. Older projects load with an empty skin group collection. Embedded save, reopen, whole-project import/export and history restore must preserve the group as a single shared definition.

## Which gesture runs which list

Resolve a direct mixer gesture from the specific operation and value requested against the strip's current reported value. If the touched control is a two-state switch and its operation has two distinct corresponding values on the group's two sides, execute the list matching the requested value exactly once. An FX bypass switch and a rack bypass switch are separate operations. Preserve the control's polarity, including when enabling means clearing mute or bypass. For an inverse member, enabling it can select the group's Off list. A two-position mixer gesture such as phase invert can qualify if both stored values match the positions that gesture selects. Fader moves, continuous parameter edits, one-sided actions and same-value pairs are ordinary direct edits. They may still occur in either list as playback actions.

Dispatch at the mixer command boundary before issuing a host write. A matching list owns the triggering operation too, including its authored delay. A requested side runs even if it was the last side selected. The last side records the most recent group activation. Strip controls continue to show actual Audcore values. A surface button runs its own list and advances only its own toggle. Group playback, surface playback, native-interface edits, host echoes and undo/redo never dispatch additional groups. Capturing actions in Link Setup should allow recording individual controls without firing existing links into the recording.

In an FX or send paint gesture, process each newly touched switch in stroke order. Run a given group's requested side once for successive switches selecting that same side within the stroke. A touched switch selecting the opposite side starts that side immediately. Unpaired switches retain their ordinary paint behavior. Only channel-owned mixer commands can select a group. A transport row is playable from the group, while the transport control retains its own behavior.

For Link Setup action capture, reuse the existing toggle recorder's Audcore-reported changes and baseline values. Scope capture to the intended mixer gesture and its eligible operation targets. Ignore audio REC, playback writes and unrelated host updates. Manually authoring or capturing a row for a channel in another group enters the same merge flow as adding that channel explicitly. Commit the row and any resulting merge together. Canceling side selection discards that proposed edit. Surface button recording continues to use its existing behavior.

Reuse the existing action executor and scheduler for preflight, row order, delays, supported ramps, manual takeover and competing writes to the same target. Rapid retriggering and edits during a fade follow the surface player's timing rules. Project changes and native-link detection cancel outstanding link playback. A missing target reports the affected action using the existing playback error path. Never silently redirect a missing effect to a replacement in the same slot.

## Adding members, merging and undo

Adding unlinked C from A+B extends the group seen from A and B. When the chosen channel already belongs to C+D, the same edit absorbs the whole C+D group. The setup gesture specifies how the selected control lines up with the destination side. For example, placing C enabled on the side where A is enabled brings across whichever C+D list enables C, even if that list was called Off. If that control cannot determine orientation, offer Same sides or Swap sides during the add. Align the other list correspondingly. Preserve explicit and generated rows, their pairing, delays, durations and curves. Keep the destination order, then append incoming rows in their existing order, with both schedules measured from the same activation time.

Use the destination group's identity and last selected side. Commit membership, rows and removal of the absorbed definition as one history edit. Provide Undo through existing skin history. One undo restores both original identities, lists, timings, ordering, memberships and last sides. Redo recreates the merged group. Merging and undoing the setup edit issue no mixer writes. For an identical target on both lists being combined into one side (for example, a global transport action), collapse identical behavior. If the two rows differ, show both settings and let the operator choose the row to keep as part of the merge.

Allow removing a member from the shared setup, removing the rows it owns from both sides in the same edit. Deleting a group removes its definition for every member. Both are undoable setup edits.

Deleting action rows alone preserves membership so a strip can still reopen its setup, including when only global actions remain. Explicitly removing the last member deletes the group in the same undoable edit.

## Native Audcore links

Check authoritative project state on opening, reconnecting, switching projects and receiving link changes. Inspect hidden channels too. Detect assigned native mixer links on any channel, including legacy assignments. A native recording group (`recording_group`) is compatible with the skin, including on a channel that also belongs to a skin group. Orphaned mixer group settings in `graph.link_groups` with no assigned channels, empty mixer assignments or slot-position metadata alone are compatible. While native mixer links exist, block skin operation and show a modal asking the operator to remove the mixer links in Audcore's native interface. Say explicitly that recording groups can be kept. Keep the route to the native interface usable and recheck the host state. Resume as soon as the last native mixer link is cleared. REC and its native group members can then operate independently of any skin link group.

### Verified FX behavior on Audcore 4405

Two checks used disposable copies of the project with eight effects across the two test racks. With native A2 slot linking enabled, bypassing Phone in channel 3 slot 1 changed Phone and White Noise in channel 4 slot 1. Bypassing Limiter in channel 4 slot 2 changed Limiter and Reverb in channel 3 slot 2. The other six instances held their previous bypass values on each check. Slot numbers here are one-based.

With native mixer links cleared, an existing surface toggle addressed Phone in channel 3 slot 1 and Limiter in channel 4 slot 2 by instance. Audcore accepted both actions and only those two effects changed. This verifies the playback path chosen for skin groups. The new Link Setup and mixer gesture dispatch still require implementation.

## Acceptance examples

1. A+B start enabled. A surface toggle disables B+C. Directly disabling A leaves A+B disabled. Directly enabling A enables A+B. Pressing the surface toggle again enables B+C. Neither source advances the other's state.
2. Repeat from the drifted state with a direct enable on B, while the group's last side already says enabled. The entire enabled list runs, including any FX changes and timed fader action. C stays as set by the surface unless that particular link list addresses it.
3. Configure A and B in opposition, a rack bypass as another two-state action, and a timed fader. Each paired switch selects its matching side. A manual fader move leaves all other targets alone. Delayed writes and native updates never retrigger the group.
4. Merge A+B with C+D in opposite orientation. Open Link from D, verify both lists and timings, undo once, check both original groups from their own strips, then redo and reopen the project. Audio values stay put throughout these setup edits.
5. Open a project with both a hidden-channel native mixer link and a native recording group. Remove only the mixer link and verify the modal clears. Reopen with only the recording group and verify native REC from either member operates the recording group without firing a skin link. The skin link can switch FX without changing REC. An unlinked older project opens normally.
6. Link two individual effects in different slots. Test matching and opposite bypass values from either effect, reorder one within its rack, then save and reopen. Only the intended instances follow. Replacing one effect leaves its saved target missing. Repeat with two distinct effects on the same strip and with online/offline actions where supported.

## Implementation choices for review

The shared editor, project-level storage, explicit side alignment for a merge, treatment of continuous controls, and handling of duplicate global rows provide the defaults above. File boundaries, widget arrangement, localized copy and the codec version are left to the builder. Start with the existing project codec, editor model, operation pairing, executor, scheduler, mixer command paths and skin history. Keep action playback separate from authoring, and retain the surface's existing behavior when the project has no links.
