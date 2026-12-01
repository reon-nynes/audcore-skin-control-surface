---
version: "1.12.0"
name: Audcore Control Surface
description: Audcore mixer with a paged, programmable scene panel.
colors:
  primary: "#38b9ec"
  background: "#191919"
  surface: "#222222"
  raised: "#2c2c2c"
  border: "#3d3d3d"
  text: "#e0e5e8"
  muted: "#93999e"
  warning: "#f3ad50"
  danger: "#ef8585"
  zen: "#4cc38a"
typography:
  sans:
    fontFamily: "Segoe UI, Microsoft YaHei, sans-serif"
  mono:
    fontFamily: "Consolas, monospace"
rounded:
  DEFAULT: "4px"
  sm: "2px"
spacing:
  control: "6px"
  panel: "10px"
components:
  button: { rounded: "4px" }
  channel: { width: "110px" }
  editor: { width: "360px" }
---

# 声核控制界面设计

控制界面把声核的通道条与用户编排的场景按键放在同一个窗口里。操作时可以同时看到电平、通道状态和当前场景，编辑时可以在调音过程中安排下一次要调用的操作。网页皮肤负责界面、编排和输入映射，声核负责音频引擎、设备、工程文件及原生编辑器。

## 视觉与布局

- **调音台**使用等宽、紧凑的通道条和实际推子。通道色来自宿主 `displayColor`，圆形静音控件保留实心与空心状态，电平轨并列显示 RMS 与峰值。焦点、警告和错误使用可辨认的轮廓、图标或文字。
- **顶部工具栏**左侧是工程、历史、传输和视图操作，右侧是音频读数、专注模式、主题、设置和关闭。窄窗口优先横向滚动左侧操作，保留右侧入口。
- **混音区与面板**共享工作区。场景面板可左右停靠、内部浮动或铺满工作区。面板大小随视口临时裁切，并保留用户设置的尺寸。宿主缩放以 `0.75 × Audcore scale` 渲染窗口内容，面板自己的 50%–200% 缩放用于按键画布。
- **滚动与摆放**由局部容器负责。普通滚轮横向移动调音台，真正溢出的 FX 和发送列表保留纵向滚动，场景网格与编辑器各自处理自己的溢出。拖动空白区时，浮动面板在工作区内移动，停靠和全屏区域可移动宿主窗口。
- **主题与语言**使用 [运行时样式](control-surface/style.css) 的深色、浅色和强制颜色规则。字号、数字对齐和控件密度服务于调音操作。界面随宿主语言切换中文、英文、日文，用户自定义的名称与按键文案按原样渲染。

## 调音台交互

- 效果器与发送保留各自的显示槽位。拖入接缝时，只推移相邻的连续槽位，直到遇到空位。实际链路顺序变化同步到宿主。Alt+单击可删除对应实例或路由，跨通道拖动效果器执行受约束的复制。
- 双击 FX 打开宿主效果器编辑器。发送支持原生目标选择、行内电平编辑和从添加入口拖拽连线。悬停显示普通发送与侧链路由，配色和线型表达路由状态。
- 通道脚注支持宿主设置与重排，通道可见性与宿主同步。混音间隔按通道 UUID 锚定到左右对齐组，可通过底部拖柄调整顺序。
- 专注模式可使用单独的通道控件可见性设置，收起编辑相关入口时尽量保持推子区的屏幕位置与高度。退出时恢复进入前的窗口布局。

实现位于 [mixer/](control-surface/mixer/)、[工具栏](control-surface/ui/shell.mjs) 和 [专注模式窗口布局](control-surface/ui/zen-window.mjs)。

## 场景面板、链接与 MIDI

- 每页定义行列数，按键保留自己的位置与跨度，允许留白。编辑时可拖动或用键盘调整，碰撞优先保留正在操作的按键。支持跨页移动按键。翻页保留已启动的定时操作，切换工程会结束旧工程的待执行操作。
- 单次按键按顺序回放操作。开关按键分别保存开启、关闭动作与记忆状态。编辑器可以手工填写操作，也可以录制宿主公开的主要参数，并设置延时与渐变。编辑器是非模态的，支持 Escape 关闭并还原焦点。
- 链接组支持相对连续量和开关联动。成员使用稳定的宿主身份。组关系在工程中保存，既有声核原生混音链接由界面引导用户在宿主中处理，宿主录音组继续可用。
- MIDI Learn 捕获设备、通道与控件，绑定到混音目标或任意页的场景按键。学习时只采集映射信息。端口恢复后，从下一条收到的消息继续应用映射。

实现位于 [panel/](control-surface/panel/)、[editor/](control-surface/editor/)、[operations/](control-surface/operations/)、[链接组模型](control-surface/project/link-groups.mjs) 和 [midi/](control-surface/midi/)。

## 宿主、工程与历史

- 宿主适配层接收快照、增量和实时电平，并将操作发回声核。通道、FX、发送和参数的 UUID 或稳定 ID 用于执行前校验、工程切换和撤销重做。
- 布局、场景按键、记忆状态、MIDI 映射和引用的 PNG 图标写入 `audcore.document.storage`。数据编码为一个完整的值，在 1 MiB 限额内预留 4096 字节。宿主保存前先刷新皮肤数据，打开或新建工程时重新读取工程命名空间。旧版 `.audctl` 通过导入入口迁移。
- 单次场景触发聚合为一组宿主历史操作。撤销重做协调器在当前会话同步切换状态，按原工程上下文丢弃过期请求。导入失败保留已有场景，异常反馈提供可读提示。

实现位于 [host/](control-surface/host/)、[project/](control-surface/project/) 和 [操作历史](control-surface/operations/history.mjs)。各版本的宿主验证与能力记录见 [验证文档](docs/verification/control-surface.md)。

## 发布预览

预览以深色通道条和右侧场景面板概括布局。左侧的通道色、电平与推子，右侧的分页与不同尺寸的按键，在缩略尺寸下也能辨认。

[preview.svg](assets/preview.svg) 是可编辑源文件，导出的 160 × 120 PNG 供 README 和皮肤清单共用。修改 SVG 后可用 ImageMagick 重新导出。

```sh
magick assets/preview.svg -resize 160x120 -strip PNG24:assets/preview.png
```

根目录 [manifest.json](manifest.json) 维护皮肤身份、入口、预览、许可证和静态发布清单。安装与本地构建步骤见 [README.md](README.md)。
