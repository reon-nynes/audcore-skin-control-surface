# Native shortcuts and mixer polish

Verified 2026-11-15 in the isolated supplied audcore4110 copy. Source/test package version1.8.0. This is a test build: the user is preparing a new audproject storage API document, so persistence integration and the final whole-change review are still open.

## Completed polish

- Sidebar Open/Save invoke native document actions and use folder/disk glyphs. The bottom hide control uses a cross. Settings cog is symmetric about its centered hole.
- Ctrl+N/O/S, Ctrl+Z/Y/Shift+Z, Ctrl+P/W and body Space are handled through the corresponding native actions. Input fields retain text undo, held keys do not repeat commands, and Ctrl+S commits a focused field before saving. Native Open completion and project switching will be rechecked against the forthcoming API contract.
- Required saved FX/send slots are separate from clipped unsaved filler slots. Moving the splitter no longer produces scrollbars when saved content fits; genuinely overflowing saved content remains reachable. Lower controls and channel footers retain their hit areas.
- Send names use the whole available width until right-half hover, keyboard level focus or editing. FX/send name hover highlights the whole row behind its enable dot.
- Both manifest themes are supported. Native theme changes update the live CSS tokens. The recording notice stays centered over the client viewport, including320×240.

## Evidence

`node --test`:100/100 passed. `tools/verify-embedded-polish.py`:6/6 groups passed, including text-edit shortcut isolation and repeated-key suppression. Existing preview, mixer, feedback, refinement, refinement-review, sidebar/gesture and native-reliability browser regressions passed after updating assertions for the new native file labels and clipped filler targets.

Actual4110 checks: Ctrl+S changed the owned `embedded-storage-acceptance.audcore` file; Save acknowledges dispatch before the disk write, so acceptance waits for the file timestamp. Both dark and light themes changed live. Send label width and splitter overflow checks passed in the real WebView. Status remained empty. The current six-button legacy surface was captured before installing the test build and explicitly migrated; no audio routing was changed by that migration. Native theme preference was restored to light.

## Pending storage contract

The working decision is to save all surface data and embedded icons in the main project, replacing separate `.audctl` authority. The current4110 experiment showed `document.storage` values inside a decompressed owned native project under this skin's namespace. The draft uses integrity-checked chunks with a manifest committed last, below the bridge's per-request bound. It intentionally retains old unreferenced chunks and has not completed race/failure acceptance; it is not a final storage implementation. Reconcile it with the new API document, test project-switch timing and storage bounds, then complete the single final review before release.

An earlier attempt to overwrite an existing owned test file was rejected by automatic approval review. That overwrite was not retried; the successful checks used a newly named acceptance file.
