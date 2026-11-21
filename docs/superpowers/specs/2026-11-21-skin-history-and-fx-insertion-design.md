# Skin history and FX insertion

## Intent and scope

Fix adding FX at the latency readout and on the main mix channel. In the skin, one Undo or Redo should correspond to one completed user action, whether it changes audio, the surface, or both. Cover FX/send insertion and movement, mixer controls, control surface authoring, macro recording, and running authored buttons. Audcore remains authoritative for audio and project storage. Do not persist history, expand the set of recordable operations, or replace Audcore's own Undo/Redo. Host or bridge changes are out of scope. Normal in-skin workflows must not routinely disable history; report any host limitation that blocks one of the required workflows before calling it supported.

## Approaches

- **Follow external Undo/Redo by matching state patches.** The existing coordinator attempts this. It preserves a mixed timeline across native controls when the match is right, but the bridge has no reliable position or origin marker. Repeated states and unrelated graph edits can look identical. A wrong match can revert an unrelated skin edit.
- **Coordinate within the skin and stop at an unverified boundary (chosen).** Keep the coordinator and shortcuts. Use Audcore's stack for native changes and an in-memory timeline for local deltas and references to confirmed native steps. If external Undo/Redo is observed or the association becomes untrustworthy, keep edits in place and show the restart warning.

## Reliable insertion

- Make the latency label informational. The empty slot under it keeps the same add button, index, and drop target. Pointer, keyboard, and touch can open the chooser. A clipped next row must not be necessary to activate the button. The label does not consume or renumber a slot.
- Reproduce the main mix failure on the bundled Audcore build in a disposable project with the same rack shape. Capture picker responses and rack updates, including revisions and FX identities. A missing identity reproduced the validator error in a fixture; it is not established as the live cause. If a rack update is incomplete, wait for authoritative identities or resynchronize. Do not persist guessed IDs or weaken validation.
- Preflight the destination before opening the picker. Place only the confirmed addition using the existing sparse-slot rules. The add and any reorder it requires belong to one native group plus one local layout delta. Canceled selection and a duplicate send with no change produce no entry. If the native add succeeds but placement fails, keep the last valid layout and retain the confirmed native add as one undoable step. A placement failure does not itself desynchronize history; an unconfirmed native outcome does. Removal, replacement, and copy follow the same confirmed-outcome rule.

## One timeline

| Entry | Undo / Redo |
| --- | --- |
| Skin only | Restore saved project fields. A send moved between positions without changing native order belongs here. Do not open a native edit group or call native history. |
| Native only | Invoke Audcore Undo/Redo exactly once and wait for confirmation before advancing the skin cursor. |
| Mixed | Replay the confirmed native step first, then apply and validate the associated local delta against that state. Advance once, only after both succeed. A drag that changes send order and display placement belongs here. |

Put explicit action boundaries around skin commands and gestures. Keep host acceptance and state confirmation distinct from the promise resolving. State equality alone does not prove a native step exists or that two positions are adjacent. Classify command families against the bundled build. Track accepted prefixes of multi-command actions, and confirm picker outcomes even when updates arrive after the picker resolves. Serialize creation and replay. Close native edit groups on failure or cancellation. Do not attribute unrelated updates to an open group, or replay a native step to investigate an ambiguous outcome.

A pointer drag starts with the original values and ends after accepted writes have drained. Gain, wet, primary, and send-level changes stay live during the drag. Retain one native group per supported drag and commit at most one history entry, including any final macro delta. Finish an interrupted live gesture at the last confirmed value; an interruption before any accepted change leaves no entry. Group repeated keyboard adjustments from key-down to key-up or blur. Other one-off changes and finished skin layout gestures each get one entry. No-op skin actions leave redo alone. For native gestures that return to the starting value, verify whether Audcore still created a step before suppressing it.

During macro recording, coalesce the gesture's confirmed edits per operation target and commit the recording delta with the gesture, preserving existing toggle pairing and baseline rules. Undo restores the prior macro state and, if applicable, the live audio state; redo restores both. History replay is not recorded into the macro and ends the active recording session, as today. Button execution remains one action, including any latch change. Record button authoring independently from button execution.

A successful fresh edit discards the skin redo tail. Do not expose a discarded native redo branch through the skin, even if Audcore still holds it after a skin-only edit. Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z, and toolbar commands use the same timeline; focused text fields retain text editing shortcuts. Do not automatically step into untracked native history from before this timeline. Audcore's controls outside the skin remain unchanged.

When a button run fails after a confirmed prefix, keep its latch unchanged and record the applied prefix as one action. Replay only that confirmed change, not the original button definition. If there is an unconfirmed native outcome, disable history rather than assume the prefix is complete.

## Unverified boundary

Mirror an external forward edit as native-only only when it is unambiguously one confirmed native history step. Ignore known non-history updates such as meters, latency, and labels. Disable skin history when an external Undo/Redo is distinguishable from a forward edit, or when a potentially history-changing update, state gap, replay mismatch, or partial replay prevents confirmation of alignment. An unclassified edit can put an intervening step on top of the native stack, even while the skin is idle. Do not claim to detect changes the host does not expose or equate a graph patch with an Undo. Stop before issuing another native history command or restoring a local delta if alignment is uncertain.

While disabled, leave audio and skin edits in place. Continue editing, recording, and saving. Disable the skin toolbar history controls and consume their history shortcuts outside editable fields without making bridge calls; leave Audcore's own controls alone. Do not re-enable after polling, a matching state, or a same-document resync. Restarting or reloading the skin starts a fresh timeline and does not recover lost undo entries. A confirmed native new/open also starts a fresh timeline, including reopening the same file as a newly loaded document. In-flight work tied to the old binding must not publish history or mutate the new document.

Show a persistent, localized warning immediately to the left of the sample-rate readout in the bottom status bar: **Skin edits can no longer be undone. Restart the skin.** Keep the sample rate, latency, and buffer visible; prefer the warning over transient shortcut hints at narrow widths. The warning is non-modal, announced once, and does not require a new restart button.

## Verification

- Verify grouped fader gestures, no-net-change groups, picker notification timing, external history events, and Undo/Redo confirmation on the bundled build in a disposable document. Record which boundaries the bridge cannot observe.
- Exercise an interleaved skin-only, native-only, and mixed sequence in both directions. Assert native history call counts, audio/native order, sparse slot placement, and redo branching. Verify a multi-update recorded slider drag changes both the live value and macro once per replay.
- Exercise the latency slot with pointer and keyboard in a clipped rack. Add FX to the main mix and verify insertion, exact slot restoration, and Undo/Redo. Cover canceled pickers, delayed identities, and an accepted native add with a rejected layout commit.
- Inject an external history transition, replay failure, and same-document resync. Assert no guessed replay, a persistent warning left of the sample rate, continued editing and saving, and a fresh timeline after restart. Verify focused text inputs still get text undo. Check the warning at narrow widths and in supported languages.

The builder may choose the internal transaction API and responsive styling within these constraints. Keep the existing project format and saved sparse layouts; no data migration is required.
