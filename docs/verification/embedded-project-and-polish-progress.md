# SDD ledger — plan: docs/superpowers/plans/2026-11-15-embedded-project-and-polish.md

Base: 68223f4. Existing isolated feature branch retained.

Pre-flight: Task 1 produces document commands consumed by Task 2 sidebar/shortcut UI and Task 3 native acceptance. Visual rendering otherwise independent.

Ruling: Embed the surface and icons in the main project, superseding standalone .audctl authority — user explicitly chose this after the 4110 storage probe — legacy files require explicit import.
Ruling: Defer final storage contract and storage acceptance until the user's new API document arrives (2026-11-15 steering); continue the other requirements now — avoids shipping a guessed persistence contract — current storage prototype may need adaptation.
Ruling: Keep content-addressed chunks until the final storage contract is known — manifest-last writes retain the previously committed surface on failure — retained unreferenced chunks can grow the native project, so this prototype is not yet accepted for release.
Ruling: Trim leading send-slot padding while retaining internal/trailing gaps — sends are bottom anchored and filler padding must not become saved scrollable content — leading blank slots in old files are normalized.
Ruling: A blocked overwrite of an existing owned test file was not retried; use a newly named embedded-storage-acceptance.audcore instead — preserves the existing file — acceptance uses a different filename.

Task 1: in progress, awaiting replacement API documentation. Current prototype unit tests: chunking and integrity RED (missing module) -> GREEN; native command ordering RED (missing module) -> GREEN. Audcore 4110 experiment confirms document.storage contents occur inside the owned native project payload. Native Ctrl+S in the old skin did not save, confirming explicit shortcut handling is needed.

Task 2: in progress. Browser tests reproduced send label truncation despite invisible level: a later duplicate CSS selector forced half width in all states. Removed that selector and set full-width base label. The right-half pointer class now alone reserves the level area. Splitter scrollbars came from unsaved filler slots contributing intrinsic height; required saved content and clipped virtual filler now occupy separate containers. Routing flex sizing prevents lower controls overlapping the footer. New browser groups 6/6 GREEN: save/open/new workflow in preview, splitter/no-overflow, send hover, theme/icons, notice center, history/performance shortcuts. Preview history stubs were added because those methods were missing from the simulation.

Task 2 native evidence: actual4110 WebView dark/light changes, full-width send label and splitter overflow acceptance passed; native Ctrl+S changed the owned acceptance project's timestamp after asynchronous native disk completion. Captured and migrated the CURRENT six-button surface before testing. Browser groups now cover text undo isolation and held-key suppression. Unit100/100, strict audit0 findings, formatting clean. DESIGN lint0 errors and6 pre-existing mirrored CSS token warnings. Archive37 production files, imports resolve and bytes match source.
Ruling: Commit the native command/storage prototype with the polish because main startup and the native sidebar consume that interface — keep it explicitly provisional rather than claim Task 1 complete — new documentation may require changing the draft before release.
Task 3: partial native polish acceptance only; final storage/project-switch acceptance and single whole-change review deferred until Task 1's API document arrives. No final-release claim.
Task 2: complete (commits 68223f4..162e52a, tests: node --test → ℹ duration_ms 565.7938)
