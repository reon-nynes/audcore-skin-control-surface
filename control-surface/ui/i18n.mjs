// Host language owns interface copy. User names, button text and assets stay verbatim.
const messages = {
  "Recovery available in Layout": [
    "可在布局设置中恢复未完成的编辑",
    "レイアウトから中断された編集を復元できます",
  ],
  "Waiting for project storage": [
    "正在加载工程控制面板",
    "プロジェクトのサーフェスを読み込み中です",
  ],
  "Recover surface: {name}": [
    "恢复控制面板：{name}",
    "サーフェスを復元：{name}",
  ],
  "Project changed while the file was loading; choose it again": [
    "读取文件期间工程已切换，请重新选择文件",
    "ファイルの読み込み中にプロジェクトが変わりました。もう一度選択してください",
  ],
  "Surface data exceeds audcore's 1 MiB project storage limit. Use smaller or fewer icons.":
    [
      "控制面板数据超出声核工程存储的 1 MiB 上限。请缩小图标或减少图标数量。",
      "サーフェスのデータがAudcoreの1 MiBの保存上限を超えています。アイコンを小さくするか数を減らしてください。",
    ],
  "New project": ["新建工程", "新規プロジェクト"],
  Undo: ["撤销", "元に戻す"],
  Redo: ["重做", "やり直す"],
  "Control surface": ["控制面板", "コントロールサーフェス"],
  "Open project": ["打开工程", "プロジェクトを開く"],
  "Save project": ["保存工程", "プロジェクトを保存"],
  "Import legacy .audctl": ["导入旧版 .audctl", "旧 .audctl を読み込む"],
  "This skin requires audcore 4110 or newer": [
    "此皮肤需要声核 4110 或更新版本",
    "このスキンにはAudcore 4110以降が必要です",
  ],
  "Hide audcore": ["隐藏声核窗口", "Audcoreを隠す"],
  "Save dialog is not available in this browser": [
    "当前浏览器不支持保存对话框",
    "このブラウザーでは保存ダイアログを利用できません",
  ],
  "Surface scale (%)": ["控制面板缩放 (%)", "サーフェスの拡大率 (%)"],
  "Add channel": ["添加轨道", "チャンネルを追加"],
  "Move spacer": ["移动间隔", "スペーサーを移動"],
  "FX delay: {delay}": ["效果器延迟：{delay}", "FXレイテンシー：{delay}"],
  "Configure spacer": ["配置间隔", "スペーサーを設定"],
  "Spacer width": ["间隔宽度", "スペーサーの幅"],
  "Before track": ["放在轨道之前", "このトラックの前"],
  "At end": ["末尾", "末尾"],
  "Remove spacer": ["移除间隔", "スペーサーを削除"],
  "Add spacer": ["添加间隔", "スペーサーを追加"],
  "Columns per row": ["每行列数", "1行の列数"],
  "Sample rate: {rate} kHz": [
    "采样率：{rate} kHz",
    "サンプルレート：{rate} kHz",
  ],
  "Recording saved: {name}": [
    "录音已保存：{name}",
    "録音を保存しました：{name}",
  ],
  "Recording saved": ["录音已保存", "録音を保存しました"],
  "Show folder": ["打开文件夹", "フォルダーを表示"],
  Hidden: ["隐藏", "非表示"],

  "Missing send": ["发送缺失", "センドが見つかりません"],
  "Add effect": ["添加效果器", "エフェクトを追加"],
  "Add send": ["添加发送", "センドを追加"],
  "{name} link": ["{name} 链接", "{name} リンク"],
  "{name} enabled": ["启用 {name}", "{name} を有効化"],
  "{name} send level (dB)": [
    "{name} 发送电平 (dB)",
    "{name} センドレベル (dB)",
  ],
  "{name} RMS level (dBFS)": [
    "{name} RMS 电平 (dBFS)",
    "{name} RMS レベル (dBFS)",
  ],
  "FX and sends divider": ["效果器与发送分隔条", "エフェクトとセンドの境界"],

  "Channel is missing": ["通道缺失", "チャンネルが見つかりません"],
  "Button is missing": ["按钮缺失", "ボタンが見つかりません"],
  "Effect is missing or ambiguous": [
    "效果器缺失或无法唯一确定",
    "エフェクトが見つからないか一意に特定できません",
  ],
  "Send is missing or its route changed": [
    "发送缺失或路由已改变",
    "センドが見つからないかルートが変更されました",
  ],
  "Effect parameter is unavailable or its primary selection changed": [
    "效果器参数不可用或主参数选择已改变",
    "エフェクトのパラメーターが利用できないか選択が変更されました",
  ],
  "Send destination has no stable replay identity; use its native control": [
    "发送目标没有稳定的重放标识，请使用原生控件",
    "センド先に永続的な識別子がありません。ネイティブの操作を使用してください",
  ],
  "Recording stopped: audcore state or project changed": [
    "录制已停止：声核状态或工程已改变",
    "記録を停止しました：Audcore の状態またはプロジェクトが変更されました",
  ],
  "Channel, effect or send structure changed; structural edits were not recorded":
    [
      "通道、效果器或发送结构已改变；未录制结构编辑",
      "チャンネル、エフェクト、センドの構造が変更されました。構造の編集は記録されません",
    ],
  "Some input, display, primary-selection or send changes are not replayable and were not recorded":
    [
      "部分输入、显示、主参数选择或发送变化无法重放，未予录制",
      "一部の入力、表示、主パラメーター選択、センドの変更は再生できないため記録されません",
    ],
  "Audcore project or state changed": [
    "声核工程或状态已改变",
    "Audcore のプロジェクトまたは状態が変更されました",
  ],
  "The .audctl file is not valid JSON": [
    ".audctl 文件不是有效的 JSON",
    ".audctl ファイルは有効な JSON ではありません",
  ],
  "{detail} ({applied}/{total} accepted{unknown})": [
    "{detail}（已接受 {applied}/{total}{unknown}）",
    "{detail}（受付済み {applied}/{total}{unknown}）",
  ],
  ", last command outcome unknown": [
    "，最后一条命令结果未知",
    "、最後のコマンドの結果は不明",
  ],
  Tracks: ["轨道", "トラック"],
  Layout: ["布局", "レイアウト"],
  Import: ["导入", "インポート"],
  Export: ["导出", "エクスポート"],
  Name: ["名称", "名前"],
  "Surface name": ["界面名称", "サーフェス名"],
  Columns: ["列数", "列数"],
  Rows: ["行数", "行数"],
  "Cell height": ["单元格高度", "セルの高さ"],
  "Dock width": ["停靠宽度", "ドックの幅"],
  "Floating width": ["浮动宽度", "フロートの幅"],
  "Floating height": ["浮动高度", "フロートの高さ"],
  "Floating X": ["浮动 X", "フロート X"],
  "Floating Y": ["浮动 Y", "フロート Y"],
  "New surface": ["新建界面", "新規サーフェス"],
  Untitled: ["未命名", "無題"],
  "Close settings": ["关闭设置", "設定を閉じる"],
  "Import surface": ["导入界面", "サーフェスをインポート"],
  "Audcore menu": ["声核菜单", "Audcore メニュー"],
  "Audcore settings": ["声核设置", "Audcore 設定"],
  Play: ["播放", "再生"],
  Pause: ["暂停", "一時停止"],
  "Layout settings": ["布局设置", "レイアウト設定"],
  "Edit surface": ["编辑界面", "サーフェスを編集"],
  "Undo surface edit": ["撤销界面编辑", "サーフェスの編集を元に戻す"],
  Minimize: ["最小化", "最小化"],
  "Maximize or restore": ["最大化或还原", "最大化・元に戻す"],
  "Close audcore window": ["关闭声核窗口", "Audcore ウィンドウを閉じる"],
  "Float panel": ["浮动面板", "パネルをフロート"],
  "Dock right": ["停靠右侧", "右にドック"],
  "Fill window": ["填满窗口", "ウィンドウ全体に表示"],
  "Add button": ["添加按钮", "ボタンを追加"],
  "+ Add button": ["+ 添加按钮", "+ ボタンを追加"],
  Button: ["按钮", "ボタン"],
  "Resize button": ["调整按钮大小", "ボタンのサイズを変更"],
  "Resize {name}. Arrow keys change cells.": [
    "调整 {name} 大小。方向键调整单元格。",
    "{name} のサイズを変更。矢印キーでセル数を変更。",
  ],
  "Panel width": ["面板宽度", "パネルの幅"],
  "Resize floating panel": ["调整浮动面板大小", "フロートパネルのサイズを変更"],
  Value: ["数值", "値"],
  On: ["开启", "オン"],
  Off: ["关闭", "オフ"],
  Operation: ["操作", "操作"],
  Channel: ["通道", "チャンネル"],
  Effect: ["效果器", "エフェクト"],
  Parameter: ["参数", "パラメーター"],
  "Parameter {id}": ["参数 {id}", "パラメーター {id}"],
  Send: ["发送", "センド"],
  "New value": ["新数值", "新しい値"],
  "Add operation": ["添加操作", "操作を追加"],
  "Close button editor": ["关闭按钮编辑器", "ボタンエディターを閉じる"],
  "Button text": ["按钮文字", "ボタンのテキスト"],
  Text: ["文字", "テキスト"],
  "Button behavior": ["按钮行为", "ボタンの動作"],
  Normal: ["普通", "通常"],
  Toggle: ["切换", "トグル"],
  "Button display": ["按钮显示", "ボタンの表示"],
  Icon: ["图标", "アイコン"],
  "Icon + text": ["图标和文字", "アイコンとテキスト"],
  Behavior: ["行为", "動作"],
  Display: ["显示", "表示"],
  "Replace icon": ["替换图标", "アイコンを置換"],
  "Choose icon": ["选择图标", "アイコンを選択"],
  "Remove icon": ["移除图标", "アイコンを削除"],
  "Row span": ["占用行数", "行の結合数"],
  "Column span": ["占用列数", "列の結合数"],
  "Auto-pair opposite values": ["自动配对相反状态", "反対の状態を自動生成"],
  "Stop recording": ["停止录制", "記録を停止"],
  "Record changes": ["录制变化", "変更を記録"],
  "Operation value": ["操作数值", "操作の値"],
  "Move operation up": ["上移操作", "操作を上へ"],
  "Move operation down": ["下移操作", "操作を下へ"],
  "Remove operation": ["移除操作", "操作を削除"],
  "Host capabilities": ["宿主能力", "ホストの対応機能"],
  "Recording captures exposed absolute values. Hardware input/output routes remain available through native controls. Opaque plugin controls without replayable metadata and structural edits are excluded.":
    [
      "录制宿主公开的绝对数值。硬件输入和输出路由可通过原生控件调整。不录制缺少可重放元数据的插件控件或结构编辑。",
      "ホストが公開する絶対値を記録します。ハードウェア入出力のルーティングはネイティブの操作で変更できます。再生可能なメタデータのないプラグイン操作と構造の編集は対象外です。",
    ],
  "Delete button": ["删除按钮", "ボタンを削除"],
  Done: ["完成", "完了"],
  "Effect display slot": ["效果器显示槽位", "エフェクト表示スロット"],
  Empty: ["空", "空"],
  Input: ["输入", "入力"],
  "Missing effect": ["效果器缺失", "エフェクトが見つかりません"],
  "Missing channel": ["通道缺失", "チャンネルが見つかりません"],
  "{name} bypass": ["{name} 旁通", "{name} バイパス"],
  "{name} gain (dB)": ["{name} 增益 (dB)", "{name} ゲイン (dB)"],
  "{name} level (dBFS)": ["{name} 电平 (dBFS)", "{name} レベル (dBFS)"],
  "{name} shortcut": ["{name} 快捷键", "{name} ショートカット"],
  "{name} recording": ["{name} 录音", "{name} 録音"],
  "{name} mute": ["{name} 静音", "{name} ミュート"],
  Transport: ["播放状态", "再生状態"],
  Mute: ["静音", "ミュート"],
  Solo: ["独奏", "ソロ"],
  "Solo safe": ["独奏保护", "ソロセーフ"],
  "Gain (dB)": ["增益 (dB)", "ゲイン (dB)"],
  Recording: ["录音", "録音"],
  "Phase (°)": ["相位 (°)", "位相 (°)"],
  "FX bypass": ["效果链旁通", "FX バイパス"],
  "Send level (dB)": ["发送电平 (dB)", "センドレベル (dB)"],
  "Send enabled": ["启用发送", "センドを有効化"],
  "Send tap": ["发送取样点", "センドの取り出し位置"],
  "Effect bypass": ["效果器旁通", "エフェクトのバイパス"],
  "Effect wet": ["效果器湿声", "エフェクトのウェット"],
  "Effect parameter": ["效果器参数", "エフェクトのパラメーター"],
  "Dismiss message": ["关闭消息", "メッセージを閉じる"],
  "Surface controls": ["界面控制", "サーフェスの操作"],
  Mixer: ["调音台", "ミキサー"],
  "Scenario buttons": ["场景按钮", "シーンボタン"],
  "Button editor": ["按钮编辑器", "ボタンエディター"],
  "Audcore Control Surface": ["声核控制界面", "Audcore コントロールサーフェス"],
  "Open this skin in audcore.": [
    "请在声核中打开此皮肤。",
    "このスキンを Audcore で開いてください。",
  ],
  "Waiting for audcore state": ["正在等待声核状态", "Audcore の状態を待機中"],
  "Recovery could not save: {detail}. Export your surface.": [
    "无法保存恢复数据：{detail}。请导出界面。",
    "復元データを保存できません：{detail}。サーフェスをエクスポートしてください。",
  ],
  "Recovery unavailable: {detail}. Import your .audctl file.": [
    "恢复数据不可用：{detail}。请导入 .audctl 文件。",
    "復元データを利用できません：{detail}。.audctl ファイルをインポートしてください。",
  ],
};
let language = "en";
export function setLanguage(value) {
  const base = String(value || "en")
    .toLowerCase()
    .split(/[-_]/)[0];
  language = ["zh", "ja"].includes(base) ? base : "en";
}
export function getLanguage() {
  return language;
}
export function t(key, values = {}) {
  const translated =
    language === "en"
      ? key
      : (messages[key]?.[language === "zh" ? 0 : 1] ?? key);
  return translated.replace(/\{(\w+)\}/g, (match, name) =>
    Object.hasOwn(values, name) ? String(values[name]) : match,
  );
}
