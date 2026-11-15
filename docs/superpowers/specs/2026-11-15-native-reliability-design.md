# Native reliability corrections

Fix the user's reported failures in1.6.0. Native capture confirmed new-channel patch has chain_uuid:null, followed by resync snapshot with a real UUID; unkeyed new sends can persist without id; notifications subscribe emits level rather than type. A throwing surface listener currently triggers repeated host resync, leaving transport blocked in waiting state. Preserve true ambiguity checks and actual user audio/surface state.

Treat missing channel UUID as temporary identity completion and resync quietly; never fabricate a persisted channel identity. Isolate subscriber failures from host decoding so invalid surface data cannot cause a resync storm. Newly unkeyed sends get deterministic display-only destination keys, remain excluded from macro replay, and retain fresh native guards for manual controls. Migrate display fallback keys to real IDs when available. Send selection keeps old route until a unique new destination exists, ignores existing/current destinations, retains old values/slot, and removes only the guarded original after replacement is ready.

Use showSaveFilePicker for explicit .audctl export/save; no Chromium download fallback. Cancellation is silent, write failures preserve the existing file and report error. Automatic recovery remains silent. Native notification adapter normalizes level; recording_saved floats for six seconds with filename/location supplied by host and Show folder. Expiry removes stale reveal actions.

Enabled mute circle has solid center, muted circle hollow. Empty area handlers distinguish real scrollbar gutters from borders and out-of-bounds children, preserving FX/send/control gestures. All empty FX/send/alignment gaps move the window. Transport must work after native structure updates. Move Tracks button directly below Layout; bottom slashed eye hides main audcore window using verified native behavior.

Native checks use the disposable copy. A newly created temporary silent channel may verify add/record completion, never microphone capture; remove only that temporary channel. Save-dialog interaction may require the user. Keep all current user channels, effects, sends and seven scenario keys.
