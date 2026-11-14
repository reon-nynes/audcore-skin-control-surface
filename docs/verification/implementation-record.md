# SDD ledger — plan: docs/superpowers/plans/2026-11-14-audcore-control-surface.md

Execution: native, approved by user. Base: 76c9a61. Repository-local identity reon-nynes <reon.nynes@gmail.com>.
Ruling: Initialize Git and use the current fresh checkout on feat/audcore-control-surface — user explicitly requested a new repository; developer prefers current suitable checkout — no concurrent existing branch work is displaced.
Pre-flight: Tasks 1→2/4/6: raw fixtures and identity mappings must precede bridge normalization, replay and mixer; no conflict.
Pre-flight: Tasks 2→3/4/5/6/8: normalized Map state, ready/epoch and reason events are consistent.
Pre-flight: Tasks 3→4/5/6/7/8: Project updater callbacks, absolute operations and assets are consistent.
Pre-flight: Tasks 4→5/8: shared property keys and catalog drive recording and manual editing; consistent.
Pre-flight: Tasks 5/7→8: selected editor list is independent of latch, layout stores desired geometry; consistent.
Pre-flight: Tasks 1–8→9: fixtures and browser simulation do not prove native integration; live evidence remains required.
Ruling: Context7 resolve succeeded but documentation query reached its monthly quota — use official primary documentation as fallback — relevant source dates/API behavior still require runtime confirmation.
Task 1: in progress. Disposable executable and session copied under .runtime/audcore-test; original data untouched.

Task 1: Ruling: Persist channel chain_uuid and effect effect_uuid as normalized IDs, retain numeric locations only at runtime — real host numeric identities are insufficient across replacements — deliberate clones retain their UUID identity.
Task 1: Ruling: Primary parameter and input replay remain unavailable without verified metadata — empty primary and no durable device-option mapping in offline host — these features need another host capability capture; core observable properties proceed.
Task 1: complete (base 76c9a61, actual bridge fixtures, storage transaction and package root verified; desktop screenshot rejected, alternative debugger available).
Task 2: complete (commits 56b4e51..4db181c, tests: node --test tests/host-store.test.mjs tests/startup.test.mjs → ℹ duration_ms 68.9226)
Task 3: complete (commits 4db181c..bb13501, tests: node --test tests/project.test.mjs tests/project-storage.test.mjs → ℹ duration_ms 86.0771)
Task 4: complete (commits bb13501..ec2c16e, tests: node --test tests/operations.test.mjs tests/execution.test.mjs → ℹ duration_ms 76.6295)
Task 5: complete (commits ec2c16e..16848cf, tests: node --test tests/pairing.test.mjs tests/recording.test.mjs → ℹ duration_ms 80.3173)

Task 6: model tests RED→GREEN (2/2), native-like strip view and current-identity menu wrappers implemented.
Task 6: Ruling: Integrated browser verification follows shell composition in Task 8 and native package checks in Task 9 — mounting the final shared UI once avoids maintaining a throwaway component harness — visual defects remain open until then; Task 6 not yet marked complete.

Task 7: pure layout tests RED→GREEN (4/4). Responsive panel modes, pointer/keyboard resizing and background drag implemented; integrated pointer and visual checks pending Task 8/9 under Task 6 ruling.

Task 8: Browser RED: text entered through input events did not persist on blur in the browser backend; switched editor text to input-driven saves and retained focused drafts during host rendering. Browser GREEN: Singing remains after closing editor. Recorded Off=-18 and On=0 confirmed through visible editor values.
Task 7 browser: dock 360→439px, floating moved to (174,76 relative content), resized 459×455, key resized 2×2, fullscreen 960×602, 320×240 fit without scroll confirmed.
Task 8 native: production 1.1.0 installed in disposable app, real bridge and nine strips, no startup error.
Awaiting optional user audio-device connection for live meter/primary metadata; independent verification continues.
Task 6: complete (commits 16848cf..26b1f24, tests: node --test tests/mixer-model.test.mjs → ℹ duration_ms 58.587)
Task 7: complete (commits 3446f79..26b1f24, tests: node --test tests/layout.test.mjs → ℹ duration_ms 56.3854)
Task 8: complete (commits ecdd602..26b1f24, tests: node --test → ℹ duration_ms 197.3906)

Task 8/native: actual On bypass=true/gain=-60 and Off bypass=false/gain=0 exported. Native Import sent zero setters; 6 PNG icons and entire JSON round-tripped, WebView reload recovered them; page errors zero after async meter-disposer fix (RED→GREEN).
Task 9: in progress. Required live meter implementation, primary metadata/native editor capture and durable input options remain unavailable in offline session; no guessed mappings. Native menus/full-window drag and actual app relaunch acceptance pending.
Final review requested on current implementation with these incomplete items disclosed; task 9 will not be marked complete falsely.

Task 9: User connected a live MOTU ASIO device (48 kHz/256f). Captured actual primary map, primary delta events from native effect editor, and meter arrays. Previous primary/meter unavailability is resolved; stable input-device identity remains absent.
Task 9: Verified injected bridge forwards message.meters array and awaits meter subscription. Implemented live meter mapping on -60..+12 dB scale and absolute primary operations pinned to UUID plus parameter ID. Native engine calls and user editor changes captured; regression tests RED→GREEN.
Task 9: Native recording into Off is active for Native editor macro, baseline parameter 0.75, awaiting user adjustment. No app reload while user performs this test.
Task 9: Extra regressions fixed: editing a boolean refreshes its generated opposite; conversion from normal to toggle generates opposite lists; unrecordable observable input changes produce a warning; native float32 matching tolerates 1e-5; editor footer height constrained while moving (browser RED observed bottom 719 vs viewport640, GREEN pending reload).
Final review first dispatch failed before review with account/model usage limit; no review findings were produced. A supported fallback reviewer will be used after current source commit.

Task 9: Live user-editor recording passed. Macro Native editor macro recorded Off normalized≈0.35 and generated On=0.75, preserved initial baseline, no resync/status error; actual .audctl exported to .runtime/native-qa/native-user-macro.audctl. A first QA read raced the queued On-tab render; inspecting exported JSON and parameter IDs confirmed correct data, not an application failure.

Final review: fresh reviewer final_review_available completed against d2edb98 after the first dispatch failed before starting. No Critical findings; six Important findings accepted and fixed in one pass.
Final: fixed failed recovery-read fallback overwriting saved generations — failed recovery read cannot be overwritten by automatic fresh-surface saves RED→GREEN, suite 51/51.
Final: fixed queued mixer faders crossing a revision gap/project epoch — queued fader leases expire on a revision gap even after resync restores matching IDs RED→GREEN, suite 51/51.
Final: fixed transient sidechain/output destination replay — sidechain send resolves its destination UUID and hardware output sends refuse replay RED→GREEN, suite 51/51.
Final: fixed primary cache leakage on runtime effect-instance reuse — reusing an effect runtime instance cannot inherit stale primary metadata RED→GREEN, suite 51/51.
Final: fixed narrow toolbar/panel-header unreachable controls — browser wheel scrolling and Export download RED→GREEN, all five browser workflows pass.
Final: fixed blank icon-only key without an image — configured text fallback browser RED→GREEN, all five browser workflows pass.
Final: minor (deferred): Generated counterparts append after independent rows instead of inserting beside paired neighbors; editor arrows allow explicit reordering.
Final: Ruling: Native menus/focus/fullscreen drag were set aside by the reviewer — user exercised menus/background drag and reported Done; native editor and real app exit/relaunch also passed — no automated desktop pixel/focus assertion is claimed.
Final: Ruling: Hardware input replay and opaque plugin controls were set aside by the reviewer — keep hardware input/output routes native-only and replay only exposed primary metadata because durable device UUID/full plugin metadata is absent — these controls cannot participate in scenario bundles on this host.
Final: Ruling: Offline documentation was stale — replace it with measured live device/primary/meter, file/recovery, language/scale evidence — coverage remains bounded by this executable and test device.
Task 9: User completed final native menu/fullscreen drag check and exited copied app; PID8416 ended. Relaunched PID24164; seven buttons, all button data/latches and asset survived. Package1.2.3 cold start and final1.3.0 update/reload confirmed; no startup errors.
Task 9: Correct native transport monitor observed resync positive control, Import0 audio setters, reload recovery0 setters,6 icon references unchanged, original7-button project restored. Frozen host namespaces were not used for spying.
Task 9: Native global scale1→1.25 produced110→137.5px strips at constant960×640CSS/DPR1.5; original scale restored. Browser2× pointer geometry also passed.
Task 9: Ruling: Follow global host language rather than the original English-only editor copy — user explicitly identified the missing language integration — zh/en/ja are supported, unsupported languages fall back to English without altering user text.
Task 9: Language test RED missing module→GREEN, focused-editor/browser language switch passed; actual native en→ja→zh labels/document language passed and user text stayed unchanged; original zh restored.
Task 9: All development-only modules, tests, runtime assets excluded from the28-file production archive; exact source bytes and digest recorded in docs/verification/package.json.
Task 9: complete (commits 26b1f24..f346afc, tests: node --test → ℹ duration_ms 239.0356)
