# Audcore host compatibility

Observed 2026-11-14 using supplied `audcore-3737-portable.exe` (built-in effect version 0.0.3737), copied to `.runtime/audcore-test`. Only disposable project copies were opened. The original `Audcore-data` and `test.audcore` were not modified.

The diagnostic package installed by opening it with the copied application, and became the active web skin. Its real WebView2 is at `https://skin.audcore.invalid/`. Development inspection used Microsoft's documented `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9337`, scoped to the copied process. This is a debugger connection to the injected bridge, not an audio WebSocket API.

## Identity

Channel numeric `id` and effect numeric `instance` are command locations. Persist `chain_uuid`, `effect_uuid`, and send `id` instead. Snapshot → new empty document → reopened disposable file preserves original UUIDs on reopening. New document emits a snapshot and subsequent label changes. No project UUID is exposed: **every subsequent snapshot invalidates the runtime epoch**; queued work/recording stops. UUID resolution also prevents replacement by name/index. A deliberate file clone preserves its object UUIDs and consequently refers to the same identities.

Verified channel identity: current raw channel object (including `id`, `chain_uuid`, `source_uuid`, `inputs`). Verified effect identity: `{channel: currentRawChannel, ...currentRawEffect}`. Passing the raw effect alone is rejected. Verified send identity: current raw send object (`id`, `dest`, etc.). Always resolve locations and identities afresh before calls.

## State shapes

- Snapshot: `{type:'snapshot', revision, state}`; `state.channels` is an array, effects in `channel.rack`. Labels are separate dictionaries (`channelLabels`, `effectLabels`, `inputLabels`).
- `change`: `{key,value,revision}` assigns one state root.
- `channel`: `{id,field,graphField,value,revision}` assigns a channel property. Both normalized and graph field aliases are present in channels.
- `channel_batch`: `{changes:[{id,fields:{solo:true}}],revision}` (also observed `solo_safe`).
- `patch`: `{changes:{channels,graph,primary,effectInfo,missingEffects},revision}` replaces the named roots. Observed for bypass/wet.
- Other documented delta schemas remain unverified; request a snapshot and suspend replay if encountered. Snapshot refreshes cannot create synthetic macro changes.

Fixtures contain actual captured host messages; translation dictionary omitted from snapshots. `observed-events.json` includes snapshots' intervening events and consequently contains revision gaps where snapshots were omitted; do not treat it as a gap-free trace.

## Coverage

| Property | Observable | Replay | Identity | Evidence |
|---|---|---|---|---|
| Transport | state.transport.playing | documented setter | global, runtime epoch | initial snapshot; live round trip pending |
| Mute, gain, name, solo, solo-safe, phase, FX bypass | yes | yes | channel UUID → fresh identity | live commands and channel/channel_batch events |
| Recording | recording field | setter present | channel UUID | no recording started during probe |
| Send level | sends array | yes | send UUID and destination | live -4 dB and channel event |
| Send enabled/tap | sends array | setters present | send UUID and destination | live round trips pending |
| Effect bypass/wet | rack entry; omitted wet defaults to unity | yes | effect UUID + current channel identity | live bypass and 0.6 wet patches |
| Effect primary/opaque native parameters | primary empty; no parameter events received | setters exposed | effect UUID, parameter ID if exposed | **unavailable in current offline engine**; no schema invented |
| Input selection | inputs plus labels | setter exposed | no verified durable device/route option mapping | manual native menu available; scenario replay disabled |

The disposable session has no connected audio backend. Native effect editor opened successfully, but provided no primary metadata or parameter events. This report does not claim arbitrary plugin parameter recording or audio output validation. Unsupported observable structural changes can be reported by the recorder; unobservable plugin changes cannot be detected.

## Browser facilities and native boundaries

localStorage write/read and an IndexedDB readwrite transaction both passed in the real skin origin. File input/download controls exist in the probe; actual `.audctl` file round trips and recovery after production-skin update remain Task 9 checks. Window sizing, drag, menus, clipping, focus and first-frame handoff require final live tests.

An attempted PowerShell desktop screenshot was rejected by automatic approval review; no desktop capture was taken. Native WebView inspection is available through the supported browser debugger, so the implementation does not depend on desktop capture.

Reference: [Microsoft WebView2 debugging](https://learn.microsoft.com/en-us/microsoft-edge/webview2/how-to/debug-visual-studio-code). Context7 resolved the official docs, but its query quota was exhausted; the official page was used as fallback.
