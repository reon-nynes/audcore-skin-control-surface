# Sidebar and window gesture verification

Delivery1.6.0, 2026-11-14. Extends [1.5.0 native refinement](native-refinement.md) using the user's three supplied screenshots as visual references. All native checks use the disposable audcore0.0.3737 copy and preserve its current user surface and newly added FX.

The sidebar now follows the original: colored mixer/menu glyph, native Add channel, filled transport icon, compact live sample rate/buffer frames/latency, outline settings and visibility icons. Layout, Import and Export remain icon controls with localized labels/tooltips. Separate minimize/maximize/close buttons were removed to match the original bar; native application menu remains. Sidebar width52 logical pixels; icon/hit dimensions28/40 logical pixels are shared with channel links and panel controls. Existing window scale calibration remains0.75 × host scale.

Positive active FX delay appears under Add effect; it is red at the inclusive10ms threshold. Samples come from current effectInfo and sample rate; bypassed/offline effects and channel FX bypass are excluded. Native screenshot confirms10ms on the music track and0.5ms on the mix track. Sidebar shows actual44.1kHz,256f and14.7ms.

Blank FX/send slots, gaps, spacer bodies and panel backgrounds move the application. Controls, tile buttons, divider/resize handles and scrollbar gutters retain their own gestures. A floating panel's title still moves the panel itself. Spacer bottom handles move the spacer; click or context opens its configuration. Horizontal track/spacer moves resolve one boundary and one cue from either side, including wide gaps before aligned tracks. Reordering spacers makes no native audio change. Track moves preserve native hidden order when visible order is unchanged, and affected spacer anchors are rebased to realize the displayed result.

The user explicitly selected panel scaling independent of audcore's global scale. Layout exposes Surface scale (%) from50–200%; optional panel.scale is saved in .audctl, with100% fallback for older files. Geometry and pointer deltas use panel-local units. A global scale change leaves panel controls and desired physical geometry unchanged; changing panel scale scales its geometry, including saved floating offsets. The dock reserves the correct physical width and every mode clamps to the viewport.

Evidence:

- **83 Node tests passed**, including three hidden-order reproductions first observed failing and156 mixed-item source/boundary invariants across shared, hidden and missing anchors.
- **35 browser workflow groups passed**, including six new interaction groups and a matrix of27 combinations at320×240: global75/100/200%, panel50/100/200%, all three modes. Dock pointer resize at independent125%/global200% preserves the requested physical delta. Keyboard range uses panel-local viewport.
- Native global200% check kept panel icons at21→21 CSS pixels; original global scale restored and native channel arrays unchanged. See [native report](sidebar-native.json).
- Actual native spacer bottom-handle drag moved the saved spacer to the indicated channel boundary with zero audio requests. The original current surface was restored after the check. See [spacer report](sidebar-spacer.json).
- Native import/recovery of independent125% scale with deliberately stale visibility emitted0/0 audio/visibility setters; seven keys and six icons retained; original current surface restored. See [file report](sidebar-files.json).
- One fresh whole-change review found two Important mixed-order bugs, no Critical/Minor. Both were fixed in one regression-tested pass. The prior128-slot send+ limitation remains unchanged and documented in the1.5.0 report.
- Strict UI audit0 findings, formatting passed. DESIGN drift reconciled from the earlier64px toolbar and host-scaled panel to the supplied reference and explicit independent-scale decision; token ownership stays in CSS. DESIGN lint0 errors/six mirrored-token warnings.

Run `node --test`; start `node tools/serve-preview.mjs`, then run Python Playwright helpers `tools/verify-sidebar-gestures.py`, `tools/verify-surface-scale.py`, `tools/verify-mixer.py`, `tools/verify-mixer-feedback.py`, `tools/verify-preview.py --case all`, `tools/verify-refinement.py` and `tools/verify-refinement-review.py`. Browser fixture calls are simulated and excluded from the production archive.

![Actual audcore test copy](assets/native-mixer-1.6.png)
