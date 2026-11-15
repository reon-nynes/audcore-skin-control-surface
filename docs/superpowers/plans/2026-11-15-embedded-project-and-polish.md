# Embedded project and polish implementation

Continue Native in existing feature checkout, base68223f4. Spec: ../specs/2026-11-15-embedded-project-and-polish-design.md.

User steering: defer final storage integration until the new audproject storage API document arrives. Task 2 proceeds independently. Task 1 remains provisional and Task 3 storage acceptance/final review remains open.

## Task 1: Native document storage and commands

- [ ] RED→GREEN tests for chunked asset roundtrip, atomic failed writes, integrity errors, stale document contexts, native command sequence/cancellation and keyboard mappings.
- [ ] Implement storage/session and integrate main lifecycle, Open/Save/shortcuts and legacy import. No surface/audio replay on native load.
- [ ] Full unit tests and commit.

## Task 2: Visual and scroll corrections

- [x] Reproduce filler-induced scrollbars while splitting, full-width send text/right-half hover, row highlight, themes, icon/notice placement.
- [x] Fix actual/virtual content separation, live light theme, centered icons/notice and sidebar controls.
- [x] Browser workflows at narrow/normal, scales and both themes; commit.

## Task 3: Audcore4110 native acceptance

- [ ] Package1.8.0, verify production archive. Migrate current legacy surface and verify native saved-file embed/reopen, shortcuts and actual resize/theme behavior; no user routing changes.
- [ ] One fresh whole-change review, one RED→GREEN fix pass for Important/Critical; document evidence and limits, local commits.

Review focus: project switching during pending writes; corrupt/missing manifests and assets; request size bounds; legacy import versus automatic cross-project recovery; shortcut repeats/text editing; native file action ordering; unbounded orphan data; all real versus virtual slots/scroll clipping; row hover and level editing; light contrast, fixed center and scale/DPI behavior.
