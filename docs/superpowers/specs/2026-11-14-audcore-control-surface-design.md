# Audcore control surface design

Date: 2026-11-14  
Status: Approved by the user on 2026-11-14, including the paired-default and absolute-value revision. Product implementation not started.

Builder check: initial review and paired-default revision recheck completed; no important unanswered planning questions found.

## Intent

Build a web skin for audcore that makes switching audio scenarios quick and predictable. A user can enable or bypass effects, mute or unmute channels, and apply other supported control changes across the current audcore project with one button press.

The skin owns a separate, portable `.audctl` control-surface project. It references existing audcore channels and effect instances by ID. It does not embed itself into, replace, or automatically apply audio settings when opening an audcore project.

The user approved the second interactive layout study, with the requested divider resizing, adaptive button heights, optional icon hiding, corner-based grid resizing, and removal of explanatory UI text.

## Sources and current environment

- `README.md` and `网页皮肤开发.md` in the workspace are the supplied integration references. They describe a WebView2 skin using the injected `window.audcore` bridge.
- `control-surface/` contains a manifest and a minimal HTML/CSS/module starter. It is not an existing mixer implementation.
- `audcore-3737-portable.exe`, `test.audcore`, and `Audcore-data/` are available for host verification. The native app has not yet been tested for this design.
- The approved visual study is `.superpowers/brainstorm/1166-1794673459/content/control-surface-layout-v2.html`. It is a disposable mockup, not product source, and its action picker and host behavior are illustrative.
- The original user screenshot is copied alongside this document as `assets/audcore-mixer-reference.png`. Its mixer proportions, controls, colors, and spacing are the visual reference; the mockup only approximates them.
- This workspace currently has no Git repository. Keep the specification here without initializing a repository just to commit it.

## Goals

1. Closely reproduce the current audcore mixer interface, removing its link button.
2. Manage channel visibility within `.audctl`, independently of audcore's hidden-channel settings.
3. Align existing effects in explicit display slots that can be empty, without changing audio processing order.
4. Provide one configurable button panel with internal floating, right-docked, and internal fullscreen modes.
5. Support normal buttons and two-state toggle buttons with editable operation lists.
6. Record changes made anywhere in audcore into those same operation lists, to the extent the host exposes observable and replayable state.
7. Import/export self-contained `.audctl` files including icon data, and automatically recover the current local working copy.
8. Adapt to audcore client-area resizing without unnecessary scrolling or unreachable panel controls.

## Non-goals and failure conditions

- No separate desktop window or external companion service; no WebSocket replacement for the real skin bridge.
- No audio engine, plugin DSP, audio-project serialization, or modification of the `.audcore` file format.
- Button operations never insert, delete, duplicate, reorder, or move channels, effects, or sends.
- No timed automation, delays, scripting, conditional branches, or incremental/relative stored changes. Toggle editing generates opposite-list defaults as described below; execution always sends explicit saved values.
- Opening/importing/recovering `.audctl` must not execute button operations or restore saved audio values into audcore.
- Temporary mixer changes must not automatically change a toggle button's remembered position.
- An effect display-slot edit must not move an effect in the native chain.
- Do not claim support for capturing opaque plugin parameters without evidence from the actual host bridge.
- Do not turn the explanatory labels from the mockup into product UI: no “Docked,” “Click a button to…,” toggle count, or “TOGGLE”/“PRESS” captions on buttons.

## Approaches considered

### Selected: web skin with import/export and local recovery

Use the existing web-skin package and bridge. `.audctl` is a self-contained versioned file. Explicit Import and Export controls exchange files. A local working copy restores the last surface after restart.

This approach works with the documented bridge, keeps audcore projects independent, and carries icons with the surface. Export is an explicit user action; browser recovery is not an automatic overwrite of the source file.

### Considered: directly edit a persistent `.audctl` file

Use a browser file handle to open, save, and reopen the same filesystem file. This offers direct Save semantics but depends on WebView2 file-picker support, origin persistence, and file permissions that the supplied skin documentation does not guarantee. A string path in localStorage alone cannot reopen a local file.

The user selected import/export with local recovery rather than this approach or a combined version. Do not add a direct file-handle workflow to the first version.

## Ownership and state model

Keep three state categories separate:

| Category | Source of truth | Persistence |
| --- | --- | --- |
| Audio state: transport, channel controls, effect values, sends | Current audcore snapshot plus ordered changes | Audcore owns it; `.audctl` only stores explicitly authored operation targets |
| Surface configuration: visibility, display slots, button definitions, layout | `.audctl` working model | Exported `.audctl` and local recovery |
| Surface session state: toggle positions, selected panel mode, per-mode geometry | `.audctl` working model | Exported `.audctl` and local recovery |

Host state always drives the live mixer. Command success is not a substitute for the host's subsequent state notification.

For a fresh surface, initialize channel visibility from the current audcore visibility and effect displays from the current chain. Existing effects and channels initially show their actual current on/off values. Once the surface owns a visibility override, later host visibility changes do not overwrite it. Newly discovered channel IDs inherit the host's current visibility; missing IDs retain their saved configuration for possible return.

Newly authored operation rows take the relevant current host value as their default. Their creation does not change audio state. For a new toggle with configured lists and no saved position, the proposed initialization rule is: use On if its nonempty On list matches live values; otherwise Off if its nonempty Off list matches; otherwise start Off. Once established, the position is remembered and no longer inferred from audio state. The unmatched-case default is a builder call for user review.

## Mixer surface

### Fidelity and controls

Use the supplied screenshot and the actual native app to reproduce track widths, input labels, effect and send rows, fader geometry, meter placement, gain typography, channel colors, recording controls, shortcut control, and channel footer. Do not retain the mockup's numeric gain input or placeholder glyphs just because they were convenient for demonstration.

Remove the link button. Existing host linking behavior is not changed merely by hiding its UI.

Read channel colors from `displayColor` and device labels from host state. The lower mixer rows must be rendered according to the actual host's sends/routing data; the mockup's sample rows are not a definition of that schema.

Use host menus and effect editors for the native interactions where appropriate, with current identities and correct anchors. The surface does not add direct insert/delete/reorder affordances; its effect-slot picker selects existing effects. Host-owned native menus remain host-owned, and any structural change made elsewhere is handled by reconciliation rather than becoming a recorded structural operation.

The mixer may scroll horizontally when visible tracks exceed the available width. Keep channel controls reachable at short heights; effect/send lists can scroll within their area instead of painting over faders.

### Visibility

Provide a track selector that includes all current host channels, including host-hidden channels. Its checkboxes update surface visibility only. Do not implement this by invoking `channel.setHidden`.

Keep the native host order as the initial surface order. Do not change host order. Any future surface-only order editing is outside the first version unless added to the approved design.

### FX display slots

Each visible channel has an ordered array of display cells containing an effect-instance reference or `null`. Empty entries consume the same row height as occupied entries. Assigning an existing effect to a different display cell affects presentation only.

Default placement follows native chain order. Each existing effect appears at most once per channel's slot array. Changing one display slot never changes its target effect's identity. Reconcile new effects into available slots while preserving saved placements, extending the array when necessary. Deleted/missing effects leave their slots unresolved rather than silently binding to another instance or compacting the rows. Editing can clear or reassign unresolved cells.

“Switch effects” means apply bypass/parameter changes to existing instances. It does not replace one plugin instance with another.

## Button panel and responsive grid

There is one panel and one set of buttons. Modes change presentation; they do not create copies with independent button states.

### Right-docked

The panel occupies the right side and reduces the mixer area. Drag the divider to adjust its width continuously. Numeric width and column settings remain available in edit controls. Store the requested dock width; clamp its effective width to the client area and retain access to panel controls. Dock width can be initialized from 1–N mixer-column widths, but divider adjustment is not forced to whole mixer-column increments.

### Floating within audcore

The panel floats over the mixer, with internal position and size. Drag its header to move it and its corner to resize it. Keep the header and mode controls reachable after client-area changes. Preserve the user's desired geometry while clamping the effective displayed rectangle, so a temporary small window need not destroy their preferred layout.

### Fullscreen within audcore

The panel fills the audcore client content area and covers the mixer. It does not request operating-system fullscreen or maximize audcore.

On a left-button press in unused panel background, delegate dragging to `window.startDrag()`. Buttons, form controls, scrollbars, grid resize handles, editor interactions, and mode controls must not initiate host dragging. The mode controls remain accessible so the user can leave fullscreen.

### Grid and sizing

- User specifies the number of grid columns (cells per row), panel width, and each button's column and row span.
- In edit mode, a button's bottom-right handle adjusts both spans, snapping to whole cells. Neighbors reflow without overlap. The same spans can be edited numerically.
- Use stable button ordering and deterministic placement. Row-major packing, as demonstrated in the approved mockup, is the initial builder choice.
- If configured spans exceed the current column count, clamp the effective column span without destroying the saved span.
- Adapt row heights to available panel height. Buttons should fit without scrolling whenever their text can fit.
- When height is constrained, hide icons before introducing scrolling. Text remains legible and can wrap. For an icon-only button, keep its configured text as a compact-mode fallback and accessible name.
- Permit vertical scrolling only when the text and essential controls cannot fit even after icon hiding. Do not truncate text merely to avoid the scrollbar.
- Keep resize handles and span readouts in edit mode. Normal use shows button text/icon and the toggle's state indication, with no type caption or instructional footer.
- Panel position, size, mode, dock width, columns, spans, and toggle positions belong in `.audctl`.

## Button semantics

### Normal button

Every press executes its one ordered operation list, even if the resulting values already match. It does not acquire a persistent active state.

### Toggle button

Store a remembered On/Off position and two editable operation lists. Off → On executes the On list. On → Off executes the Off list. By default, authoring a change in one list also creates a paired change in the other list. Both resulting values are saved explicitly; playback does not calculate an inverse or inspect a previous runtime snapshot.

Temporary state changes anywhere in audcore do not move the button's remembered position, add a mismatch badge, or change which list its next press will run. The user explicitly requested that the toggle ignore those temporary changes.

### Paired defaults and absolute values

When editing or recording a toggle, the selected On/Off tab is the destination list. Recording while On is selected writes observed new values to On; recording while Off is selected writes them to Off. It does not choose a destination based on the button's remembered position.

Automatic opposite-list generation is enabled by default and can be disabled for independently authored lists. It applies to manually added changes and recorded changes:

- For a boolean control, the selected list stores the chosen value and the paired default stores the opposite boolean. For example, recording effect bypass `false` into On produces bypass `true` in Off.
- For faders and other numeric or multi-valued controls, the selected list stores the new absolute value, and the paired default stores the value immediately before authoring/recording that adjustment. For example, moving gain from -12 dB to -3 dB while recording On stores On = -3 dB and Off = -12 dB. Recording the same move into Off stores Off = -3 dB and On = -12 dB.
- Manual authoring uses the live value at the start of authoring that property as its paired baseline. Recording uses the value before the first observed change to that property in the current recording session. Later fader updates refine the selected target without moving this baseline.
- Repeated updates to the same target/property during one recording session update a single absolute-value row, preserving its first-change list position. This also applies when another property changes between updates: the lists represent scenario values, not a timeline of intermediate fader positions.
- When recording targets a property already present in the destination, update its effective row rather than introducing conflicting duplicates. Preserve the existing paired baseline. For newly generated pairs, insert the counterpart at the corresponding relative position in the other list.
- Generated counterparts remain editable. Mark a manually edited counterpart as explicit so later auto-generation does not overwrite it. Preserve pairing/provenance metadata in `.audctl`; its exact representation is a builder choice. Removing an operation also removes its untouched generated counterpart; an explicitly edited counterpart stays independent. Selecting a manual value is an authoring change, not an audio command.

All persisted and recorded changes are absolute assignments: dB gain, normalized parameter value, wet value, explicit boolean, or other concrete target value. Never store “+3 dB,” “decrease,” “invert,” or a delta. The button's remembered state selects the list; operations within the list do not toggle their targets relative to live state. Fader replay must be repeatable even when the live fader was moved between presses.

### Execution rules — proposed builder calls

Use declarative operations with explicit target values. The toggle is the two-list state machine; an individual mute operation means “set mute true/false,” not “invert whatever exists at execution time.”

Preflight the full list against current IDs and supported capabilities before beginning. If an effect/channel cannot be resolved, refuse the whole press and identify the missing target. Never silently bind by name or substitute a similarly positioned effect.

Run operations in list order through one serialized execution queue. Build expected identities from fresh host state for each call, rather than persisting stale `expectedChannel` or `expectedEffect` objects. Re-resolve after earlier operations when host identity snapshots require it. Do not silently drop repeated normal-button presses; queue them. Calculate successive toggle transitions in queue order.

If a command rejects or its target disappears mid-list, stop the remaining operations and report which prefix ran. There is no automatic rollback or retry; the bridge does not document transactional multi-command execution. A toggle commits its new remembered position after all its commands are accepted. On failure it retains its prior position and presents the execution error. Host-driven mixer updates remain authoritative throughout.

## Supported operation catalog

Use one catalog for the manual picker, recorder serialization, validation, and execution. The mockup's short dropdown is not the production catalog.

| Category | Initial operation types | Notes |
| --- | --- | --- |
| Transport | Playing true/false | `transport.setPlaying` |
| Channel | Mute, solo, solo-safe, gain, recording, phase, FX-chain bypass, input selection, name | Use corresponding documented setters and current channel identity; only offer values confirmed supported by the host |
| Existing send | Level, enabled, tap | Resolve an existing send from a verified source/target identity and validated current-list snapshot; never use a persisted bare index as identity |
| Effect | Bypass, wet, primary-parameter normalized value | Target both channel ID and effect instance ID, plus a stable primary-parameter identifier confirmed by the host |

Surface visibility and presentation controls are `.audctl` edits, not operations that mutate host visibility/order. Link controls, project open/save/new, undo/redo, settings windows, window geometry, menus, and effect-editor opening are not replayed macro operations in the first version.

Native send state may not expose durable send IDs. For a unique send, use source channel ID plus target channel ID and the host's identity snapshot. If multiple sends cannot be distinguished durably, disable that target instead of guessing. Resolve current indices only when executing.

If the user resets a parameter in audcore, record the resulting absolute value. Do not persist a reset command that would depend on runtime defaults. A manual “use default value” convenience is possible only when a concrete default value is available and serializes as an absolute setter.

## Button editor and macro recording

Select Edit surface, then select a button to edit its text, embedded icon, display mode, spans, type, and lists. Normal buttons expose one list; toggles expose separate On and Off tabs.

Each list supports manual addition, value editing, deletion, operation ordering, and Record/Stop. Toggle lists default to generating the paired opposite-list operation when a property is authored or recorded. The manual catalog covers all verified supported operations above, not just the sample dropdown.

### Global recording

Recording subscribes to the shared authoritative host store, not just handlers for our own controls. Capture replayable control changes made through this surface, native menus, native effect windows, or other sources that audcore exposes in the state stream. Start from the current state without sending commands. Add or update captured absolute-value operations in the selected list as changes arrive. For toggles, generate paired defaults in the other list using the rules above; normal buttons have no counterpart list.

The recorder does not reconstruct click locations, replay UI gestures, record timing, or claim to know which source caused a state change. Host-side linked changes are captured as the resulting supported value changes. Recording changes the live audcore controls normally; stopping recording does not undo the user's edits.

Ignore meters, loudness frames, timestamps, window geometry, theme, notifications, transport time progression, and other non-command telemetry. Structural changes update the state baseline and target resolution but never create insert/delete/reorder operations. Newly inserted object defaults are not misreported as user-authored control changes.

Use the first observation of each property to establish list order and its pre-change baseline. Subsequent observations of that property in the recording session refine its final absolute value, including high-frequency fader updates and updates separated by other property changes. Preserve the earliest baseline for its generated counterpart. Exact update/debounce tuning is left to the builder; Stop flushes the final observed values. This is a scenario macro, not sample-accurate automation.

Stop and flush on Stop, editor close, switching lists/buttons, `.audctl` import/new, host project replacement, and page teardown. A revision gap pauses recording and execution until resync; do not invent operations by diffing a resync snapshot against a stale state. Show a brief recording interruption message if changes may have been missed.

Use a concise recording indicator and selected destination. When recording begins from fullscreen, the proposed behavior demonstrated by the mockup is to show the mixer by switching to internal floating mode; preserve the prior mode and return to it when recording stops. The editor remains movable so it does not block the control being changed.

### Capability boundary

The supplied documentation promises effect bypass, wet value, and primary parameters, but does not promise arbitrary plugin parameters or presets. Inspect and test the actual host before defining the precise capture coverage.

If a parameter change is exposed with a stable identity and replayable setter, record it. If a change is visible but unsupported, show that it cannot be replayed. If the host emits no observable signal for a plugin-internal change, the skin cannot detect or announce that particular change; show the confirmed recording coverage in the editor's relevant control/help rather than claiming universal capture.

The user's intent is to record any control change. A host capability gap must be reported explicitly after live verification, not silently turned into a narrower promise. Do not modify or reverse-engineer audcore into providing a new public API as an unapproved implementation expansion.

## `.audctl` format and local recovery

### Portable project

Proposed format: versioned UTF-8 JSON, identified by `format: "audctl"` and `version: 1`. File extension `.audctl`. Include a project UUID and display name.

Persist:

- Surface visibility overrides and effect display-slot references, keyed by stable channel/effect IDs.
- Button IDs, text, icon asset references, display choice, type, ordered absolute-value operation lists, paired-default settings/provenance, spans, and remembered toggle positions.
- Panel mode, column count, requested dock width, and per-mode floating geometry.
- Embedded icon assets including MIME type and encoded bytes. No external file paths or network URLs are required to display an imported project's icons.
- Optional display-name metadata for explaining unresolved IDs, without using those names for automatic binding.

Do not serialize the complete audcore snapshot, audio data, plugin binaries/state, session credentials, or stale expected-identity objects. Operation lists necessarily store the control values authored into those lists.

Minimal structural example, with field names left open to final implementation:

```json
{
  "format": "audctl",
  "version": 1,
  "id": "surface-uuid",
  "name": "Streaming",
  "channels": {
    "channel-id": { "visible": true, "fxSlots": [null, "effect-instance-id"] }
  },
  "panel": {
    "mode": "docked",
    "columns": 3,
    "dockWidth": 360,
    "floating": { "x": 24, "y": 24, "width": 360, "height": 400 }
  },
  "buttons": [
    {
      "id": "button-id",
      "text": "Singing",
      "icon": "icon-id",
      "display": "icon-and-text",
      "columnSpan": 2,
      "rowSpan": 1,
      "type": "toggle",
      "state": false,
      "autoGenerateOpposite": true,
      "on": [
        { "kind": "effect.bypass", "channel": "channel-id", "instance": "effect-instance-id", "value": false }
      ],
      "off": [
        { "kind": "effect.bypass", "channel": "channel-id", "instance": "effect-instance-id", "value": true }
      ]
    }
  ],
  "assets": {
    "icon-id": { "mime": "image/png", "encoding": "base64", "data": "embedded-image-bytes" }
  }
}
```

Validate file type/version, dimensions, asset data, references, operation kinds, and values before replacing the working project. Import either succeeds as a whole or leaves the current surface intact. Render imported text as text. Use inert image rendering; exact accepted icon formats, limits, and any normalization to PNG are builder decisions.

### Persistence and interface

Keep Import and Export permanently accessible in the surface chrome, including fullscreen. A compact project menu can provide New surface. New and Import reset editor/recorder state, without altering the host project or audio values.

Use localStorage for the last active surface ID and source filename/display metadata. Do not pretend a browser-selected filename is an accessible absolute path. The user selected explicit import/export, so reopening restores the local working copy rather than reopening the original disk file by path.

Store the full recoverable project, including icon data, in IndexedDB to avoid putting image payloads into localStorage. Debounce ordinary edits, persist completed resize gestures and successful toggle transitions promptly, and do not depend solely on page-unload writes. A failed recovery write produces a brief actionable error while retaining the in-memory project and Export access.

Export serializes the entire current project, including its latest layout and remembered button positions. Import/recovery hydrates surface state and references after obtaining live host state; it never executes operation lists. Saved toggle positions win over current audio values. Missing references remain unresolved and visible for correction.

The host may replace its audio project while the skin remains open. Stop recording/execution, refresh the baseline, and resolve the same `.audctl` references against the new host state. Do not migrate by track name or silently issue commands. The builder must verify how project replacement and durable IDs are actually exposed.

## Implementation shape — proposed builder choices

Extend the existing `control-surface/` package using HTML, CSS, and native JavaScript modules. A component framework is not required for this bounded interface. Keep the disposable mockup separate; recreate production behavior around tested state/model modules instead of retaining its sample arrays and host simulations.

Separate responsibilities into:

1. Host bridge adapter and capability verification.
2. Authoritative host store: one state subscription, revision tracking, reducers, resync, and current identity lookup.
3. Shared operation catalog, target resolver, queue, and recorder.
4. `.audctl` model, validation/migrations, embedded assets, and browser recovery storage.
5. Mixer rendering, slot/visibility editor, responsive button grid, and button editor.

Use a separate disposable meter subscription only when needed. Unsubscribe on teardown. Meet the documented startup-cover handoff: first valid host state, actual interface rendered, then `presentFrame()`; failures use `startupFailed()`.

Retain the current stable skin ID for this project and package assets beneath the manifest into `.skin.audcore`. Dark styling follows the reference and current manifest. Respect the global theme/skin declaration and host scaling rules; do not store an independent theme preference in `.audctl` or apply DPI twice.

## Host discovery required before product implementation

The implementation plan must begin with a small host-compatibility investigation, not assumptions copied from the mockup. Read-only state inspection and disposable test-project interactions should establish:

- Actual snapshot/change schemas, revisions, identity fields, parameter identifiers, bounds, channel colors, send structure, and host project-change signals.
- Whether channel/effect IDs survive save/reopen of the same `.audcore` and how loading another project behaves.
- Coverage of external/native/plugin-editor changes in the state stream, including primary parameters and supported setters.
- Skin installation and developer workflow, browser storage persistence across skin reload/update, file input and export download behavior.
- Real startup, fader/meter behavior, menu anchors/focus, native effect windows, and `window.startDrag()` from fullscreen background.

Prefer the supplied documentation, developer facilities, and publicly exposed runtime bridge. Use the available test project or an isolated copy, preserving the user's live project and audio configuration. If a required capability is missing, document evidence and propose the smallest scope decision before claiming the affected feature works.

## Acceptance criteria

- Native and skin mixer visuals are compared at matching dimensions; layout, controls, meters, colors, and FX/send rows track host state; the link button is absent.
- Surface visibility changes do not change host visibility. Empty FX display slots line up across channels without changing processing order.
- A normal button executes on every press. A toggle alternates its two lists; native temporary edits do not change its remembered position. Toggle authoring defaults to generating an opposite-list boolean or a captured pre-change absolute value, while preserving explicitly customized counterparts.
- All cataloged operations are verified against the host. Missing/stale IDs fail explicitly; no structural setter is reachable through button execution or recording.
- Recording captures supported changes made outside this skin into the selected list, refines one absolute operation per changed property, generates toggle counterparts from stable baselines, excludes telemetry/structural changes, and handles resync/project replacement without fabricated actions. Recorded and manually authored values contain no relative increments; repeated playback reaches the same saved targets.
- All three panel modes work in the real host. Dock divider and button corners resize correctly; layouts fit normal/short heights, hide icons before text overflow, and remain accessible at narrow client sizes.
- Fullscreen blank-area dragging moves audcore; interacting with controls does not.
- `.audctl` export/import round-trips icons, references, visibility, slot gaps, button lists/states, and layout. Import/recovery sends no audio commands.
- Restart restores the local working surface. Source-file path strings are not relied on as file-access permissions.
- Appropriate focused model tests cover revision gaps, recording boundaries, operation resolution/execution, and project serialization. Browser verification covers actual resize, recording, and editor interactions. Live-host verification is separately recorded; passing the browser mockup is not considered integration completion.

## Calls for the user to review

These are proposed implementation choices, not additional requirements attributed to the user:

- Use native JavaScript modules in the existing web-skin starter.
- Use a JSON `.audctl`, with embedded assets, localStorage metadata, and IndexedDB recovery.
- Include both row and column spans, with deterministic row-major packing.
- Initialize an unmatched new toggle as Off; restored toggles always retain their saved position.
- Serialize button execution; preflight targets; stop on error without rollback, and commit a toggle's position only after successful command acceptance.
- Temporarily leave fullscreen for recording and return to the prior mode after Stop.
- Treat effect/send ID resolution and comprehensive plugin recording as host-verified capabilities rather than guarantees from the mockup.

After this document is approved, create the implementation plan. Layout approval alone does not authorize starting product implementation.
