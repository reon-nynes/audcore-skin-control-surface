# Native mixer refinement verification

Delivery1.5.0, 2026-11-14, disposable audcore0.0.3737 copy. This revision supersedes earlier independent track visibility and horizontal toolbar decisions.

Track visibility follows native hidden state. The Tracks list remains for quick toggling; import/recovery reconciles cached visibility without sending setters. Spacers are saved surface objects, with widths1/6,1/4,1/3,1/2 or1 of a channel. Layout settings position them before a channel UUID or at the end; hidden anchors remain meaningful and missing anchors fall back to the end.

One fixed drag overlay provides one insertion line or an empty-cell tint. Hover does not clone or move content. Occupied insertion consumes the original cell, without accumulating rows. No-op edges are suppressed. Send + remains immediately above the first send. Crossing neighbors still changes native order; moving through gaps remains display-only.

The left vertical sidebar owns application/menu/play/sample-rate/settings/file/layout controls. The panel header owns tile-only editing and direct columns-per-row. Toggle keys show their remembered lamp and On/Off. Track footer click opens native settings, right click retains its menu. Link controls show native group labels. REC uses a compact stroked glyph and a stopping state. Bypass/enable hover lightens the current dot color. Send entry starts and commits with one decimal.

Saved-recording events display the filename and native Show folder action for six seconds. Replacement and expiry are generation guarded; errors stay persistent. The notice was tested with the documented event in the explicit preview. No microphone recording was started automatically for this check.

Evidence:

- 74 Node tests passed, including stable insertion, visibility authority, spacer validation, decimal formatting, notice replacement/expiry and paired visibility recording/replay.
- 28 browser workflow groups passed: six refinement, seven mixer, six feedback, five prior panel/scale/language checks and four review regressions. Browser fixture calls are simulated and excluded from the archive.
- Actual native check: nine equal82.5 CSS-pixel channels at100%, live44.1 kHz rate, actual A1/A3 link codes, nine REC glyphs, native hide/show through the retained track list. All native channel values exactly matched the captured state after restoration. No status/page errors. See [native report](refinement-native.json).
- Import of deliberately stale cached visibility and reload recovery emitted0/0 audio or visibility setters, retained six icons and seven buttons, and restored the user's current surface afterward. See [file report](refinement-files.json).
- Design drift: updated the earlier horizontal-toolbar/fullscreen wording to the explicitly requested sidebar; documented shared visibility and saved notices. Runtime tokens remain CSS-owned. Strict UI audit has0 findings. See [audit](refinement-audit.json).

Run `node --test`; start `node tools/serve-preview.mjs`, then run `tools/verify-refinement.py`, `tools/verify-mixer.py`, `tools/verify-mixer-feedback.py`, `tools/verify-refinement-review.py`, and `tools/verify-preview.py --case all` with Python Playwright and installed Edge. Native file QA uses `tools/verify-host.py` against the disposable WebView2 debugger.

![Mixer in the actual test copy](assets/native-mixer-1.5.png)

The single fresh review found three Important issues and one Minor. The Important issues were reproduced failing, fixed in one pass, and verified with the full suite: saved trailing send gaps, stale panel after column-field blur, and cue clipping inside scaled scrollports. A fourth failing regression exposed an unreachable first send in a long saved gap list; auto margins now keep overflow scrollable. Deferred minor: at the128-slot limit with no leading cell available, Add send can be absent; a separate capacity affordance remains.
