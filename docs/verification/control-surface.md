# Control surface verification

2026-11-14. Core implementation is usable and packaged. **Live meter animation, primary/plugin parameter capture, and durable input replay are incomplete pending host capability verification.** The isolated audcore session has no audio backend; it exposes empty `primary` and `effectInfo`. No fabricated parameter schema or level signal is used. The user was asked to connect a test audio device; other work continued independently.

## Implementation

- Dependency-free ES modules and CSS in `control-surface/`; stable skin ID `control.surface.skin`.
- Persistent `.audctl` JSON with channel/effect/send UUID references, visibility, empty FX cells, three panel modes, desired geometry, button spans, normal/toggle lists, remembered latches, pair provenance, and embedded normalized PNG icons.
- One authoritative state subscription with revision-gap suspension and snapshot epoch invalidation. Fresh native identity guards on every command. Single ordered button queue; whole-list preflight; honest accepted-prefix/unknown-outcome errors; no rollback or relative assignments.
- Global change recorder reads authoritative state diffs. Selected On/Off list is independent of latch. Boolean partners invert the authored boolean; numeric partners preserve the first absolute baseline. Explicit counterparts remain protected.
- Import/recovery restores only surface state. Metadata goes to localStorage; complete recovery generations go to IndexedDB. Failed writes preserve the previous generation and Export remains available.

## Automated checks

`node --test`: **38 passed, 0 failed**, after test-first changes. Four duplicated test registrations were removed by moving the shared fixture helper out of a test file.

Coverage includes real captured delta shapes, revision gaps/epochs, startup first-frame gating and async subscription disposal, corrupt/future imports, failed storage transactions, queued normal/toggle presses, missing UUIDs/stale send destinations, in-flight epoch changes, interleaved absolute pairs and protected counterparts, global recording, FX gaps, responsive packing, and delayed icon uploads after editor selection changes.

Production UI strict audit: **0 findings**, scoped by `premium-ui.json` to `control-surface/`. It does not establish runtime accessibility. DESIGN.md lint reports zero errors; unused token warnings reflect the documented CSS-owned runtime palette.

## Browser interaction evidence

The local preview explicitly simulates the captured host protocol and is not included in the package.

- Edited text, embedded an uploaded raster icon, recorded a fader directly into Off: Off=-18 and On=0 shown in the editor.
- Normal presses repeat. Toggle presses set -3 then -12 absolutely; temporary mixer state does not relatch the button.
- Dock divider dragged 360→439px. Floating moved and resized to 459×455. Button corner dragged 1×1→2×2. Fullscreen fills the internal client area. Recording from fullscreen temporarily floats, then returns on Stop.
- At 320×240, compact layouts hide icons and expose configured fallback text. Scrolling appears when wrapped text cannot fit. Import and Export remain accessible.
- Export/import/reload retains six icons and remembered latch=true while the simulated host gain returns to its initial 0: recovery issues no audio restoration.
- A future-version import leaves all six buttons intact and Export enabled.

## Real audcore evidence

Supplied executable copied under `.runtime/audcore-test`; its own `Audcore-data` was observed. Only copied native project/session files were opened. Original runtime data/project files were preserved.

Native package 1.1.2 installed and rendered nine tracks at the actual WebView2 origin, 144 DPI. A REA scenario recorded effect bypass and a gain change from 0 to -60, then executed both toggle lists. Exported On contains bypass=true and gain=-60; Off contains bypass=false and gain=0. No deltas are stored. REA deliberately cancels downloads, so file checks used the webapp-testing Python Playwright workflow against the same real WebView.

`tools/verify-host.py --import-project .runtime/integration.audctl` passed with:

| Check                                  | Result    |
| -------------------------------------- | --------- |
| Native strips                          | 9         |
| Startup/status error                   | none      |
| Audio setters on Import                | 0         |
| Native imported icon count             | 6         |
| Native export/import JSON and PNG data | unchanged |
| Native recovery after WebView reload   | 6 icons   |
| Page errors after cleanup fix          | none      |

See [native QA report](native-qa.json), [strict UI audit](premium-audit.json), [actual native WebView screenshot](assets/native-surface.png), and [host schema/coverage](host-compatibility.md).

The real host returns a Promise for `meters.subscribe` despite the reference's abbreviated return description. Cleanup now awaits that disposer and handles late subscriptions. The original failure was reproduced and a regression test passes.

## Remaining acceptance work

- Capture actual live meter frames and implement their verified rendering. The current rail is unanimated; the callback intentionally does not invent a frame shape.
- Capture primary metadata and native effect-window changes with a connected audio engine; verify parameter identity, absolute values, and any unobservable plugin boundary.
- Establish stable device/route identity before enabling input replay. Native input menus remain available.
- Native menu clipping/focus and full-window blank-background dragging still need final native interaction coverage; browser geometry alone does not prove them.
- Perform an actual application exit/relaunch and live-device resize/scale test. WebView reload/update recovery is already verified.

The current branch/package must not be described as fully meeting all live-host acceptance criteria until those checks and implementations are complete.

## Reproduce

Run from the repository root:

```powershell
node --test
node tools/serve-preview.mjs
./tools/package-skin.ps1 -SourceDirectory "$PWD/control-surface" -Destination "$PWD/artifacts/control-surface.skin.audcore"
```

The preview prints `http://127.0.0.1:54700/`. Open the packaged `.skin.audcore` with audcore and apply it through the native skin flow. In the surface, use Tracks for visibility, Edit for FX display cells/button corner handles, right-click a key for its editor, and Layout settings for grid/geometry values. Undo surface edit reverses button removal and surface edits.

The optional native QA helper needs Python Playwright and an explicitly started disposable WebView2 debugger endpoint; see `python tools/verify-host.py --help`. It connects to the existing test app and disconnects without closing its process.

Primary references used after Context7's quota was exhausted: [Playwright WebView2](https://playwright.dev/python/docs/webview2), [downloads](https://playwright.dev/python/docs/downloads), and [Prettier CLI](https://prettier.io/docs/cli).
