# Mixer history follow-up on Audcore 4405

November 26, 2026. Tested skin commit `1d6c840` with the portable 4405 host and copies of `test.audcore`. The two previously reported lockouts passed. Two additional bugs disabled both Undo and Redo, and one could leave an extra send enabled.

## Undo can stop halfway through a send replacement

**Short routing reproduction.** Replace Mic's first send 17 times, alternating the destination between Out and Mon, beginning with Out. Then move Wet's fader to −7 dB. Undo the fader and the latest 15 replacements. Undo once more. Two fresh runs left Mic sending to **Out, Sing, and Mon**, all enabled at 0 dB. The expected state at that point had only Out and Sing. The skin displayed its restart warning and stopped accepting either history direction. The evidence records route identities, enables and levels. Audio was stopped, so the assertion concerns the routing state.

**Minimal fader reproduction.** Starting at 0 dB on Mix, make 81 separate fader edits of −0.1 dB each. Undo 80 times. Mix is at −0.1 dB and the skin still offers Undo. One more Undo leaves the gain unchanged, times out, and disables Undo **and** Redo. With 80 edits, all 80 Undos and Redos passed. With 81 edits, turning around after the 80th Undo also redid all 80 successfully. A 140-edit run hit the same boundary.

The observed limit was 80 *native* undo steps in these runs. Four send replacements used 20 native Undos per full traversal. The skin caps its list at 256 *skin* entries. It replays each native step of a compound entry in sequence. Earlier substeps can therefore succeed before a later one exhausts native history. See `append` and `navigate` in [history.mjs](../../control-surface/operations/history.mjs). Evidence keys include `depth-80-unique`, `depth-81-unique`, `depth-stop-before-limit`, `compound-partial` and `repeat-partial`.

## A linked write can suspend history during a two-action button

Create a toggle button with two On actions in this order. Set Sing gain to −12 dB, then Mix gain to −17 dB. Press it once. Sing and its A2 peer Verb both reach −12 dB, and Mix reaches −17 dB. The button reports `1/2 accepted, last command outcome unknown`, retains its Off state, and the skin disables both history directions. The exact sequence reproduced in three fresh processes.

| Observed order in one run | Event |
| --- | --- |
| 1 | Skin requests Sing gain. Audcore publishes Sing at −12 dB. |
| 2 | Skin requests Mix gain. |
| 3 | Audcore publishes the linked Verb update at −12 dB. The skin begins closing the group. |
| 4 | Audcore publishes Mix at −17 dB. |

The trace explains the reported failure. The first action is accepted as soon as Sing reaches its value. Verb's later notification arrives during confirmation of the Mix action, which rejects a gain change on another channel. Linked rack bypass followed by Mix gain showed the same ordering. Following Sing gain with a send-level or solo write also suspended history. Reversing the original two actions passed in two fresh processes, as did two unlinked gain writes. See `operationExpectation` and `observe` in [history.mjs](../../control-surface/operations/history.mjs) and the action loop in [executor.mjs](../../control-surface/operations/executor.mjs). Evidence keys include `linked-repeat-1`, `linked-repeat-2`, `macro-reverse-gains` and `macro-bypass-then-gain`.

## Recoverable parameter-write failure

With the audio engine stopped, append a copy of Mic's built-in Gain to Wet. Assign its primary parameter a normalized value of 0.25 using a surface button. The host publishes the previous 0.5, the skin times out after about four seconds, and the button reports zero of one actions accepted. A separate write of 0.67 had the same result. History remained available and a fresh fader edit round-tripped. The running-engine case remains unverified. Four planned parameter/structure sequences stopped at this same failing prerequisite. Evidence keys include `button-primary-stopped` and `param-trace`.

## Controls and test scope

- The old sidechain-target deletion and interrupted FX replacement both passed full undo/redo cycles. So did deletion with both incoming sends disabled, replacement after changing a sidechain level and tap, and saving with an open redo branch.
- Other passing cases covered channel addition and deletion, renaming and hiding a linked channel, wet level edits followed by FX offline/reorder/delete, positive send levels, and editing a new branch after undoing compound operations. The previously reported `target unavailable` on recreating a sidechain send still reproduced and left history usable.
- Each native run used its own process and project copy on a private Windows desktop, without mouse input or desktop switching. Linked FX slots stayed off. Programmed picker choices invoked real native add/copy operations. The macro tests used the production surface-button executor.
- Of 62 native runs, 40 passed all assertions. Eleven reproduced the two lockouts, eight reached the stopped-engine primary-write failure, and one reproduced the known route rejection. Two initial probes supplied an invalid node kind or attempted a move across alignment groups. Valid channel-add and alignment controls subsequently passed. The focused unit suite passed 135 tests.
- The original project's SHA-256 matched the pre-test value, and all disposable native hosts were stopped. The run harness and full individual traces are under `.runtime/history-followup-mwxvp7qk/`. To repeat the smallest lockout cases from the repository root, use `python .runtime/history-followup-mwxvp7qk/run.py rerun-macro=macro-two-gains rerun-limit=depth-81-unique rerun-routing=compound-partial`.

The compact results include replay counts, history status, selected bridge traces and routing differences. [Per-run evidence](history-4405-followup-results.json)
