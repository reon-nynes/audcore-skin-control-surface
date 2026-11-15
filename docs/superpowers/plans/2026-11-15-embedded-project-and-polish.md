# Embedded project and polish implementation

Continue Native in existing feature checkout, base68223f4. Spec: ../specs/2026-11-15-embedded-project-and-polish-design.md.

User supplied the updated 网页皮肤开发.md and explicitly confirmed audcore.document.storage. Resume Task1/3 frome7175e1 after the completed topbar plan. The documented per-skin per-storage TOTAL limit is1MiB; replace the provisional chunk design with one atomic complete value and preflight UTF8 size, reserving4096 bytes for transport/key overhead. Keep legacy chunk reading for migration, remove chunks only after the replacement is committed, and preserve the prior saved value on rejection. The user-owned API document remains unstaged.

## Task 1: Native document storage and commands

- [x] RED→GREEN tests for bounded atomic value roundtrip, atomic failed writes, integrity errors, stale document contexts, native command sequence/cancellation and keyboard mappings.
- [x] Implement storage/session and integrate main lifecycle, Open/Save/shortcuts and legacy import. No surface/audio replay on native load.
- [x] Full unit tests and commit.

## Task 2: Visual and scroll corrections

- [x] Reproduce filler-induced scrollbars while splitting, full-width send text/right-half hover, row highlight, themes, icon/notice placement.
- [x] Fix actual/virtual content separation, live light theme, centered icons/notice and sidebar controls.
- [x] Browser workflows at narrow/normal, scales and both themes; commit.

## Task 3: Audcore4110 native acceptance

- [x] Package1.10.0, verify production archive. Migrate current legacy surface and verify native saved-file embed/reopen, shortcuts and actual resize/theme behavior; no user routing changes.
- [x] One fresh whole-change review, one RED→GREEN fix pass for Important/Critical; document evidence and limits, local commits.

Review focus: project switching during pending writes; corrupt/missing manifests and assets; request size bounds; legacy import versus automatic cross-project recovery; shortcut repeats/text editing; native file action ordering; legacy chunk cleanup and quota failure; all real versus virtual slots/scroll clipping; row hover and level editing; light contrast, fixed center and scale/DPI behavior.
