# Top toolbar and direct slot editing verification

Verified2026-11-15, source/test package1.9.0 against the supplied audcore4110 disposable copy. This records the1.9 UI work. The completed [1.10 embedded storage integration](embedded-project-and-polish.md) supersedes the earlier provisional storage status.

## Behavior

The native toolbar runs across the top. Audcore menu, native New/Open/Save/Undo/Redo, Add/transport, control-surface visibility and track visibility occupy the left. Sample rate, buffer frames, latency, settings and close stay on the right. Narrow windows scroll only the left action group. The track list changes native visibility. Panel visibility is remembered, defaults to shown, and releases dock space while hidden.

Layout is in the panel header's top-right corner, with spacing around Edit and a direct independent50–200% scale dropdown. Normal headers wrap when needed; very narrow headers scroll the control group while retaining Layout. The smallest120×100 floating panel at200% surface scale remains usable.

Blank floating panel/header/grid dragging moves the internal panel. Docked/fullscreen blank dragging invokes native window movement. Controls and scrollbars are excluded. Resizing a key repacks neighbors live from draft spans, commits once on release and restores the original spans on cancellation.

Alt+click on FX/send rows removes the guarded native instance/route. It does not open an editor/selector, toggle bypass or drag the send level. Dead display references disappear after native history changes too; macro targets are preserved. Only touching neighbors close the deleted gap, stopping at an intentional empty slot. FX pulls following cells upward; sends mirror this downward.

Occupied insertion pushes only the contiguous run: FX downward, sends upward. The dragged source cell becomes empty. Its own edge is a no-op; the next FX top or preceding send bottom produces the distinct adjacent-slot push. Hover remains one fixed cue without changing row geometry. Crossed plugin order invokes native move; cross-track FX copy remains supported.

## Checks

- Unit suite110/110, including bounded128-slot pushes, both deletion directions, native identity guards, failed/stale removal, native redo cleanup and send replacement after immediate host compaction.
- New browser harness7/7 groups: toolbar commands/geometry/visibility reload, local layout/independent scale, floating versus docked blank gestures, live reflow/cancel, Alt deletion, adjacent pushes, and the tiny high-scale panel.
- Existing preview, mixer, mixer-feedback, refinement, refinement-review, sidebar/gesture, native-reliability and theme/shortcut regression groups passed after replacing superseded vertical-sidebar assertions.
- Actual native4110: adjacent FX/send pushes, Alt FX/send removal, toolbar native Undo/Redo, internal blank drag and live grid reflow passed. Tests used the already-inputless and unrouted channel9, with temporary limiter copies and silent sends. All original native channel records were restored exactly and the original six-button surface was restored. Status remained empty.

Native acceptance exposed an FX missing row after Redo. A failing reconciliation test now covers it. Automatic compaction also exposed a send-replacement collision under immediate host events; another failing test now ensures the original slot/gaps and neighboring routes survive replacement. A high-scale tiny-panel regression exposed excessive header wrapping; the narrow control strip now scrolls horizontally instead.


## Independent review

One fresh read-only review by gpt-6-astra found a pending-copy/deletion race, gap loss across native Undo/Redo, and narrow toolbar scroll reset. Each received a reproducing failing test and a fix in one pass; unit110/110 and browser7/7 pass. Returning native identities now restore their previous display cell from bounded placement metadata, and completed asynchronous drops reconcile against live identities. No deferred review findings remain. Final automatic reinstall was blocked by approval review (`blocked by policy`); the verified package is available for manual opening. Earlier1.9 native acceptance remains recorded above.
