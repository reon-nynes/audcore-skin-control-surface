# Full Track Controls, Resizable Fader Area, Host Display Options, High-Delay FX Badge, and Loudness Meter Overlay Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement full Audcore native track controls (`FX`, `Solo`, `Phase`, `REC` + recording-group badge, bottom-pinned `Mute`), a resizable fader area with top-down progressive button hiding and adaptive dB scale ticks, host `channelControls`/`gainLimit` compliance, per-FX `>= 10 ms` orange delay warning badges, full-row left-to-right send-level fill, and 3-layer peak/RMS/loudness meters.

**Architecture:** Isolate host-option resolution, gain-limit clamping, progressive button visibility, adaptive fader tick computation, and per-FX latency detection in a pure module `control-surface/mixer/strip-layout.mjs`. Extend `meters.mjs`, `adapter.mjs`, `codec.mjs`, `history.mjs`, `routing.mjs`, and `dom.mjs` with unit-tested contracts, then wire DOM rendering, `.lower-divider` dragging, and styles in `view.mjs` and `style.css` verified via Node tests and Playwright QA.

**Tech Stack:** Vanilla ES Modules (`.mjs`), CSS custom properties, Node built-in `node:test` (`npm test`), Python Playwright (`uv run --with playwright python`), Windows PowerShell.

**Spec:** `docs/superpowers/specs/2026-11-24-mixer-controls-layout-loudness-design.md`

## Global Constraints

- **Feature branch:** Execute all commits on a new feature branch (e.g. `feat/mixer-controls-layout-loudness`), never directly on `main`.
- **Icons:** All track icons must be real SVG assets in `assets/` with 24×24 `viewBox` and `<path>` children only (required by `dom.mjs`'s `loadIcons()` static validator).
- **Non-interfering FX badges:** Right-side FX badges (`.effect-delay-warn`, `.effect-sidechain`) must use `pointer-events: none` and never block `.effect-name` double-click, drag, Ctrl+Click, or hover.
- **Always-on slots & send switches:** Empty display slots and send enable/disable controls always remain visible and active regardless of host preferences.
- **Gain limits:** `gainLimit === false` → fader `-60..+12 dB`, send `-60..+6 dB`; `gainLimit === true` → fader `-60..0 dB`, send `-60..0 dB`. Saved `.audctl` scenario buttons keep original values while runtime execution & Undo/Redo confirmation clamp to `<= 0 dB`.
- **Loudness wire format:** Host `loudness` (`number | null`) and `stereo_loudness` (`[L, R] | null`) are LUFS/dB (`-120` silence floor), mapped directly on the dB rail—never passed through `20 * log10()`.
- **Windows commands:** Run Node tests with `npm test`, packaging with `npm run package:skin`, and Playwright scripts with `uv run --with playwright python tools/<script>.py`.

## Review Focus

1. **Missing `channelControls` or partial host payloads:** When `state.raw.channelControls` is absent or missing keys, defaults must match captured snapshots (`fx: false`, `solo: false`, `gainLimit: false`, all other flags `true`) without crashing.
2. **Dynamic `gainLimit` toggle while fader/send is above `0 dB` or scenario button executes `+6 dB`:** Execution and `history.mjs` confirmation must clamp to `0 dB` without suspending Undo/Redo, and interactive controls must refuse writes `> 0 dB`.
3. **Solo & Solo-Safe native/skin Undo/Redo:** Because Audcore emits `solo` / `solo_safe` as runtime-only `channel_batch` events outside `raw.graph`, clicking Solo or using native `menu.openSolo` (including multi-channel exclusive/clear solo) must not suspend Undo/Redo or undo an unrelated graph edit.
4. **Scaled high-resolution viewport `.lower-divider` drag & `.audctl` save:** Dragging `.lower-divider` above `600px` on 1080p+/scaled displays must clamp to `min(10000, stripHeight - chromeHeight - 64)` and pass `validateProject()` in `codec.mjs`, without creating Undo/Redo history entries or getting overwritten when undoing spacer edits.
5. **Loudness meter edge cases (`null`, `-120`, `NaN`, mono vs. stereo, clipping):** Non-finite or `<= -60` LUFS must render `0%` height; mono or missing `stereo_loudness` must fall back to scalar `loudness`; clipping must turn `.meter-loudness-fill` darker red so it does not paint track color over `.meter-rms-fill.clipping`.

---

### Task 1: Pure Strip-Layout Helpers & Link/REC Group Split

**Files:**
- Create: `control-surface/mixer/strip-layout.mjs`
- Modify: `control-surface/mixer/presentation.mjs:171-179`
- Create: `tests/strip-layout.test.mjs`
- Modify: `tests/native-refinement.test.mjs:58-66`

**Interfaces:**
- Consumes: normalized channel/effect objects and `state.raw` from `control-surface/host/adapter.mjs`.
- Produces:
  - `control-surface/mixer/strip-layout.mjs`:
    - `MIN_LOWER_HEIGHT = 132`, `DEFAULT_LOWER_HEIGHT = 290`, `MAX_LOWER_HEIGHT = 10000`
    - `TOOL_ORDER = ["fx", "solo", "phase", "link", "shortcut", "record"]`
    - `DEFAULT_TOOL_METRICS = { topOffset: 62, bottomReserved: 56, buttonHeight: 30, gap: 4 }`
    - `resolveChannelControls(raw) -> { input, effects, sends, fx, solo, phase, recording, gainLimit, faderMaxDb, sendMaxDb }`
    - `clampOperationValue(op, state) -> op`
    - `visibleToolButtons(enabledKeys, availableHeight, metrics?) -> string[]`
    - `faderScaleTicks({ minDb?, maxDb?, railHeight? }) -> Array<{ db: number, label: string, fraction: number }>`
    - `effectLatencyMs(effect, raw) -> number`
    - `hasHighEffectDelay(effect, raw) -> boolean`
  - `control-surface/mixer/presentation.mjs`:
    - `linkGroups(channel) -> string[]` (`mute_group` only)
    - `recordingGroup(channel) -> string | null` (`recording_group` only)

- [ ] **Step 1: Write failing tests in `tests/strip-layout.test.mjs` and update `tests/native-refinement.test.mjs`**

Create `tests/strip-layout.test.mjs` covering:
- `resolveChannelControls(undefined)` defaults (`input: true, effects: true, sends: true, fx: false, solo: false, phase: true, recording: true, gainLimit: false, faderMaxDb: 12, sendMaxDb: 6`) and overrides (`gainLimit: true` → `faderMaxDb: 0, sendMaxDb: 0`; explicit booleans).
- `clampOperationValue(op, state)`: leaves ops unchanged when `gainLimit` is false; clamps `channel.gain` (`+6` → `0`, `-5` → `-5`) and `send.level` (`+3` → `0`, `-12` → `-12`) when `gainLimit` is true; leaves non-gain ops untouched.
- `visibleToolButtons`: with all 6 enabled (`TOOL_ORDER`), height `320` returns all 6; shrinking height drops `fx` first, then `solo`, `phase`, `link`, `shortcut`, `record` (at `132px` returns `[]`); with only `["link", "shortcut", "record"]` enabled at height `220`, keeps all 3 without prematurely hiding `link`.
- `faderScaleTicks`: `maxDb: 12, railHeight: 240` → `6 dB` step (`12, 6, 0, 6, ..., 54, ∞`) with `fraction` `1` at `+12` and `0` at `∞`; `maxDb: 12, railHeight: 120` → `12 dB` step; `maxDb: 12, railHeight: 70` → `24 dB` step; `maxDb: 0, railHeight: 200` → starts at `{ db: 0, label: "0", fraction: 1 }`.
- `effectLatencyMs` & `hasHighEffectDelay`: `480` samples @ `48000 Hz` = `10 ms` (`true`), `479` samples = `9.979 ms` (`false`), bypassed or offline or missing `sampleRate` returns `0` / `false`.

Update `tests/native-refinement.test.mjs:58-66`: assert `linkGroups({ identity: { mute_group: "A1", recording_group: "B" } })` equals `["A1"]` and `recordingGroup({ identity: { mute_group: "A1", recording_group: "B" } })` equals `"B"` (and `null` when absent/empty).

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/strip-layout.test.mjs tests/native-refinement.test.mjs`
Expected: FAIL (`strip-layout.mjs` not found and `linkGroups` still includes `recording_group`).

- [ ] **Step 3: Implement `control-surface/mixer/strip-layout.mjs` and update `control-surface/mixer/presentation.mjs`**

Implement all exported constants and pure functions in `control-surface/mixer/strip-layout.mjs` matching the spec rules:
- `visibleToolButtons`: compute `budget = Math.max(0, availableHeight - topOffset - bottomReserved)`, `maxFit = budget < buttonHeight ? 0 : 1 + Math.floor((budget - buttonHeight) / (buttonHeight + gap))`, return `enabledKeys.length <= maxFit ? [...enabledKeys] : enabledKeys.slice(enabledKeys.length - maxFit)`.
- `faderScaleTicks`: `span = maxDb - minDb`, pick `step = railHeight / (span / 6) >= 16 ? 6 : railHeight / (span / 12) >= 16 ? 12 : 24`, emit ticks from `maxDb` down by `step` while `db > minDb + step * 0.5`, then append `{ db: minDb, label: "∞", fraction: 0 }`, using `label: String(Math.abs(db))` and `fraction: (db - minDb) / span`.
- In `control-surface/mixer/presentation.mjs`: update `linkGroups(channel)` to return `[channel.identity.mute_group]` filtered for non-empty values, and export `recordingGroup(channel)` returning `String(g)` when `channel?.identity?.recording_group` is non-empty, else `null`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/strip-layout.test.mjs tests/native-refinement.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add control-surface/mixer/strip-layout.mjs control-surface/mixer/presentation.mjs tests/strip-layout.test.mjs tests/native-refinement.test.mjs
git commit -m "feat(mixer): add strip-layout helpers and split mute/recording groups"
```

---

### Task 2: Track Control & Delay Warning SVG Assets + Icon Loader

**Files:**
- Create: `assets/fx.svg`
- Create: `assets/alert.svg`
- Modify: `control-surface/ui/dom.mjs:28-80`
- Modify: `assets/README.md`
- Modify: `tests/icons.test.mjs:68-93`

**Interfaces:**
- Consumes: `assets/solo.svg`, `assets/polarity.svg`, `assets/record.svg` (already present in `assets/`).
- Produces: `icon("fx")`, `icon("solo")`, `icon("polarity")`, `icon("alert")` backed by `assets/fx.svg`, `assets/solo.svg`, `assets/polarity.svg`, `assets/alert.svg` loaded via `loadIcons()`.

- [ ] **Step 1: Write failing test assertions in `tests/icons.test.mjs`**

Extend `tests/icons.test.mjs` to assert:
- `fx`, `solo`, `polarity`, and `alert` are requested as `fx.svg`, `solo.svg`, `polarity.svg`, `alert.svg` during `loadIcons()` and load successfully from `assets/`.
- Each of `assets/fx.svg`, `assets/solo.svg`, `assets/polarity.svg`, `assets/alert.svg` parses as valid single-`<path>` SVG (no `<circle>`, `<rect>`, `<line>`, or `<polygon>` tags) with `viewBox="0 0 24 24"`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/icons.test.mjs`
Expected: FAIL (`fx.svg` / `alert.svg` missing and not registered in `dom.mjs`).

- [ ] **Step 3: Create `assets/fx.svg`, `assets/alert.svg`, register icons in `dom.mjs`, and document in `assets/README.md`**

- Create `assets/fx.svg`: 24×24 `viewBox`, single `<path>` bold geometric **FX** glyph (`fill="currentColor"`), visually balanced with `assets/solo.svg` and `assets/record.svg`.
- Create `assets/alert.svg`: 24×24 `viewBox`, single `<path>` crisp exclamation mark (`!` stem + dot as compound subpaths in one `<path>`, `fill="currentColor"`, readable at 12–13px).
- Add inline fallback paths for `fx`, `solo`, `polarity`, and `alert` to `paths` in `control-surface/ui/dom.mjs` (automatically adding them to `assetNames` so `loadIcons()` fetches `../assets/<name>.svg`).
- Update `assets/README.md` to list `fx.svg`, `solo.svg`, `polarity.svg`, and `alert.svg`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/icons.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add assets/fx.svg assets/alert.svg assets/README.md control-surface/ui/dom.mjs tests/icons.test.mjs
git commit -m "feat(icons): add fx and alert SVG assets and register track control icons"
```

---

### Task 3: Loudness Meter Math & Host Adapter Subscription / Gain-Limit Enforcement

**Files:**
- Modify: `control-surface/mixer/meters.mjs:1-91`
- Modify: `control-surface/host/adapter.mjs:287-345,517-570`
- Modify: `tests/live-host.test.mjs:75-115`
- Modify: `tests/operations.test.mjs`

**Interfaces:**
- Consumes: `clampOperationValue(op, state)` from `control-surface/mixer/strip-layout.mjs`.
- Produces:
  - `control-surface/mixer/meters.mjs`:
    - `dbMeterFraction(db, maxDb = 12) -> number` (clamped `0..1`, `0` when `!Number.isFinite(db) || db <= -60`)
    - `meterFraction(amplitude, maxDb = 12) -> number`
    - `normalizeMeters(frame, state) -> Map<uuid, { peak, peakL, peakR, rms, rmsL, rmsR, loudness, loudnessL, loudnessR }>`
    - `stepPeakHold(hold, peakAmplitude, barFraction, now, maxDb = 12) -> { level, clipping, holdUntil, updatedAt }`
  - `control-surface/host/adapter.mjs`:
    - `subscribeMeters(listener)` calls `bridge.meters?.subscribe(listener, { loudness: true })`
    - `setSendValue` checks `value <= (gainLimit ? 0 : 6)`
    - `execute(op, target)` applies `clampOperationValue(op, this.currentState?.())`

- [ ] **Step 1: Write failing tests in `tests/live-host.test.mjs` and `tests/operations.test.mjs`**

Add tests in `tests/live-host.test.mjs`:
- `normalizeMeters` parses `loudness: -18` and `stereo_loudness: [-16, -20]` into `{ loudness: -18, loudnessL: -16, loudnessR: -20 }`; falls back `loudnessL`/`loudnessR` to `loudness` when `stereo_loudness` is absent/null; sets all three to `null` when absent or non-finite (`NaN`, `null`).
- `dbMeterFraction`: `-120` → `0`, `-60` → `0`, `NaN` → `0`, `-24` with `maxDb=12` → `0.5`, `0` with `maxDb=12` → `5/6`, `+12` with `maxDb=12` → `1`, `0` with `maxDb=0` → `1`, `-30` with `maxDb=0` → `0.5`.
- `meterFraction(1, 0)` === `1` and `stepPeakHold(undefined, 1, 0, 1000, 0).level === 1`.
- `createHostAdapter(bridge).subscribeMeters(fn)` passes `{ loudness: true }` as the second argument to `bridge.meters.subscribe`.

Add tests in `tests/operations.test.mjs`:
- `adapter.setSendValue` accepts `+6` when `gainLimit` is `false`, throws `/Invalid send level/` for `+0.1` when `gainLimit` is `true`, and accepts `0` when `gainLimit` is `true`.
- `adapter.execute` clamps `channel.gain: +6` and `send.level: +3` to `0` when `currentState().raw.channelControls.gainLimit === true`, and passes `+6`/`+3` unchanged when `gainLimit === false`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/live-host.test.mjs tests/operations.test.mjs`
Expected: FAIL (`dbMeterFraction` not exported, `subscribeMeters` omits `{ loudness: true }`, `setSendValue`/`execute` ignore `gainLimit`).

- [ ] **Step 3: Implement updates in `control-surface/mixer/meters.mjs` and `control-surface/host/adapter.mjs`**

- In `control-surface/mixer/meters.mjs`:
  - Add `dbMeterFraction(db, maxDb = 12)`: return `0` if `!Number.isFinite(db) || db <= -60`, else `Math.max(0, Math.min(1, (db + 60) / (maxDb + 60)))`.
  - Update `meterFraction(amplitude, maxDb = 12)` to delegate to `dbMeterFraction(20 * Math.log10(amplitude), maxDb)` when `Number.isFinite(amplitude) && amplitude > 0`.
  - Update `normalizeMeters`: extract `loudness = Number.isFinite(meter.loudness) ? meter.loudness : null`; extract stereo pair when `Array.isArray(meter.stereo_loudness) && meter.stereo_loudness.length >= 2 && Number.isFinite(meter.stereo_loudness[0]) && Number.isFinite(meter.stereo_loudness[1])`, else fall back both `loudnessL` and `loudnessR` to `loudness`.
  - Update `stepPeakHold(..., maxDb = 12)`: compute `peakFraction = meterFraction(peakAmplitude, maxDb)`, `clipThreshold = meterFraction(1, maxDb)`, and decay rate `24 / (maxDb + 60)`.
- In `control-surface/host/adapter.mjs`:
  - Import `clampOperationValue` from `../mixer/strip-layout.mjs`.
  - Update `subscribeMeters: (f) => bridge.meters?.subscribe(f, { loudness: true }) || (() => {})`.
  - In `setSendValue`, compute `const sendMax = this.currentState().raw?.channelControls?.gainLimit === true ? 0 : 6;` and check `value > sendMax`.
  - In `execute(op, target)`, apply `const effective = clampOperationValue(op, this.currentState?.());` and dispatch `effective.value`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/live-host.test.mjs tests/operations.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add control-surface/mixer/meters.mjs control-surface/host/adapter.mjs tests/live-host.test.mjs tests/operations.test.mjs
git commit -m "feat(meters,host): add loudness normalization, subscription option, and gainLimit bounds"
```

---

### Task 4: Codec Validation, History Safety (`lowerHeight`/`fxRatio`, `solo`, `gainLimit`), and Hidden-Input Routing Fallback

**Files:**
- Modify: `control-surface/project/codec.mjs:105-120`
- Modify: `control-surface/operations/history.mjs:19-96,242-289,361-373,593-665,801-863`
- Modify: `control-surface/mixer/routing.mjs:450-560`
- Modify: `tests/project.test.mjs`
- Modify: `tests/action-history.test.mjs`
- Modify: `tests/mixer-routing.test.mjs`

**Interfaces:**
- Consumes: `MIN_LOWER_HEIGHT`, `MAX_LOWER_HEIGHT`, `clampOperationValue` from `control-surface/mixer/strip-layout.mjs`.
- Produces:
  - `validateProject(p)` validates optional `p.mixer.lowerHeight` in `[132, 10000]`.
  - `createActionHistory`: ignores `mixer.fxRatio` and `mixer.lowerHeight` in Undo/Redo while preserving `mixer.spacers`; handles `channel.solo` and `channel.soloSafe` as runtime `"extra"` actions (never polluting `graph(state)` or breaking on multi-channel `channel_batch`); clamps `channel.gain`/`send.level` operations under `gainLimit: true`.
  - `createRoutingOverlay`: falls back to the top `28px` of `.channel-strip[data-channel]` when `.channel-input[data-channel]` is absent.

- [ ] **Step 1: Write failing tests in `tests/project.test.mjs`, `tests/action-history.test.mjs`, and `tests/mixer-routing.test.mjs`**

- In `tests/project.test.mjs`: assert `validateProject` accepts `mixer: { fxRatio: 0.72 }` (no `lowerHeight`), `mixer: { fxRatio: 0.72, lowerHeight: 132 }`, `mixer: { fxRatio: 0.72, lowerHeight: 1400 }`, and rejects `lowerHeight: 100` and `lowerHeight: 10001`.
- In `tests/action-history.test.mjs`:
  - Changing `project.mixer.lowerHeight` or `project.mixer.fxRatio` via `recordProject` produces no undo step (`canUndo === false`), and undoing a `mixer.spacers` edit preserves the current `lowerHeight`/`fxRatio`.
  - Executing `{ kind: "channel.solo", channel, value: true }` via `runEdit` records an `"extra"` action (does NOT call `bridge.history.undo()`), confirms even when host emits a multi-channel `channel_batch`, and Undo/Redo restores solo via `adapter.execute` without suspending history; an external `channel_batch` toggling `solo` or `solo_safe` leaves history enabled.
  - Executing a saved scenario button with `{ kind: "channel.gain", channel, value: 6 }` when `raw.channelControls.gainLimit === true` (and host returns `gainDb: 0`) confirms `"applied"` cleanly without suspending history (and is a clean no-op if already at `0 dB`).
- In `tests/mixer-routing.test.mjs`: add a test verifying `fallbackInputRect(stripRect)` returns `{ left, right, top, bottom: Math.min(bottom, top + 28), width, height: Math.min(height, 28) }`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/project.test.mjs tests/action-history.test.mjs tests/mixer-routing.test.mjs`
Expected: FAIL on the new assertions.

- [ ] **Step 3: Implement updates in `codec.mjs`, `history.mjs`, and `routing.mjs`**

- In `control-surface/project/codec.mjs`: validate `p.mixer.lowerHeight === undefined || number(p.mixer.lowerHeight, 132, 10000)` when `p.mixer !== undefined` (and tolerate `p.mixer.fxRatio === undefined` if only `lowerHeight` was set, or default `fxRatio` to `0.72` in `view.mjs` — keep `fxRatio === undefined || number(p.mixer.fxRatio, 0.1, 0.9)` so setting `lowerHeight` alone is always valid).
- In `control-surface/operations/history.mjs`:
  - Add `const IGNORED_MIXER_FIELDS = new Set(["fxRatio", "lowerHeight"]);`.
  - Mirror `panel` handling for `mixer` across `projectChange`, `restore`, `mergeProject`, `compactProject`, `recordDerived`, and `transact` (`fields` excludes `"mixer"`, `mixer` section filters out `IGNORED_MIXER_FIELDS`, and `restore` only updates `next.mixer` when `skin.mixer?.length`).
  - Remove `solo: c.solo` and `safe: c.soloSafe` from `graph(state)` and change `operationExpectation`'s non-native list to `["transport.playing", "channel.recording", "channel.solo", "channel.soloSafe"]`.
  - In `edit.operation(op)`, compute `const effectiveOp = clampOperationValue(op, store.getState())` and use `effectiveOp` for no-op check, `operationExpectation`, `adapter.execute`, and `extras`.
- In `control-surface/mixer/routing.mjs`: export `fallbackInputRect(stripRect)` returning `{ left: stripRect.left, right: stripRect.right, top: stripRect.top, bottom: Math.min(stripRect.bottom, stripRect.top + 28), width: stripRect.width, height: Math.min(stripRect.height, 28) }`; in `createRoutingOverlay`, when `conn.targetKind === "input"` and `findInputNode(conn.targetChannelId)` is `null`, look up `.channel-strip[data-channel]` and use `fallbackInputRect(strip.getBoundingClientRect())`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/project.test.mjs tests/action-history.test.mjs tests/mixer-routing.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add control-surface/project/codec.mjs control-surface/operations/history.mjs control-surface/mixer/routing.mjs tests/project.test.mjs tests/action-history.test.mjs tests/mixer-routing.test.mjs
git commit -m "feat(history,codec,routing): validate lowerHeight, classify solo extra, clamp gainLimit, and add hidden-input arrow fallback"
```

---

### Task 5: Mixer View, CSS, Localization, Shortcut Hints & Preview Bridge

**Files:**
- Modify: `control-surface/ui/i18n.mjs`
- Modify: `control-surface/mixer/shortcut-help.mjs`
- Modify: `control-surface/mixer/view.mjs`
- Modify: `control-surface/mixer/style.css`
- Modify: `tools/preview-bridge.mjs`

**Interfaces:**
- Consumes:
  - `resolveChannelControls`, `visibleToolButtons`, `faderScaleTicks`, `hasHighEffectDelay`, `effectLatencyMs`, `MIN_LOWER_HEIGHT`, `DEFAULT_LOWER_HEIGHT`, `MAX_LOWER_HEIGHT`, `TOOL_ORDER` from `./strip-layout.mjs`
  - `recordingGroup`, `linkGroups` from `./presentation.mjs`
  - `dbMeterFraction`, `meterFraction`, `normalizeMeters`, `stepPeakHold` from `./meters.mjs`
  - `icon("fx")`, `icon("solo")`, `icon("polarity")`, `icon("alert")` from `../ui/dom.mjs`
- Produces: Complete mixer strip DOM, live `.lower-divider` resizing with progressive top-down hiding and adaptive fader marks, host `channelControls`/`gainLimit` rendering, `.fx-list.fx-bypassed` scrim, per-FX `.effect-badges` (`.effect-delay-warn` + `.effect-sidechain`), full-row left-to-right `.send-row::before` fill, 3-layer meters (`.meter-peak-cap`, `.meter-rms-fill`, `.meter-loudness-fill`), and preview bridge loudness + `channel_batch` solo + `setChannelControls` hooks.

- [ ] **Step 1: Add localized strings & status-bar hints (`i18n.mjs`, `shortcut-help.mjs`)**

- In `control-surface/ui/i18n.mjs`: add zh/ja translations for:
  - `"{name} FX bypass"`, `"{name} solo"`, `"{name} phase invert"`, `"Fader area divider"`, `"Resize fader area"`, `"Toggle FX chain bypass"`, `"Toggle solo"`, `"Solo menu"`, `"Toggle phase invert"`, `"High latency: {delay}"`.
- In `control-surface/mixer/shortcut-help.mjs`: add hover hints for `.fx-bypass-button`, `.solo-button` (Click + Right-click Solo menu), `.phase-button`, and `.lower-divider`.

- [ ] **Step 2: Wire full controls, host visibility, `.lower-divider`, dynamic scale, per-FX delay badge, and 3-layer meters in `control-surface/mixer/view.mjs`**

Update `control-surface/mixer/view.mjs`:
- Compute `const controlsConfig = resolveChannelControls(state.raw)` at the start of `render()` and read active `faderMaxDb` in `paintMeters()`.
- **Host visibility:**
  - Append `.channel-input` only when `controlsConfig.input` is true.
  - Show `.channel-routing` when `controlsConfig.effects || controlsConfig.sends`:
    - Append `fx` only when `controlsConfig.effects`; append `divider` only when `controlsConfig.effects && controlsConfig.sends`; append `sends` only when `controlsConfig.sends`.
    - Add class `no-fx` or `no-sends` on `.channel-routing` when only one list is visible.
  - When neither `effects` nor `sends` is shown, omit `.channel-routing` and `.lower-divider` and add class `routing-hidden` on `.channel-strip` so `.channel-lower` flexes to fill the strip.
- **FX bypass scrim & per-FX high-delay badge:**
  - Toggle `.fx-bypassed` on `.fx-list` when `c.fxBypass` is true.
  - On each occupied `.effect-row`, compute `const delayWarn = !c.fxBypass && hasHighEffectDelay(effect, state.raw)`. When `delayWarn || scReceiving`, append `<div class="effect-badges" aria-hidden="true">` containing `.effect-delay-warn` (`icon("alert")`) and/or `.effect-sidechain` (`icon("sidechain")`), and set `data-badge-count` (`"1"` or `"2"`) on `.effect-row`.
- **Track tool stack & progressive hiding:**
  - Build buttons map for `TOOL_ORDER`:
    - `fx` (when `controlsConfig.fx`): `.fx-bypass-button` with `icon("fx")`, class `active` when `!c.fxBypass`, `aria-pressed={!c.fxBypass}`, click toggles `channel.fxBypass`.
    - `solo` (when `controlsConfig.solo`): `.solo-button` with `icon("solo")`, class `active` when `c.solo`, class `solo-safe` when `c.soloSafe`, `aria-pressed={c.solo}`, click toggles `channel.solo`, right-click opens `menu("Solo", c, btn)`.
    - `phase` (when `controlsConfig.phase`): `.phase-button` with `icon("polarity")`, class `active` when `c.phase === 180`, `aria-pressed={c.phase === 180}`, click sets `channel.phase` to `c.phase === 180 ? 0 : 180`.
    - `link`: `linkGroups(c)` (`mute_group` only).
    - `shortcut`: unchanged (`channelShortcut(c)`).
    - `record` (when `controlsConfig.recording`): `.record-button` with `icon("recLabel")` + optional `<span class="rec-group">` when `recordingGroup(c)` is non-null.
  - Place enabled upper buttons inside `.channel-tools-upper`, followed by bottom-pinned `.mute-button` inside `.channel-tools`.
  - Add a shared helper `syncLowerLayout(lowerHeightPx, faderMaxDb)` that updates every strip's `.channel-tools-upper` button `.hidden` flags via `visibleToolButtons(enabledKeys, actualLowerHeight)` and rebuilds `.fader-marks` via `faderScaleTicks({ minDb: -60, maxDb: faderMaxDb, railHeight })` (positioning each tick with `style.top = \`${(1 - tick.fraction) * 100}%\``).
  - Run `syncLowerLayout` on render, during `.lower-divider` drag, and on `ResizeObserver` callbacks.
- **Resizable `.lower-divider`:**
  - Insert `.lower-divider` (`role="separator"`, `tabIndex: 0`, `aria-orientation="horizontal"`) between `.channel-routing` and `.channel-lower` whenever `.channel-routing` is present.
  - Clamp target `lowerHeight` to `[MIN_LOWER_HEIGHT, maxLowerHeight]` where `maxLowerHeight = Math.max(MIN_LOWER_HEIGHT, Math.min(MAX_LOWER_HEIGHT, stripHeight - chromeHeight - 64))`.
  - Dragging up increases `lowerHeight`, dragging down decreases `lowerHeight`; updates `--lower-height` live on `root`, calls `syncLowerLayout` live, and persists `editProject((p) => ({ ...p, mixer: { fxRatio: p.mixer?.fxRatio ?? 0.72, ...p.mixer, lowerHeight } }))` on pointerup / keyboard (`ArrowUp`/`ArrowDown` ±12px, `Home` min, `End` max).
  - Keep `.channel-routing` height budget calculation synced with active `lowerHeight` so virtual FX/send rows stay accurate.
- **Gain limit on fader & sends:**
  - Fader `<input>` uses `max: controlsConfig.faderMaxDb`, `value: Math.min(c.gainDb, controlsConfig.faderMaxDb)` (and `gain` readout shows clamped/actual value).
  - `bindSendLevel` clamps drag, keyboard, and `<input type="number" max={controlsConfig.sendMaxDb}>` to `[-60, controlsConfig.sendMaxDb]`.
- **3-layer loudness meters:**
  - Each `.meter-lane` renders `[peakCap, rmsFill, loudnessFill]` with `aria-valuemax: controlsConfig.faderMaxDb`.
  - `paintMeters()` passes `maxDb = resolveChannelControls(state.raw).faderMaxDb` to `meterFraction`, `stepPeakHold`, and `dbMeterFraction(loudnessVal, maxDb)`; sets `loudnessFill.style.height = \`${100 * loudnessFrac}%\`` and toggles `.clipping` on `loudnessFill` alongside `rmsFill` (`rmsVal >= 1`), plus `node.dataset.loudness`.

- [ ] **Step 3: Update `control-surface/mixer/style.css`**

- Remove legacy `@media (max-height: 380px)` and `.mixer.compact-height` overrides that hard-set `.channel-lower` height or shrink `.channel-tools` / `.icon-button` / `.record-button` / `.mute-button` sizes (retaining `.mixer.compact-height` `overflow-y: auto` + `260px` strip min-height scroll fallback).
- Style `.channel-routing.no-fx` and `.channel-routing.no-sends` as single-row `grid-template-rows: minmax(0, 1fr)`.
- Style `.lower-divider` matching `.routing-divider` (`height: 5px; flex: none; background: var(--background); cursor: ns-resize; touch-action: none;`), hover/focus highlight `var(--border)`.
- Set `.channel-lower` height to `var(--lower-height, 290px); min-height: 132px; flex: none;` (and `.channel-strip.routing-hidden .channel-lower { flex: 1 1 auto; height: auto; }`).
- Style `.fx-list { position: relative; }` and `.fx-list.fx-bypassed::after` with `rgba(18, 18, 18, 0.62)` (dark) / `rgba(236, 240, 243, 0.68)` (light), `pointer-events: none; z-index: 5`.
- Style `.effect-badges` (`position: absolute; right: 3px; top: 50%; transform: translateY(-50%); display: flex; align-items: center; gap: 2px; pointer-events: none;`), `.effect-delay-warn` (`color: var(--warning); width: 14px; height: 14px;`), and `.effect-row[data-badge-count="1"] .effect-name { padding-right: 17px; }` / `[data-badge-count="2"] .effect-name { padding-right: 33px; }`.
- Style `.send-row` background `transparent`, `.send-row::before` full-row left-to-right fill (`left: 0; top: 0; bottom: 0; width: var(--send-fill, 0%); background: var(--raised);`), hover brightening fill to `var(--hover)` on `.send-row:has(.send-name:hover)::before`.
- Style `.channel-tools` (`top: 60px; bottom: 6px; display: flex; flex-direction: column; align-items: center;`), `.channel-tools-upper` (`display: flex; flex-direction: column; align-items: center; gap: 3px;`), `.mute-button { margin-top: auto; flex: none; }`, `.fx-bypass-button.active` / `.phase-button.active` (`color: var(--track-color)`), `.solo-button.active` (`color: var(--warning)`), `.solo-button.solo-safe:not(.active)` (subtle `outline` or accent tint), `.record-button { position: relative; }`, `.rec-group` (`position: absolute; right: -1px; bottom: -2px; font-size: 10px; font-weight: 700; line-height: 1; color: var(--track-color); pointer-events: none;`).
- Style `.fader-marks` (`top: 31px; bottom: 31px;` matching thumb-center travel along the fader rail, children `position: absolute; left: 0; transform: translateY(-50%);`).
- Style 3-layer meters: `.meter-peak-cap` (`z-index: 1; height: 2px; bottom: clamp(0px, calc(var(--peak-hold, 0%) - 2px), calc(100% - 2px)); background: #d9e1e5;` in dark mode, `#111111` in light mode, `var(--danger)` when `.clipping`), `.meter-rms-fill` (`z-index: 2; background: var(--track-color);`), `.meter-loudness-fill` (`position: absolute; bottom: 0; left: 0; right: 0; height: 0; z-index: 3; background: color-mix(in srgb, var(--track-color) 62%, #000000);` and `.clipping` → `color-mix(in srgb, var(--danger) 62%, #000000)`).

- [ ] **Step 4: Update `tools/preview-bridge.mjs`**

- Accept `(f, options = {})` in `bridge.meters.subscribe` and record `meterOptions` on `window.previewHost`.
- Make `setSolo` and `setSoloSafe` emit runtime `{ type: "channel_batch", changes: [{ id, fields: { [field]: value } }] }` without calling `checkpoint()`.
- Expose `previewHost.setChannelControls(patch)` (emitting `{ type: "change", key: "channelControls", value }`), `previewHost.setChannelField(id, patch)` (for testing `recording_group`, `effectInfo` latency, etc.), and ensure `previewHost.meters(frame)` forwards `loudness`/`stereo_loudness`.

- [ ] **Step 5: Run all Node unit tests**

Run: `npm test`
Expected: All unit tests pass.

- [ ] **Step 6: Commit**

```powershell
git add control-surface/ui/i18n.mjs control-surface/mixer/shortcut-help.mjs control-surface/mixer/view.mjs control-surface/mixer/style.css tools/preview-bridge.mjs
git commit -m "feat(mixer): wire track controls, resizable fader area, host visibility, delay badge, send fill, and loudness meters"
```

---

### Task 6: Playwright End-to-End QA & Packaging Verification

**Files:**
- Create: `tools/verify-mixer-controls.py`

**Interfaces:**
- Consumes: `node tools/serve-preview.mjs` on `http://127.0.0.1:54700` and `window.previewHost`.
- Produces: Automated browser QA script covering every new UI, layout, interaction, theme, and host-preference scenario.

- [ ] **Step 1: Write `tools/verify-mixer-controls.py`**

Verify in Chromium against `tools/serve-preview.mjs`:
1. **Track controls & `recording_group` badge:** Enable all `channelControls` (`fx: true, solo: true, phase: true, recording: true`), set `recording_group: "B"` on a channel with `mute_group: "A2"`. Assert all 7 buttons (`FX`, `Solo`, `Phase`, `Link`, `Shortcut`, `REC`, `Mute`) render with SVG icons (and `.link-group` shows `"A2"` only while `.rec-group` shows `"B"` inside `.record-button`).
2. **FX bypass scrim, Solo, Phase, and Undo/Redo:** Click `FX` → `.fx-list.fx-bypassed` appears; click `Phase` → `aria-pressed="true"`; click `Solo` → `aria-pressed="true"`, right-click `Solo` opens `menu.openSolo`; Undo does not suspend history (`#undo` remains functional).
3. **Per-FX high-delay orange `!` icon without mouse interference:** Inject `sampleRate: 48000` and `latencySamples: 600` (`12.5 ms`) on an active FX and `240` (`5 ms`) on another. Assert `.effect-delay-warn` renders only on the `>= 10 ms` FX, `pointer-events: none`, and double-clicking `.effect-name` (even near the right edge) still invokes `effect.openEditor`.
4. **`.lower-divider` resize, proportional FX/send shrink, FX-first hiding, and dynamic fader marks:** Drag `.lower-divider` down toward `MIN_LOWER_HEIGHT` → assert both `.fx-list` and `.send-list` grow proportionately, upper buttons hide in strict order (`FX` disappears first while `REC` stays longest, `Mute` remains pinned at bottom), and `.fader-marks` tick count adapts cleanly without overlap. Verify divider drag does not create an Undo entry.
5. **Host `channelControls` visibility & `gainLimit: true`:**
   - Hide `effects` → `.fx-list` & `.routing-divider` gone; hide `sends` too → `.channel-routing` & `.lower-divider` gone, `.channel-lower` expands.
   - Hide `input` → `.channel-input` gone, hovering a chain send still draws `.mixer-routing-overlay path` targeting the destination strip top.
   - Enable `gainLimit: true` → fader `max="0"`, top `.fader-marks` tick is `"0"`, send level drag/input clamps at `0.0 dB` (refuses `+2.0`).
6. **Full-row left-to-right send fill:** Verify `.send-row` background is transparent and `.send-row::before` starts at `left: 0px` with width matching `--send-fill` (`~50%` at `-30 dB`, `100%` at `0 dB`), while `.send-level` stays `opacity: 0` at rest and appears only on right-half hover.
7. **3-layer loudness meters (dark & light themes):** Verify `previewHost.meterOptions` has `{ loudness: true }`, feed a frame with `peak`, `rms`, and `stereo_loudness: [-18, -24]`, assert `.meter-peak-cap` (`z-index: 1`), `.meter-rms-fill` (`z-index: 2`), and `.meter-loudness-fill` (`z-index: 3`, non-zero height, darker computed color than `.meter-rms-fill`, turns red-tinted on clip) render properly in both dark and light themes.

- [ ] **Step 2: Run full test, Playwright QA, and packaging verification**

Start `node tools/serve-preview.mjs` in background, then run:
- `npm test`
- `uv run --with playwright python tools/verify-mixer-controls.py`
- `uv run --with playwright python tools/verify-mixer-routing.py`
- `uv run --with playwright python tools/verify-mixer-hover.py`
- `uv run --with playwright python tools/verify-mixer.py`
- `npm run package:skin`

Expected: All unit tests pass, all 4 Playwright scripts print `PASS` with zero console/page errors, and `artifacts/control-surface.skin.audcore` packages cleanly.

- [ ] **Step 3: Commit**

```powershell
git add tools/verify-mixer-controls.py
git commit -m "test(mixer): add Playwright QA for track controls, layout, gain limits, and loudness meters"
```
