# Bug Assessment: 状态栏模式导致应用卡死

- **Slug**: statusbar-freeze
- **Created**: 2026-11-27T15:03:00+08:00
- **Source**: 用户口述报告
- **Verdict**: valid
- **Severity**: critical

## Report (verbatim or summarized)

> "好像有问题,我开启状态栏模式之后,这个程序就卡死了,桌面的猫咪卡死,状态栏也没有切换过来,"

## Symptom

用户通过托盘菜单开启状态栏模式后,桌面猫咪动画停止,状态栏图标未切换为动态猫咪,应用主界面失去响应;MCP HTTP 服务停止响应(前端事件循环阻塞,Rust 侧仍存活);设置被持久化为 `statusbarMode: true`,导致应用重启后再次卡死。

## Reproduction

1. 安装本次构建的 dmg 到 `/Applications/KuroCat.app` 并启动。
2. 右键托盘图标,勾选"状态栏模式"。
3. 观察:桌面猫咪停止动画,状态栏未出现动态图标,MCP `127.0.0.1:27420` 无响应。
4. 强制退出并重新启动:因 `settings.json` 中 `statusbarMode: true` 持久化,启动后立即再次卡死。
5. 手动把 `settings.json` 的 `statusbarMode` 改为 `false` 后重启,应用恢复正常。

## Suspected Code Paths

- `src/main.ts:225-240` `setStatusbarMode()` — 开启时 `engine.stop()` + `statusbarRenderer.setEnabled(true)` + 2D canvas resize 判断。
- `src/statusbarRenderer.ts:161-176` `setEnabled()` — 立即 `tick(true)` 同步执行 `tickOnce()` + `capture()`,随后 `setInterval(75ms)`。
- `src/statusbarRenderer.ts:87-145` `capture()` — 在 GTK/WebKit 环境中对隐藏 canvas 执行 `getImageData` 与 `toDataURL`,可能同步阻塞。
- `src-tauri/src/statusbar.rs:32-63` `apply_statusbar_mode()` — 隐藏主窗口并发出 `kuro-statusbar-mode` 事件。
- `src-tauri/src/lib.rs:1039` `update_settings()` / `src-tauri/src/tray.rs:755` 菜单事件 — 两条路径均触发 `apply_statusbar_mode`,并通过 `kuro-settings` 让前端调用 `setStatusbarMode()`。
- `src/main.ts:1178/1316/1342` — 启动时和设置变更时调用 `setStatusbarMode()`。

## Root Cause Hypothesis

置信度:中。当前证据显示 Rust 侧健康(MCP 服务在卡死时仍监听并曾响应),前端事件循环阻塞。最可能的原因是 `setStatusbarMode(true)` 的同步初始化路径在窗口即将隐藏时执行了 `tickOnce()` + `capture()`(`getImageData`/`toDataURL`/`invoke`),与主窗口隐藏或 WebView 生命周期切换发生竞争,导致前端主线程阻塞;其次,3D 渲染模式下 2D canvas 被 CSS 隐藏且 backing store 状态不稳定,使同步采样异常。持久化的 `statusbarMode: true` 使该问题在启动时必然复现,因此严重级别为 critical。

## Proposed Remediation

**Preferred**:把 `setStatusbarMode(true)` 中的同步首帧改为异步延迟执行(`setTimeout(0)` 或 `requestAnimationFrame`),让 Rust 完成窗口隐藏与事件派发后再启动渲染管线;在 `statusbarRenderer.setEnabled(true)` 中不在调用栈内执行 `tick(true)`,改为 `setTimeout(() => tick(true), 0)`;同时在 `capture()` 中对 `getImageData`/`toDataURL` 做 try-catch 与超时保护,并确认 canvas backing store 有效。对应用启动恢复路径,延迟到 WebView 完成首次渲染后再应用状态栏模式。

**Alternatives**:
- 切换到 2D 渲染模式后再进入状态栏模式,避免 3D 模式下 2D canvas 隐藏导致的采样问题。
- 使用 Rust 侧定时器驱动图标刷新,完全绕开前端 setInterval 与 WebView 节流。代价是实现复杂度高。

**Files likely to change**:
- `src/statusbarRenderer.ts`
- `src/main.ts`
- `src-tauri/src/statusbar.rs`(可能需要调整事件时序)

**Tests to add or update**:
- 从桌面模式开启状态栏模式后,MCP 在 5 秒内持续响应。
- 状态栏模式下 44×44 图标内容持续变化(视角/气泡/轨迹)。
- 持久化 `statusbarMode: true` 后重启应用,MCP 在 10 秒内响应且无卡死。

## Risks & Considerations

- 延迟首帧会让状态栏图标切换有轻微延迟,需要控制在 100ms 内。
- 如果根因是 WKWebView 隐藏后 setInterval 被节流,延迟首帧只能解决卡死,动态刷新仍需 Rust 侧驱动。
- 必须在 3D 渲染模式下单独验证,因为当前复现配置是 `renderMode: "3d"`。

## Open Questions

- [NEEDS CLARIFICATION: 用户开启状态栏模式时是否处于 3D 渲染模式?复现时的配置显示是 3D。]
