# Mixer send, meter, and selection verification

Tested the development preview in Edge and the packaged skin in a disposable Audcore 4317 session. The active user installation was separate from the native test session.

| Area | Observed result |
| --- | --- |
| Send level | Native fill widths measured 90.91%, 95.45%, and 100% at 0, +3, and +6 dB with the limit off. The preview verified those widths during a drag, the 0 dB limit, edge alignment with FX slots, transparent hover, and outside-click commit followed by the next control’s action. |
| Tap positions | Audcore’s reference skin maps recording tap values 0, 1, and 2 to pre-FX, post-FX, and fader. The preview exercised different REC/send taps, equal marker widths, and a recording group badge. The native test project used the default after-fader position and showed no marker. |
| Loudness and RMS | With the subscription request held independent of the preference, native snapshots followed the application’s loudness setting. Switching **Channel loudness meter** in Audcore’s Display settings changed the running skin in both directions. Preview frames verified both themes, stereo readings, clipping, the fader’s layer order, and clearing stale loudness after a rapid off/on change. Unit tests checked the 100/350 ms time constants at two update intervals. |
| Track selection | The packaged skin showed a thin border around the track name in both themes. Preview tests covered selection through child controls, panel focus and mixer background deselection, opening the spacer width menu, insertion on either side and with no selection, and Undo. Unit tests covered existing spacers sharing an anchor. |
| FX Ctrl+click | The live public per-instance FX API includes bypass, wet, primary, editor, move, copy, and remove operations. Taking an instance offline or online is available in the native FX menu. Build 4317 exposes no direct online/offline command to the skin, so Ctrl+click on the bypass dot leaves bypass alone and shortcut help does not advertise it. |

The Node suite passed all 203 tests. The controls, editing, routing, hover, feedback, and general mixer Playwright scripts passed. The feedback script previously targeted an automatically generated trailing send slot absent from both the starting revision and this branch. Its drag assertion now uses the last occupied row’s bottom edge. The skin packaged successfully with `npm run package:skin`.
