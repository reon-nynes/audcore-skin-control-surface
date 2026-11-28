# MIDI input verification

Audcore 4405, isolated copy, skin origin `https://skin.audcore.invalid`. The packaged probe reported a secure context and a callable `navigator.requestMIDIAccess`. The Audcore bridge had no top-level MIDI namespace.

Clicking **Check MIDI input** requested ordinary MIDI access with SysEx disabled. The WebView returned `NotAllowedError: Permission to use Web MIDI API was not granted.` Enumeration, input opening and message receipt inside this host were therefore unavailable. Windows MIDI Services independently enumerated MIDI inputs and created the temporary AudcoreLearnQA loopback. The probe used normal permission handling.
