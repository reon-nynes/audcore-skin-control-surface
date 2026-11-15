# Native reliability verification

Delivery1.7.0, 2026-11-15, disposable audcore0.0.3737 copy. This corrects the user's native failures in1.6.0 and includes the later transport, Hide console and track-list placement instructions.

## Root causes and corrections

New-channel native patches contain chain_uuid:null until identity completion; the first normal resync snapshot supplies a UUID. Missing identity is now a quiet pending state, while duplicate UUIDs remain errors. Pending raw revisions also accept later identity-completion patches if the requested snapshot is still incomplete, and a subsequent revision gap can request another resync. No channel UUID is fabricated.

New native sends can lack id indefinitely. Previously undefined entered the saved slot list, validation threw in a surface subscriber, and that exception was incorrectly treated as a broken native event. Repeated resyncs left transport waiting. Subscriber errors are now isolated from native decoding. Unkeyed sends have destination-derived display/manual keys, with stable duplicate ordinals; their scenario replay stays disabled until audcore supplies a durable identity. Later native IDs migrate the display key without adding duplicate rows.

Send selection configures the confirmed new route with the original absolute level, enable and tap, restores its display slot, and removes the guarded original last. Existing/current destination selection leaves the original untouched; if a duplicate was added, only that addition is removed. Original identity and values are checked throughout to preserve concurrent edits. The new route is configured disabled; failure cleans it up using fresh identity, or attempts to keep it disabled if removal fails. If the original disappeared after a lost removal acknowledgement, the prepared replacement is retained. Epoch/project changes block stale continuations.

The actual bridge notification callback uses level, not type. The adapter now normalizes it. Real recording_saved events display a six-second floating notice with the host filename and Show folder; tokenless recording_expired removes the stale reveal action. Enabled channel mute controls have a solid center; muted controls are hollow.

Explicit export uses the OS Save As dialog, with silent cancellation and atomic writable close/abort handling. There is no production Chromium-download fallback. Successful export remembers the selected filename; automatic recovery stays silent. Save picker invocation precedes the first await so the click retains user activation. The [File System Access specification](https://github.com/WICG/file-system-access/blob/main/EXPLAINER.md) was checked through Context7 for the picker/writable contract. Development preview alone substitutes a file handle and downloads QA artifacts for the existing headless round-trip tests.

Plus controls now have compact hit areas within full-width display/drop slots. Blank area beside/below FX+, above/beside send+, and between aligned groups moves the host window. Gutter testing excludes actual scrollbars, rather than treating every ancestor border/out-of-bounds rectangle as a gutter. The Tracks list button sits directly below Layout. The bottom slashed eye calls native window.close, which hides/destroys the console while the audcore process/engine remains alive; the native application menu remains the quit path.

## Evidence

- **96 Node tests passed**. New regressions cover transient versus duplicate identity, subscriber failures, incomplete resync completion and later gaps, unkeyed slot validation/migration/duplicate keys, selector concurrency and rollback/neutralization, save picker success/cancellation/write failure and real level notifications. Review findings were reproduced RED and corrected GREEN in one fix pass.
- **41 browser workflow groups passed**, including six concrete native-reliability reproductions and the prior35 groups. The independent scale matrix covers27 combinations at320×240.
- **Actual native add, transport, send and recording checks passed.** A temporary isolated channel had no inputs or FX. It was created without an error, pause/resume restored the initial state, and its unkeyed route was replaced while retaining-9dB/disabled/tap1. The actual silent recording emitted level:recording_saved and rendered the floating notice. The temporary channel was removed and the complete user channel array matched its captured baseline. No microphone was recorded. See [native report](reliability-native.json).
- **Real OS save verified by the user:** Saved successfully. The picker returned Performance.audctl, recovery sourceName matched it, and no status error appeared. Temporary picker observation was removed afterward.
- **Native Hide console verified:** original PID24164 remained alive after window.close destroyed the console/WebView. Reopening the skin restored the console in the same process.
- **Native import/recovery emitted0/0 audio or visibility setters**, retained seven buttons and six icons, restored the current user surface and selected source filename. The automated file verifier supplies a handle rather than interacting with the OS dialog. See [file report](reliability-files.json).
- One fresh whole-change review found four Important issues and no Critical/Minor. All four entered one regression-tested fix pass. The unchanged128-slot send+ capacity limitation remains in the earlier report.
- Strict UI audit0 findings, formatting passed, DESIGN lint0 errors/six mirrored-token warnings. Production archive contains34 source-matching files, all module imports resolve and no development helpers are included. See [package digest](package.json) and [audit](reliability-audit.json).

Run `node --test`; start the explicit preview with `node tools/serve-preview.mjs`, then run `tools/verify-native-reliability.py` and the prior browser helpers. `tools/verify-host.py` verifies file/recovery against a running disposable debugger; its injected file handle is test-only. Native add/send/recording probes are scoped to disposable silent channels and restore the current user's state, not an older project snapshot.

![Actual native recording-saved notice](assets/native-recording-notice-1.7.png)
