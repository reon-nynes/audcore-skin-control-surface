# Control surface 1.11.0 acceptance

Build: `artifacts/control-surface.skin.audcore`, stable skin ID `control.surface.skin`. Package contains38 production files, all matching source bytes; all module imports resolve and no preview/runtime/test files are included. See [package digest](package.json).

## Delivered behavior

- Each normal or toggle press runs in one native history edit group. Toolbar Undo/Redo and Ctrl+Z/Y/Shift+Z restore the whole bundle. Toggle latch follows history; normal keys have no latch. Ordinary manual control changes do not infer/change a latch. Failed prefixes retain the existing accepted-prefix report and close their native edit group.
- Explicit saved grid coordinates preserve empty cells. In Edit surface, drag a tile to position it, use Alt+arrows as a keyboard alternative, click to open its editor, and resize its bottom-right corner. Overlapping tiles move down live; unrelated saved geometry survives column narrowing. Pointer cancellation and native document replacement cannot commit stale positions.
- The surface header has no name. Layout contains independent scale and columns, with interrupted-draft recovery commands only when necessary. Existing dock/floating handles retain size and position control.
- Mixer Add spacer sits beside Add channel. Six widths:1/6,1/5,1/4,1/3,1/2,1 of the track width. New spacers go at the left group's end. Main-area hover is subtle and drag moves audcore; the bottom grip reorders. A stacked context menu deletes, changes alignment, or changes width. Mixed native ordering of alignment groups resolves the same visible insertion boundary.
- Occupied FX/send row seams reveal an add affordance on hover/focus. The existing native selector provides the new item. Insertion pushes only the connected run to the next gap: FX down, sends up. Cancellation/duplicate sends do nothing. Project, chain order and display slots are guarded across selection and the native move.

## Verification

- Node unit suite: **134/134 passing**. Includes grouped execution failures, repeated toggle presses, intervening native edits, transport-only history, queued Undo/Redo canceled on project replacement/disposal, sparse geometry, interleaved alignment groups and concurrent insertion reorder rejection.
- New rendered browser acceptance: **8 checks passing** — bundled history, ordinary edit click, sparse keyboard and pointer placement, minimal Layout, spacer controls/reordering, FX seam and send seam. [Evidence](surface-history-grid-browser.json).
- Existing top-toolbar/gesture acceptance: **7/7 passing**. Document storage: **3/3 passing**. Document transitions: **6/6 passing**, including synchronously locked old controls, delayed imports, same-name/copied project namespaces and identity completion.
- Real native4110: toggle and push bundles reverted/reapplied together; latches followed history; undoing an intervening manual gain edit retained the latch. All native channel records and transport were restored exactly. [Evidence](surface-history-grid-native-history.json).
- Real native4110: FX/send chain insertion index and bounded display-slot pushes passed. To automate the data path, guarded native copy/add supplied the selected item in place of a manual OS picker selection. Actual native moves and cleanup ran against an empty, inputless QA channel. All original channel records and transport were restored exactly. [Evidence](surface-history-grid-native-seams.json).
- Final installed skin: all38 installed production files match current source; native main module digest matches, status is empty, recovery indicators0, and the user's original one-button surface is restored. [Evidence](surface-history-grid-native-final.json).
- Formatting and diff whitespace checks pass. Strict UI audit has0 findings. DESIGN lint has0 errors and the same6 pre-existing mirrored-token warnings.

## Native API boundaries and decisions

4110 does not expose a native history cursor, and `document.storage` writes are not native undo entries. Latch associations therefore live alongside the current native history session; the saved latch remains part of the embedded project. The coordinator recognizes actual native graph-restoration patches and does not toggle from manual parameter values. Native project changes invalidate pending requests before they can reach another project's history.

The user said “seam between fx and send”; this implementation treats that as seams between FX rows and between send rows, consistent with the requested connected-slot push. Track drags retain native alignment; native track settings change alignment. Spacer drag can move between alignment groups, and its context menu can set alignment directly.

One final review was completed across two reviewers after the first model hit its usage limit. Five Important issues were reproduced and fixed with failing-then-passing regression tests. No Critical or deferred Minor findings remain. [Decision and verification ledger](surface-history-grid-progress.md).
