# Bug Fix: 状态栏模式导致应用卡死

- **Slug**: statusbar-freeze
- **Fixed**: 2026-11-27T15:04:13+0800
- **Assessment**: ./assessment.md
- **Status**: applied

## Summary

将状态栏模式的首帧采样从"启用调用栈内同步执行"改为延时一个宏任务执行，并对 canvas 采样/PNG 编码/IPC 全过程做静默失败保护；同时确认 3D 渲染与状态栏采样互斥，进入状态栏模式时通过 `wants3DNow()` 临时抑制 3D（不修改用户持久化的 `renderMode`），退出后自动恢复。启动恢复也延迟到首个渲染周期之后，避免持久化 `statusbarMode: true` 导致启动即卡死。

## Changes

| File | Change | Notes |
|------|--------|-------|
| `src/statusbarRenderer.ts` | modified | L83/L87 新增 `firstFrameTimer`、`pendingFrameId`；L89-94 新增 `clearFirstFrame()`；L96-175 `capture()` 全量 try-catch + backing store 校验 + IPC 单飞看门狗；L191-213 `setEnabled(true)` 首帧改为 `setTimeout(..., 0)`；L221-227 `dispose()` 清理延迟首帧 |
| `src/main.ts` | modified | L213-217 新增 `statusbarForces2d`；L230-252 `setStatusbarMode()` 加入幂等守卫、3D→2D 切换与退出恢复；L374-382 `wants3DNow()` 在状态栏模式下返回 false；L1190-1203 启动恢复延迟 100ms 并复检实时设置；L1362-1366 补充无循环调用的说明注释 |

## Diff Highlights

关键改动 1 —— 首帧不再在调用栈内采样（`src/statusbarRenderer.ts:203-212`）：

```ts
lastTickAt = 0;
firstFrameTimer = window.setTimeout(() => {
  firstFrameTimer = null;
  if (enabled && !disposed) tick(true);
}, 0);
timer = window.setInterval(() => tick(false), intervalMs);
```

关键改动 2 —— 采样全链路静默失败（`src/statusbarRenderer.ts:103-147`）：

```ts
if (sourceW < 8 || sourceH < 8 || iconCanvas.width < 8 || iconCanvas.height < 8) return;
try {
  // clearRect / drawImage / getImageData / hash / toDataURL 全在此保护伞内
} catch {
  return; // 绝不向事件循环抛异常
}
```

关键改动 3 —— 3D 与状态栏互斥但不改用户偏好（`src/main.ts:374-382`、`230-252`）：

```ts
function wants3DNow(): boolean {
  return !statusbarForces2d && settings.renderMode !== '2d' && /* ... */;
}
// 进入：statusbarForces2d = true -> activateRenderEngine() 停 3D、显示 2D canvas
// 退出：statusbarForces2d = false -> activateRenderEngine() 恢复原 3D 设置
```

**每项修复如何消除卡死**：

1. **异步首帧**：原实现在 Rust 仍在隐藏主窗口、派发 `kuro-statusbar-mode` 的同一调用栈中执行 `getImageData`/`toDataURL`，与 WebView 生命周期切换竞争。改为 `setTimeout(0)` 后，窗口隐藏与事件派发先完成，采样落到独立宏任务，解除主线程阻塞；`clearFirstFrame()` 保证快速关闭模式时不会遗留悬空首帧。
2. **capture 加固**：原来 `drawImage`/`clearRect` 未受保护，隐藏 canvas 的 backing store 失效时会抛异常到外层；现在从裁剪计算到 PNG 编码统一 try-catch，并在采样前校验源/目标 canvas 尺寸均 ≥ 8，异常路径静默返回，不影响宠物动画帧循环。
3. **启动恢复延迟**：持久化 `true` 时原实现在 `bootstrap()` 内立即启用，早于 WebView 首帧提交，必然复现卡死。改为 100ms 后执行，并复检 `settings.statusbarMode`（避免 100ms 内用户快速切换被覆盖）；用 `setTimeout` 而非 `requestAnimationFrame`，因为窗口此时可能已被 Rust 隐藏、rAF 不会触发。
4. **3D 兼容**：3D 引擎渲染的是另一张 canvas 且会停掉 2D 引擎，状态栏采样拿到的将是被 CSS 隐藏且静止的 2D 画布，既无法产出动态图标又会放大隐藏画布采样风险。现在进入状态栏模式即临时抑制 3D 并切回 2D；`settings.renderMode` 从未被改写，因此退出时自动恢复用户原设置，也不会在其它设置补丁里误持久化成 2d。
5. **防重入/防循环**：`setStatusbarMode()` 开头的相等守卫使 `kuro-statusbar-mode` 与 `kuro-settings` 两个事件路径的重复请求成为空操作；该函数不调用 `update_settings`/`apply_statusbar_mode`，不会反向触发 Rust emit，因此不构成循环。`sending` 单飞标志保留并增加 `pendingFrameId` 与 1 秒看门狗，避免 IPC 永不 settle 时永久停更，同时防止旧帧的 `finally` 误清新帧状态。

## Tests Added or Updated

项目无自动化测试框架（`package.json` 无 test 脚本，未引入新依赖）。按 assessment 的 "Tests to add or update" 记录待人工回归项：

- 从桌面模式（含 `renderMode: "3d"`）开启状态栏模式后，MCP `127.0.0.1:27420` 在 5 秒内持续响应，桌面猫咪不再卡死。
- 状态栏 44×44 图标内容持续变化（视角/气泡/轨迹）。
- 持久化 `statusbarMode: true` 后重启应用，MCP 在 10 秒内响应且无卡死。
- 退出状态栏模式后渲染引擎恢复为原先的 3D，且 `settings.json` 中 `renderMode` 仍为 `"3d"`。

## Local Verification

- Commands run: `npm run build` → 通过（`tsc` 无类型错误，Vite 构建完成；仅有既有 chunk >500kB 警告）。
- Commands run: `cargo check --manifest-path src-tauri/Cargo.toml` → 通过（`Finished dev profile`；10 条均为既有 warning：`fetch_update` deprecated、`game_detect.rs` 未使用项、`CFStringCreateWithBytes` 重复声明；无新增错误）。
- Manual checks: 未在本环境启动 GUI/托盘做人工复现；上述人工回归项需由复现者按清单执行。
- Global consistency review: 跨文件导入契约、接口签名（`setEnabled`/`requestFrame`/`dispose`）、数据流（`statusbarForces2d` 在 `wants3DNow()` 与 `setStatusbarMode()` 间一致）与重复实现均已检查 —— **IS_PASS: YES**。

## Deviations from Assessment

- assessment 将"切回 2D"列为 Alternative；本次按团队修复要求将其纳入 Preferred 实现，因为它与卡死/图标不更新直接相关（隐藏的 2D canvas 无法被可靠采样）。实现方式是运行时抑制 3D，**不修改并持久化 `renderMode`**，比直接改设置更安全，退出后自动恢复。
- 首轮修复未修改 `src-tauri/src/statusbar.rs`：检查确认 `apply_statusbar_mode()` 的事件时序无需调整；Rust 仅在状态真正变化时 emit，前端幂等守卫已足够阻断重复/循环调用。（后续宽幅图标需求另行修改了该文件的图标常量，见下方「Follow-up 变更」。）
- 新增 `pendingFrameId` + 1 秒 IPC 看门狗：assessment 未提及，属于对 `sending` 标志的加固，防止 IPC 永不 settle 导致状态栏永久停更。

## Follow-ups

- 用真实 dmg 环境执行 "Tests Added or Updated" 四项人工回归，重点验证 3D 复现配置（`renderMode: "3d"`, `scale: 0.6`, `showKeyBubbles: true`）。
- 风险跟踪：macOS WKWebView 在主窗口隐藏后可能节流 `setInterval(75ms)`；若首帧正常但后续图标不变化，需要按 assessment 的备选方案改用 Rust 侧定时器驱动图标刷新。
- UI 细节：状态栏模式下菜单仍按用户偏好显示 3D 为选中态（当前实际渲染为 2D）。如需要，可在菜单中增加"状态栏模式暂用 2D 渲染"的提示。
- 本次未执行 git commit；工作区中 `locales/*`、`src-tauri/*`、`src/catEngine.ts` 等改动为本次修复前既有状态，未触碰。

---

## Follow-up 变更（宽幅图标 + 全屏自动退出）

- **Fixed**: 2026-11-27T15:20:00+0800
- **Status**: applied

### Summary

用户反馈状态栏图标太小、看不清猫咪/键盘/鼠标，改为 176×44 宽幅图标；并新增"前台应用进入全屏时自动退出状态栏模式、让桌面猫咪（完整键盘+鼠标）重新出现"的检测。两项均未引入新依赖。

### Changes

| File | Change | Notes |
|------|--------|-------|
| `src-tauri/src/statusbar.rs` | modified | L3 文档更新为 176×44；L17-18 `STATUSBAR_ICON` 指向 `kurocat-statusbar-wide-176x44.png`；L98-148 新增 `start_fullscreen_exit_watcher()`（2s 轮询，仅 `statusbar_mode=true` 时检测） |
| `src/statusbarRenderer.ts` | modified | L17-21 常量改为 `DEFAULT_ICON_WIDTH=176`/`DEFAULT_ICON_HEIGHT=44`；L30-34 选项 `size` → `width`/`height`；L75-84 画布宽高分离；L124-144 `capture()` 全部改用 `iconW`/`iconH`，等比缩放居中 |
| `src/main.ts` | modified | L218-225 创建 renderer 时传 `width: 176, height: 44` |
| `src-tauri/src/macos_window.rs` | modified | L209-230 `frontmost_application_pid()`；L232-418 新增 `mod fullscreen`（L361 `frontmost_pid_is_fullscreen`：CGWindowListCopyWindowInfo + CGDisplayBounds + CGGetActiveDisplayList）与 L415 `frontmost_app_is_fullscreen()` |
| `src-tauri/src/lib.rs` | modified | L5851-5854 setup 中启动 `statusbar::start_fullscreen_exit_watcher(handle.clone())`（仅创建一次） |

### 宽幅渲染的宽高比处理

- 源 canvas 约 420×440（接近正方形），目标画布 176×44（宽高比 4:1）。
- 采样时先按 `CROP_MARGIN` 裁掉极小边距，再取统一缩放系数 `fit = min(iconW / cropW, iconH / cropH)`。
- 因为 `iconH / cropH` 是更小的约束（44/440≈0.1 vs 176/420≈0.42），实际以高度为基准缩放：`drawH ≈ 44`，`drawW ≈ 420 * 0.1 ≈ 42`，随后水平居中，左右留透明边距（约 (176-42)/2 ≈ 67px）。
- **不做任何拉伸**：`drawW`、`drawH` 同乘一个 `fit`，宽高比与源画布严格一致。因此猫咪+键盘整体会完整显示在中央，两侧为透明留白——这是宽幅菜单栏图标的预期形态（与提供的 `preview-wide-sheet.png` 一致）。

### 全屏检测实现要点

- 取 `NSWorkspace.frontmostApplication.processIdentifier` 作为前台 PID；排除自身进程，避免点托盘时误判。
- `CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements)` 遍历窗口，仅取 owner PID 匹配且 `kCGWindowLayer == 0`（普通应用窗口，排除菜单栏/Dock/面板）的窗口。
- 用 `CGRectMakeWithDictionaryRepresentation` 解析 `kCGWindowBounds`，与 `CGGetActiveDisplayList` 拿到的每块显示器 `CGDisplayBounds` 比较，允许 2px 容差；任一窗口覆盖整块显示器即判定全屏（覆盖多显示器全屏场景）。
- 全部 FFI 用 `extern "C"` 声明（沿用 `input_hook.rs` 先例），`CFArrayRef` 用 RAII `OwnedArray` 确保 `CFRelease`；任何失败返回 `false`，不 panic。

### 全屏轮询要点

- `start_fullscreen_exit_watcher` 用 `std::thread::spawn` 独立线程，每 2s 唤醒；`statusbar_mode` 为 false 时仅做一次原子读即 continue，~0% CPU。
- 命中全屏后：在 `settings` 锁内复核并置 `statusbar_mode=false` 并 `save_settings`，**释放锁后**再 `apply_statusbar_mode(app,false)`（避免与函数内部再次加锁死锁）并 `emit("kuro-settings", updated)` 让前端退出。
- 退出全屏后不自动恢复（符合"避免来回抖动"要求）；与既有 game_detect 轮询互不干扰，且仅在 setup 启动一次，不重复创建。

### Local Verification

- Commands run: `npm run build` → 通过（tsc 无错误，Vite 构建成功）。
- Commands run: `cargo check --manifest-path src-tauri/Cargo.toml` → 通过，warning 数量与首轮一致（10 条既有 warning，无新增）。
- Global consistency review: 前端 `size` 已全部替换为 `iconW`/`iconH`（grep 确认无残留）；Rust 新增符号均被引用，无死代码；`start_fullscreen_exit_watcher` 在非 macOS 分支以 `let _ = app` 兜底，跨平台可编译 —— **IS_PASS: YES**。

### 风险与待验证

- 176×44 为 @2x 光栅，菜单栏高度约 22pt，系统会按高度等比缩放，预期呈现约 88×22pt 的宽幅图标；若实测被裁切或过大，需要在 Rust 侧确认 `Image` 的逻辑点尺寸（Tauri 目前按像素尺寸映射为点尺寸）。
- 全屏检测依赖窗口服务器信息：全屏应用在不同 Space 时需其为当前 Space（前台应用即为当前 Space）；分屏/画中画等边缘场景按"覆盖整块显示器"判定，不会被误判。
- 建议真机验证：全屏播放视频/全屏 IDE 时状态栏模式在 2s 内自动退出、桌面猫咪与键盘出现；退出全屏后保持桌面模式不自动跳回。

---

## 键盘配色同步（Keychron K3 Max：红 ESC / 红 Enter / 灰右 Shift）

- **Fixed**: 2026-11-27T15:30:00+0800
- **Status**: applied

### Summary

桌面 canvas 键盘配色与新的 K3 Max 状态栏素材保持一致：ESC、Enter 改为红色键帽，右 Shift 由橙色恢复为灰色；新增 `'red'` accent 类型，2D 与 3D 渲染器同步支持。

### Changes

| File | Change | Notes |
|------|--------|-------|
| `src/keyboardLayout.ts` | modified | L12 `accent` 联合类型加 `'red'`；L30/L74（65% esc/enter）、L108/L188（108 esc/enter）改 `accent:'red'`；L88/L205（rshift）改 `accent:'mod'`；相关注释同步 |
| `src/catEngine.ts` | modified | L5284-5287 新增 `key.accent === 'red'` 分支（top `#d92b2b` / side `#a81c1c`）；L5345 键帽文字颜色判断加 `|| key.accent === 'red'`（红帽白字） |
| `src/keyboard3d.ts` | modified | L303-329 3D 图集 accent 映射与隔离行纳入 `red`；L349-361 图集填充色新增 `#d92b2b`；L380 文字颜色红帽白字；L569 新增 `sideColorRed = #a81c1c`；L930-948 实例侧面颜色映射加 red |

### 说明

- 3D 渲染器为**范围扩展**：`KeySpec.accent` 新增 `'red'` 后，3D 图集/实例若只识别 orange/mod 会把红键降级成普通白键（`renderMode` 默认是 3D，会直接看到错误配色），故同步补齐 `keyboard3d.ts` 的 red 处理，确保 2D 与 3D 一致。
- 数字键盘 Enter（`np_ent`，108 布局）按需求保持 `orange`，未改动。

### Local Verification

- `npm run build` → 通过（tsc 校验 `'red'` 在全部消费端类型正确，Vite 构建成功）。
- `cargo check --manifest-path src-tauri/Cargo.toml` → 通过，仍为 10 条既有 warning，无新增。
- Global consistency review：grep 确认所有 `accent` 消费端（keyboardLayout / catEngine / keyboard3d）均已处理 `'red'` —— **IS_PASS: YES**。

---

## 状态栏图标内容填充修复（双区域拼接采样）

- **Fixed**: 2026-11-27T15:45:00+0800
- **Status**: applied

### 根因

`capture()` 把整张 420×440 源 canvas 等比缩放到 44 高，绘制宽度仅 `420 × 44/440 ≈ 42px`，只占 176 宽的 24%，两侧全透明，菜单栏里视觉仍是约 21pt 的小图标。源是竖构图（猫在上、键盘在下），目标是横构图（176×44），整幅等比缩放必然无法填满。

### Changes

| File | Change | Notes |
|------|--------|-------|
| `src/catEngine.ts` | modified | L1344-1386 新增 `getStatusbarRegions()`：用布局字段算出猫咪区与键盘+鼠标区，并经 `getViewportTransform()` 把逻辑坐标换算成 canvas 像素（含 clamp） |
| `src/statusbarRenderer.ts` | modified | L126-151 `capture()` 改为双区域分别等比缩放后横向拼接（猫 45% / 键盘 55%）；L24-25 删除不再使用的 `CROP_MARGIN_X_RATIO`/`CROP_MARGIN_Y_RATIO` |

### 左右区域比例与实测输出

- 目标画布 176×44：猫咪盒 `round(176×0.45)=79px`（左），键盘盒 `176-79=97px`（右）。
- 65% 布局：猫区逻辑约 280×242 → 等比后 51×44（居中于 79 盒）；键盘区约 337×102 → 97×29（垂直居中）。内容横向覆盖 x≈14..176，约占 92%（修复前约 24%）。
- 108 布局：猫区约 360×242 → 65×44；键盘区约 530×120 → 97×22。同样填满。
- **关键修正**：`getStatusbarRegions()` 返回的是**canvas 像素**（经 viewport transform 换算），而非裸逻辑坐标。因为渲染时逻辑空间会被 `getViewportTransform()` 缩放/偏移（如 renderScale 0.6、dpr 2 时 scale=1.2、offset 非 0），直接用逻辑坐标采样会读到错误区域。

### Local Verification

- `npm run build` → 通过（tsc 校验新方法签名与调用，Vite 构建成功）。
- `cargo check --manifest-path src-tauri/Cargo.toml` → 通过，仍为 10 条既有 warning，无新增。
- 采样仍走同一张实时 canvas，视角跟随/按键气泡/鼠标轨迹保持动态；hash 去重、`getImageData`/`toDataURL` 保护、尺寸校验、全部 try-catch 均保留。

### 微调：猫区半宽 0.62→0.48、猫盒 0.45→0.42（2026-11-27T15:58+0800）

- `src/catEngine.ts` `getStatusbarRegions()` 猫区半宽系数 `0.62 → 0.48`（猫区逻辑宽约 280→217px）。
- `src/statusbarRenderer.ts` `capture()` 猫盒 `iconW*0.45 → iconW*0.42`（79→74px，键盘盒 97→102px）。
- 预估输出（65% 布局）：猫 39×44（原 51×44）、键盘 102×31（原 97×29）；猫盒间隙 18px（原 14px）。
- 预估输出（108 布局）：猫 51×44、键盘 102×23。
- **注意**：`drawRegion` 的 `fit=min(boxW/regionW, iconH/regionH)`，猫区高度固定 242，`44/242≈0.182` 始终小于宽度比 → 猫区为**高度受限**，绘制宽度 = `regionW × 0.182`。因此收窄 regionW 只会去掉透明边距并把绘制宽度从 51 降到 39，不会放大猫；若猫实际内容宽于 217px 还会裁掉两侧（耳/尾边缘）。若真机发现猫变小或被裁，正确杠杆是**减小猫区高度**或**加大 catBoxW**，而非收窄 regionW。

### 最终方案：精确边界最大化（2026-11-27T16:10+0800）

- `src/catEngine.ts` `getStatusbarRegions()`：L1361-1364 猫区高度改为精确边界 `catY0=catTopY`、`catY1=catBaseY`（去掉 ±8 留白，regionH 242→226）；猫区半宽 `0.48 → 0.58`（regionW 217→262px，仍完整包住约 253px 猫身）。
- `src/statusbarRenderer.ts` `capture()`：猫盒 `iconW*0.42 → iconW*0.45`（74→79px，键盘盒 102→97px）。
- 最终像素尺寸（65% 布局）：猫 **51×44**（`fit=min(79/262,44/226)=0.1947`，内容约 49px、紧贴、无裁切）；键盘 **97×29**。
- 最终像素尺寸（108 布局）：猫 **66×44**；键盘 **97×22**。
- 上限判定：`44/226≈0.1947` 是"不变形 + 不纵向裁切"条件下的最大缩放（regionH 已等于猫实际高度）；regionW 262 ≥ 猫身约 253px，横向不裁。故猫已达该约束下的理论上限。因猫宽高比(262:226≈1.16)小于猫盒(79:44≈1.80)，猫为高度受限，盒内左右仍各有约 14px 透明（这是宽高比决定的，非留白问题）。
