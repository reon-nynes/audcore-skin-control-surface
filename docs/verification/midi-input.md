# MIDI input verification

Audcore 4405, isolated copy, skin origin `https://skin.audcore.invalid`. The packaged probe reported a secure context and a callable `navigator.requestMIDIAccess`. The Audcore bridge had no top-level MIDI namespace.

Clicking **Check MIDI input** requested ordinary MIDI access with SysEx disabled. The WebView returned `NotAllowedError: Permission to use Web MIDI API was not granted.` Enumeration, input opening and message receipt inside this host were therefore unavailable. Windows MIDI Services independently enumerated MIDI inputs and created the temporary AudcoreLearnQA loopback. The probe used normal permission handling.

The final skin's MIDI toolbar opened in the packaged WebView. It displayed the permission error and Retry. The Web Permissions API reported `denied` for the skin origin. The packaged host's normal permission path remains the blocker for hardware use.

In a separate standalone Edge test profile, Playwright granted MIDI and MIDI SysEx browser permissions to the local preview. The skin itself continued to request ordinary MIDI only. With a temporary Windows MIDI Services loopback enabled in setup, WinMM sent controller 7 on channel 1. Values 127 and 0 produced gain +12 and −60 dB and Mute on and off. This used an OS MIDI port and the preview's simulated Audcore audio bridge.

The repeatable preview exercise in `tools/verify-midi-learn.py` uses simulated MIDI ports. It covers silent capture, latest-source replacement, linked-switch isolation, cross-page surface activation, reversed gain, send level, overlap Back/confirm, A/B/A writes, reconnect without audio writes, save/import, deletion and narrow layout. Run it against `node tools/serve-preview.mjs` using a Python environment with Playwright and Edge.

After review, the full Node suite passed 328 tests. Preview checks also covered a touch released after Stop Learning, editing a button threshold to 80%, and entering a gain endpoint between steps under a live gain limit. In the final package, Retry reproduced the permission denial, touching Mute during learning left its audio state unchanged, and stopping without a source added no mapping. The temporary Windows loopback was removed after verification.
