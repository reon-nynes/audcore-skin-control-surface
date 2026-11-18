# 声核皮肤 Agent 资料包

按路线读取：

- `网页皮肤开发.md`：WebView2 清单、状态订阅、JavaScript 接口、菜单、外观和启动交接。
- `原生皮肤开发.md`：可信进程内 C ABI、生命周期、坐标与状态事件。
- `原生接口.md` 和 `audcore_skin.h`：原生接口声明。
- `minimal-web/`：网页皮肤最简示例，不是完整调音台。

将 minimal-web 目录内的文件压缩为 ZIP，重命名为 `.skin.audcore`，用声核打开并在设置中应用。生产皮肤必须处理快照与增量、身份校验、错误和订阅清理；样例仅显示事件类型。接口在开发中，以实际宿主版本为准。

## Control surface implementation

`control-surface/` contains the control-surface skin. Current build **1.11.0** adds bundled native button undo/redo with remembered toggle latches, a freely positioned sparse tile grid, a Layout-only scale/columns panel, mixer-only spacers with visible bottom grips and adaptive native-style menus, hover FX/send seam insertion, and horizontal wheel routing for ordinary mixer content. Internal scale applies to authored buttons only; panel/header geometry remains on Audcore scale. Spacer movement works both ways across alignment groups, and overflowed FX/send lists keep vertical wheel control. See [current acceptance evidence](docs/verification/surface-history-grid.md). Layout, buttons, remembered states and referenced icons use `audcore.document.storage` in the main project within the documented 1 MiB per-skin limit. Open/Save use native project commands; the legacy `.audctl` import path remains for migration. Run `node --test`, `node tools/serve-preview.mjs` for the explicitly simulated preview, and `./tools/package-skin.ps1 -SourceDirectory "$PWD/control-surface" -Destination "$PWD/artifacts/control-surface.skin.audcore"` to package. No production dependencies or build step are required.

See [verification, native evidence and supported host boundaries](docs/verification/control-surface.md). Live meters, exposed primary parameter recording, host scale and Chinese/English/Japanese language changes are verified. Hardware input/output routing remains available through native controls. The latest [native reliability checks](docs/verification/native-reliability.md) cover channel identity completion, safe send replacement, OS save dialogs, transport and actual recording notices. Earlier [sidebar and window gesture checks](docs/verification/sidebar-and-window-gestures.md) cover the original-style sidebar, FX delay, canonical track/spacer dragging, empty-area window movement and independent panel scale. Earlier [native mixer refinements](docs/verification/native-refinement.md) cover synced visibility, saved spacers and tile-only editing. Earlier [mixer fidelity checks](docs/verification/mixer-fidelity.md) document native selectors, RMS and send editing. The approved design and implementation plan are under `docs/superpowers/`.
