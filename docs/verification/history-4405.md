# Audcore 4405 mixer history on the test project

Tested November 26, 2026 with the portable 4405 executable, skin commit `9232f8a`, and the nine-channel `test.audcore`. Two paths produced the skin's restart warning. The first uses the ordinary delete command. The second uses a programmatic FX picker choice and depends on a host snapshot interrupting replacement.

## Deleting the destination FX of a sidechain

1. Open the test project. Sing and Verb both send to Blend on Wet.
2. Make a reversible edit, such as lowering the Mix fader. This step demonstrates the effect on earlier history. The failure also occurs with an empty history.
3. Alt-click Blend on Wet to delete it.

Audcore removed Blend and both incoming sidechain sends. The skin reported `History state was not confirmed`, displayed **“Skin edits can no longer be undone. Restart the skin.”**, and disabled Undo and Redo. Retrying the commands and dispatching Ctrl+Z and Ctrl+Y left the mixer unchanged. The skin issued zero native undo calls before the diagnostic recovery attempt. The result also reproduced through the actual FX row's delete handler.

| Incoming sends at deletion | Result |
| --- | --- |
| Sing and Verb connected | History suspended immediately |
| Only Verb connected | History suspended immediately |
| Both connected, both sends switched off | History suspended immediately |
| Both sends removed first | The two send deletions and the FX deletion passed two complete undo/redo cycles |
| Same rack, delete Limiter while Blend still receives both sends | Two complete cycles passed |

The host publishes the rack change and the source-channel send changes together. The skin's rack validator allows the target rack to change, then compares the other channels for equality. The two send removals fail that comparison. See `rackExpectation` in [history.mjs](../../control-surface/operations/history.mjs).

**Recovery.** A diagnostic call to native Undo restored the FX, routes, and captured layout in the disposable process. The skin still showed the warning. In a separate run, reloading the skin after the deletion started an empty timeline. A new fader edit then passed Undo and Redo. Removing the incoming sends first is a verified way to preserve the existing timeline.

## FX replacement followed by Undo

1. Lower the Mix fader.
2. On Mic, replace Denoise with Limiter. The harness invoked the skin's normal replacement action and supplied the selection by making a real native copy of Mix's Limiter into Mic.
3. After `Native project changed`, invoke Undo.

In three fresh runs of this sequence, Audcore added Limiter and retained Denoise. A host snapshot arrived during the replacement transaction. The skin interrupted the transaction, and the earlier fader entry remained available. Undo then failed with `History state was not confirmed` before calling native Undo. Both directions stayed disabled. The sequence also reproduced with an additional 400 ms wait inside the picker substitute. With an empty starting timeline, the interrupted replacement could leave the extra FX and no undo entry, while new fader edits still worked.

The skin treats a qualifying snapshot as a document transition. Its replay code checks the current mixer against the earlier entry before invoking native Undo. The extra effect makes those states differ. The native picker selection itself was substituted, so the incidence with a manually selected Limiter remains unmeasured. See [main.mjs](../../control-surface/main.mjs) and [history.mjs](../../control-surface/operations/history.mjs).

## Other errors

| Operation | Observed outcome |
| --- | --- |
| Replace Wet's Limiter or Blend with Gain | Some runs reported `Replacement effect changed while placing it` and left the original and the new Gain in the rack. One skin Undo restored the pre-edit state in the recovery probes. The new FX retained its UUID while its displayed name changed from `GAIN` to `Gain` and primary metadata arrived. The placement guard includes both in its signature. Replacing Wet's Limiter passed when the picker substitute waited 400 ms. |
| Create Mic → Wet Blend, or remove Sing → Wet Blend and immediately recreate that route | The host rejected the add with `target unavailable`. The rejected add left the captured mixer state unchanged. Subsequent fader edit and undo worked. Existing sidechain-send level edits, reorders and deletions passed. |
| Copy Mix's Limiter to the front of Mic, then immediately undo | One run reported `Waiting for project storage`. Retrying restored the baseline, and a repeat from a fresh project passed directly. |

## Coverage and method

The 74 recorded native runs cover 67 distinct named scenarios, including fresh-process repetitions and recovery probes. Of those runs, 54 passed all assertions and 20 encountered a failed edit or replay expectation. Repeated reproductions count separately. Passing runs verified **386 skin Undos and 384 skin Redos**. The difference comes from the branch test, which undoes two edits and replaces their redo branch. No unhandled WebView error was recorded.

| Area | Passing coverage |
| --- | --- |
| FX and sends | Adjacent swaps, gap moves, regular deletes, offline FX deletion and copying, FX insertion at the front and end, insertion into an empty rack, send destination replacement including a nondefault level, delete/add sequences, cross-channel FX copies and track reordering |
| Faders and groups | Channel and send fader gestures, positive gains, net-zero gestures, A2 gain from either member, linked mute, solo and whole-rack bypass, A1/A2 exclusive mute, and a linked fader through its DOM input handler with Ctrl+Z/Y |
| History sequencing | Twelve interleaved structural and control edits through two replay cycles, a ten-edit linked-control sequence, queued undo/redo, branch replacement, a 64-edit timeline, and three independently seeded 48-edit timelines |

Each run used a fresh portable host on a private Windows desktop and a copy of the project. The test drove the current skin's mixer actions, history controller or DOM handlers without mouse input or desktop switching. It compared channel order, FX identities and order, send identities and destinations, levels, taps and enables, linked control values, sparse slots and spacer positions at replay checkpoints. Floating-point values were rounded to four decimal places. A rapid-queue probe compared the state after the queue drained.

For successful picker choices, the harness called native `effect.copyTo` or `channel.addSend` from inside the normal skin action. Cancellation went through the real FX picker entry point. The disposable host used its built-in plugin catalog. All native runs kept linked FX slots off. The initial unit baseline included two pre-existing linked-slot tests against a mock host. The filtered unit run excluded both and passed 127 tests. The original project's SHA-256 matched its pre-test value, and all disposable hosts were stopped.

The per-run evidence includes errors, replay counts, state differences and recovery outcomes. [Native run results](history-4405-results.json)
