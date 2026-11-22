# Skin history verification on Audcore 4317

The portable executable (`f2c597f44247693c9a259743bb746cb6a95f1dc60658c161c9769fd517f6c35d`) ran from a disposable copy with its own data directory, WebView, and copied QA document. No installed skin or user project was modified. The initial focused suite passed 27/27 tests.

| Probe | Observed contract |
| --- | --- |
| Gain writes, grouped gain, undo and redo | The bridge acknowledges before publishing `channel` / `gainDb`. Two gain writes in one group produced one native step. Undo and redo emitted the same event shape as a forward write, without an origin marker. |
| Gain returns to its starting value | After a net-zero group, undo restored the previous non-zero group's starting gain. No extra native step was observed. This measurement does not generalize to every other control. |
| Real main-mix FX picker | One selected built-in Gain produced a rack patch containing the new numeric instance with no persistent UUID, followed by a patch assigning the UUID. Both arrived before the picker replied `null`. The old skin tried to validate the provisional slot and reported `Invalid FX slots or visibility`. |
| Native FX add undo and redo | The owned undo/redo reply preceded a full graph/rack patch. Undo removed the effect; redo restored the same stable UUID. |
| Native FX context menu | Bypass, Offline, and Online on Blend each published a rack patch before `menu.openEffect` returned `null`. Dismissal also returned `null`, without a patch. Each selection occupied one native history step. Undo and redo emitted the same patch shape, so a patch outside the owned menu or replay request does not establish a forward edit. |
| History metadata | The four bridge methods accepted here were `beginEdit`, `endEdit`, `undo`, and `redo`. Replies did not include a history cursor, step count, or external origin identifier. |
| Document replacement | A native Open observation delivered a snapshot followed by a `document` change. A `null` reply alone was not evidence of loading (a New request returned `null` with no change). An explicit resync produced a snapshot without the document notification. An independent same-file picker round-trip was not completed. |

The updated package successfully grouped repeated gain keys and undid/redid the gain in the portable instance. An early FX insert plus reorder acceptance run suspended on an unexpected native undo update.

The follow-up isolated 4317 probe confirmed that a built-in Gain copy followed by placement in a single native group could still require two native Undos: first undo the move, then remove the copied effect. Redo restored the same UUID but did not republish the default primary metadata. The skin now closes the add group before opening the placement group, records both in one skin entry, and verifies each replay result before advancing to the next. A default primary and absent default metadata compare equal; non-default values still participate in confirmation.

The follow-up package passed one skin Undo and Redo with two native calls each for FX and sends, restoring both native order and exact gap positions. The isolated probes replaced only the selection UI with a deterministic native `effect.copyTo` of the built-in Gain and a native `channel.addSend`, respectively. They did not repeat manual picker selection. The preview also checks insertion with no native reorder and stopping after the first mismatched replay step.

The packaged skin passed three Ctrl+Z and three Ctrl+Y presses after toggling Blend's bypass, taking it offline, bringing it online, and dismissing its menu. Each press used exactly one native history call and restored the expected state without suspending skin history. The preview also confirms that a patch changing a different FX during the menu request still suspends history.

The preview additionally verifies sparse FX/send placement, scoped replay, recorded drag round trips (unit harness), and the sticky localized restart warning. The real host cannot distinguish a picker cancellation from an add whose first notification arrives after the `null` reply. The observed provisional notification is sufficient to keep the transaction open until a stable UUID; an entirely late notification instead suspends history. Host-only wet/primary editors do not expose pointer gesture boundaries to the skin. Unobserved native changes and net-zero gestures on unverified controls are not reported as confirmed history steps.

## Linked mute toggle and mixer follow-up

In a disposable copy of `test.audcore`, the top-left button's first Off write (`setMute(3, false)`) returned `null` before sending three `channel` events: channel 2 (`A1`) muted, then channels 3 and 4 (`A2`) unmuted. Muting a subgroup affected its members only; unmuting it muted the opposite subgroup. The same ordering occurred when activating `A1` while `A2` was active. Replay returned a full channels/graph patch per native group, not the individual forward events. The packaged fix passed On, Off, and repeated Ctrl+Z/Ctrl+Y with one native group per press, restoring the three mute states, main-mix gain, and the skin latch. Regression tests still reject unrelated channel mutations and reversals inside the pending mute transaction.

At the saved FX split, each pane measured 118 CSS px. After the fix, only the microphone rack still overflowed (152 px of real rack content including the insert row). Trailing empty slots in other racks no longer made them scroll. Simulated meter frames verified unequal stereo peaks, a single mono lane, one shared RMS reading, and a clip indicator that preserves a brief peak through frame coalescing and can be reset without a host edit.
