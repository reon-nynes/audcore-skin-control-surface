# Full Track Controls, Resizable Fader Area, Host Display Options, High-Delay FX Badge, and Loudness Meter Overlay

## Intent and Why

Bring the Audcore control-surface mixer strips to full native feature parity: expose every track control (`FX` bypass, `Solo`, `Phase` invert, `Link`, `Shortcut`, `REC` with recording-group badge, and bottom-pinned `Mute`), let users resize the fader area smoothly with adaptive scale ticks and progressive button hiding, honor host display visibility and gain-limit preferences, flag individual high-latency plugins (`>= 10 ms`) without obstructing FX slot clicks, match Audcore's native full-row send-level fill bar, and display the 3-layer peak/RMS/loudness meter overlay.

## Goals, Non-Goals, and Anti-Goals

### Goals
- **Full track tool stack with asset-backed SVG icons:**
  - Add **FX** (`assets/fx.svg`), **Solo** (`assets/solo.svg`), and **Phase invert** (`assets/polarity.svg`) controls above `Link`, `Shortcut`, `REC` (`assets/record.svg`), and bottom-pinned `Mute` (`assets/mute.svg` / `assets/volume.svg`).
  - Clicking **FX** toggles `channel.fxBypass`; when bypassed, overlays `.fx-list` with the same dark/white scrim style used on muted strips (`rgba(18, 18, 18, 0.62)` dark / `rgba(236, 240, 243, 0.68)` light, `pointer-events: none`).
  - Clicking **Solo** toggles `channel.solo`; right-clicking opens `menu.openSolo` (solo-safe).
  - Clicking **Phase** toggles `channel.phase` between `0` and `180` (active when `phase === 180`).
  - **Link** shows bold `mute_group` only; **REC** displays `recording_group` as a small bold colored letter badge at the bottom-right corner of the `REC` icon (e.g., `REC` with small `B`).
- **Per-FX high-delay indicator:**
  - Any active (non-bypassed, non-offline) plugin introducing `>= 10 ms` of individual delay (`latencySamples * 1000 / sampleRate >= 10`) displays a small orange exclamation icon (`assets/alert.svg`, `var(--warning)`) on the right side of `.effect-row` without interfering with mouse actions on `.effect-name` (double-click, drag, Ctrl+Click, hover).
- **Resizable fader area height, progressive top-down hiding, and dynamic fader scale:**
  - Add a shared horizontal resize divider between `.channel-routing` and `.channel-lower` across strips, persisting `project.mixer.lowerHeight` (so `.fx-list` and `.send-list` shrink/grow proportionately via `--fx-split`).
  - Enforce a minimum `.channel-lower` height (`132px`) so fader and bottom-pinned **Mute** always stay usable.
  - Anchor the upper tool buttons below the dB readout so they move with the top edge of `.channel-lower`, while **Mute** stays pinned at the bottom. When vertical space cannot fit all enabled upper buttons above Mute, hide them **one by one from top down: `FX` → `Solo` → `Phase` → `Link` → `Shortcut` → `REC`**.
  - Dynamically generate and position the fader dB scale ticks (`faderScaleTicks`) to fit the current fader rail height and upper dB limit (`6 dB`, `12 dB`, or `24 dB` steps from `maxDb` down to `∞`).
- **Respect host `channelControls` visibility and `gainLimit`:**
  - `channelControls.input`: show/hide `.channel-input`.
  - `channelControls.effects`: show/hide `.fx-list`.
  - `channelControls.sends`: show/hide `.send-list`. Hide the FX/sends `.routing-divider` whenever either list is hidden; collapse `.channel-routing` and the fader-area resize divider cleanly when both are hidden so `.channel-lower` fills available space.
  - `channelControls.fx` / `solo` / `phase` / `recording`: show/hide the respective track tool buttons.
  - `channelControls.gainLimit`:
    - `false` (unlimited): channel fader `-60..+12 dB`, send level `-60..+6 dB`.
    - `true` (limited): channel fader `-60..0 dB`, send level `-60..0 dB` (clamping drag, inline number input, keyboard steps, and adapter bounds; Audcore internally caps existing `> 0 dB` values and pushes updated state).
  - Always keep empty display slots and send enable/disable controls active regardless of host preferences.
- **Full-row native-style send-level fill:**
  - Color `.send-row`'s background with `var(--raised)` from left (`0%`) to `sendLevelFillFraction(levelDb) * 100%` (`-60 dB` = `0%`, `0 dB`+ = `100%`), with the unfilled right side showing the strip's `var(--surface)` background (matching Audcore's native send-level visual). Numeric dB readout still appears only on right-half hover, focus, drag, or inline edit.
- **3-layer loudness meter overlay:**
  - Subscribe to host meters with `{ loudness: true }`.
  - Render three layers per lane from back to front:
    1. **Peak hold line** (dark/high-contrast thin horizontal line at peak-hold position; red when clipping).
    2. **RMS fill** (`--track-color`, current RMS amplitude).
    3. **Loudness fill** (darker shade of `--track-color` in front of RMS, mapped from host LUFS/dB `loudness` / `stereo_loudness`).

### Non-Goals
- Changing host preferences from inside the skin (the skin reads `state.raw.channelControls` as authoritative host state).
- Hiding empty display slots or send enable/disable switches.
- Changing the drag-to-send gesture or control surface panel grid behavior (except clamping runtime execution of `> 0 dB` gains under `gainLimit: true` and falling back chain-send hover arrow target to the top of `.channel-strip` when `.channel-input` is hidden).

### Anti-Goals
- Hiding buttons with fixed CSS height breakpoints that ignore `channelControls` (e.g., hiding `Link` when `FX`/`Solo`/`Phase` are already hidden and plenty of room remains).
- Blocking `.effect-name` double-click, drag, or Ctrl+Click with the orange high-delay exclamation icon or sidechain icon.
- Rendering a stale FX/send divider when either `.fx-list` or `.send-list` is hidden.
- Recording `mixer.lowerHeight` or `mixer.fxRatio` resize drags as unwanted Undo/Redo steps if they are view geometry, or corrupting existing `.audctl` files that lack `mixer.lowerHeight`.

## Constraints

- **Host state & bridge contracts:**
  - `state.raw.channelControls`: `{ effects, fx, gainLimit, input, phase, recording, sends, solo }` (booleans; missing keys default to `true` except `fx: false`, `solo: false`, `gainLimit: false` matching captured snapshots).
  - Operations already supported by `adapter.mjs`: `"channel.fxBypass"` (`setFxBypass`), `"channel.solo"` (`setSolo`), `"channel.phase"` (`setPhase`, `0` or `180`), `"channel.recording"` (`setRecording`), `"channel.mute"` (`setMute`), `"channel.gain"` (`setGain`), and `adapter.openMenu("Solo", c, node)` (`menu.openSolo`).
  - Meter subscription: `bridge.meters.subscribe(listener, { loudness: true })`. Host emits per-channel objects with `{ id, peak, peak_l, peak_r, rms, loudness?, stereo_loudness? }`, where `peak`/`rms` are linear amplitudes (`>= 0`, `1.0 = 0 dBFS`), `loudness` is `number | null | undefined` in LUFS/dB (`-120` silence floor, BS.1770 `-0.691 + 10*log10(ms)`), and `stereo_loudness` is `[leftLufs, rightLufs] | null | undefined`.
  - Per-effect latency: `state.raw.effectInfo?.[effect.identity.instance]?.latencySamples` and `state.raw.audio?.sampleRate` (matching `fxDelay` in `presentation.mjs`; also check `effect.identity.latency_cache?.samples` fallback only when `effectInfo` is absent? Keep parity with `fxDelay`: read `raw.effectInfo?.[effect.identity.instance]?.latencySamples` with `raw.audio?.sampleRate > 0`).
- **Icon assets:**
  - Store curated SVG icons in `assets/`: existing `solo.svg`, `polarity.svg`, `record.svg`, `link.svg`, `keyboard.svg`, `mute.svg`, `volume.svg`, plus new `assets/fx.svg` and `assets/alert.svg`.
  - Update `control-surface/ui/dom.mjs` `paths` + `assetNames` so `loadIcons()` loads them from `../assets/<name>.svg` with clean inline fallbacks, and update `assets/README.md` + `tests/icons.test.mjs`.
  - Note: `assets/solo.svg`, `assets/polarity.svg`, and `assets/record.svg` use single `<path>` elements with `fill="currentColor"` (no `stroke`), matching `dom.mjs`'s `loadIcons()` static `<path>` validator (`[...svg.children].every(node => node.localName === "path")`). New `assets/fx.svg` and `assets/alert.svg` MUST also use `<path>` children only so `loadIcons()` accepts them.
- **Backward compatibility & history safety:**
  - `project.mixer.lowerHeight` is optional in `codec.mjs` (`mixer.lowerHeight === undefined || number(mixer.lowerHeight, 132, 10000)` — matching `panel.dockWidth` / `panel.floating.height` so high-res scaled viewports never fail validation).
  - Exclude `mixer.lowerHeight` and `mixer.fxRatio` from Undo/Redo history in `history.mjs` (alongside `panel` viewport geometry) while keeping `mixer.spacers` in history.
  - Treat `channel.solo` and `channel.soloSafe` as runtime-only `"extra"` actions in `history.mjs` (like `channel.recording` and `transport.playing`) and remove `solo`/`safe` from `graph(state)` in `history.mjs`, because Audcore stores `solo`/`solo_safe` as runtime `channel_batch` fields outside `raw.graph.chains` (and native `menu.openSolo` can execute `exclusive_solo` / `clear_solo` across channels). This guarantees Solo clicks, native Solo menu actions, and Undo/Redo never break history confirmation.
  - When `channelControls.gainLimit === true`, keep saved `.audctl` scenario button values intact, and clamp runtime execution + `history.mjs` expected values for `channel.gain` and `send.level` to `Math.min(value, 0)` so running a saved `> 0 dB` button under `gainLimit: true` matches Audcore's internal cap cleanly without suspending Undo/Redo.

## Approaches

- **Approach 1: Dedicated `control-surface/mixer/strip-layout.mjs` pure helpers + extending `meters.mjs`, `view.mjs`, `dom.mjs`, `style.css`, `adapter.mjs`, `codec.mjs` (Chosen).**
  - Isolate `resolveChannelControls`, `visibleToolButtons`, `faderScaleTicks`, and `effectDelayMs` / `hasHighEffectDelay` in `control-surface/mixer/strip-layout.mjs`.
  - Extend `meters.mjs` with loudness normalization (`loudness`, `loudnessL`, `loudnessR`) and `dbMeterFraction(db, maxDb)`.
  - Wire full controls, resize divider, dynamic scale, progressive hiding, `.fx-list.bypassed` scrim, full-row send fill, per-FX orange alert badge, and 3-layer meters in `view.mjs` + `style.css`.
  - *Tradeoffs:* Adds one small pure module; handles every combination of `channelControls` + `lowerHeight` + `gainLimit` accurately and makes every rule unit-testable in Node.
- **Approach 2: CSS `@container` height breakpoints + inline calculations in `view.mjs` (Rejected).**
  - *Tradeoffs:* Fixed CSS height breakpoints cannot know which subset of buttons `channelControls` enabled, causing buttons to hide prematurely when `FX`/`Solo`/`Phase` are disabled in host settings, and makes scale/visibility math untestable without a browser.

## Detailed Design

### 1. Pure Strip Layout Helpers (`control-surface/mixer/strip-layout.mjs`)

- **`resolveChannelControls(raw)`:**
  - Reads `const cc = raw?.channelControls || {}`.
  - Returns:
    - `input: cc.input !== false`
    - `effects: cc.effects !== false`
    - `sends: cc.sends !== false`
    - `fx: cc.fx === true`
    - `solo: cc.solo === true`
    - `phase: cc.phase !== false` (note: in captured `snapshot.json`, `phase: true`, `recording: true`, `effects: true`, `sends: true`, `input: true`, `fx: false`, `solo: false`, `gainLimit: false`)
    - `recording: cc.recording !== false`
    - `gainLimit: cc.gainLimit === true`
    - `faderMaxDb: cc.gainLimit === true ? 0 : 12`
    - `sendMaxDb: cc.gainLimit === true ? 0 : 6`
- **`visibleToolButtons(enabledKeys, availableHeight, metrics)`:**
  - `enabledKeys` is an ordered subset of `["fx", "solo", "phase", "link", "shortcut", "record"]` (top-to-bottom order).
  - `metrics = { topOffset: 62, bottomReserved: 56, buttonHeight: 30, gap: 4 }` (calibrated for `.channel-lower`: top dB readout occupies ~`62px`, bottom pinned Mute button occupies ~`56px`).
  - Available vertical budget for the upper stack: `budget = Math.max(0, availableHeight - topOffset - bottomReserved)`.
  - Compute max count `maxFit = budget < buttonHeight ? 0 : 1 + Math.floor((budget - buttonHeight) / (buttonHeight + gap))`.
  - If `enabledKeys.length <= maxFit`, return all `enabledKeys`.
  - Otherwise drop from the **front** (`FX` first, then `Solo`, `Phase`, `Link`, `Shortcut`, `REC`), returning `enabledKeys.slice(enabledKeys.length - maxFit)`.
- **`faderScaleTicks({ minDb = -60, maxDb = 12, railHeight = 200 })`:**
  - Choose step size based on `railHeight` and span `span = maxDb - minDb`:
    - If `railHeight / (span / 6) >= 16`: `step = 6`
    - Else if `railHeight / (span / 12) >= 16`: `step = 12`
    - Else: `step = 24`
  - Emit ticks from `db = maxDb` down by `step` while `db > minDb + step * 0.5`, then append the bottom floor tick `{ db: minDb, label: "∞", fraction: 0 }`.
  - Each tick's vertical fraction from bottom is `(db - minDb) / span` (so top position CSS is `${(1 - fraction) * 100}%`), and its label is `String(Math.abs(db))` (matching native `6, 0, 6, 12, 18...` and `0, 12, 24...`).
- **`effectLatencyMs(effect, raw)` & `hasHighEffectDelay(effect, raw)`:**
  - Returns `0` if `effect.bypass || effect.offline || !(raw?.audio?.sampleRate > 0)`.
  - Reads `samples = raw?.effectInfo?.[effect.identity.instance]?.latencySamples`; if `!Number.isFinite(samples) || samples <= 0` returns `0`.
  - `ms = (samples * 1000) / raw.audio.sampleRate`; `hasHighEffectDelay` returns `ms >= 10`.

### 2. Assets & Icons (`assets/`, `control-surface/ui/dom.mjs`, `assets/README.md`)

- Add two single-`<path>` SVG icon assets (24×24 viewBox, `fill="currentColor"`, visually matched in stroke weight to `assets/solo.svg`, `assets/polarity.svg`, `assets/record.svg`):
  - `assets/fx.svg`: bold geometric **FX** glyph.
  - `assets/alert.svg`: crisp bold exclamation mark (circle or triangle-free bold `!` / circled `!` readable at 12–13px in orange `var(--warning)`).
- Register `fx`, `solo`, `polarity`, `alert` in `control-surface/ui/dom.mjs` `paths` (so `assetNames` automatically loads `fx.svg`, `solo.svg`, `polarity.svg`, `alert.svg` via `loadIcons()`, and inline fallbacks work before fetch/in unit tests).

### 3. Track Controls, Resizable Fader Area, and Host Visibility (`view.mjs`, `style.css`, `presentation.mjs`, `codec.mjs`)

- **Host visibility (`channelControls`):**
  - Only append `.channel-input` when `controls.input` is true. In `routing.mjs`, when `.channel-input[data-channel]` is absent for a chain-send target, fall back to anchoring the hover arrow to the top `28px` of `.channel-strip[data-channel]` so chain-send arrows still render cleanly.
  - `.channel-routing` visibility:
    - Both `effects` and `sends`: `grid-template-rows: minmax(0, var(--fx-split, 72%)) 5px minmax(0, 1fr)` with `.routing-divider` visible.
    - Only `effects`: hide `.send-list` and `.routing-divider`; `.channel-routing` uses single row `minmax(0, 1fr)` for `.fx-list`.
    - Only `sends`: hide `.fx-list` and `.routing-divider`; `.channel-routing` uses single row `minmax(0, 1fr)` for `.send-list`.
    - Neither `effects` nor `sends`: hide `.channel-routing` and the fader-area `.lower-divider`; `.channel-lower` flexes (`flex: 1 1 auto`) to fill the strip.
- **FX bypass scrim:**
  - When `c.fxBypass` is true, add class `.fx-bypassed` to `.fx-list` (with a `::after` overlay using `rgba(18, 18, 18, 0.62)` in dark mode and `rgba(236, 240, 243, 0.68)` in light mode, `pointer-events: none; z-index: 5`, matching `.channel-strip.muted::after`).
- **Per-FX high-delay orange exclamation badge:**
  - On each occupied `.effect-row`, if `!c.fxBypass && hasHighEffectDelay(effect, state.raw)`, render `<span class="effect-delay-warn" aria-hidden="true">` with `icon("alert")` (colored `var(--warning)`, `pointer-events: none`).
  - Position `.effect-badges` (containing `.effect-delay-warn` and/or `.effect-sidechain` when present) absolutely on the right (`right: 3px; top: 50%; transform: translateY(-50%); display: flex; align-items: center; gap: 2px; pointer-events: none;`).
  - Add `.effect-row:has(.effect-badges) .effect-name` right padding (`17px` for 1 badge, `33px` when both badges are present) so `.effect-name` spans the full row width underneath both badges and never interferes with clicks, double-clicks, drags, or hovers.
- **Link & REC group split (`presentation.mjs`, `view.mjs`, `style.css`):**
  - Change `linkGroups(channel)` (and add `recordingGroup(channel)`) so **Link** displays `mute_group` only (`c.identity.mute_group`), while **REC** renders `<span class="rec-group">` containing `c.identity.recording_group` at the bottom-right corner of the `REC` icon in bold `--track-color` (matching the `REC` + small `B` in the reference screenshot).
- **New track tool buttons (`FX`, `Solo`, `Phase`):**
  - **FX button** (`.fx-bypass-button`, shown when `controls.fx`): `icon("fx")`, active (`!c.fxBypass`) colored `--track-color`, bypassed (`c.fxBypass`) colored `--muted`, `aria-pressed={!c.fxBypass}`, click sends `{ kind: "channel.fxBypass", channel: c.id, value: !c.fxBypass }`.
  - **Solo button** (`.solo-button`, shown when `controls.solo`): `icon("solo")`, active (`c.solo`) colored `--warning`, `aria-pressed={c.solo}`, click sends `{ kind: "channel.solo", channel: c.id, value: !c.solo }`, right-click opens `menu("Solo", c, btn)`. Solo rendering stays local to `.solo-button` (non-soloed strips are not dimmed unless `c.muted` is true).
  - **Phase button** (`.phase-button`, shown when `controls.phase`): `icon("polarity")`, active (`c.phase === 180`) colored `--track-color`, normal (`c.phase !== 180`) colored `--muted`, `aria-pressed={c.phase === 180}`, click sends `{ kind: "channel.phase", channel: c.id, value: c.phase === 180 ? 0 : 180 }`.
- **Resizable `.channel-lower` & progressive hiding:**
  - Insert `.lower-divider` (`role="separator"`, `aria-orientation="horizontal"`, `cursor: ns-resize`, keyboard `ArrowUp`/`ArrowDown`/`Home`/`End`) between `.channel-routing` and `.channel-lower` whenever `.channel-routing` is visible.
  - Dragging `.lower-divider` updates `--lower-height` live across all strips (clamped between `MIN_LOWER_HEIGHT = 132` and `Math.max(MIN_LOWER_HEIGHT, Math.min(10000, stripHeight - chromeHeight - 64))`), updates progressive button visibility and fader scale ticks live during drag, and persists `project.mixer.lowerHeight` on release (excluded from Undo/Redo history in `history.mjs`).
  - Remove legacy `@media (max-height: 380px)` and `.mixer.compact-height` CSS overrides that hard-coded `.channel-lower` height (`158px`/`140px`) and shrank `.channel-tools` / `.mute-button` sizes, retaining only `.mixer.compact-height`'s `260px` vertical scroll fallback for ultra-short viewports (`root.clientHeight < 260`). This gives `visibleToolButtons` one consistent metric set across all viewport heights.
  - Default `lowerHeight` when unset: `290` (comfortably fits `FX`, `Solo`, `Phase`, `Link`, `Shortcut`, `REC`, and bottom-pinned `Mute`; shrinks cleanly on shorter windows via clamping to available strip height).
  - Layout inside `.channel-lower`:
    - `.channel-tools` spans from `top: 60px` to `bottom: 6px`, `display: flex; flex-direction: column; align-items: center;`.
    - Upper buttons live inside `.channel-tools-upper` (`display: flex; flex-direction: column; align-items: center; gap: 3px;`) anchored at the top of `.channel-tools` (so they move with the top edge of `.channel-lower`).
    - `.mute-button` has `margin-top: auto;` so it is **always pinned to the bottom** of `.channel-lower`.
    - Compute `visibleToolButtons(enabledKeys, actualLowerHeight)` on render, resize, and divider drag, setting `button.hidden = !visible.includes(key)`.
- **Dynamic fader dB scale & `gainLimit`:**
  - Fader `<input type="range">` sets `min="-60"`, `max={controls.faderMaxDb}` (`12` or `0`), clamping displayed/input value to `<= controls.faderMaxDb`.
  - `.fader-marks` positions each tick from `faderScaleTicks({ minDb: -60, maxDb: controls.faderMaxDb, railHeight })` absolutely along the rail (`top: calc((1 - fraction) * 100%)`, `transform: translateY(-50%)`) so tick numbers stay aligned with the fader thumb and adapt density smoothly during resize.
  - `bindSendLevel` clamps drag, keyboard, and `<input type="number" max={controls.sendMaxDb}>` to `[-60, controls.sendMaxDb]` (`6` or `0` when `gainLimit` is true), and `adapter.setSendValue` honors `this.currentState().raw?.channelControls?.gainLimit ? 0 : 6`.
  - In `adapter.execute` and `history.mjs` (`operationExpectation`), apply `effectiveGainValue(op.kind, op.value, state)` (`Math.min(value, 0)` when `gainLimit === true` for `channel.gain` and `send.level`) so executing saved scenario buttons with `> 0 dB` values respects the host cap without failing Undo/Redo confirmation or mutating saved `.audctl` files.

### 4. Native-Style Full-Row Send-Level Fill (`style.css`)

- Set `.send-row` background to `transparent` (showing strip `var(--surface)`), and `.send-row::before` to span from `left: 0; top: 0; bottom: 0; width: var(--send-fill, 0%); background: var(--raised);` (with hover brightening the fill to `var(--hover)` on `.send-row:has(.send-name:hover)::before`).
- `.send-row .send-level` keeps `opacity: 0` at rest and shows on right-half hover/focus/drag/edit with a clean translucent backdrop so the level edge remains visible behind the readout.

### 5. 3-Layer Loudness Meter Overlay (`adapter.mjs`, `meters.mjs`, `view.mjs`, `style.css`, `preview-bridge.mjs`)

- **`adapter.mjs`:** Update `subscribeMeters: (f) => bridge.meters?.subscribe(f, { loudness: true }) || (() => {})`.
- **`meters.mjs`:**
  - Add `dbMeterFraction(db, maxDb = 12)` mapping `[-60, maxDb]` linearly to `[0, 1]` (`0` for non-finite or `<= -60`), and update `meterFraction(amplitude, maxDb = 12)` to accept `maxDb` (`(20 * Math.log10(amplitude) + 60) / (maxDb + 60)`).
  - Update `normalizeMeters(frame, state)` to extract optional loudness values per channel:
    - `loudness`: finite number from `meter.loudness` (default `null`).
    - `loudnessL`, `loudnessR`: from `Array.isArray(meter.stereo_loudness) && meter.stereo_loudness.length >= 2` (finite numbers), falling back to `loudness` when stereo array is absent.
  - Update `stepPeakHold(hold, peakAmplitude, barFraction, now, maxDb = 12)` to use `maxDb` so peak-hold and decay match the active fader scale (`-60..+12` or `-60..0`).
- **`view.mjs` & `style.css`:**
  - Each `.meter-lane` renders three child elements in back-to-front visual stacking:
    1. `.meter-peak-cap` (`z-index: 1`, `bottom: clamp(0px, calc(var(--peak-hold, 0%) - 2px), calc(100% - 2px))`, `height: 2px`): black (`#111`) in light mode and light contrast (`#d9e1e5`) in dark mode so it remains legible against the dark `#071014` meter rail; turns `var(--danger)` on clip. Note: because it sits at `z-index: 1` behind RMS/loudness, it shows clearly whenever peak exceeds RMS/loudness, while `.meter-clip` at the top of the rail (`top: 0; z-index: 2`) always remains visible and clickable on clip.
    2. `.meter-rms-fill` (`z-index: 2`, `background: var(--track-color)`, turns `var(--danger)` when `.clipping`).
    3. `.meter-loudness-fill` (`z-index: 3`, `background: color-mix(in srgb, var(--track-color) 62%, #000000)` — darker shade of track color rendered in front of RMS; turns `color-mix(in srgb, var(--danger) 62%, #000000)` when `.clipping` so clipping stays red).
- **`preview-bridge.mjs`:** Accept `{ loudness: true }` option in `bridge.meters.subscribe`, support `loudness` / `stereo_loudness` in `previewHost.meters(frame)`, and emit `channel_batch` (runtime-only, no `checkpoint()`) for `setSolo` / `setSoloSafe` matching the real host wire protocol for Playwright QA.

## What's Left to the Builder

- Exact SVG path coordinates for `assets/fx.svg` and `assets/alert.svg` (single `<path>`, 24×24 viewBox, visually balanced with `assets/solo.svg`, `assets/polarity.svg`, `assets/record.svg`).
- Exact vertical button sizing (`buttonHeight`, `gap`, `topOffset`) inside `.channel-tools` and exact darker color-mix percentage for `.meter-loudness-fill` across dark and light themes.
- Exact `soloSafe` visual treatment on `.solo-button` (e.g. subtle outline/accent cue when `c.soloSafe && !c.solo`).

## Verification Plan

- **Unit tests (`tests/`):**
  - `strip-layout.mjs`: `resolveChannelControls` defaults and overrides (`gainLimit` caps `12/6` vs `0/0`), `visibleToolButtons` progressive top-down hiding (`FX` first → `Solo` → `Phase` → `Link` → `Shortcut` → `REC`) with different enabled subsets, `faderScaleTicks` step adaptation (`6/12/24 dB`) and `0 dB` vs `+12 dB` top tick, `hasHighEffectDelay` (`< 10 ms`, `>= 10 ms`, bypassed, offline).
  - `meters.mjs`: `normalizeMeters` parsing `loudness` and `stereo_loudness: [L, R]`, `dbMeterFraction` at `-120`, `-60`, `-24`, `0`, `+12` dB with both `maxDb = 12` and `maxDb = 0`, and `adapter.subscribeMeters` passing `{ loudness: true }`.
  - `presentation.mjs`: `linkGroups` returning `mute_group` only and `recordingGroup` returning `recording_group`.
  - `icons.test.mjs`: `fx.svg`, `solo.svg`, `polarity.svg`, `alert.svg` loaded from `assets/`.
  - `codec.mjs` & `history.mjs`: `mixer.lowerHeight` validation (`132..10000`), non-history exclusion for `mixer.lowerHeight`/`fxRatio` resize drags, `channel.solo`/`channel.soloSafe` runtime `"extra"` handling, and `gainLimit: true` clamping of `> 0 dB` scenario button execution without breaking Undo/Redo.
- **Browser / Playwright QA (`tools/verify-mixer-controls.py` + existing `verify-mixer-routing.py` + `verify-mixer-hover.py`):**
  - Verify all 7 buttons (`FX`, `Solo`, `Phase`, `Link`, `Shortcut`, `REC` + `recording_group` badge, bottom-pinned `Mute`), FX bypass dark/white scrim on `.fx-list`, orange `alert` icon on `>= 10 ms` FX without blocking double-click/editor open, `.lower-divider` resize shrinking `.fx-list`/`.send-list` proportionally while hiding buttons `FX`-first and updating fader scale ticks, `channelControls` hiding FX/sends/divider/input/buttons and capping fader+send to `0 dB` when `gainLimit: true`, full-row left-to-right `var(--raised)` send-level fill, and 3-layer peak/RMS/loudness meter rendering.
