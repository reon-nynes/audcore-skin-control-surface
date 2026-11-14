# Audcore host compatibility

Observed 2026-11-14 using supplied audcore 0.0.3737, copied under `.runtime/audcore-test` with separate data and disposable project files. Original supplied data/projects were preserved. Final production skin package 1.3.0 uses `https://skin.audcore.invalid/` and stable ID `control.surface.skin`.

## Identity and lifecycle

Persist `chain_uuid`, `effect_uuid`, and send `id`. Numeric channel `id` and effect `instance` are current command locations, resolved immediately before a call. Channel expected identity is the current raw channel; effect expected identity is `{channel:currentRawChannel,...currentRawEffect}`. The raw effect alone is rejected. Send expected identity is the current raw send, including destination.

Same-project reopening preserves UUIDs. There is no exposed project UUID, so every subsequent snapshot conservatively invalidates the runtime epoch. Revision gaps suspend replay/recording and invalidate queued mixer writes. No replacement can bind by display name or index. Deliberate file clones retain their object UUIDs.

Sidechain destinations normalize to `sidechain:<effect_uuid>`. Hardware output destinations expose a mutable pair index, without persistent device UUID, and therefore refuse replay. Hardware input selection is similarly native-only. Reused effect runtime instances cannot inherit a prior effect's primary cache.

## Verified state and audio shapes

- Snapshot `{type:'snapshot',revision,state}`, with array `state.channels` and per-channel `rack`. Separate dictionaries provide channel/effect/input/sidechain labels.
- Root change `{type:'change',key,value,revision}`.
- Channel delta `{type:'channel',id,field,graphField,value,revision}`.
- Batch `{type:'channel_batch',changes:[{id,fields:{solo:true}}],revision}`; also observed solo-safe.
- Patch `{type:'patch',changes:{channels,graph,primary,effectInfo,...},revision}` replaces named roots.
- Primary `{type:'primary',instance,parameter:{id,label,normalized,default_normalized,minimum,maximum,step,skew,inverted,units},revision}`. Snapshot `primary` is keyed by numeric runtime effect instance. Persist parameter ID as a string and normalized values absolutely.
- Meters subscription callback receives the array directly: `[{id,peak,peak_l,peak_r,rms},...]`. Subscription returns an asynchronous disposer. Meter updates do not enter macro recording.
- Appearance includes scale and theme; display includes CSS client geometry and DPI. Changing global scale does not itself resize CSS content: the skin applies a scaled stage and converts pointer coordinates. Scale 1→1.25 was verified separately from DPR 1.5.
- i18n `{language,messages}` updates the host's synchronous `i18n.getLanguage()`/`t()` cache. Skin-owned copy follows the state language (zh/en/ja); host labels and user names are never translated by the skin.

Unknown event shapes suspend work and request resync. Snapshot refreshes do not synthesize recorded changes. Captured fixtures are actual host messages with translation payloads omitted; the observed-events trace has gaps where intervening snapshots were removed.

## Operation coverage

| Property                                              | Capture/replay                    | Evidence/limit                                                             |
| ----------------------------------------------------- | --------------------------------- | -------------------------------------------------------------------------- |
| Transport playing                                     | supported                         | snapshot, documented setter and catalog/execution tests                    |
| Channel mute/gain/name/solo/solo-safe/phase/FX bypass | supported                         | actual commands and channel/batch events                                   |
| Channel recording                                     | supported                         | exposed state and setter; recording was not started during probe           |
| Send level/enabled/tap                                | supported for stable destinations | live level round trip; current send UUID + destination guarded             |
| Effect bypass/wet                                     | supported                         | live bypass and 0.6 wet patches; absent wet defaults to unity              |
| Effect primary                                        | supported when exposed            | live native editor Off≈0.35 / On=0.75 capture and actual primary setter    |
| Opaque plugin controls                                | unavailable without host metadata | no arbitrary plugin-state serialization or UI gesture replay               |
| Hardware input/output routing                         | native controls only              | mutable pair indices/device names do not establish durable device identity |
| Structural edits                                      | excluded                          | no insert/delete/reorder actions are replayable                            |

The live device was MOTU Gen 5 ASIO, 48 kHz, 256-frame buffer. Engine-off observations originally had empty primary/effectInfo; those initial limits were superseded by live captures. `source_uuid` remained null and device names/pairs did not establish a durable replay identity.

## Native browser facilities

Real localStorage and IndexedDB transactions, icon-bearing file round trips, skin update/reload recovery, and actual process exit/relaunch passed. Import and WebView recovery sent zero audio setters, observed at `chrome.webview.postMessage` with a real resync as instrumentation positive control. Frozen bridge namespace methods cannot be reassigned for spying.

Native effect editor changes were recorded outside skin handlers. The user also exercised native input/effect menus and fullscreen blank-area dragging, then quit the copied app; it was relaunched and recovered the seven-button surface. Native 1.3.0 language changes and scaling were verified and original settings restored.

A PowerShell desktop screenshot attempt was rejected by automatic approval review without an explanatory reason. The supported WebView browser debugger supplied the screenshots instead; the rejected desktop action was not retried.

See [complete verification and evidence](control-surface.md). Development debugger arguments were scoped to the copied process, never packaged. Reference: [Microsoft WebView2 debugging](https://learn.microsoft.com/en-us/microsoft-edge/webview2/how-to/debug-visual-studio-code).
