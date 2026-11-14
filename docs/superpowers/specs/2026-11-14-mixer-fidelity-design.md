# Mixer native fidelity correction

2026-11-14. Authorized by the user's detailed correction and follow-up drag clarification. Extends the previously approved control surface.

## Intent and approach

Extend the current dependency-free web skin and its existing adapter, rather than rebuilding or substituting browser menus. The original supplied mixer screenshot is the visual reference. Use the current 75% visual size as the new 100% baseline (effective CSS stage scale = host scale × 0.75). All tracks have a fixed equal width.

Direct mixer interactions can add FX/sends, move/copy FX, reorder sends and tracks; these structural actions remain excluded from scenario-button bundles. FX movement across empty cells is display-only; crossing another FX updates native chain order. Cross-track FX drag copies the instance. Tracks drag by footer, FX by name, sends by left name; pointer gestures must not select text or show browser drag ghosts. Explicit current IDs, source/target racks and epochs guard mutations.

Use native channel/input/effect/send/background menus at measured pointer anchors, suppress Chromium's context menu everywhere else, restore link/link-settings buttons, show always-available add controls, match send enable dots to FX bypass dots, darken muted strips and red-tint offline FX with a stop mark. Show send level in the right half on hover/focus/drag with absolute dB writes. Show distinct RMS fill and peak marker.

Persist send display slots and shared FX/send divider ratio in optional backward-compatible .audctl fields. Dragging a divider updates all tracks; numeric/keyboard alternatives remain available. Names, user text, global locale and all prior file-recovery behavior remain intact.

## Verification

Pure tests pin scale calibration, slot crossings vs gaps, copy insertion, full track ordering including hidden channels, equal identity handling and fresh send indices. Browser checks pin equal widths, context routing/suppression, pointer drags without text selection, splitter persistence, send hover/level/enable, offline/muted styles, RMS/peak, narrow geometry and prior panel workflows. Verify bridge identities and representative mutations in the disposable actual audcore copy. No original project is modified.
