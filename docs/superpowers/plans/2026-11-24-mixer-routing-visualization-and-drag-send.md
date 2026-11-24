# Mixer Routing Visualization, Send Styling, and Drag-to-Send Patching Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add hover routing arrows (adaptive edges, horizontal end derivatives, single merged fan-in caps, track colors, viewport clipping), distinct send/sidechain indicators with persistent right-half send-level fills, and drag-from-`+` send patching with cyan target highlights to the Audcore mixer.

**Architecture:** Extract pure routing-graph helpers (eligibility, cycle detection, FX sidechain status, send-level fill fraction, and SVG arrow/cap geometry) plus an imperative SVG overlay controller into a new `control-surface/mixer/routing.mjs` module. Extend `control-surface/mixer/drag.mjs`, `actions.mjs`, `adapter.mjs`, `view.mjs`, `style.css`, and `ui/dom.mjs` to wire the new visuals, hover overlay, and `"send-create"` drag-to-send gesture cleanly into the existing skin history and preview bridge.

**Tech Stack:** Vanilla ES Modules (`.mjs`), CSS custom properties, SVG, Node built-in test runner (`node --test`), Playwright (Python) for browser QA against `tools/serve-preview.mjs`.

**Spec:** `docs/superpowers/specs/2026-11-24-mixer-routing-visualization-and-drag-send-design.md`

## Global Constraints

- Native `window.audcore.channel.addSend(id, targetId, expectedChannel)` takes numeric channel `id`, `targetId` formatted as `"chain:<numericId>"` or `"sidechain:<numericInstance>"`, and `expectedChannel = channel.identity`.
- `#app` applies `transform: scale(var(--ui-scale))`; fixed overlays (SVG routing layer, cyan highlight boxes) operate in viewport client coordinates (`getBoundingClientRect()`) clipped to `.mixer` / `.fx-list` inner visible bounds, with stroke/head sizes scaled by `surfaceScale(root)`.
- Dark and light themes use canonical CSS variables (`--accent`, `--muted`, `--raised`, `--surface`, `--track-color`); respect `prefers-reduced-motion` and do not add idle animations.
- Sidechain capability reads `state.raw.effectInfo?.[e.identity.instance]?.hasSidechain ?? e.identity.latency_cache?.has_sidechain ?? false`; offline effects (`e.offline === true`) cannot accept sidechain drops.
- Drag-to-send creation must run through `runHistoryEdit` with `rackExpectation(channel, "sends", "add", ...)` so one drop equals one Undo/Redo step in the skin timeline.
- Keep `control-surface/ui/dom.mjs` `assetNames` excluding `"sidechain"` (same as `"close"` and `"recLabel"`) unless a curated SVG asset is added, so `tests/icons.test.mjs` continues passing cleanly.
- Hovering `.fx-list` during `"send-create"` drag is strictly sidechain-only (never falls back to a `chain` track send when zero accepting sidechain FX exist).
- Existing `.send-level` drag/click/inline-input editing, `Alt+Click` deletion, drag-paint bypass/enable, window-drag blank regions, and click-to-open `AddSend` on stationary `<4px` clicks must remain intact.

## Review Focus

1. **Disabled route in cycle detection:** A disabled send `B → A` (or `B → A.fx`) still exists in Audcore's static graph and must block adding `A → B` (or `A → B.fx`) so the UI never highlights a target the host rejects with `"feedback loop"`. (Pinned in Task 1.)
2. **Same-channel sidechain / self-send:** A channel must not be allowed to send to itself (`chain`) or to an effect in its own rack (`sidechain`) if the host treats self-routing as a feedback loop; hover arrows for any existing same-column route must still render cleanly with horizontal tangents (`cy1 === y1`, `cy2 === y2`) without NaN or zero-length degeneracy. (Pinned in Tasks 1 & 2.)
3. **Mixed-side fan-in & mixed-color fan-in caps:** When an input slot or sidechain FX receives sends from both left and right strips, it must emit 2 caps (one on `"left"`, one on `"right"`), each merging all stems on its side; when multiple stems of different colors converge on one side, the single cap uses `var(--accent)` while same-color stems share their track color. (Pinned in Task 2.)
4. **Live send-level fill sync & clamping:** Dragging or typing a send level into `+0.1..+6.0 dB` clamps the fill bar to `100%`, `-60 dB` (or non-finite / `< -60`) clamps to `0%`, and live drag/keyboard/inline writes update `--send-fill` immediately before host re-render. (Pinned in Tasks 1 & 5.)
5. **Stationary click vs. drag on both `.add-send` and send `.slot-insert`:** Moving `<4px` on either `+` button must still open the native `AddSend` menu (never swallowed), while dragging `≥4px` must swallow the trailing click, clear all cyan highlight overlays on drop/cancel/blur/pointer-loss, and never trigger `window.startDrag()`. (Pinned in Tasks 4 & 6.)

---

## File Structure

- **Create:** `control-surface/mixer/routing.mjs` — Pure routing/eligibility/fill/geometry functions (`sendLevelFillFraction`, `effectAcceptsSidechain`, `sidechainFeedState`, `canAddSendRoute`, `resolveHoverConnections`, `buildRoutingGeometry`) + `createRoutingOverlay(root, getState)` imperative SVG controller.
- **Modify:** `control-surface/ui/dom.mjs` — Add inline `"sidechain"` SVG icon path (excluded from `assetNames`).
- **Modify:** `control-surface/host/adapter.mjs` — Add `adapter.addSend(channelId, target)` calling `bridge.channel.addSend(c.identity.id, targetId, c.identity)`.
- **Modify:** `control-surface/mixer/actions.mjs` — Wire `addSend` into `mutationTools(edit)` and add `actions.createSend(payload, drop, edit)` with slot/seam placement.
- **Modify:** `control-surface/mixer/drag.mjs` — Add `"send-create"` drag kind with pooled cyan highlight overlays (`.mixer-send-highlight`, `.active`) for track and `.fx-list` sidechain targets.
- **Modify:** `control-surface/mixer/view.mjs` — Render blue/gray send dots, left sidechain icons on sidechain sends, right sidechain icons on capable FX, persistent `--send-fill` bar (live-updated in `bindSendLevel`), data attributes for routing lookup, hover routing overlay lifecycle, and `"send-create"` bindings on `.add-send` and send `.slot-insert`.
- **Modify:** `control-surface/mixer/style.css` — Styles for send dots (`--accent`/`--muted`), sidechain send icon button, FX right sidechain badge (idle vs. `.connected`), right-half persistent send-level fill bar behind `.send-level`, SVG routing overlay (`.mixer-routing-overlay`, dashed disabled stems), and cyan drag highlights (`.mixer-send-highlight`).
- **Modify:** `tools/preview-bridge.mjs` — Implement `bridge.channel.addSend(id, targetId, expectedChannel)` for preview/Playwright verification.
- **Create:** `tests/mixer-routing.test.mjs` — Unit tests covering routing eligibility, cycle detection, fill fraction, arrow/cap geometry, `adapter.addSend`, and `actions.createSend` history/slot placement.
- **Create:** `tools/verify-mixer-routing.py` — End-to-end Playwright browser QA script verifying hover arrows, merged single cap, disabled dashed arrow, icons, send-level fill + live drag, and `+` drag-to-send onto tracks & sidechain FX with Undo/Redo.

---

### Task 1: Routing Model, Fill Fraction, Sidechain State, and Cycle Detection

**Files:**
- Create: `control-surface/mixer/routing.mjs`
- Create: `tests/mixer-routing.test.mjs`

**Interfaces:**
- Consumes: `HostState` from `control-surface/host/adapter.mjs` (`state.ready`, `state.channels` Map, `state.raw.effectInfo`, `effect.offline`, `effect.identity.instance`, `effect.identity.latency_cache`, `send.enabled`, `send.targetChannelId`, `send.identity.dest`).
- Produces (exported from `control-surface/mixer/routing.mjs`):
  - `sendLevelFillFraction(levelDb: number): number` — returns `[0, 1]`, linear from `-60` (`0`) to `0` (`1`), clamped.
  - `effectAcceptsSidechain(effect, raw): boolean` — reads `raw?.effectInfo?.[effect.identity.instance]?.hasSidechain ?? effect.identity?.latency_cache?.has_sidechain ?? false`.
  - `connectedSidechainInstances(state): Set<number>` — numeric effect instances receiving at least one **enabled** sidechain send.
  - `canAddSendRoute(state, sourceChannelId: string, target: { kind: "chain", channelId: string } | { kind: "sidechain", channelId: string, effectInstance: number }): boolean`.
  - `resolveHoverConnections(state, hover: { kind: "send", channelId: string, sendId: string } | { kind: "input", channelId: string } | { kind: "effect", channelId: string, effectInstance: number }): Array<{ sourceChannelId: string, sendId: string, targetKind: "input" | "effect", targetChannelId: string, targetEffectInstance?: number, color: string, enabled: boolean }>`.

- [ ] **Step 1: Write failing unit tests in `tests/mixer-routing.test.mjs`**

```javascript
import test from "node:test";
import assert from "node:assert/strict";
import { state } from "./helpers/host.mjs";
import {
  sendLevelFillFraction,
  effectAcceptsSidechain,
  connectedSidechainInstances,
  canAddSendRoute,
  resolveHoverConnections,
} from "../control-surface/mixer/routing.mjs";

test("sendLevelFillFraction maps -60..0 dB linearly and clamps outside", () => {
  assert.equal(sendLevelFillFraction(-Infinity), 0);
  assert.equal(sendLevelFillFraction(-80), 0);
  assert.equal(sendLevelFillFraction(-60), 0);
  assert.equal(sendLevelFillFraction(-30), 0.5);
  assert.equal(sendLevelFillFraction(-15), 0.75);
  assert.equal(sendLevelFillFraction(0), 1);
  assert.equal(sendLevelFillFraction(6), 1);
  assert.equal(sendLevelFillFraction(Number.NaN), 0);
});

test("effectAcceptsSidechain and connectedSidechainInstances read effectInfo, latency_cache, and enabled sends", () => {
  const host = state();
  const music = [...host.channels.values()].find((c) => c.identity.id === 0);
  const mic = [...host.channels.values()].find((c) => c.identity.id === 1);
  const singing = [...host.channels.values()].find((c) => c.identity.id === 3);
  assert.equal(effectAcceptsSidechain(music.effects[0], host.raw), true);
  assert.equal(effectAcceptsSidechain(mic.effects[0], host.raw), false);
  assert.equal(connectedSidechainInstances(host).has(1), true);
  assert.equal(connectedSidechainInstances(host).has(2), false);

  const scSend = singing.sends.find((s) => s.identity.dest.kind === "sidechain");
  scSend.enabled = false;
  assert.equal(connectedSidechainInstances(host).has(1), false);
});

test("canAddSendRoute rejects self, duplicates, offline/non-sidechain FX, and direct/transitive/disabled/sidechain cycles", () => {
  const host = state();
  const byNum = (n) => [...host.channels.values()].find((c) => c.identity.id === n);
  const music = byNum(0),
    mic = byNum(1),
    chat = byNum(2),
    singing = byNum(3),
    reverb = byNum(4),
    wet = byNum(5),
    mix = byNum(6),
    output = byNum(7);

  // Self-send & self-sidechain rejected
  assert.equal(canAddSendRoute(host, music.id, { kind: "chain", channelId: music.id }), false);
  assert.equal(
    canAddSendRoute(host, music.id, { kind: "sidechain", channelId: music.id, effectInstance: 1 }),
    false,
  );
  // Existing duplicate chain & sidechain rejected
  assert.equal(canAddSendRoute(host, music.id, { kind: "chain", channelId: mix.id }), false);
  assert.equal(
    canAddSendRoute(host, singing.id, { kind: "sidechain", channelId: music.id, effectInstance: 1 }),
    false,
  );
  // Non-sidechain FX and offline sidechain FX rejected
  assert.equal(
    canAddSendRoute(host, chat.id, { kind: "sidechain", channelId: mic.id, effectInstance: 2 }),
    false,
  );
  music.effects[0].offline = true;
  assert.equal(
    canAddSendRoute(host, chat.id, { kind: "sidechain", channelId: music.id, effectInstance: 1 }),
    false,
  );
  music.effects[0].offline = false;

  // Valid chain & sidechain accepted
  assert.equal(canAddSendRoute(host, chat.id, { kind: "chain", channelId: reverb.id }), true);
  assert.equal(
    canAddSendRoute(host, chat.id, { kind: "sidechain", channelId: music.id, effectInstance: 1 }),
    true,
  );

  // Direct and transitive chain cycles rejected: mic(1) -> singing(3) -> reverb(4) -> wet(5) -> mix(6) -> output(7)
  assert.equal(canAddSendRoute(host, singing.id, { kind: "chain", channelId: mic.id }), false);
  assert.equal(canAddSendRoute(host, output.id, { kind: "chain", channelId: mic.id }), false);

  // Sidechain-induced cycle rejected: singing(3) --sidechain--> music(0), so music(0) -> singing(3) or music(0) -> mic(1) must be rejected
  assert.equal(canAddSendRoute(host, music.id, { kind: "chain", channelId: singing.id }), false);
  assert.equal(canAddSendRoute(host, music.id, { kind: "chain", channelId: mic.id }), false);

  // Disabled send still counts for static feedback-loop rejection
  const scSend = singing.sends.find((s) => s.identity.dest.kind === "sidechain");
  scSend.enabled = false;
  assert.equal(canAddSendRoute(host, music.id, { kind: "chain", channelId: singing.id }), false);
});

test("resolveHoverConnections returns send-to-input, send-to-sidechain, and skips output sends and hidden channels", () => {
  const host = state();
  const byNum = (n) => [...host.channels.values()].find((c) => c.identity.id === n);
  const music = byNum(0),
    singing = byNum(3),
    wet = byNum(5),
    monitor = byNum(8);

  // Hover chain send
  const chainConns = resolveHoverConnections(host, {
    kind: "send",
    channelId: music.id,
    sendId: music.sends[0].discriminator,
  });
  assert.equal(chainConns.length, 1);
  assert.equal(chainConns[0].targetKind, "input");
  assert.equal(chainConns[0].targetChannelId, byNum(6).id);
  assert.equal(chainConns[0].color, music.displayColor);

  // Hover output send -> empty
  assert.deepEqual(
    resolveHoverConnections(host, {
      kind: "send",
      channelId: monitor.id,
      sendId: monitor.sends[0].discriminator,
    }),
    [],
  );

  // Hover input receiving multiple sends (wet <- chat(2), singing(3), reverb(4))
  const inputConns = resolveHoverConnections(host, { kind: "input", channelId: wet.id });
  assert.equal(inputConns.length, 3);
  assert.ok(inputConns.every((c) => c.targetKind === "input" && c.targetChannelId === wet.id));

  // Hover sidechain FX (music.YI instance 1 <- singing(3))
  const fxConns = resolveHoverConnections(host, {
    kind: "effect",
    channelId: music.id,
    effectInstance: 1,
  });
  assert.equal(fxConns.length, 1);
  assert.equal(fxConns[0].sourceChannelId, singing.id);
  assert.equal(fxConns[0].targetKind, "effect");
  assert.equal(fxConns[0].targetEffectInstance, 1);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/mixer-routing.test.mjs`
Expected: FAIL with module not found (`control-surface/mixer/routing.mjs`).

- [ ] **Step 3: Implement the pure routing helpers in `control-surface/mixer/routing.mjs`**

Implement `sendLevelFillFraction`, `effectAcceptsSidechain`, `connectedSidechainInstances`, `canAddSendRoute`, and `resolveHoverConnections`.
- Build the directed adjacency map across all channels in `state.channels` (mapping numeric effect instance → owning channel UUID once per call) and run BFS from `target.channelId` to check if `sourceChannelId` is reachable (covers direct, transitive, disabled, and sidechain edges).
- In `resolveHoverConnections`, exclude hidden channels (`c.hidden`) on either end so hidden strips never produce dangling arrows, and preserve `enabled: Boolean(s.enabled)` on every returned connection.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/mixer-routing.test.mjs`
Expected: PASS (4 tests passing).

- [ ] **Step 5: Commit**

```bash
git add control-surface/mixer/routing.mjs tests/mixer-routing.test.mjs
git commit -m "feat(mixer): add routing eligibility, cycle detection, and hover resolution"
```

---

### Task 2: Routing Arrow Geometry & Single-Cap Merging + SVG Overlay Controller

**Files:**
- Modify: `control-surface/mixer/routing.mjs`
- Modify: `tests/mixer-routing.test.mjs`

**Interfaces:**
- Consumes: `resolveHoverConnections` from Task 1, `surfaceScale` from `control-surface/ui/dom.mjs`.
- Produces (exported from `control-surface/mixer/routing.mjs`):
  - `buildRoutingGeometry(items, { scale = 1, multiColorCap = "var(--accent)" } = {})`:
    - Input `items`: `Array<{ id: string, srcRect: { left, right, top, bottom }, dstRect: { left, right, top, bottom }, targetKey: string, color: string, enabled: boolean, mixerRect?: { left, right, top, bottom } }>`
    - Output: `{ stems: Array<{ id: string, d: string, x1: number, y1: number, cx1: number, cy1: number, cx2: number, cy2: number, x2: number, y2: number, arrivalSide: "left" | "right", color: string, enabled: boolean, targetKey: string }>, caps: Array<{ targetKey: string, arrivalSide: "left" | "right", points: string, tipX: number, tipY: number, baseX: number, color: string, enabled: boolean }> }`
  - `createRoutingOverlay(root, { getState, getScale }): { refresh(): void, clear(): void, dispose(): void }`.

- [ ] **Step 1: Write failing unit tests for `buildRoutingGeometry` in `tests/mixer-routing.test.mjs`**

```javascript
import { buildRoutingGeometry } from "../control-surface/mixer/routing.mjs";

test("buildRoutingGeometry selects adaptive edges, enforces horizontal end derivatives, and merges fan-in caps per side", () => {
  const rect = (x, y, w = 100, h = 24) => ({ left: x, right: x + w, top: y, bottom: y + h });
  const dst = rect(300, 40, 100, 34);

  // Two sends from the left (different colors) + one send from the right -> 3 stems, 2 caps (1 left merged, 1 right)
  const geom = buildRoutingGeometry(
    [
      { id: "a", srcRect: rect(40, 300), dstRect: dst, targetKey: "input:dst", color: "#38b9ec", enabled: true },
      { id: "b", srcRect: rect(160, 340), dstRect: dst, targetKey: "input:dst", color: "#f3ad50", enabled: true },
      { id: "c", srcRect: rect(520, 300), dstRect: dst, targetKey: "input:dst", color: "#a879e8", enabled: false },
    ],
    { scale: 1 },
  );

  assert.equal(geom.stems.length, 3);
  assert.equal(geom.caps.length, 2);

  for (const stem of geom.stems) {
    assert.equal(stem.cy1, stem.y1, "start tangent must be strictly horizontal");
    assert.equal(stem.cy2, stem.y2, "end tangent must be strictly horizontal");
  }

  const leftStems = geom.stems.filter((s) => s.arrivalSide === "left");
  const rightStems = geom.stems.filter((s) => s.arrivalSide === "right");
  assert.equal(leftStems.length, 2);
  assert.equal(rightStems.length, 1);
  assert.equal(leftStems[0].x1, 140); // exited right edge
  assert.equal(rightStems[0].x1, 520); // exited left edge

  const leftCap = geom.caps.find((c) => c.arrivalSide === "left");
  const rightCap = geom.caps.find((c) => c.arrivalSide === "right");
  assert.equal(leftCap.tipX, 300);
  assert.equal(leftCap.color, "var(--accent)"); // mixed source colors -> accent
  assert.equal(leftStems[0].x2, leftCap.baseX);
  assert.equal(leftStems[1].x2, leftCap.baseX);
  assert.equal(leftStems[0].y2, leftCap.tipY);
  assert.equal(leftStems[1].y2, leftCap.tipY);
  assert.equal(rightCap.tipX, 400);
  assert.equal(rightCap.color, "#a879e8"); // single source color -> track color
  assert.equal(rightCap.enabled, false);
});

test("buildRoutingGeometry handles same-column route with horizontal tangents and single-color fan-in cap", () => {
  const rect = (x, y, w = 100, h = 24) => ({ left: x, right: x + w, top: y, bottom: y + h });
  const dst = rect(200, 80, 100, 30);
  const geom = buildRoutingGeometry(
    [
      { id: "selfCol", srcRect: rect(200, 360), dstRect: dst, targetKey: "fx:1", color: "#33d69a", enabled: true },
    ],
    { scale: 1 },
  );
  assert.equal(geom.stems.length, 1);
  assert.equal(geom.caps.length, 1);
  const [stem] = geom.stems;
  assert.equal(stem.cy1, stem.y1);
  assert.equal(stem.cy2, stem.y2);
  assert.ok(Number.isFinite(stem.cx1) && Number.isFinite(stem.cx2));
  assert.equal(geom.caps[0].color, "#33d69a");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/mixer-routing.test.mjs`
Expected: FAIL (`buildRoutingGeometry` not exported).

- [ ] **Step 3: Implement `buildRoutingGeometry` and `createRoutingOverlay` in `control-surface/mixer/routing.mjs`**

Key algorithm details for `buildRoutingGeometry`:
- Arrowhead sizing: `headLen = 18 * scale`, `headHalfW = 11 * scale` (stroke width in SVG is `7 * scale`).
- Edge selection per connection:
  - `srcMidX = (srcRect.left + srcRect.right) / 2`, `dstMidX = (dstRect.left + dstRect.right) / 2`.
  - `dstMidX > srcMidX + 1`: `x1 = srcRect.right`, `dir1 = +1`, `arrivalSide = "left"`, `tipX = dstRect.left`, `approachDir = +1` (pointing right into left edge).
  - `dstMidX < srcMidX - 1`: `x1 = srcRect.left`, `dir1 = -1`, `arrivalSide = "right"`, `tipX = dstRect.right`, `approachDir = -1` (pointing left into right edge).
  - Same-column (`|dstMidX - srcMidX| <= 1`): pick `"left"` unless `mixerRect && srcRect.left - mixerRect.left < 48 * scale` (then `"right"`). For `"left"`, `x1 = srcRect.left`, `dir1 = -1`, `tipX = dstRect.left`, `approachDir = +1` (C-curve arching left); mirror for `"right"`.
- `baseX = tipX - approachDir * headLen`, `x2 = baseX`, `y1 = (srcRect.top + srcRect.bottom) / 2`, `y2 = (dstRect.top + dstRect.bottom) / 2`.
- Horizontal handle length:
  - Normal cross-column: `h = Math.max(40 * scale, Math.min(220 * scale, Math.abs(x2 - x1) * 0.5))`.
  - Same-column: `h = Math.max(40 * scale, Math.min(96 * scale, Math.abs(y2 - y1) * 0.35))`.
- `cx1 = x1 + dir1 * h`, `cy1 = y1`, `cx2 = x2 - approachDir * h`, `cy2 = y2`, `d = M x1 y1 C cx1 cy1, cx2 cy2, x2 y2`.
- Group by `${targetKey}|${arrivalSide}` to emit 1 cap polygon (`points` string of `${tipX},${tipY} ${baseX},${tipY - headHalfW} ${baseX},${tipY + headHalfW}` — inset base slightly by `1 * scale` overlap if desired, keeping `baseX` exact for stem endpoint match):
  - Cap `enabled` is `true` if any stem in the group is `enabled`, else `false`.
  - Cap `color` is the unique stem color if all stems in the group share the same color, else `multiColorCap` (`"var(--accent)"`).

Key details for `createRoutingOverlay(root, { getState, getScale })`:
- Creates a single fixed `<svg class="mixer-routing-overlay" aria-hidden="true">` appended to `document.body`, hidden by default (`display: none` or `hidden`).
- Listens on `root` for `pointerover`, `pointerleave`, and capture-phase `scroll` (covers `.mixer`, `.fx-list`, `.send-list`), plus `window` `resize`/`blur`.
- Resolves hovered target in priority order: `.send-row[data-occupied]` → `.channel-input[data-channel]` → `.effect-row[data-occupied]`. If `root.dataset.dragging` is set, clears immediately.
- Queries DOM elements in `root` using `[data-channel][data-send-id]` (source send row), `.channel-input[data-channel]` (dest input), and `.effect-row[data-effect-instance]` (dest FX).
- Computes `.mixer`'s inner visible viewport rect (`clientLeft`, `clientTop`, `clientWidth`, `clientHeight` converted via `rect.width / Math.max(1, root.offsetWidth)`), sets SVG `left/top/width/height` and `viewBox="${mixerRect.left} ${mixerRect.top} ${mixerRect.width} ${mixerRect.height}"` so client-coordinate paths align 1:1 and clip cleanly to `.mixer`.
- For vertically scrolled rows inside `.fx-list` or `.send-list`, clamps `srcRect` / `dstRect` vertical center `y` to the owning list's visible vertical bounds (`[listRect.top + 4, listRect.bottom - 4]`) while keeping horizontal `left`/`right` untouched so off-screen strips draw smoothly to `.mixer`'s left/right clip edge.
- Renders two `<g>` layers inside the SVG: one active group (`opacity: 0.52`) and one disabled group (`opacity: 0.3`, `stroke-dasharray`), so stems + shared cap in a group composite cleanly without double-alpha seams at the arrowhead base.
- `refresh()` re-draws the current hover target (safe to call after `view.mjs` renders); `clear()` hides the SVG and drops the active hover; `dispose()` removes listeners and the SVG element.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/mixer-routing.test.mjs`
Expected: PASS (all 6 tests passing).

- [ ] **Step 5: Commit**

```bash
git add control-surface/mixer/routing.mjs tests/mixer-routing.test.mjs
git commit -m "feat(mixer): add routing arrow geometry, merged caps, and SVG overlay controller"
```

---

### Task 3: Native `addSend` Bridge Adapter, `actions.createSend`, and Preview Bridge Support

**Files:**
- Modify: `control-surface/host/adapter.mjs:430-445`
- Modify: `control-surface/mixer/actions.mjs:50-92, 209-316`
- Modify: `tools/preview-bridge.mjs:275-296`
- Modify: `tests/mixer-routing.test.mjs`

**Interfaces:**
- Consumes: `canAddSendRoute` from `control-surface/mixer/routing.mjs`, `planSlotDrop` and `reconcileMixer` from `control-surface/mixer/model.mjs`, `rackExpectation` from `control-surface/operations/history.mjs`.
- Produces:
  - `adapter.addSend(channelId: string, target: { kind: "chain", channelId: string } | { kind: "sidechain", channelId: string, effectInstance: number })` in `control-surface/host/adapter.mjs`.
  - `actions.createSend(payload, target, edit)` in `control-surface/mixer/actions.mjs`.
  - `bridge.channel.addSend(id, targetId, expectedChannel)` in `tools/preview-bridge.mjs`.

- [ ] **Step 1: Write failing unit tests for `adapter.addSend` and `actions.createSend` in `tests/mixer-routing.test.mjs`**

```javascript
import { createHostAdapter } from "../control-surface/host/adapter.mjs";
import { createProject } from "../control-surface/project/model.mjs";
import { reconcileMixer } from "../control-surface/mixer/model.mjs";
import { createMixerActions } from "../control-surface/mixer/actions.mjs";

test("adapter.addSend formats chain:<id> and sidechain:<instance> with expected channel identity", async () => {
  const host = state();
  const byNum = (n) => [...host.channels.values()].find((c) => c.identity.id === n);
  const chat = byNum(2),
    reverb = byNum(4),
    music = byNum(0);
  const calls = [];
  const adapter = createHostAdapter({
    channel: { addSend: (...args) => calls.push(args) },
  });
  adapter.currentState = () => host;

  await adapter.addSend(chat.id, { kind: "chain", channelId: reverb.id });
  await adapter.addSend(chat.id, { kind: "sidechain", channelId: music.id, effectInstance: 1 });

  assert.deepEqual(calls[0], [chat.identity.id, `chain:${reverb.identity.id}`, chat.identity]);
  assert.deepEqual(calls[1], [chat.identity.id, "sidechain:1", chat.identity]);
  assert.throws(
    () => adapter.addSend(chat.id, { kind: "sidechain", channelId: music.id, effectInstance: 999 }),
    /Effect is missing/,
  );
});

test("actions.createSend adds send, moves to exact seam/slot with directional push, and updates project slots", async () => {
  const host = state();
  const byNum = (n) => [...host.channels.values()].find((c) => c.identity.id === n);
  const singing = byNum(3),
    reverb = byNum(4);
  let project = reconcileMixer(createProject(host), host);
  // Existing sends on singing: [reverb(4), wet(5), sidechain:1]
  // Insert at seam index 1 (leading=1, slot=2 -> after first send, pushing upward)
  const beforeOrder = singing.sends.map((s) => s.discriminator);
  const calls = [];
  const addedSend = {
    targetChannelId: byNum(2).id,
    replayable: true,
    label: null,
    discriminator: "created-send-id",
    fallbackDiscriminator: `unkeyed:${byNum(2).id}`,
    index: singing.sends.length,
    levelDb: 0,
    enabled: true,
    tap: 2,
    identity: { dest: { kind: "chain", id: 2 }, enabled: true, id: "created-send-id", level_db: 0, tap: 2 },
  };
  const adapter = {
    addSend: async (channelId, target) => {
      calls.push(["addSend", channelId, target]);
      singing.sends.push(addedSend);
      project = reconcileMixer(project, host);
    },
    moveSend: async (target, index) => {
      calls.push(["moveSend", target, index]);
      const from = singing.sends.findIndex((s) => s.discriminator === target.send);
      singing.sends.splice(index, 0, singing.sends.splice(from, 1)[0]);
      singing.sends.forEach((s, i) => (s.index = i));
      project = reconcileMixer(project, host);
    },
  };
  const actions = createMixerActions({
    store: { getState: () => host, subscribe: () => () => {} },
    adapter,
    getProject: () => project,
    editProject: (fn) => (project = fn(structuredClone(project))),
    getGeneration: () => 0,
  });

  await actions.createSend(
    {
      kind: "send-create",
      channel: singing.id,
      slot: 1,
      leading: 1,
      order: JSON.stringify(beforeOrder),
      epoch: host.epoch,
      generation: 0,
    },
    { kind: "chain", channelId: byNum(2).id },
  );

  assert.equal(calls[0][0], "addSend");
  assert.equal(calls[1][0], "moveSend");
  assert.equal(calls[1][2], 1);
  assert.equal(project.channels[singing.id].sendSlots[1], "created-send-id");
  actions.dispose();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/mixer-routing.test.mjs`
Expected: FAIL (`adapter.addSend` / `actions.createSend` not defined).

- [ ] **Step 3: Implement `adapter.addSend`, `actions.createSend`, and `preview-bridge.mjs` `channel.addSend`**

1. In `control-surface/host/adapter.mjs`:
   - Add `addSend(channelId, target)` next to `removeSend`:
     - `const c = this.channelTarget(channelId);`
     - For `target?.kind === "chain"`: `const dest = this.channelTarget(target.channelId);` → `bridge.channel.addSend(c.identity.id, \`chain:${dest.identity.id}\`, c.identity)`.
     - For `target?.kind === "sidechain"`: resolve `dest = this.channelTarget(target.channelId)` and `e = dest.effects.find((e) => e.identity.instance === target.effectInstance)`; if `!e` throw `Error("Effect is missing")`; call `bridge.channel.addSend(c.identity.id, \`sidechain:${e.identity.instance}\`, c.identity)`.
     - Otherwise throw `Error("Invalid send target")`.
2. In `control-surface/mixer/actions.mjs`:
   - In `mutationTools(edit)`, add:
     ```javascript
     addSend: (channel, target) =>
       rack(channel, "sends", "add", null, undefined, () => host.addSend(channel, target), false),
     ```
   - Refactor the shared post-add send/effect placement logic or implement `createSend(payload, target, edit)` cleanly beside `insert`:
     - Validate `lease(payload)`, verify `canAddSendRoute(store.getState(), payload.channel, target)` (if false, return silently), check `before` send order matches `payload.order`, preflight `planSlotDrop(original, Symbol(), payload.slot, before, { copy: true, insert: "after", direction: -1 })`.
     - Call `await adapter.addSend(source.id, target)`.
     - Confirm the single newly added send, move it with `await edit?.closeNativeGroup()` + `await adapter.moveSend({ channel: source.id, send: added[0] }, plan.index)` when `plan.index !== fresh.indexOf(added[0])`, and commit `plan.slots` trimmed of leading `null`s through `editProject` + `reconcileMixer`.
   - Wrap `createSend` in `runEdit` inside the returned wrapper object at the bottom of `createMixerActions` (just like `insert`, `drop`, `remove`, etc.).
3. In `tools/preview-bridge.mjs`:
   - Implement `bridge.channel.addSend = async (id, targetId, expectedChannel) => { ... }`:
     - Verify `expectedChannel.chain_uuid === c.chain_uuid`.
     - Parse `"chain:<n>"` or `"sidechain:<inst>"`.
     - Reject self, duplicate destination, missing/offline/non-sidechain FX, or feedback loop (BFS over `raw.channels` sends).
     - Checkpoint history, push `{ dest, enabled: true, id: crypto.randomUUID(), level_db: 0, tap: 2 }`, record in `calls`, and `emit("patch", { changes: { channels: structuredClone(raw.channels) } })`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/mixer-routing.test.mjs && npm test`
Expected: PASS (all existing 171 tests + new tests pass).

- [ ] **Step 5: Commit**

```bash
git add control-surface/host/adapter.mjs control-surface/mixer/actions.mjs tools/preview-bridge.mjs tests/mixer-routing.test.mjs
git commit -m "feat(mixer): wire channel.addSend through adapter, actions.createSend, and preview bridge"
```

---

### Task 4: Extend `mixer/drag.mjs` for `"send-create"` Drag and Cyan Highlight Overlays

**Files:**
- Modify: `control-surface/mixer/drag.mjs:72-276`
- Modify: `tests/mixer-routing.test.mjs`

**Interfaces:**
- Consumes: `canAddSendRoute` (passed via callback `resolveSendTargets(payload, stripEl, overFxList, hoveredFxEl)` or `canAddSend(payload, target)` option on `createMixerDrag`), `visibleBounds` in `drag.mjs`.
- Produces:
  - `createMixerDrag(root, { onDrop, onKeyboard, onError, onActive, canDrop, canAddSend })` supporting `payload.kind === "send-create"`.
  - Pooled `.mixer-send-highlight` fixed overlays (`.track`, `.fx`, `.fx.active`) clipped via `visibleBounds`.

- [ ] **Step 1: Write failing test for `"send-create"` hit-testing logic**

Export a pure helper `resolveSendCreateHover({ stripChannelId, overFxList, fxCandidates, hoveredFxInstance, canAccept })` from `control-surface/mixer/drag.mjs` so the exact branch rules (strict `.fx-list` separation, all accepting FX highlighted, `.active` on hovered FX, no fallback to `chain`) are directly unit-tested in `tests/mixer-routing.test.mjs`:

```javascript
import { resolveSendCreateHover } from "../control-surface/mixer/drag.mjs";

test("resolveSendCreateHover highlights accepting track outside fx-list and strictly highlights accepting sidechain FX inside fx-list", () => {
  // Outside fx-list on accepting track -> track highlight + chain drop
  assert.deepEqual(
    resolveSendCreateHover({
      stripChannelId: "ch-b",
      overFxList: false,
      fxCandidates: [],
      hoveredFxInstance: null,
      canAccept: (t) => t.kind === "chain" && t.channelId === "ch-b",
    }),
    {
      mode: "track",
      highlights: [{ kind: "track", channelId: "ch-b", active: true }],
      drop: { kind: "chain", channelId: "ch-b" },
    },
  );

  // Inside fx-list with 2 accepting sidechain FX, pointer over empty fx-list space -> both highlighted, drop undefined
  assert.deepEqual(
    resolveSendCreateHover({
      stripChannelId: "ch-b",
      overFxList: true,
      fxCandidates: [1, 2, 3],
      hoveredFxInstance: null,
      canAccept: (t) => t.kind === "sidechain" && [1, 3].includes(t.effectInstance),
    }),
    {
      mode: "fx",
      highlights: [
        { kind: "fx", channelId: "ch-b", effectInstance: 1, active: false },
        { kind: "fx", channelId: "ch-b", effectInstance: 3, active: false },
      ],
      drop: undefined,
    },
  );

  // Inside fx-list hovering accepting FX 3 -> both highlighted, FX 3 active, drop targets FX 3
  assert.deepEqual(
    resolveSendCreateHover({
      stripChannelId: "ch-b",
      overFxList: true,
      fxCandidates: [1, 2, 3],
      hoveredFxInstance: 3,
      canAccept: (t) => t.kind === "sidechain" && [1, 3].includes(t.effectInstance),
    }),
    {
      mode: "fx",
      highlights: [
        { kind: "fx", channelId: "ch-b", effectInstance: 1, active: false },
        { kind: "fx", channelId: "ch-b", effectInstance: 3, active: true },
      ],
      drop: { kind: "sidechain", channelId: "ch-b", effectInstance: 3 },
    },
  );

  // Inside fx-list with ZERO accepting sidechain FX -> NO fallback to chain track send
  assert.deepEqual(
    resolveSendCreateHover({
      stripChannelId: "ch-b",
      overFxList: true,
      fxCandidates: [2],
      hoveredFxInstance: 2,
      canAccept: (t) => t.kind === "chain",
    }),
    { mode: "none", highlights: [], drop: undefined },
  );
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/mixer-routing.test.mjs`
Expected: FAIL (`resolveSendCreateHover` not exported).

- [ ] **Step 3: Implement `resolveSendCreateHover` and `"send-create"` drag handling in `control-surface/mixer/drag.mjs`**

- Export `resolveSendCreateHover` implementing the exact tested behavior.
- In `createMixerDrag(root, { onDrop, onKeyboard, onError, onActive, canDrop = () => true, canAddSend = () => false })`:
  - Maintain a `highlightPool` array of reusable `<div class="mixer-send-highlight" aria-hidden="true" hidden>` elements appended to `document.body`, plus a `clearHighlights()` helper called on every `pointermove`, `cleanup`, and `dispose`.
  - When `payload.kind === "send-create"`:
    - Do not overwrite `node.onkeydown` or add `aria-keyshortcuts` (keep `+` button keyboard activation intact).
    - Keep `e.preventDefault(); e.stopPropagation();` in `onpointerdown` so window-drag never captures `+` presses; note that `<4px` movement must NOT call `onActive(true)` or set `ignoreUntil`, so `onclick` fires normally to open the `AddSend` menu.
    - When `active` (moved `≥4px`), set `root.dataset.dragging = "send-create"` and resolve `document.elementFromPoint(ev.clientX, ev.clientY)`:
      - Find `.channel-strip` inside `root`.
      - Check `const fxList = hit?.closest(".fx-list")` inside that strip; if present, gather `[...fxList.querySelectorAll(".effect-row[data-effect-instance]")]` numeric instances and `hoveredFxInstance` from `hit?.closest(".effect-row[data-effect-instance]")`.
      - Call `resolveSendCreateHover({ stripChannelId, overFxList: Boolean(fxList), fxCandidates, hoveredFxInstance, canAccept: (target) => canAddSend(payload, target) })`.
      - Render one clipped cyan highlight box per entry in `highlights` (for `"track"`, rect of `.channel-strip` clipped to `visibleBounds(strip)` / `.mixer`; for `"fx"`, rect of the matching `.effect-row` clipped to `visibleBounds(fxRow)`).
      - Set `drop = result.drop`.
    - On commit with `validDrop`, invoke `onDrop(payload, drop)`.
  - Ensure `dispose()` removes all pooled highlight nodes.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/mixer-routing.test.mjs && npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add control-surface/mixer/drag.mjs tests/mixer-routing.test.mjs
git commit -m "feat(mixer): support send-create drag mode with cyan track and sidechain FX highlights"
```

---

### Task 5: Sidechain Icon, Send/FX Indicators, Persistent Send-Level Fill, Hover Overlay, and Drag Wiring in `dom.mjs`, `view.mjs`, and `style.css`

**Files:**
- Modify: `control-surface/ui/dom.mjs:28-80`
- Modify: `control-surface/mixer/view.mjs:1-50, 150-200, 405-465, 635-765, 860-990, 1185-1256`
- Modify: `control-surface/mixer/style.css:56-96, 478-549, 624-678`
- Modify: `control-surface/mixer/shortcut-help.mjs:10-16`
- Modify: `tests/icons.test.mjs`

**Interfaces:**
- Consumes: `icon("sidechain")` from `dom.mjs`, `sendLevelFillFraction`, `effectAcceptsSidechain`, `connectedSidechainInstances`, `canAddSendRoute`, `createRoutingOverlay` from `routing.mjs`, `actions.createSend` from `actions.mjs`, `drag.bind` with `kind: "send-create"` from `drag.mjs`.
- Produces: Complete visual and interactive mixer UI.

- [ ] **Step 1: Add `"sidechain"` icon test in `tests/icons.test.mjs`**

Extend `tests/icons.test.mjs` to assert:
- `requested` does NOT include `"sidechain.svg"` (inline icon, like `"close"`).
- `icons.icon("sidechain").children[0].attrs.d` is a non-empty SVG path string.

- [ ] **Step 2: Run `tests/icons.test.mjs` to verify it fails**

Run: `node --test tests/icons.test.mjs`
Expected: FAIL (`icon("sidechain")` falls back to `settings` or triggers fetch).

- [ ] **Step 3: Add `"sidechain"` icon to `control-surface/ui/dom.mjs`**

- Add `sidechain` entry to `paths` in `control-surface/ui/dom.mjs` — a crisp stroked 24×24 bent-branch-in arrow glyph (e.g., `"M4 6h5a4 4 0 0 1 4 4v2h7m-4-4 4 4-4 4M4 18h6"` — clearly distinct from `link`, `lightning`, and `plus` at 12–14px).
- Exclude `"sidechain"` from `assetNames` alongside `"close"` and `"recLabel"`.

- [ ] **Step 4: Run `tests/icons.test.mjs` to verify it passes**

Run: `node --test tests/icons.test.mjs`
Expected: PASS.

- [ ] **Step 5: Wire `control-surface/mixer/view.mjs`, `control-surface/mixer/style.css`, and `control-surface/mixer/shortcut-help.mjs`**

1. **`control-surface/mixer/view.mjs`:**
   - Import `sendLevelFillFraction`, `effectAcceptsSidechain`, `connectedSidechainInstances`, `canAddSendRoute`, `createRoutingOverlay` from `./routing.mjs`.
   - Instantiate `const routingOverlay = createRoutingOverlay(root, { getState: () => store.getState(), getScale: () => surfaceScale(root) });` inside `mountMixer`, call `routingOverlay.clear()` when dragging starts (`onActive(true)`), `routingOverlay.refresh()` at the end of `render()`, and `routingOverlay.dispose()` in `dispose()`.
   - Update `createMixerDrag(root, ...)`:
     - Pass `onDrop: (payload, target) => payload.kind === "send-create" ? actions.createSend(payload, target) : actions.drop(payload, target)`.
     - Pass `canAddSend: (payload, target) => { const s = store.getState(); return s.ready && s.epoch === payload.epoch && getGeneration() === payload.generation && canAddSendRoute(s, payload.channel, target); }`.
   - In `bindInsert(row, payload, edge)`:
     - When `payload.kind === "send"`, bind `drag.bind(add, { ...payload, kind: "send-create" })` instead of setting a standalone `add.onpointerdown` (preserving `add.onclick` so `<4px` clicks still call `insertAt(payload, row)`). Keep `effect` seam `onpointerdown` unchanged.
   - In `addSlotButton(payload, virtual)`:
     - When `payload.kind === "send"`, bind `drag.bind(btn, { ...payload, kind: "send-create" })` while keeping its `onClick` handler calling `insertAt(payload, e.currentTarget)`.
   - In `bindSendLevel(node, row, c, s)` (pass `row` or use `node.closest(".send-row")`):
     - On initial render and inside `write(next)`, update `row.style.setProperty("--send-fill", \`${(sendLevelFillFraction(value) * 100).toFixed(2)}%\`)`.
   - In `render()`:
     - Precompute `const connectedSc = connectedSidechainInstances(state);`.
     - Add `"data-channel": c.id` to `.channel-input`.
     - On each occupied `.effect-row`:
       - Compute `const acceptsSc = effectAcceptsSidechain(effect, state.raw);`, `const scConnected = acceptsSc && connectedSc.has(effect.identity.instance);`.
       - Set `"data-effect-instance": effect.identity.instance`, `"data-effect-uuid": effect.instance`, `"data-has-sidechain": String(acceptsSc)`.
       - If `acceptsSc`, append `<span class="effect-sidechain${scConnected ? " connected" : ""}" aria-hidden="true">` containing `icon("sidechain")` after `name`.
     - On each occupied `.send-row`:
       - Determine `const isSidechain = s.identity.dest.kind === "sidechain";`.
       - Set `"data-send-id": s.discriminator`, `"data-send-kind": s.identity.dest.kind`, and `row.style.setProperty("--send-fill", \`${(sendLevelFillFraction(s.levelDb) * 100).toFixed(2)}%\`)`.
       - Add a `<div class="send-level-fill" aria-hidden="true"></div>` inside `.send-row` (or style via `.send-row::before` spanning the right 50%). Using a `::before` pseudo-element or `.send-level-fill` div placed beneath `.send-enable`, `.send-name`, `.send-level` keeps DOM lean and avoids interfering with `bindBypass` / `bindInsert` / `nth-child` selectors.
       - On `.send-enable`: if `isSidechain`, add class `"sidechain-send"` and append `icon("sidechain")` inside the button (ensure the SVG has `pointer-events: none` so `elementFromPoint` during `bindBypass` drag-paint hits the `.send-enable` button itself!).
2. **`control-surface/mixer/style.css`:**
   - **Send enable dot (light blue vs. gray outline):**
     - `.send-row .send-enable`: `--dot-color: var(--accent); background: var(--accent);` (overrides `.effect-dot`'s `--track-color`).
     - `.send-row .send-enable.bypassed`: `--dot-color: var(--muted); background: transparent; border: 1px solid var(--muted);`.
     - `.send-row .send-enable.sidechain-send`: `width: 14px; height: 14px; min-width: 14px; min-height: 14px; border: 0; border-radius: 0; background: transparent; color: var(--accent); display: grid; place-items: center;`.
     - `.send-row .send-enable.sidechain-send.bypassed`: `border: 0; background: transparent; color: var(--muted);`.
     - `.send-row .send-enable.sidechain-send:hover:not(:disabled)`: `background: transparent; filter: brightness(1.18);` (and `svg { width: 13px; height: 13px; pointer-events: none; }`).
   - **Persistent right-half send-level fill:**
     - `.send-row::before` (or `.send-level-fill`): `content: ""; position: absolute; left: 50%; top: 0; bottom: 0; width: calc(var(--send-fill, 0%) * 0.5); background: color-mix(in srgb, var(--accent) 26%, transparent); pointer-events: none; z-index: 0;`.
     - `.send-row.inactive::before`: `background: color-mix(in srgb, var(--muted) 18%, transparent);`.
     - Lift `.send-enable`, `.send-name`, `.send-level` to `position: relative; z-index: 1;` (keeping `.send-level` `position: absolute; z-index: 2; background: color-mix(in srgb, var(--raised) 55%, transparent);` so the fill bar remains visible behind the hovered/dragged dB readout, while `.send-level-input` stays `z-index: 3`).
   - **FX right-side sidechain badge:**
     - `.effect-sidechain`: `flex: none; width: 14px; height: 14px; display: grid; place-items: center; color: var(--muted); opacity: 0.55; pointer-events: none;`.
     - `.effect-sidechain.connected`: `color: var(--accent); opacity: 1;`.
     - `.effect-sidechain svg`: `width: 13px; height: 13px;`.
   - **Routing SVG overlay:**
     - `.mixer-routing-overlay`: `position: fixed; pointer-events: none; z-index: 950; overflow: hidden;`.
     - `.mixer-routing-active`: `opacity: 0.52;`.
     - `.mixer-routing-disabled`: `opacity: 0.3;`.
     - `.mixer-routing-stem`: `fill: none; stroke-linecap: butt;`.
     - `.mixer-routing-disabled .mixer-routing-stem`: `stroke-dasharray: 8 6;`.
   - **Cyan send-create highlight boxes:**
     - `.mixer-send-highlight`: `position: fixed; pointer-events: none; z-index: 1000; box-sizing: border-box; border: 2px solid #00d8ff; background: rgba(0, 216, 255, 0.16);`.
     - `.mixer-send-highlight.fx`: `border-color: rgba(0, 216, 255, 0.85); background: rgba(0, 216, 255, 0.14);`.
     - `.mixer-send-highlight.fx.active`: `border-color: #00e5ff; background: rgba(0, 229, 255, 0.30);`.
     - Light theme override (`:root[data-theme="light"] .mixer-send-highlight`) using crisp cyan/teal contrast (`#0099c8` border / `rgba(0, 168, 216, 0.18)` fill) so it reads well in both dark and light themes.
3. **`control-surface/mixer/shortcut-help.mjs`:**
   - Update `.add-send` and `.slot-insert.below` hints to mention drag-to-send (e.g., `["Click", "Add send"], ["Drag", "Send to track or FX"]`) without breaking existing `verify-mixer-hover.py` text assertions (`expect(help_bar).to_contain_text("Add send")`).

- [ ] **Step 6: Run full unit test suite**

Run: `npm test`
Expected: PASS (all unit tests pass).

- [ ] **Step 7: Commit**

```bash
git add control-surface/ui/dom.mjs control-surface/mixer/view.mjs control-surface/mixer/style.css control-surface/mixer/shortcut-help.mjs tests/icons.test.mjs
git commit -m "feat(mixer): render routing overlay, send/sidechain indicators, level fill, and drag-to-send"
```

---

### Task 6: Browser & Preview End-to-End Verification + Packaging Check

**Files:**
- Create: `tools/verify-mixer-routing.py`
- Modify (if needed): `DESIGN.md` (document new mixer routing overlay, send dot/sidechain icon/fill styling, and `+` drag-to-send interaction)

**Interfaces:**
- Consumes: `tools/serve-preview.mjs` + `tools/preview-bridge.mjs` + full `control-surface/` skin.
- Produces: Passing automated Playwright verification script + existing browser verification scripts passing + valid `.skin.audcore` package.

- [ ] **Step 1: Write `tools/verify-mixer-routing.py`**

Launch headless Edge/Chromium via Playwright against `tools/serve-preview.mjs` (matching the pattern in `tools/verify-mixer-hover.py`) and verify:
1. **Icons & send dots:**
   - Regular send `.send-enable` uses `--accent` fill when enabled and transparent/gray border when disabled (independent of `--track-color`).
   - Sidechain send `.send-enable.sidechain-send` contains `<svg>` (sidechain icon), toggles blue/gray on click, and drag-paint across `.send-enable` still works.
   - Sidechain-capable FX (`YI` on strip 0) shows `.effect-sidechain.connected` (blue) when sidechain send is enabled, switches to non-`.connected` (muted) when disabled; non-sidechain FX (`JING`) has no `.effect-sidechain`.
2. **Persistent send-level fill & live drag:**
   - Every `.send-row` has `--send-fill` set (`100.00%` at `0 dB`).
   - Dragging `.send-level` left updates both the dB text and `--send-fill` live; typing `-30` sets `--send-fill` to `50.00%`; typing `+4` keeps `--send-fill` at `100.00%`.
3. **Hover routing arrows & merged single cap:**
   - Hovering strip 0's send (`Mix`) renders `.mixer-routing-overlay` with 1 stem and 1 cap pointing into strip 6's `.channel-input` left edge.
   - Hovering strip 3's sidechain send renders 1 stem and 1 cap pointing left-to-right-reversed (exits left edge of strip 3, enters right edge of strip 0's `YI` `.effect-row`).
   - Hovering strip 5's `.channel-input` (receives 3 sends from strips 2, 3, 4 on the left) renders 3 stems and **1** single merged cap on the left edge.
   - Hovering strip 0's `YI` `.effect-row` renders 1 incoming sidechain stem from strip 3; when that send is disabled, the stem is inside `.mixer-routing-disabled` (dashed).
   - Hovering strip 8's hardware output send renders 0 stems.
   - Scrolling `.mixer` horizontally still clips `.mixer-routing-overlay` cleanly to `.mixer`'s bounds.
4. **Drag `+` from send slot & seam to patch:**
   - Stationary click on `.add-send` and send `.slot-insert` still triggers `menu.openAddSend`.
   - Dragging `.add-send` from strip 2 (`chat`) onto strip 4 (`reverb`) outside `.fx-list` shows 1 cyan `.mixer-send-highlight.track` box; dropping calls `channel.addSend` with `"chain:4"`, places the send, and `Ctrl+Z` / `Ctrl+Y` undoes and redoes it in one step.
   - Dragging `.add-send` from strip 2 over strip 0's `.fx-list` shows `.mixer-send-highlight.fx` on `YI`; moving directly over `YI` marks it `.active` and dropping calls `channel.addSend` with `"sidechain:1"`.
   - Dragging `.add-send` from strip 2 over strip 1's `.fx-list` (no accepting sidechain FX) shows **0** `.mixer-send-highlight` boxes (strict separation, no fallback to track send).
   - Dragging `.add-send` from strip 0 over strip 3 (would form feedback loop via existing `3 → 0.YI`) shows **0** `.mixer-send-highlight` boxes.
   - Releasing outside valid targets clears all `.mixer-send-highlight` overlays.

- [ ] **Step 2: Run preview server and execute Playwright verification scripts**

Run:
1. Start `node tools/serve-preview.mjs` (port 54700).
2. Run `python tools/verify-mixer-routing.py` — Expected: `PASS`.
3. Run `python tools/verify-mixer-hover.py` — Expected: `PASS` (no regression on hover hints, seams, or popovers).
4. Run `npm test` — Expected: all tests PASS.
5. Run `npm run package:skin` — Expected: exits 0 and builds `artifacts/control-surface.skin.audcore`.

- [ ] **Step 3: Update `DESIGN.md` with the new mixer routing & send visual contract**

Add a concise paragraph to `DESIGN.md` documenting the hover routing overlay, send dot/sidechain icon/fill rules, FX sidechain indicator, and `+` drag-to-send interaction.

- [ ] **Step 4: Commit**

```bash
git add tools/verify-mixer-routing.py DESIGN.md
git commit -m "test(mixer): add browser QA for routing overlay and drag-to-send"
```
