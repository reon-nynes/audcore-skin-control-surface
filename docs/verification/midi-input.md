# MIDI input verification

## Audcore 4413

**Packaged MIDI Learn passed on Audcore 0.0.4413.0.** An isolated copy of `audcore-4413-portable.exe` loaded the existing skin package (SHA-256 `F62568FE13EF406182DF4DE53E81B9D6028D7D93BC35B3582251172ABDB1AAA3`) with a fresh WebView profile. Opening **MIDI** enumerated 39 Windows inputs on the test machine under normal host permissions. Enabling the temporary `Audcore4413QA` loopback showed **Listening**. A separate WinMM sender delivered real control changes to the port.

| Check | Observed in the packaged mixer |
| --- | --- |
| One source, two targets | Channel 1 CC 7 learned the first strip’s gain and Mute. Value 0 produced −60 dB and Mute off. Value 127 produced +12 dB and Mute on. |
| Two sources, one target | Learning CC 8 for the same Mute showed a warning naming CC 7 and CC 8. After **Add anyway**, CC 8 turned Mute off and the next high value from CC 7 turned it on again. |
| Save and reopen | Native Save persisted both mappings. After restarting the copied executable and reopening the saved project, the same input was listening. CC 7 at 64 produced −23.7 dB and CC 8 at 0 turned Mute off. |
| Disconnect and reconnect | Removing the loopback showed **Disconnected**. Recreating the same endpoint restored **Listening**. Gain remained at −23.7 dB and Mute remained off until the next CC 7 at 127. |

## Earlier build and preview results

Audcore 4405, isolated copy, skin origin `https://skin.audcore.invalid`. The packaged probe reported a secure context and a callable `navigator.requestMIDIAccess`. The Audcore bridge had no top-level MIDI namespace.

Clicking **Check MIDI input** requested ordinary MIDI access with SysEx disabled. The WebView returned `NotAllowedError: Permission to use Web MIDI API was not granted.` Enumeration, input opening and message receipt inside this host were therefore unavailable. Windows MIDI Services independently enumerated MIDI inputs and created the temporary AudcoreLearnQA loopback. The probe used normal permission handling.

On 4405 the MIDI toolbar opened and displayed the permission error and Retry. The Web Permissions API reported `denied` for the skin origin.

In a separate standalone Edge test profile, Playwright granted MIDI and MIDI SysEx browser permissions to the local preview. The skin itself continued to request ordinary MIDI only. With a temporary Windows MIDI Services loopback enabled in setup, WinMM sent controller 7 on channel 1. Values 127 and 0 produced gain +12 and −60 dB and Mute on and off. This used an OS MIDI port and the preview's simulated Audcore audio bridge.

The repeatable preview exercise in `tools/verify-midi-learn.py` uses simulated MIDI ports. It covers silent capture, latest-source replacement, linked-switch isolation, cross-page surface activation, reversed gain, send level, overlap Back/confirm, A/B/A writes, reconnect without audio writes, save/import, deletion and narrow layout. Run it against `node tools/serve-preview.mjs` using a Python environment with Playwright and Edge.

After review, the full Node suite passed 328 tests. Preview checks also covered a touch released after Stop Learning, editing a button threshold to 80%, and entering a gain endpoint between steps under a live gain limit. In the final package, Retry reproduced the permission denial, touching Mute during learning left its audio state unchanged, and stopping without a source added no mapping. The temporary Windows loopback was removed after verification.
