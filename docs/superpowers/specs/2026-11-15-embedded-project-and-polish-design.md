# Embedded project storage and mixer polish

2026-11-15 steering: user will provide a new API document for storage in audproject. Continue all other requirements now. Existing 4110 storage code is a prototype; final persistence contract, project-switch acceptance and release review remain pending that document.

User superseded separate .audctl/sidecar workflow after confirming audcore4110 exposes document.storage. A saved native file was decompressed and contained the probe under extensions/skin/control.surface.skin; probe removed afterward. Store the complete surface in the main .audcore file through this skin-scoped API. Main Open/Save buttons and Ctrl+O/S invoke native actions. Flush surface storage before native Save; load surface after native Open/New. Retain an explicit legacy .audctl importer in Layout, not a second project workflow. No audio values are replayed during loading.

Use chunked, integrity-checked storage with manifest committed last; individual bridge requests stay below1MiB. Store assets separately by content hash so edits do not rewrite icons. Invalidate pending old-context writes on project switch, disable scenario execution while loading, keep corrupt/unreadable data protected from automatic overwrite. Do not copy another project's local recovery into an empty native document. Native project storage is authoritative; old IndexedDB data is legacy migration only.

Restore Ctrl+N/O/S/Z/Y, Ctrl+Shift+Z and body Space through native APIs; retain text-field editing shortcuts. Ctrl+P opens native performance, Ctrl+W hides console. Buttons use Open folder and Save disk icons. Hide changes to cross; settings cog geometry centered at12,12.

Fix artificial scrollbars by separating required saved FX/send content from clipped virtual empty targets. Splitter movement/resize must not create overflow from filler cells, but true overflowing saved content remains scrollable. Send names remain full-width until right-half level hover/focus/drag/input. FX/send name hover highlights the full row including behind the enable dot, retaining its active/bypass color.

Declare light/dark themes and derive tokens from native appearance.theme; update live without changing user-authored colors. Center the transient recording notice over the client viewport. Preserve independent panel scale and UUID safety. Test with isolated audcore4110 copy; supplied executable and existing project copies remain intact. A prior overwrite attempt was rejected; new acceptance filename is used instead.
