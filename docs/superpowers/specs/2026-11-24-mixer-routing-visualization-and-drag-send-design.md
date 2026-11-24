# Mixer Routing Visualization, Send Styling, and Drag-to-Send Patching

## Intent and Why

Make audio signal routing and sidechain connections in the Audcore mixer immediately readable and quick to patch without hunting through track menus or scanning text labels across strips. When hovering any send, channel input, or sidechain-capable FX, show clear directional flow arrows; make sidechain vs. normal sends and send levels legible at a glance; and allow dragging directly from any send `+` slot to patch a new send or sidechain route.

## Goals, Non-Goals, and Anti-Goals

### Goals
- **Hover routing arrows:** Thick, large, semi-transparent cubic Bézier arrows with horizontal tangents at both ends, always originating at the sending channel's send row and pointing to its destination (target channel's `.channel-input` for `chain` sends, or target `.effect-row` for `sidechain` sends).
- **Adaptive edges & single merged cap:** Choose left vs. right anchor edges based on the relative horizontal positions of source and target. When multiple sends converge onto the same side of a target, merge their arrowheads into a single shared cap (one cap per arrival side if sends arrive from both left and right).
- **Track-colored, viewport-clipped arrows:** Color each arrow stem with its originating channel's `--track-color`. Clip the overlay to the `.mixer` viewport so off-screen or scrolled-away endpoints still draw smoothly toward the clipped edge rather than disappearing.
- **Distinct send & sidechain visual indicators:**
  - Regular sends (`chain` / `output`): light blue (`var(--accent)`) filled dot when enabled; gray outline ring (`var(--muted)`) when disabled (independent of `--track-color`).
  - Sidechain sends (`dest.kind === "sidechain"`): replace the left dot with a sidechain icon — light blue (`var(--accent)`) when enabled, gray (`var(--muted)`) when disabled — retaining click and drag-paint enable/disable behavior.
  - FX rows: keep the `--track-color` bypass dot (solid active / gray ring bypassed); add a sidechain icon on the right of any FX row that accepts sidechain (`hasSidechain` / `has_sidechain`), styled in `var(--accent)` when receiving at least one enabled sidechain send and `var(--muted)` when capable but not actively fed.
- **Persistent send-level fill bar:** Every send row displays a subtle left-to-right fill across its right half reflecting the send level (`-60 dB` / `-∞` = 0% to `0 dB` and above = 100%), updating live during drag/keyboard/inline edits. Hovering the right half (or focusing/dragging/editing) reveals the numeric dB control over the right half while keeping the fill visible behind it.
- **Drag `+` from send slot to patch:** Dragging ≥4px from any empty send slot `+` (`.add-send`) or send seam-insert `+` (`.slot-insert` inside `.send-list`) enters send-patch drag mode; stationary clicks (<4px) still open the native `AddSend` menu. Dropping onto an accepting track or sidechain FX creates the send via `audcore.channel.addSend` and places it into the originating slot/seam with directional push and one undoable skin history action group.

### Non-Goals
- Showing routing arrows for hardware output sends (`dest.kind === "output"`), which have no destination strip in the mixer.
- Drawing a live preview arrow following the pointer during `+` drag (only cyan target highlight boxes appear while dragging).
- Changing FX-to-FX copy/move drag, send reordering within a track, track/spacer reordering, or `.audctl`/embedded project storage schemas.
- Modifying the native Audcore host binary or adding new bridge RPC methods beyond existing `window.audcore.channel.addSend`.

### Anti-Goals
- Stacking overlapping arrowhead caps when multiple sends point into the same input slot or FX row.
- Breaking existing send-level drag/click/inline-input editing, Alt+click deletion, drag-paint bypass/enable, window-drag blank areas, or skin Undo/Redo alignment.
- Allowing drag-to-send to target self, an existing duplicate destination, an offline/non-sidechain FX, or a route that would create a feedback loop.

## Constraints

- **Native host contract:** `window.audcore.channel.addSend(id, targetId, expectedChannel)` accepts `id` (numeric channel id), `targetId` formatted as `"chain:<numericId>"` for channel sends or `"sidechain:<numericInstance>"` for sidechain FX sends, and `expectedChannel` (`channel.identity`). Host rejects invalid targets, duplicates, and `"feedback loop"`.
- **Scaling & coordinates:** `#app` applies `transform: scale(var(--ui-scale))`. Fixed overlays (drop cues, highlight boxes, SVG routing layer) operate in viewport client coordinates (`getBoundingClientRect()`), clipped to the `.mixer` viewport bounds (`visibleBounds` / `.mixer` rect) so scaled layouts, scrollbars, and docked panels align pixel-accurately.
- **Theme & reduced motion:** Dark and light themes use canonical CSS variables in `control-surface/style.css` (`--accent`, `--muted`, `--raised`, `--surface`, `--track-color`). Respect `prefers-reduced-motion` and avoid idle animations during live audio.
- **Sidechain capability lookup:** Determine whether an effect accepts sidechain from `state.raw.effectInfo?.[e.identity.instance]?.hasSidechain ?? e.identity.latency_cache?.has_sidechain ?? false`, and exclude `e.offline === true` from accepting sidechain drops.
- **History coordination:** Creating a send by drag must use the existing `runHistoryEdit` + `rackExpectation(channel, "sends", "add", ...)` / `moveSend` + `editProject` flow (just like `actions.insert`) so one drag-drop equals one Undo/Redo step in the skin timeline.

## Approaches

- **Approach 1: Dedicated `control-surface/mixer/routing.mjs` module + extending `control-surface/mixer/drag.mjs` (Chosen).**
  - Place pure routing graph logic (eligibility, cycle/feedback-loop detection, FX sidechain state, send-level fill ratio) and SVG arrow/merged-cap geometry calculation in a new `control-surface/mixer/routing.mjs` alongside an imperative SVG overlay controller mounted for the mixer.
  - Extend `createMixerDrag` in `control-surface/mixer/drag.mjs` with a `"send-create"` drag mode bound to `.add-send` and send `.slot-insert` buttons, rendering pooled fixed cyan highlight boxes clipped to `.mixer` and calling `actions.createSend` on drop.
  - *Tradeoffs:* Adds one small, focused module; keeps `view.mjs` manageable; shares `drag.mjs`'s pointer-capture, threshold, click-swallowing, and `data-dragging` lifecycle; enables fast Node unit tests for geometry, cap merging, and cycle checks.
- **Approach 2: Inline routing overlay and separate `+` drag handler inside `control-surface/mixer/view.mjs` (Rejected).**
  - *Tradeoffs:* Avoids touching `drag.mjs` or adding a file, but bloats `view.mjs` (already 1,256 lines), duplicates pointer-capture/dragging/clipping machinery, and makes pure geometry and eligibility logic harder to unit-test.

## Detailed Design

### 1. Sidechain Icon & Send/FX Row Visuals

#### Sidechain Icon
- Add a dedicated `"sidechain"` icon glyph to `control-surface/ui/dom.mjs` (inline SVG path fallback; optional SVG asset if added to `assets/`). Design it to read clearly at 12–14px (e.g., an incoming bent/branched signal arrow glyph distinct from `link` and `lightning`).

#### Send Rows (`.send-row`)
- **Left enable toggle (`.send-enable`):**
  - Regular sends (`chain`, `output`): circular dot (`12×12px`), `background: var(--accent)` when enabled; `background: transparent; border: 1px solid var(--muted)` when disabled. Hover brightens active dot similarly to `.effect-dot`. No longer uses `--track-color`.
  - Sidechain sends (`s.identity.dest.kind === "sidechain"`): render the `sidechain` SVG icon inside `.send-enable` (transparent background, no circular border/fill) colored `var(--accent)` when enabled and `var(--muted)` when disabled.
  - Both variants remain `<button>` controls bound via `bindBypass`, preserving click, keyboard, touch, and vertical drag-paint toggling.
- **Right-half send-level fill:**
  - Compute normalized fill fraction via pure helper `sendLevelFillFraction(levelDb)`: linear across `-60 dB` → `0` and `0 dB` → `1`, clamped to `[0, 1]` (so `0 dB` through `+6 dB` fills 100%, and `-60 dB` / `-∞` fills 0%).
  - Render a CSS custom property `--send-fill` (percentage `0%`–`100%`) on `.send-row` (or dedicated `.send-level-fill` background layer spanning the right 50% of `.send-row`, `left: 50%; right: 0; top: 0; bottom: 0; pointer-events: none`).
  - Fill bar is **always visible** (subtle translucent `var(--accent)` tint filling left-to-right from `50%` toward `100%` of the row; muted/dimmed when the send is disabled).
  - Updating the level during pointer drag, keyboard arrows, or inline number commit updates `--send-fill` immediately in lockstep with the text readout.
  - Hovering the right half of `.send-row` (existing `.level-hover`), focusing `.send-level`, dragging `.send-level`, or editing `.send-level-input` shows the numeric dB text over the right half with a transparent/translucent background so the live fill bar remains visible behind the readout.

#### FX Rows (`.effect-row`)
- Keep `.effect-dot` using `--track-color` (solid when active, gray outline when bypassed) and offline styling unchanged.
- For any effect where `effectAcceptsSidechain(effect, raw)` is true (and not offline, or muted when offline), render a non-interactive `<span class="effect-sidechain" aria-hidden="true">` with the `sidechain` icon at the right edge of `.effect-row` (after `.effect-name`, `flex: none`).
  - Class `.connected` when at least one **enabled** send in the host state targets `dest.kind === "sidechain"` and `dest.instance === effect.identity.instance` → colored `var(--accent)`.
  - Otherwise (capable, but no enabled sidechain send connected) → colored `var(--muted)` at reduced opacity so capable targets are identifiable without visual noise.
  - Note: Mark `.effect-row` with `data-effect-instance="<numericInstance>"` and `data-effect-uuid="<effect.instance>"` and `data-has-sidechain="true|false"` so both hover routing and drag-to-send can resolve DOM targets directly without guessing from names.
  - Mark `.send-row` with `data-send-id="<s.discriminator>"` and `.channel-input` with `data-channel="<c.id>"` for direct lookup.

### 2. Hover Routing Arrow Overlay (`control-surface/mixer/routing.mjs`)

#### Hover Triggers & Resolved Connections
The overlay reacts to pointer hover (and clears on pointer leave, mixer re-render, or while dragging) on three mixer targets:
1. **Hover `.send-row`:**
   - If `s.identity.dest.kind === "chain"`: resolve target `.channel-input` for `s.targetChannelId` (if channel is visible in the mixer). Draw 1 arrow: `[source send row] → [target channel input]`.
   - If `s.identity.dest.kind === "sidechain"`: resolve target `.effect-row` matching `s.identity.dest.instance` (if its owning channel is visible). Draw 1 arrow: `[source send row] → [target effect row]`.
   - If `s.identity.dest.kind === "output"`: draw nothing.
2. **Hover `.channel-input` (for channel `T`):**
   - Collect every visible channel's sends where `s.identity.dest.kind === "chain"` and `s.targetChannelId === T.id`.
   - For each, draw `[source send row] → [T's .channel-input]`.
3. **Hover `.effect-row` (for effect instance `E`):**
   - Collect every visible channel's sends where `s.identity.dest.kind === "sidechain"` and `s.identity.dest.instance === E.identity.instance`.
   - For each, draw `[source send row] → [E's .effect-row]`.

> **Design call (builder note):** Include disabled sends when hovering a send/input/FX so users can still inspect muted/disabled routes, rendering disabled routes slightly more transparent or dashed to distinguish them from active routes.

#### Endpoint Edge Selection & Cubic Geometry
Let `srcRect` be the source `.send-row` bounding rect and `dstRect` be the destination `.channel-input` or `.effect-row` bounding rect (all in viewport coordinates, scaled by `scale = surfaceScale(root)` for stroke/head dimensions):
- **Relative horizontal placement:**
  - Compare `srcCenterX = (srcRect.left + srcRect.right) / 2` and `dstCenterX = (dstRect.left + dstRect.right) / 2`.
  - If `dstCenterX > srcCenterX + 1`: exit `srcRect.right`, enter `dstRect.left` (arrival side = `"left"`).
  - If `dstCenterX < srcCenterX - 1`: exit `srcRect.left`, enter `dstRect.right` (arrival side = `"right"`).
  - Same-column (e.g., same-track sidechain where `|dstCenterX - srcCenterX| <= 1`): exit `srcRect.left` and enter `dstRect.left` (or right edge if at the far left of the mixer viewport) using a C-shaped cubic curve whose both control points extend outward horizontally so both end derivatives remain strictly horizontal.
- **Horizontal-derivative cubic Bézier:**
  - From start point `(x1, y1)` with exit direction `dir1 ∈ {+1, -1}` to arrival point `(x2, y2)` with approach direction `dir2 ∈ {-1, +1}` (entering from left means approaching rightward, so control point 2 is to the left of `x2`, i.e. `x2 - handle2`):
  - Compute horizontal handle length `h = clamp(Math.abs(x2 - x1) * 0.5, 40 * scale, 220 * scale)` (and for vertical/same-column curves, `h = clamp(Math.abs(y2 - y1) * 0.35, 36 * scale, 96 * scale)`).
  - `C (x1 + dir1 * h, y1) (x2 - approachDir * h, y2) (x2, y2)`. Because `cy1 === y1` and `cy2 === y2`, the tangent vector at `t = 0` and `t = 1` is strictly horizontal.
- **Thick, large, semi-transparent appearance:**
  - Stroke width ~`6 * scale` to `8 * scale` px, rounded/butt join into the arrowhead base, overall opacity ~`0.52` (disabled sends ~`0.28` or dashed), colored with each source channel's `displayColor` (`--track-color`).
- **Single shared cap for fan-in:**
  - Group all rendered connections by `(targetElementKey, arrivalSide)`.
  - Reserve arrowhead length `headLen` (e.g. `18 * scale` px) and width `headHalfW` (e.g. `11 * scale` px) at the target edge `(tipX, tipY)`.
  - Every stem in the group terminates horizontally at the **arrowhead base center** `(baseX, tipY)` where `baseX = tipX - approachDir * headLen` (with horizontal tangent into the base).
  - Draw **one** triangular/chevron arrowhead cap polygon per `(targetElementKey, arrivalSide)` from `baseX` to `(tipX, tipY)`.
  - Cap color: if all stems in the group share the same source track color (common for single arrow or same-track sends), use that track color; if stems come from different tracks with different colors, render the single cap in a clean blended/neutral accent (e.g., `var(--accent)` or the hovered target's `--track-color` — builder may pick `var(--accent)` for multi-color fan-in so no single source misrepresents the group).
  - Render stems + cap inside a grouped SVG layer with group-level `opacity` (e.g. `0.52`) rather than per-element alpha overlap at the cap junction, avoiding ugly double-alpha seams where stems meet the cap.
- **Off-screen / scrolled-away endpoints & clipping:**
  - Clip the SVG overlay to `.mixer`'s inner visible rectangle (`clientWidth` × `clientHeight` in viewport coordinates) via the SVG container bounds (`position: fixed; left/top/width/height` matching `.mixer`'s visible rect, `overflow: hidden`, `pointer-events: none`).
  - Even if a source strip or destination strip is scrolled horizontally off-screen (outside `.mixer`) or vertically scrolled outside `.fx-list` / `.send-list`, its DOM element still exists in the mixer (visible channels are rendered horizontally in `.mixer`, and effects/sends are in `.fx-content`/`.send-content`). Use the element's bounding rect directly (clamping vertical y only into the strip's `.fx-list` / `.send-list` visible rect if scrolled vertically out of view so the curve points cleanly to the scrolled list edge, while letting horizontal coordinates extend naturally to the real off-screen strip so the SVG viewport clip smoothly cuts the curve at the `.mixer` edge).
  - Update overlay geometry on `.mixer` `scroll`, `.fx-list`/`.send-list` `scroll`, and `ResizeObserver` while a hover target is active; clear immediately when dragging starts or pointer leaves.

### 3. Drag `+` from Send Slot to Patch (`drag.mjs`, `actions.mjs`, `adapter.mjs`, `routing.mjs`)

#### Eligibility & Cycle/Feedback-Loop Detection (`routing.mjs`)
Implement pure function `canAddSendRoute(state, sourceChannelId, target)`:
- `target` is either `{ kind: "chain", channelId }` or `{ kind: "sidechain", channelId, effectInstance }` (where `effectInstance` is the numeric `identity.instance`).
- Reject if `!state.ready` or source/target channel is missing.
- For `kind === "chain"`:
  - Reject if `target.channelId === sourceChannelId` (no self-send).
  - Reject if source already has a send with `s.identity.dest.kind === "chain"` and `s.targetChannelId === target.channelId` (duplicate).
  - Reject if `target.channelId` can already reach `sourceChannelId` in the directed routing graph (see below).
- For `kind === "sidechain"`:
  - Find the target effect in `targetChannel.effects` by `identity.instance === target.effectInstance`.
  - Reject if effect is missing, `effect.offline`, or `!effectAcceptsSidechain(effect, state.raw)`.
  - Reject if source already has a send with `s.identity.dest.kind === "sidechain"` and `s.identity.dest.instance === target.effectInstance` (duplicate).
  - Reject if `target.channelId === sourceChannelId` or `target.channelId` can already reach `sourceChannelId` in the directed routing graph (sidechain feed into a channel creates an audio dependency from source → targetChannel, so any path `targetChannel →* sourceChannel` is a feedback loop; host rejects feedback loops).
- **Directed routing graph reachability:**
  - Nodes are channel UUIDs.
  - For every channel `u` and every send `s` in `u.sends` (regardless of `enabled`, matching Audcore's static graph cycle check):
    - If `s.identity.dest.kind === "chain"`, add edge `u.id → s.targetChannelId`.
    - If `s.identity.dest.kind === "sidechain"`, resolve the channel `v` owning `s.identity.dest.instance`, and add edge `u.id → v.id`.
  - BFS/DFS from `target.channelId` to check whether `sourceChannelId` is reachable. If reachable, reject.

#### Gesture & Hit-Testing (`drag.mjs`)
- Bind `"send-create"` drag payloads on:
  - Every empty send slot's `.add-send` button (passing `{ kind: "send-create", channel: c.id, slot, leading, order: sendOrder, epoch, generation }`).
  - Every send row's seam-insert `.slot-insert` button inside `.send-list` (passing the same insertion payload with `kind: "send-create"`).
- **Click vs. Drag separation:**
  - Pointer moves `< 4px` before `pointerup`: drag never activates; existing `onclick` opens native `AddSend` menu at that slot/seam as before.
  - Note: in `view.mjs`, `bindInsert` currently calls `e.preventDefault(); e.stopPropagation();` in `add.onpointerdown`—unify or let `drag.bind` own `onpointerdown` on send `.slot-insert` buttons (keeping `e.preventDefault(); e.stopPropagation();` so window drag is never triggered) while preserving `onclick` when not dragged (using `drag.mjs`'s existing `ignoreUntil` click swallower after an active drag).
- **Cyan highlight overlays during active `"send-create"` drag:**
  - Maintain a lightweight pool of fixed cyan highlight overlay `div`s (`.mixer-send-highlight`, `pointer-events: none`, clipped to `.mixer` / `.fx-list` via `visibleBounds`, styled with cyan border + translucent cyan fill using `--accent` / `#00d4ff` tint).
  - On each `pointermove`, inspect `elementFromPoint(ev.clientX, ev.clientY)`:
    - Find enclosing `.channel-strip` inside `root`. If none, hide all overlays and clear `drop`.
    - Check if pointer is inside that strip's `.fx-list`:
      - **Over `.fx-list`:** Strictly sidechain-only (never falls back to a `chain` track send). Query all `.effect-row` elements in that `.fx-list`, filter to those where `canAddSendRoute(state, payload.channel, { kind: "sidechain", channelId, effectInstance })` is true.
      - If at least one accepting `.effect-row` exists, render a cyan highlight overlay box over **every** accepting `.effect-row` in that `.fx-list` (clipped to the `.fx-list` visible bounds). If the pointer is directly over one of those accepting `.effect-row`s, mark that row's overlay as `.active` (stronger cyan border/fill) and set `drop = { kind: "sidechain", channelId, effectInstance }`. If the pointer is in empty `.fx-list` space or over a non-accepting FX row, keep the highlights visible on all accepting FX rows with `drop = undefined` (releasing there cancels cleanly).
      - If zero accepting `.effect-row`s exist in that `.fx-list`, hide all overlays and set `drop = undefined` (no fallback to `chain` send; normal track sends drop on `.channel-input`, `.send-list`, `.channel-lower`, or `.channel-footer`).
    - **Over `.channel-strip` outside `.fx-list`:**
      - Check `canAddSendRoute(state, payload.channel, { kind: "chain", channelId })`.
      - If accepted, render a single cyan highlight box covering the `.channel-strip` (clipped to `.mixer` visible bounds) and set `drop = { kind: "chain", channelId }`.
      - If rejected (self, duplicate, or feedback loop), hide overlays and set `drop = undefined`.
  - Clean up all highlight overlays immediately on `pointerup`, `pointercancel`, `lostpointercapture`, `blur`, `pagehide`, or `dispose`.

#### Host Bridge & Action Execution (`adapter.mjs`, `actions.mjs`, `preview-bridge.mjs`)
- **`adapter.mjs`:**
  - Add `addSend(channelId, target)`:
    - Resolves `c = this.channelTarget(channelId)`.
    - Formats `targetId`:
      - If `target.kind === "chain"`: resolves `dest = this.channelTarget(target.channelId)` and builds `` `chain:${dest.identity.id}` ``.
      - If `target.kind === "sidechain"`: validates target channel/effect exists and builds `` `sidechain:${effect.identity.instance}` ``.
    - Calls `bridge.channel.addSend(c.identity.id, targetId, c.identity)`.
- **`actions.mjs`:**
  - Extend `mutationTools(edit)` to wrap `adapter.addSend` with `rack(channel, "sends", "add", null, undefined, () => host.addSend(channel, target), false)` (not a picker, direct native command).
  - Add `actions.createSend(payload, drop, edit)` (wrapped in `runHistoryEdit` by `view.mjs`):
    - Checks lease (`epoch`, `generation`), validates `before` send order matches `payload.order`, preflights `planSlotDrop` with `{ copy: true, insert: "after", direction: -1 }` (matching `actions.insert` for sends).
    - Calls `await adapter.addSend(source.id, drop)`.
    - Confirms the single newly added send discriminator, moves it via `adapter.moveSend` if `plan.index !== fresh.indexOf(added[0])` (separating native group with `await edit?.closeNativeGroup()` if needed, matching `actions.insert`), and commits `plan.slots` via `editProject` + `reconcileMixer`.
- **`tools/preview-bridge.mjs`:**
  - Implement `bridge.channel.addSend(id, targetId, expectedChannel)` in the preview mock: parses `"chain:<n>"` and `"sidechain:<inst>"`, checks channel identity, duplicates, sidechain support, and feedback loops, appends the new send with a fresh UUID, checkpoints history, and emits a `"patch"` event so browser QA and Playwright tests exercise the full flow.

## What's Left to the Builder

- Exact SVG path geometry constants (stroke width, arrowhead length/angle, opacity values, curve handle clamp bounds) and cyan highlight CSS styling within the dark/light theme system.
- Exact SVG path for the `sidechain` icon (crisp at 12–14px, matching the stroke weight of existing inline icons in `ui/dom.mjs`).
- Exact DOM structure of the send-level fill bar (CSS linear-gradient vs. absolute child element) so long send names, `.level-hover`, focus outlines, and `.send-level-input` stay clean at all zoom scales.
- Exact event wiring for keeping the hover routing overlay synced across horizontal/vertical scrolling and resizes without triggering full mixer re-renders.

## Verification Plan

- **Unit tests (`tests/`):**
  - `sendLevelFillFraction`: `-60 dB` → `0`, `-30 dB` → `0.5`, `0 dB` → `1`, `+6 dB` → `1`, `< -60 dB` → `0`.
  - `canAddSendRoute`: rejects self-send, duplicate chain send, duplicate sidechain send, offline FX, non-sidechain FX, direct 2-node cycle (`A→B`, reject `B→A`), transitive cycle (`A→B→C`, reject `C→A`), and sidechain-induced cycle (`A→B.fx`, reject `B→A`); accepts valid chain and sidechain routes.
  - `buildRoutingGeometry`: verifies left/right edge selection for L→R, R→L, and same-column routes; verifies horizontal end derivatives (`cy1 === y1`, `cy2 === y2`); verifies fan-in produces exactly 1 cap per `(target, arrivalSide)` and 2 caps if sends arrive from both left and right.
  - `actions.createSend` & `adapter.addSend`: verifies `"chain:<id>"` and `"sidechain:<instance>"` wire arguments, exact slot/seam placement with directional push, and single Undo/Redo history entry.
- **Browser / Playwright QA:**
  - Preview and native verification covering: hover arrow on send, input, and sidechain FX; single merged cap on multi-send input; send-level fill bar at various dB values + live update during drag; blue/gray dot and sidechain icon states; FX right-side sidechain icon (connected vs. idle); dragging `.add-send` and send `.slot-insert` over valid tracks (cyan track box), over `.fx-list` (cyan boxes on all accepting sidechain FX rows), over invalid/cycle tracks (no box), stationary click still opening `AddSend`, and drop creating + placing the send in the exact slot with Undo/Redo.
