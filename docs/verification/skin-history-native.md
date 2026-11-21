# Skin history verification on Audcore 4317

The portable executable (`f2c597f44247693c9a259743bb746cb6a95f1dc60658c161c9769fd517f6c35d`) ran from a disposable copy with its own data directory, WebView, and copied QA document. No installed skin or user project was modified. The initial focused suite passed 27/27 tests.

| Probe | Observed contract |
| --- | --- |
| Gain writes, grouped gain, undo and redo | The bridge acknowledges before publishing `channel` / `gainDb`. Two gain writes in one group produced one native step. Undo and redo emitted the same event shape as a forward write, without an origin marker. |
| Gain returns to its starting value | After a net-zero group, undo restored the previous non-zero group's starting gain. No extra native step was observed. This measurement does not generalize to every other control. |
| Real main-mix FX picker | One selected built-in Gain produced a rack patch containing the new numeric instance with no persistent UUID, followed by a patch assigning the UUID. Both arrived before the picker replied `null`. The old skin tried to validate the provisional slot and reported `Invalid FX slots or visibility`. |
| Native FX add undo and redo | The owned undo/redo reply preceded a full graph/rack patch. Undo removed the effect; redo restored the same stable UUID. |
| History metadata | The four bridge methods accepted here were `beginEdit`, `endEdit`, `undo`, and `redo`. Replies did not include a history cursor, step count, or external origin identifier. |
| Document replacement | A native Open observation delivered a snapshot followed by a `document` change. A `null` reply alone was not evidence of loading (a New request returned `null` with no change). An explicit resync produced a snapshot without the document notification. An independent same-file picker round-trip was not completed. |

The updated package successfully grouped repeated gain keys and undid/redid the gain in the portable instance. An early FX insert plus reorder acceptance run suspended on an unexpected native undo update. The final coordinator accepts only intermediate states confirmed during the original edit; that behavior was verified with split events in the test harness. A completed native insert-plus-reorder round trip with the final package was not observed.

The preview additionally verifies sparse FX/send placement, scoped replay, recorded drag round trips (unit harness), and the sticky localized restart warning. The real host cannot distinguish a picker cancellation from an add whose first notification arrives after the `null` reply. The observed provisional notification is sufficient to keep the transaction open until a stable UUID; an entirely late notification instead suspends history. Host-only wet/primary editors do not expose pointer gesture boundaries to the skin. Unobserved native changes and net-zero gestures on unverified controls are not reported as confirmed history steps.
