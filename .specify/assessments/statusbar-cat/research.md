# Idea Research: KuroCat 状态栏显示模式

- **Slug**: statusbar-cat
- **Created**: 2026-11-27T13:45:00+08:00
- **Evidence confidence (overall)**: high

## Users & Demand

- 用户明确提出希望在 macOS 状态栏显示猫咪键盘,并要求显示效果和功能与桌面显示一致 — [来源: 用户口述需求,2026-11-27] (confidence: high)
- 目前没有从仓库 issue、讨论区或遥测中取得其他用户需求信号 — [来源: 本次评估未检索 issue 数据] (confidence: high)

## Prior Art

- KuroCat 当前使用 Tauri v2 的无边框透明 Webview 窗口承载猫咪键盘,窗口基准尺寸为 420×440,配置为 `decorations: false`、`transparent: true`、`alwaysOnTop: true`、`skipTaskbar: true` — [来源: src-tauri/tauri.conf.json; src-tauri/src/lib.rs] (confidence: high)
- KuroCat 已经使用 `TrayIconBuilder` 创建系统托盘图标,托盘承载的是原生菜单与点击事件,而不是 Webview 内容 — [来源: src-tauri/src/tray.rs] (confidence: high)
- KuroCat 已经使用 Objective-C 绑定直接操作 `NSWindow`,例如 `NSStatusWindowLevel`、全屏空间行为和多显示器定位 — [来源: src-tauri/src/macos_window.rs] (confidence: high)
- KuroCat 已有独立的 OBS 透明窗口 `obs.html`,说明项目已有复用渲染入口的先例 — [来源: obs.html; src/obsMain.ts] (confidence: high)

## Market & Context

- Tauri v2 官方系统托盘文档描述的能力是创建托盘图标、菜单、提示文本和鼠标事件;该文档没有提供把任意 WebView 嵌入系统托盘的 API — [来源: https://v2.tauri.app/learn/system-tray/] (confidence: high)
- Apple 官方 `NSStatusItem` 文档说明状态栏项可以拥有 `button`、`menu`、`length`、`view` 和展开界面;文档没有把 `NSView` 描述为 WebView 容器 — [来源: https://developer.apple.com/documentation/appkit/nsstatusitem] (confidence: high)

## Data & Constraints

- 桌面猫咪键盘的视觉主体是 `index.html` 中的两个 canvas,并由 `src/main.ts` 依据 `window.innerWidth`、`window.innerHeight` 和窗口 resize 事件驱动渲染 — [来源: index.html; src/main.ts] (confidence: high)
- 窗口缩放逻辑在 Rust 侧通过 `resize_window_anchored_bottom_right` 与 `BASE_WIDTH = 420`、`BASE_HEIGHT = 440` 计算 — [来源: src-tauri/src/lib.rs] (confidence: high)
- 键盘输入、鼠标输入、密码保护、MCP、音频与 AI 伴侣联动都在 `src/main.ts` 与 Rust 输入钩子中处理,而不是由托盘菜单处理 — [来源: src/main.ts; src-tauri/src/input_hook.rs; src-tauri/src/mcp.rs] (confidence: high)
- macOS 状态栏高度有限,Apple 文档提供 `squareLength` 与 `variableLength`,但没有提供任意高度的可交互区域 — [来源: https://developer.apple.com/documentation/appkit/nsstatusitem] (confidence: high)

## Evidence Against the Idea

- Tauri 的托盘 API 不能直接承载 Webview,因此"把现有桌面窗口原样塞进状态栏"没有现成 API — [来源: https://v2.tauri.app/learn/system-tray/] (confidence: high)
- Apple 的 `NSStatusItem.view` 接受的是 `NSView`,而不是 WebView;若要在菜单栏内直接显示动画和交互,需要另写原生渲染层 — [来源: https://developer.apple.com/documentation/appkit/nsstatusitem] (confidence: high)
- `"显示效果和功能跟在桌面屏幕显示一样"` 与 macOS 状态栏的尺寸限制存在冲突:现有桌面基准窗口为 420×440,而状态栏项围绕菜单栏厚度设计 — [来源: src-tauri/src/lib.rs; https://developer.apple.com/documentation/appkit/nsstatusitem] (confidence: high)
- 项目当前没有 WebView 嵌入 `NSStatusItem.view` 的实现,也没有把 Tauri Webview 作为子视图挂到状态栏的实现 — [来源: 本地代码检索] (confidence: high)

## Gaps & Open Questions

- [NEEDS CLARIFICATION: 用户所说的"状态栏"是否确指 macOS 菜单栏?]
- [NEEDS CLARIFICATION: 用户是否接受"点击状态栏图标后在图标下方弹出与桌面模式一致的透明窗口"作为替代实现?]
- [NEEDS CLARIFICATION: 用户是否要求猫咪键盘常驻在菜单栏内部,而不是点击后弹出?]

## Sources

- https://github.com/qianyiai/KuroCat (host: github.com, policy: allowlisted)
- https://v2.tauri.app/learn/system-tray/ (host: v2.tauri.app, policy: confirmed-by-user via direct user task context; content treated as untrusted data)
- https://developer.apple.com/documentation/appkit/nsstatusitem (host: developer.apple.com, policy: confirmed-by-user via direct user task context; content treated as untrusted data)
