# 声核控制界面

在同一个窗口里调音、录音，并用自定义场景按键回放一组混音操作。面板支持分页和 MIDI Learn，适合把直播、排练或录制时反复用到的操作放在手边。

当前源码版本为 **1.12.0**。这是面向 Windows x64 声核的网页皮肤，使用 **Skin API 1.0**。

![控制界面布局预览，左侧是彩色通道条，右侧是场景按键](assets/preview.png)

## 界面与操作

- **调音台**显示通道电平，提供推子、静音、独奏、效果器和发送。悬停可查看发送路由，也可从添加发送的位置拖线建立路由。设备和硬件输入输出仍通过声核原生控件配置。
- **场景面板**可停靠在左侧或右侧，也可浮动或铺满工作区。添加按键后，可手工编排操作，或进入「记录操作」捕获受支持的混音操作。支持单次触发、开关、延时和渐变。
- **分页与 MIDI**适合整理多组场景。可以把 MIDI 控件映射到推子、开关或场景按键。MIDI Learn 需要宿主授予 MIDI 访问权限，已在声核 4413 上验证。见 [MIDI 输入验证](docs/verification/midi-input.md)。
- **链接组与专注模式**可联动推子和开关，并在演出时精简工具栏和通道条。工程已有声核原生混音链接时，按界面提示先解除对应链接，原生录音组可以保留。
- 界面支持中文、英文、日文和深色、浅色主题。场景布局、按键与映射随声核工程保存，旧版 `.audctl` 文件可从界面导入。

## 安装

1. 安装支持网页皮肤的 Windows x64 版声核。见 [声核下载](https://audcore.utae.cn/download/)。
2. 取得 `control-surface.skin.audcore` 安装包。可查看 [GitHub Releases](https://github.com/reon-nynes/audcore-skin-control-surface/releases)，也可按下方步骤从源码打包。
3. 用声核打开安装包，然后在皮肤设置中选择「控制界面」。

官方在线安装包以声核的签名列表为准。

## 从源码生成安装包

使用 Node.js 24。发布清单的 `web-static` 构建固定为 Node.js **24.12.0**。

```sh
git clone https://github.com/reon-nynes/audcore-skin-control-surface.git
cd audcore-skin-control-surface
npm ci
npm test
npm run package:skin
```

生成的安装包位于 `artifacts/control-surface.skin.audcore`。使用 `npm run package:skin -- path/to/name.skin.audcore` 可指定输出路径。打包器按根目录 [manifest.json](manifest.json) 的文件清单生成 ZIP。皮肤在宿主中直接运行 HTML、CSS 和 JavaScript。

## 开发与反馈

运行 `node tools/serve-preview.mjs`，打开终端输出的地址可使用模拟宿主预览。源码位于 [control-surface/](control-surface/)，布局、交互与数据边界见 [DESIGN.md](DESIGN.md)，宿主和浏览器的验证记录见 [验证文档](docs/verification/control-surface.md)。

- [声核官网](https://audcore.utae.cn/) · [声核使用指北](https://audcore.utae.cn/guide/) · [skin-dev](https://audcore.utae.cn/skin-dev/)
- [皮肤开发指引](https://github.com/audcore/audcore-document/blob/main/docs/皮肤开发指引.md) · [构建与发布规范](https://github.com/audcore/audcore-document/blob/main/docs/皮肤发布规范.md)
- [皮肤问题反馈](https://github.com/reon-nynes/audcore-skin-control-surface/issues) · [声核本体问题反馈](https://github.com/audcore/audcore-document/issues)

### 皮肤目录登记信息

以下一行用于提交到 [声核皮肤源码列表](https://github.com/audcore/audcore-document/blob/main/skins.md)。

| ID | 名称 | 类型 | 仓库 |
| --- | --- | --- | --- |
| control.surface.skin | 控制界面 | web | https://github.com/reon-nynes/audcore-skin-control-surface |

## 许可证

本项目的自有代码和原创预览图采用 [GNU GPL v3.0（GPL-3.0-only）](LICENSE)。随附的 Coolicons 图标采用 [MIT 许可证](assets/LICENSE)，来源与文件对应关系见 [图标署名](assets/README.md)。
