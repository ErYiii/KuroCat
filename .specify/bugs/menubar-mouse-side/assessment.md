# Bug Assessment: 状态栏图标鼠标位置与尺寸

- **Slug**: menubar-mouse-side
- **Created**: 2026-11-28T00:05:35Z
- **Source**: pasted text
- **Verdict**: valid — 用户于 2026-11-28 08:25 明确澄清：猫咪面对观察者，鼠标应在**观察者视角左侧**（即画面左边），当前在右侧属缺陷
- **Severity**: low

## 澄清更新（2026-11-28 08:25）

此前诊断误判"用户描述与代码矛盾"，根因是我把"猫咪视角/观察者视角"混淆，并在代码里错误地锁定了"鼠标必须在右侧"的约定。用户原话："状态栏的猫咪现在是面对我的，那么它的左边才应该是鼠标啊。现在对于我来说，它的鼠标在右边！"——即**观察者视角鼠标应在左**。这是明确的翻转需求，先前"右侧"的注释与实现全部作废。

修复方向：将紧凑图标做水平翻转——鼠标 cx 90→10（左），键盘 cx 42→58（右移让位），伸鼠标的爪子由右爪改为左爪，漂移钳制方向反转。桌面 3D 鼠标本就在左侧，无需改。

## Report (verbatim)

> 说个问题，现在状态栏图标，鼠标是在左侧，但是实际上鼠标应该在右侧，你调整一下，并且如果图标能够再大一点更好；
> 另外就是，现在我的这个项目是 fork 的上游代码并且做了改动，如果后续上游的项目更新了，我该怎么办

## Symptom

用户报告状态栏(菜单栏)紧凑图标中鼠标位于左侧、期望在右侧，并希望图标整体再大一些。附属问题为 fork 上游同步策略咨询（非代码缺陷）。

## Reproduction

1. 启动 KuroCat，`settings.json` 中 `statusbarMode = true`。
2. 观察 macOS 菜单栏中的 KuroCat 图标。
3. 用户观察到鼠标在左侧；期望在右侧。

[NEEDS CLARIFICATION: 主理人于 2026-11-28 08:05 真机截图显示：**状态栏图标中鼠标实际已在右侧**（白色鼠标位于键盘右端，约 x=89/100 逻辑坐标）；而**桌面猫咪中鼠标在左侧**（3D `mouseHome.x = -1.16`）。两者方向相反。用户所说的"状态栏图标鼠标在左侧"可能是：
   (a) 观察到的是桌面猫咪窗口而非菜单栏图标；
   (b) 运行的是旧构建（上一版桌面/图标鼠标方位不同）；
   (c) 用户以"猫咪视角"描述左右（猫咪面向观察者，其右手在观察者左侧），则当前布局符合用户语义。
   需要用户确认目标位置，避免反向修改。]

## Suspected Code Paths

- `src/catEngine.ts:248` — `COMPACT_MOUSE = { cx: 89, ... }`：状态栏图标鼠标的紧凑坐标，x=89 位于 100 宽画布的右侧。
- `src/catEngine.ts:245` — `COMPACT_KB = { cx: 42, w: 78 }`：键盘占据 x≈3..81，鼠标 x=89 在键盘右端外侧。
- `src/keyboard3d.ts:861` — `this.mouseHome.set(is108 ? -1.46 : -1.16, ...)`：桌面 3D 鼠标位于键盘左侧（负 x）。
- `src/catEngine.ts:4029-4035` — `renderStatusbarCompact` 调用 `drawCompactMouse(COMPACT_MOUSE.cx + mouseDriftX, ...)`。
- `src/catEngine.ts:4340` — `drawCompactMouse`：Magic Mouse 造型绘制。
- `src/statusbarRenderer.ts:141-145` — 紧凑模式将离屏画布整幅铺满 88×88 图标。

## Root Cause Hypothesis

状态栏图标与桌面场景使用两套独立坐标：紧凑图标把鼠标画在 x=89（右），桌面 3D 把鼠标画在 x=-1.16（左）。用户看到的现象与代码当前状态不一致，最可能是观察对象/视角差异或运行了旧构建。置信度：medium（代码事实清楚，用户意图需确认）。

关于"图标再大一点"：状态栏图标物理尺寸由 `src-tauri` 底层 tray 固定为约 18pt 高（88×88 源图），此前实测私有 AppKit API 覆盖尺寸会导致崩溃，属平台硬限制；可通过增大墨迹盒占比（`COMPACT_INK`）、减少透明边距来提升"视觉大小"，但有上限。

## Proposed Remediation

**Preferred**: 先由用户确认左右方位语义（观察者视角 vs 猫咪视角，以及指的是菜单栏图标还是桌面猫咪），再做最小改动：
- 若确认菜单栏图标鼠标应在左：将 `COMPACT_MOUSE.cx` 改为约 11，`COMPACT_PAW_MOUSE.cx` 同步改为约 13，并镜像 `mouseDriftX` 符号。
- 若确认桌面鼠标应在右：将 `keyboard3d.ts` 的 `mouseHome.x` 改为正值，并同步 2D `mouseBaseX` 逻辑。
- 若确认现状正确：无需改动位置，仅处理尺寸诉求。

**图标更大**：收紧 `COMPACT_INK` 墨迹盒（当前 x1=97,y1=102，几乎贴边），实际可提升空间很小；更现实的是提高源图分辨率与对比度，或在允许的范围内微调 `statusbarRenderer` 的目标尺寸常量。需实测 macOS 是否接受大于 88×88 的图标源。

**Files likely to change**:
- `src/catEngine.ts`
- `src/keyboard3d.ts`
- `src/statusbarRenderer.ts`

**Tests to add or update**:
- 真机截图：确认菜单栏图标鼠标方位与桌面鼠标方位。
- 像素回归：图标非空区域宽度（当前约 15pt）。

## Risks & Considerations

- 盲目反转位置可能把正确的布局改错（因用户描述与当前代码/截图矛盾）。
- 图标物理尺寸受 macOS 菜单栏 ~18pt 高度硬限制，过度放大会被系统压缩或裁切。
- fork 同步属于流程咨询，不涉及源码改动。

## Open Questions

- [NEEDS CLARIFICATION: 用户希望调整的是菜单栏图标还是桌面猫咪？期望的"右侧"是观察者视角还是猫咪视角？]
- [NEEDS CLARIFICATION: "图标再大一点"指物理像素尺寸，还是内容占比/视觉醒目程度？]
