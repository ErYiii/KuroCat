# Idea Decision: KuroCat 状态栏显示模式

- **Slug**: statusbar-cat
- **Created**: 2026-11-27T13:48:00+08:00
- **Decision**: go, with a scoped interpretation

## Clarified Requirement

用户接受把桌面猫咪键盘等比例缩小到状态栏图标尺寸,并授权自行处理素材大小。因此"显示效果和功能跟桌面一样"被解释为:保留同一套角色、键盘动画、按键响应、鼠标动作、密码闭眼与 AI 联动,但渲染尺寸与窗口形态改为状态栏图标尺度。

## Evidence-Based Findings

- Tauri v2 的 `TrayIcon` 提供 `setIcon(icon: JsImage | null)` 与 `setIconTemplated(...)`,允许运行时替换图标 — [来源: https://v2.tauri.app/reference/javascript/api/namespacetray/] (confidence: high)
- KuroCat 当前的托盘图标是静态 PNG,构建时由 `include_bytes!("../icons/tray-icon.png")` 嵌入 — [来源: src-tauri/src/tray.rs] (confidence: high)
- KuroCat 的桌面渲染是 `requestAnimationFrame` 驱动的 canvas 循环,画布逻辑尺寸为 420×440,并通过 `setRenderScale` 缩放 — [来源: src/catEngine.ts; src/main.ts] (confidence: high)
- 全局键鼠输入通过 `kuro-input` 事件推送到前端,前端再调用 `engine.onKeyDown` / `engine.onKeyUp` 更新动画 — [来源: src/main.ts] (confidence: high)
- 现有 2D 引擎渲染到 DOM 中的 `canvas` 元素;该 canvas 可通过 `toDataURL` 或 `getImageData` 导出像素,但现有代码没有暴露该方法 — [来源: src/catEngine.ts; src/main.ts] (confidence: high)

## Decision Rationale

- 采用"动态托盘图标"路线,而不是把 WebView 嵌入 `NSStatusItem.view`,因为前者有 Tauri 官方 API 支撑,后者需要额外原生视图集成。
- 功能对等性通过复用现有输入事件与动画状态实现,渲染结果按状态栏尺寸缩放后写入托盘图标。
- 交互范围必须受限:状态栏图标本身只适合承载点击与菜单,复杂拖拽和鼠标指向互动仍保留在桌面窗口模式。

## Scope Guardrails

- 状态栏模式必须复用现有 `KuroCatEngine` 的动画状态与输入事件,不另写一套简化动画。
- 图标导出必须节流,避免每个动画帧都触发 IPC 与 PNG 编码。
- 状态栏模式作为新增开关,不得破坏现有桌面窗口的默认行为。
- 用户需要明确接受:状态栏图标尺寸下的键盘细节可读性会显著低于桌面窗口。

## Risks

- 风险一:动态图标刷新频率受 IPC 与 PNG 编码开销限制,动画流畅度需要与功耗权衡。
- 风险二:macOS 模板图标模式会改变颜色呈现,可能影响"显示效果一样"的主观判断。
- 风险三:状态栏图标的点击区域有限,鼠标互动体验无法与桌面窗口对等。

## Next Step

进入 `/speckit-specify`,把状态栏模式的范围、行为、边界与验收标准写成规格。
