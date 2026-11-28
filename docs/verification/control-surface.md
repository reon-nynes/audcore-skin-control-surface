# Control surface verification

## Paged control surface 1.12.0 · 2026-11-27

Verified on the `codex/paged-control-surface` branch using a disposable Audcore 4405 portable installation, a copy of its native document, and the packaged skin. Linked-group playback was outside the scope of this release.

| Check | Result |
| --- | --- |
| Node regression suite | 303 passed. Coverage includes sparse v1 migration, default and explicit-zero timing, delayed handoff, slow acknowledgements, stale writes following a manual move, and chronological Undo/Redo across two fades and a manual gesture. |
| Rendered surface | The grid filled the available panel in docked, floating and fullscreen modes. Page navigation canceled a captured tile drag. Added two distinct operations in the manual picker, recorded a gain with 0 s delay and 0.2 s change time, reordered by keyboard and pointer, chose and cleared an emoji, and saved a custom color and page assignment. |
| Existing browser regressions | The scale suite, all 13 history/grid checks, all three document-storage checks and all six document-transition checks passed. |
| Native 200 ms gain fade | The host-backed fader moved from 0 to −8 dB through observed values of −1.2, −2.6, −5.1 and −6.3 dB. Undo restored 0 and Redo restored −8. Bridge acknowledgement and WebView refresh determine how many intermediate values are visible. |
| Native overlapping presses | A second button took over the first channel after its configured delay. The channels finished at −3 and −12 dB. Moving the first fader by hand on a separate run left it at −4 dB while the second reached −12. Undo during another fade restored −4 and held it there. |
| Native page and project lifecycle | A saved paged surface survived WebView reload. Flipping pages during a fade allowed it to finish. Importing a replacement surface canceled a pending −27 dB write and the channel stayed at −20. The native New command canceled the delay in this setup, but the same portable document remained visible. Distinct native document namespaces and loading boundaries were exercised in the browser fixtures. |

The package is `artifacts/control-surface.skin.audcore` (162,212 bytes). All 83 entries matched the production source and assets byte for byte. SHA-256 `b15192621429a336ec0b319226e15b46cc9ffeb9449a453a71575a75fe0e7cdc`.

## Earlier releases

The following records the initial1.3.0 acceptance. Current delivery1.10.0 is documented in [embedded project storage and polish verification](embedded-project-and-polish.md), with the [top toolbar and slot editing](top-toolbar-and-slots.md); the earlier1.7.0 delivery is documented in [native reliability verification](native-reliability.md); earlier sidebar behavior is in [sidebar and window gesture verification](sidebar-and-window-gestures.md); superseding shared-visibility behavior is in [native refinement verification](native-refinement.md); earlier mixer corrections are in [mixer fidelity verification](mixer-fidelity.md).

Verified 2026-11-14 against supplied audcore 0.0.3737. Delivery package: **1.3.0**, stable skin ID `control.surface.skin`. The production skin uses dependency-free ES modules and CSS; no companion process or production build is required.

## Implemented behavior

The surface has independent track visibility and FX display slots, including empty gaps. Display placement never changes the audio chain. Scenario keys support repeatable normal actions and remembered two-state toggles. Each list contains absolute assignments, with default opposite generation, initial numeric baselines, protected explicit counterparts, and recording into the selected On/Off tab.

The right dock resizes; the panel floats and resizes internally or fills the client area. Button corner handles change grid spans. Saved desired geometry survives small windows, icons hide before text, and overflowing text can scroll. Import and Export remain reachable in all modes. Fullscreen background dragging invokes the native window drag, excluding controls and scrollbar gutters.

`.audctl` stores UUID references, visibility, slots, panel geometry, button configuration/latches, operation pairing, and embedded PNG assets. localStorage holds the active surface ID and source display filename; IndexedDB holds complete recovery generations. Browser file permissions do not provide a reusable absolute filesystem path. Import/recovery never reapplies saved audio values. Failed reads suspend automatic recovery writes until explicit Import/New, protecting the prior saved project.

Host appearance scale and OS DPI are independent. The skin scales its internal coordinate stage and converts pointer deltas accordingly. Host language changes update Chinese, English, and Japanese interface labels, operation names, tooltips and accessibility text. User button text, project names, icons, and host-provided names remain intact. Language/scale belong to audcore, rather than `.audctl`.

## Verification results

| Check                                      | Result                                                                                                      |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `node --test`                              | **51 passed, 0 failed**                                                                                     |
| Browser interaction regressions            | **5 passed**: scale/pointer geometry, text fallback, drag exclusion, narrow controls, live language changes |
| Production UI strict audit                 | **0 findings**                                                                                              |
| DESIGN.md lint                             | Zero errors; unused mirrored palette tokens are CSS-owned                                                   |
| Real WebView startup/status                | No errors, nine track strips                                                                                |
| Native import/export                       | Complete JSON and six icon references unchanged                                                             |
| Audio setters on import / WebView recovery | **0 / 0**, monitored at `chrome.webview.postMessage`; real resync used as positive control                  |
| Actual application exit/relaunch           | Seven buttons, embedded asset and all button data/latches retained                                          |
| Live native editor macro                   | Off≈0.35, generated On=0.75; no recording/status error                                                      |
| Native scale 1→1.25                        | Strip width 110→137.5 CSS px; viewport 960×640 and DPR 1.5 unchanged                                        |
| Native language switching                  | en→ja→zh labels and document language updated; user button text unchanged                                   |
| Package inspection                         | 28 files, every byte matches production source; development/runtime files excluded                          |

The actual process exit/relaunch was performed on package 1.2.3; the same recovery/schema implementation remains in 1.3.0. The final 1.3.0 installation was separately exercised for native import/reload, language and scale. The copied application needed time to start its WebView; debugger readiness was confirmed before asserting recovery success.

Model tests cover captured delta shapes, revision gaps/epochs, startup handoff and asynchronous subscription disposal, corrupt/future imports, failed recovery transactions/reads, queued presses/fader writes, missing UUIDs, route changes, effect runtime-ID reuse, ordered execution failures, interleaved baselines, explicit pairs, selected-list recording, structural exclusions, meters, FX gaps, responsive packing, and delayed icon uploads. Destructive host-failure cases use captured fixture-derived state rather than deliberately damaging the native session.

Browser checks additionally exercised dock width 360→439, floating move/resize, a 2×2 button, fullscreen, short/narrow windows, invalid imports, and nonaccumulating absolute toggle presses. These use an explicit development bridge, excluded from the package. Native menus and fullscreen background drag were also checked by the user, who reported Done without an issue.

## Real audio and recording

Only the disposable executable/data and copied project files under `.runtime/audcore-test` were used. The supplied original project and runtime data were preserved. The user connected MOTU Gen 5 ASIO: 48 kHz, 256-frame buffer. Actual meter arrays were captured and mapped through current numeric channel locations to persistent UUIDs, with a -60…+12 dB scale. Very quiet live signals below -60 dB correctly leave the rail dark.

The host exposed primary metadata and `{type:'primary',instance,parameter,revision}` updates with a connected engine. A native `静音降噪` editor adjustment, outside skin event handlers, was recorded into **Off=0.349999994**, with generated **On=0.75** from the initial baseline. The exported `Native editor macro` button contains parameter ID `"0"`, the effect UUID, and absolute normalized values. Another native exercise recorded/played bypass and gain On=true/-60, Off=false/0. No relative changes are serialized.

The host returns a Promise of a disposer from `meters.subscribe`. Cleanup awaits it, including subscriptions that arrive after disposal. The bridge namespaces are frozen, so monitoring uses the writable transport instead of assigning spies to host namespace methods.

## Supported boundary and deferred detail

The catalog covers transport playing, channel mute/solo/solo-safe/gain/recording/phase/FX bypass/name, send level/enabled/tap for durable channel/sidechain destinations, effect bypass/wet, and exposed primary parameters. Controls without host metadata cannot be recorded or replayed. The current host exposes one selected primary descriptor per effect, not arbitrary opaque plugin state.

Hardware input and hardware output routing lack a verified persistent device identity in this host. They remain available through native menus and are excluded from macro replay. Sidechain targets use effect UUIDs rather than runtime instance numbers. Structural edits are excluded and observable unsupported changes produce a recorder warning.

One minor review item is deferred: a generated counterpart appends after existing independent rows rather than inserting beside its corresponding neighbor. Users can reorder it with the editor arrows. All six Important review findings were fixed with regression evidence in one fix pass; no Critical findings were reported.

## Evidence and reproduction

See [native file QA](native-qa.json), [native editor recording](native-recording.json), [native relaunch](native-relaunch.json), [native scale](native-scale.json), [native language](native-language.json), [strict UI audit](premium-audit.json), [package digest](package.json), [host coverage](host-compatibility.md), and [native screenshot](assets/native-surface.png).

```powershell
node --test
node tools/serve-preview.mjs
./tools/package-skin.ps1 -SourceDirectory "$PWD/control-surface" -Destination "$PWD/artifacts/control-surface.skin.audcore"
```

The loopback preview prints its URL. Optional QA commands are `python tools/verify-preview.py --case all` and `python tools/verify-host.py --help`; they require Python Playwright and installed Edge. Native QA connects to the explicitly enabled disposable WebView2 debugger and disconnects without closing the app. No debugger setting is packaged.

Open `artifacts/control-surface.skin.audcore` with audcore to install/apply. Tracks controls visibility; Edit exposes display slots and key handles; right-click a key opens its editor; Layout exposes numerical geometry. Export creates the portable `.audctl`. The supplied example `artifacts/native-user-macro.audctl` refers to the disposable test project's UUIDs.

Context7 documentation queries reached their quota; primary references used for the testing workflow were [Microsoft WebView2 debugging](https://learn.microsoft.com/en-us/microsoft-edge/webview2/how-to/debug-visual-studio-code), [Playwright WebView2](https://playwright.dev/python/docs/webview2), [downloads](https://playwright.dev/python/docs/downloads), and [Prettier CLI](https://prettier.io/docs/cli). The audcore bridge was verified from the supplied reference and actual runtime.

## Skin link groups, Audcore 4405

The preview check in `tools/verify-skin-links.py` exercises the shared editor, both strip entry points, native mixer-link warning, recording-group exception, direct action capture, independent surface playback, inverse merge, Undo and Redo. The development preview opens the unlinked fixture by default. Use `?nativeLinks` to preview a project with its original native mixer assignments.

In a disposable native project, the packaged skin linked Phone on Sing to Limiter on Verb and switched White Noise on Verb in opposition. Operating either linked bypass switch selected the expected side. The native check also linked per-instance offline controls, saved the project, reopened it in a fresh Audcore process, and moved Phone below Reverb. The saved group followed Phone. A separate run removed Phone and verified preflight rejected the missing target without applying the requested bypass change. The native removal modal appeared on the original linked fixture and its Audcore settings button worked. Native recording groups remained accessible on the recording-only fixture. A separate native run verified the A+B / B+C drift sequence and an inverse four-channel merge through Undo and Redo. The stopped test engine rejected a REC request with Audcore's instruction to start audio first.

The final unit run passed 316 tests. Both the link-group and paged-surface browser checks passed. Regression checks cover a bypass paint stroke released after a native mixer link appears, an immediate host write paused inside a history edit, overlapping immediate and delayed activations, and retaining the generated opposite action during an inverse merge.
