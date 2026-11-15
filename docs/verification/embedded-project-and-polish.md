# Embedded project storage and native acceptance

Verified2026-11-15 against the supplied audcore4110 disposable copy. Current package1.10.0. The updated user-owned `网页皮肤开发.md` is authoritative and was left unchanged/unstaged by this implementation. Topbar and slot behavior is described in [its verification record](top-toolbar-and-slots.md).

## Project integration

Layout, panel visibility/mode/size/independent scale, spacers, FX/send slots, button configurations/latches and referenced PNG icons use `audcore.document.storage` in the main audcore project. A complete version2 JSON envelope replaces one key atomically. There is no separate .audctl save workflow or automatic global recovery import; an explicit legacy importer remains in Layout.

Native New/Open/Save and Ctrl+N/O/S call native document APIs. Accepted surface edits flush eagerly; Save waits for them before native Save, and Open/New load the active namespace afterward. Restoring a surface never executes its remembered audio operations. Missing storage creates a surface from current native track status. Corrupt storage stays untouched and locked; a compatible in-memory mixer fallback shows the current native channels. Native Save can preserve that corrupt value unchanged while saving the main audio project; New/Open or explicit reset/import/recovery can replace/leave it.

The documented quota is1MiB TOTAL per skin per storage area. UTF8 preflight reserves4096 bytes for transport/key overhead. Over-budget edits/imports fail before changing the current surface or committed value. Icons remain embedded, and unused assets are pruned. Unchanged values do not issue another set. Legacy chunks are integrity-checked, migrated by committing the full replacement first, then removed; unrelated keys remain. If a large legacy value lacks coexistence headroom, migration fails safely rather than deleting its only saved copy.

## Project boundaries

Snapshots/name changes and recovery from incomplete native identity synchronously lock surface mutations and establish a read-only destination binding. The destination is loaded even when its revision matches a copied file. An equal content revision cannot prove native namespace identity. Late file/icon work carries a generation guard. Old reads, writes and native operations cannot commit layout changes through the new binding.

Up to5 interrupted drafts are retained in page memory and can be recovered explicitly in Layout, indicated on the layout/visibility controls. They are never applied automatically to another document. This also preserves a pending edit across an ambiguous same-project refresh. Unchosen drafts are not persistent after the skin closes; the oldest beyond5 is evicted. Normal accepted edits flush immediately, and the ordinary close path awaits them.

## Verification

- Unit117/117. Storage browser3/3 and transition browser6/6, including held destination reads, copied revisions, late File.text, corrupt data with different channel UUIDs, and identity repair without a new snapshot.
- Topbar/slot browser7/7, plus existing preview, native-reliability, mixer, feedback, refinement and theme/shortcut regressions.
- One fresh topbar review and one separate fresh storage review by gpt-6-astra. All Important findings received failing-then-passing regressions and fixes in their single fix passes. No deferred review findings remain.
- Actual4110 migrated the current surface from32 prototype keys to one version2 value. Native FX/send adjacent pushes, Alt deletion, toolbar Undo/Redo, internal floating drag and live grid reflow passed in1.10. All original native channel records were restored exactly and the current one-button surface preserved.
- Actual storage API roundtrip and saved-file decompression confirmed the JSON envelope inside the main project. An oversized request was rejected without replacing the previous value; its temporary key was removed from the saved file.
- The final installed main module hash matches source. Creating/removing a silent native channel completed without leaving the UI waiting; all original channels/transport and the current surface were restored. See [channel-ready evidence](storage-native-channel-ready.json).
- A valid16×16 PNG was embedded, native-saved, and reloaded by opening a copied native project. The original project and surface were restored, the temporary icon disappeared from the main file, all channel records and transport matched, and only `surface.v1` remained. See [native interaction evidence](surface110-native.json), [native storage API evidence](storage-native-contract.json) and [native icon/reopen evidence](storage-native-roundtrip.json).

An earlier combined reinstall command was rejected by automatic approval review (`blocked by policy`). A later narrower launch succeeded; the reviewed1.10 package was installed and observed, so that earlier rejection is not an outstanding blocker. Exact OS chooser selection/cancel behavior remains owned by audcore; this run verified native entry-point calls, actual native Save, and project loading through the host's file-open path.
