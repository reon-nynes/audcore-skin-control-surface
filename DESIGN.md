---
version: alpha
name: Audcore Control Surface
description: Native audcore mixer with an internal scenario button grid.
colors:
  primary: "#38b9ec"
  background: "#191919"
  surface: "#222222"
  raised: "#2c2c2c"
  border: "#3d3d3d"
  text: "#e0e5e8"
  muted: "#93999e"
  warning: "#f3ad50"
  danger: "#ef8585"
typography:
  sans:
    fontFamily: "Segoe UI, Microsoft YaHei, sans-serif"
  mono:
    fontFamily: "Consolas, monospace"
rounded:
  DEFAULT: "4px"
  sm: "2px"
spacing:
  control: "6px"
  panel: "10px"
components:
  button: { rounded: "4px" }
  channel: { width: "110px" }
  editor: { width: "360px" }
---

# Audcore Control Surface Design System

## Overview

The approved [design](docs/superpowers/specs/2026-11-14-audcore-control-surface-design.md) and its native screenshot are the authority. This is a frequently used Windows audio tool. The signature is audcore's equal-width narrow colored channel strips and circular mute control alongside user-defined scenario keys. Preserve this familiar product language. No marketing treatments or decorative headings.

Interface copy follows audcore's global language (Chinese, English or Japanese), including live changes. User-authored button text and names remain verbatim. Native labels and names come from audcore's active locale. No market is inferred from those labels. Windows Segoe UI and Microsoft YaHei render mixed-script controls; Consolas/tabular figures support numeric readouts.

Canonical runtime tokens live in `control-surface/style.css :root`; this file mirrors their accepted values (ownership model B). Component styles reference those variables. Track colors come only from host `displayColor`. No generated theme or external font dependency.

## Colors

Use background for the canvas and native sidebar, surface for strips and panel, raised for FX and keys, border for structure. Text is primary; muted is secondary. Primary denotes active scenario state and focus. Warning and danger carry written status/error context. The manifest supports dark and light; native appearance selects the live token set. Light uses background #e7e9ec, surface #f4f5f6, raised #e0e4e8, border #b4bdc5, text #20262c, muted #5d6872, accent #007ea8, warning #8a5900 and danger #b62f35. User-authored colors remain unchanged. Forced colors use system rendering.

## Typography

Controls 13px/1.4; mixer labels 15px; gain 23px tabular numbers. Button text wraps and stays readable; title attributes expose clipped mixer labels. No display typeface: the native reference determines type.

## Layout

One internal client area with a 52px logical top toolbar (39 CSS px at calibrated 100%). Native New/Open/Save/Undo/Redo follow the audcore icon on the left, then Add/transport and surface/track visibility. Audio readouts, settings and close remain fixed at the right; only left actions scroll horizontally at narrow widths. The calibrated stage scale is 0.75 × audcore scale, so 100% matches the former 75% density. Mixer owns horizontal overflow; FX and sends own their bounded vertical scroll regions. Every channel strip has a fixed 110px logical width (82.5 CSS px at calibrated 100%). Muted strips are darkened; offline FX use a red tint and stop mark. A shared draggable divider separates FX and sends. Send levels appear in the right half on hover/focus/drag, with enable dots matching FX bypass dots. RMS fill and peak markers share the rail. Scenario grid occupies a resizable right dock, internal floating rectangle, or full workspace below the toolbar. Saved desired dimensions survive viewport clamping. Audcore appearance scale applies to the internal #app stage independently of DPI; pointer deltas are converted back to local CSS coordinates. Global scale/language are not saved in .audctl. The control panel has its own independent50–200% scale saved as panel.scale; panel geometry uses local units and the physical panel scale is0.75 × panel.scale, regardless of host scale. Button cells default to 88px high, 6px gutters, user spans. At low heights hide icons first, then scroll only overflowing button text. Editor is a non-modal internal pane, so mixer/native controls remain available during recording. Native selects are accepted for option pickers.

## Elevation & Depth

Flat mixer surfaces with thin dividers. Floating panel and editor use a quiet border and shadow to distinguish overlap. No blur, gradients, or ornamental cards.

## Shapes

Controls use the default 4px radius; FX/send rows and strip footers are square. Mute circles retain native geometry. Focus uses an explicit primary outline.

## Components

Canonical controls/fields/icons live in `ui/dom.mjs`; native select popups retain platform keyboard and popup behavior. `ui/shell.mjs` owns the horizontal native project toolbar, minimal panel Layout popover, mixer spacer menu and track-visibility list. Invalid legacy imports leave the surface intact; interrupted data remains explicitly recoverable. Normal keys queue every press, toggles expose `aria-pressed`; execution errors distinguish accepted prefix and unknown outcomes.

| Capability     | Canonical owner                        | Source of truth         | Allowed variants                          | Verification                                  |
| -------------- | -------------------------------------- | ----------------------- | ----------------------------------------- | --------------------------------------------- |
| Select/Listbox | Native select via ui/dom.mjs           | This contract           | native                                    | browser popup, option selection, keyboard     |
| Form           | editor/model.mjs and project/codec.mjs | Approved design         | labeled controls with inline validation   | editor-model and project tests, browser edits |
| Scrollbar      | style.css                              | Runtime CSS tokens      | bounded panel, FX, send, editor scrollers | browser computed styles and narrow viewport   |
| Toast          | main.mjs showError / #status           | Approved error behavior | persistent dismissible status             | invalid import and recovery tests             |

The button editor is explicitly non-modal, labeled, Escape-closeable, and restores focus; it never traps focus while recording. All input fields have labels. Drag sizing has numeric and keyboard alternatives. FX editors open on double-click; single clicks keep drag gestures available. Native link selection uses openLinkSettings; its context menu uses openLink. Send names open the native destination selector and replace the existing route while preserving level/enabled/tap; route IDs change when the host implements replacement through add/remove. Send value clicks open an inline number field, committed on Enter/blur, canceled on Escape; drags and new operation rows use measured native -60…+6 dB limits. Native menus use measured anchors and current identity. Channel/gap context clicks route to native channel/add-channel menus; Chromium context menus are suppressed. Pointer drags on FX names and send names move display slots; crossing a neighbor reorders the native list. One fixed overlay supplies a tinted box for empty cells or a line for occupied FX/send insertion and track edges, without cloning content or moving rows. No-op boundaries show no cue. Send + stays directly above the first send. Both + rows are valid drop targets. Relative FX/send order follows the current native list while saved empty gaps stay intact. Cross-track FX drag copies the instance. Track footers open native channel settings on click and reorder tracks on drag, preserving hidden identities. Track visibility follows audcore; the quick Tracks list writes native hidden state. Mixer spacers are saved with UUID anchors, alignment and six exact width fractions:1/6,1/5,1/4,1/3,1/2,1. These direct mixer structural operations are excluded from scenario bundles. UI icons are local stroked SVG controls; user icons are inert embedded PNGs. Button text is always a fallback for hidden icons.

Avoid animations during live audio operation. Respect reduced motion. Use no explanatory banners, mode captions, per-key type labels, or mismatch counters. Empty grid has an add action; errors retain written corrective context. Exposed primary parameters are replayable by effect UUID and parameter ID. Hardware input/output routing and opaque plugin controls without durable metadata remain native-only, documented in the editor capability note.

## Do's and Don'ts

- Do preserve native mixer proportions and track colors.
- Do show operational state without adding instructional clutter.
- Restore the native link control and use actual faders.
- Don't infer host identity from names or list positions.

The panel header owns tile-only Edit, Add button and Layout; scale and columns live only in Layout. Toggles show their remembered lamp and On/Off. Link controls show native mute/record group codes. REC uses a compact stroked glyph and shows stopping. ui/notices.mjs owns a dismissible six-second recording-saved notice with the host reveal action; native errors remain persistent.

The native sidebar uses colored mixer, Add channel, filled transport, sample-rate/buffer/latency lines, icon-only layout/import/export, settings and visibility. Shared logical icon/control sizes are28/40px for sidebar, channel link and panel header. Positive active FX latency appears after Add effect, red at10ms and above. Blank mixer slots, gaps and panel backgrounds move the host window, excluding controls and scrollbar gutters. Spacers reorder from a quiet always-visible bottom grip; main areas move the host, and a compact checked context menu owns delete/alignment/width. The menu opens below or above to remain inside the viewport and dismisses like a native menu. Horizontal mixer cues resolve one canonical boundary among tracks/spacers; changing alignment at a shared boundary can preserve the same visible item sequence.

Enabled channel mute controls have a filled center; muted controls retain only the outer ring. Add FX/send controls have compact centered hit areas inside full-width drop slots; blank area on either side still moves the window. Required saved slots can scroll when they exceed available height; unsaved filler slots are clipped and never force scrollbars. Send names use the full available row until right-half hover, keyboard level focus or value editing reserves space. Name hover includes the row background behind the enable dot. Recording completion notices handle the actual host notification shape, stay horizontally centered in the client viewport and expire their reveal action when the host invalidates it.

The top toolbar uses a folder for native Open, a disk for native Save, a symmetric centered settings cog and a bottom cross to hide the console. Ctrl+N/O/S, Ctrl+Z/Y/Shift+Z, Ctrl+P/W and body Space use native document/history/performance/window/transport actions; text fields keep their editing shortcuts and repeated keydown events do not repeat native commands. Surface data and referenced icons use one complete atomic value in audcore.document.storage; enforce UTF8 byte size below the documented1MiB cap, reserve4096 bytes for transport overhead, and retain an explicit legacy .audctl importer. Native Save flushes this value first; native Open/New then load the active namespace without replaying audio changes.


## Direct surface and slot editing (1.9)

Panel Layout belongs at the top right of the panel header. Mode controls are followed by a separated edit button and Add button; Layout is the only surface for columns and independent scale. Remember panel.visible and panel.scale; absent visibility means shown. Below260 logical pixels scroll only the mode/edit/add controls horizontally and keep Layout fixed so the smallest floating panel retains usable body space.

Blank floating panel/header/grid drags move the panel internally. Docked/fullscreen blank drags move audcore. Controls and scrollbar gutters do neither. Corner resize uses draft spans to repack all keys before release; cancel restores the original spans and committed geometry.

Independent panel scale transforms only the authored button canvas, including its tiles, contents, spacing and resize handles; the panel rectangle and header controls inherit Audcore scaling. The button canvas owns its scaled scroll extent. The open Layout popover repositions with a floating panel during movement and resizing, while remaining within the app viewport. Ordinary wheel input over mixer tracks scrolls horizontally; vertically overflowing FX/send lists retain vertical wheel ownership, including at their scroll limits.

Alt+click anywhere in an FX/send row deletes the exact native instance/route, suppressing bypass, editor, send selector and level interactions. Native deletion/redo also removes dead display references; keep macro targets intact. Compact only the touching run into the hole, stopping at the first null: FX pulls following slots upward, sends pull preceding slots downward. Send replacement restores its original display cell and gaps after native cleanup.

Insertion is directional rather than a whole-array splice. FX insertion pushes touching slots downward to the first gap, sends upward. Own-row edges are no-op; the adjacent target edge pushes into that target slot while leaving the old source cell empty. Never add ghost rows while hovering. Actual relative chain-order changes still invoke native move, and cross-track FX drag remains a guarded copy.


## Sparse surface and bundled history (1.11)

The surface header has no authored name. Layout exposes independent button-canvas scale and columns; interrupted-draft recovery actions appear only when needed. Modes, Edit, Add button and Layout stay in the header, with no duplicate scale or columns controls. Dock/floating size and position use their existing drag handles rather than numeric geometry fields. Internal scaling does not resize the panel shell or its header; Audcore scale still controls both. Layout follows a floating panel while it moves or resizes.

Buttons may have saved zero-based row/column coordinates. Blank cells remain blank. Editing a tile by drag or Alt+arrows moves it; a stationary click opens the editor. Live resize and movement prioritize the manipulated tile and push colliding neighbors downward. Unrelated desired spans/positions survive temporary column narrowing. Old packed projects migrate positions only when edited. Edit mode shows a quiet grid; dragging blank floating space still moves the panel and docked/fullscreen blank space moves the host.

Every normal/toggle press uses one native beginEdit/endEdit group, closed on error as well as success. The page-local history coordinator associates the latch with that native transaction; it does not derive latch state from manual parameter values. The top Undo/Redo and Ctrl+Z/Y/Shift+Z route through this coordinator. Push buttons have no latch. Transport/recording state outside native graph history is restored by explicit absolute setters. Native graph-restoration patches also reconcile remembered latch transitions. Queued history requests capture the originating document context before waiting and expire on rebind/disposal. Project storage itself is not undoable in4110; latch associations last for the current live skin session.

Add spacer sits beside Add channel in the native toolbar. Widths are1/6,1/5,1/4,1/3,1/2,1 of the channel width. New spacers append to the left group; a compact native-style context menu deletes, changes alignment or width and auto-positions above or below. Main-area hover uses a minimal tint and drag moves the host; the always-visible bottom grip reorders. Visible grouping uses native alignment even when native ID order interleaves both groups. Track drag keeps its alignment; use native track settings to change alignment. Spacer drops may move between groups in either direction using distinct left/right seam edges, including an alignment-only change at their shared boundary; pointer loss/cancellation clears drag state immediately.

Ordinary wheel input over mixer tracks or non-overflowing list content translates to horizontal mixer movement. FX/send lists retain vertical wheel input only while their own content genuinely overflows, even when already scrolled to an end.

A hover/focus add control occupies no layout height at occupied FX-row seams and send-row seams. It opens the existing native selector, then inserts the selected identity into the seam with directional push to the first gap. Cancellation/duplicate routes do nothing. FX/send order and saved slots are checked before selection and again after the native move; a concurrent edit rejects stale placement. Native selectors remain native; no Chromium menu is exposed.

## Mixer routing visualization and drag-to-send

Hovering any occupied send row, channel input, or FX row renders a fixed SVG overlay clipped to the mixer viewport with thick semi-transparent cubic Bézier arrows (strictly horizontal tangents at both ends) starting at the originating send row and pointing into the destination input or sidechain FX. Endpoints adapt to left/right edges based on relative horizontal position; multiple incoming stems on the same target side merge into a single shared arrowhead cap (`var(--accent)` when source colors differ). Disabled routes draw more faintly with dashed stems; hardware output sends draw no arrow.

Regular sends use light-blue (`var(--accent)`) solid enable dots vs. gray outline rings (`var(--muted)`), independent of `--track-color`. Sidechain sends replace the left dot with a blue/gray inline sidechain icon. FX rows retain `--track-color` bypass dots and show a right-side sidechain icon on sidechain-capable effects (`var(--accent)` when receiving an enabled sidechain send, muted otherwise). Every send row persistently displays a right-half left-to-right fill bar mapped linearly from `-60 dB` (0%) to `0 dB`+ (100%) that updates live during drag/inline edits behind the hovered level readout.

Dragging ≥4px from any empty send `+` or send seam `+` enters send-patch drag mode (stationary clicks still open native `AddSend`). Hovering an accepting track outside `.fx-list` overlays a cyan highlight box on the strip; hovering `.fx-list` strictly highlights all accepting sidechain FX rows (without falling back to a track send) and drops onto the hovered FX via `channel.addSend` with cycle/duplicate rejection and single-step skin Undo/Redo.
