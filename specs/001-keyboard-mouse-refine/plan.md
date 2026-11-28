# Implementation Plan: 键盘与鼠标精细化建模

**Feature**: [spec.md](./spec.md)
**Created**: 2026-11-28

## Technical Context

- 3D 键盘键帽: `src/keyboard3d.ts` 的 `getKeycapAtlas()`,CELL=96,LinearFilter
- 3D 鼠标: `src/keyboard3d.ts` 鼠标材质/几何(mouseGroup),现有 L/R 标签材质
- 2D 键盘/鼠标: `src/catEngine.ts` 的 `drawKeyboard` / `drawMiniMouse` / `getKeycapAtlas`
- 紧凑图标: `src/catEngine.ts` 的 COMPACT_KB/COMPACT_MOUSE/COMPACT_INK 常量
- 布局: `src/keyboardLayout.ts` 的 KeySpec(accent: base/mod/orange/red)

## Research Decisions

1. **键帽字母清晰度**: 将 CELL 从 96 提升到 192(4x 像素),字体同比放大;保持 CELL 内 PAD 比例;启用 `anisotropy` 提升斜视角锐度。理由:3K Retina 屏幕需要更高纹理密度,4x 仍在显存预算内(单图集约 8×12×192²×4 ≈ 14MB)。
2. **键帽配色**: 按实拍微调 base `#f7f5ef`、mod `#d7d7d1`、red `#e0443c`、机身 `#c9c9c3`/`#e4e4de`/`#b6b6b0`(已接近,微调)。
3. **Magic Mouse logo**: 用一张小 CanvasTexture 绘制 Apple logo 轮廓(简洁的苹果剪影),贴在鼠标顶面中央偏下;确保 L/R 标签在当前版本不显示(opacity=0),不冲突。
4. **状态栏左移**: COMPACT_KB.cx 58→56, COMPACT_MOUSE.cx 10→8, COMPACT_PAW_MOUSE.cx 12→10, COMPACT_PAW_R.cx 42→40; COMPACT_INK.x0 1→0 容纳更左的鼠标。左移约 2 逻辑单位 ≈ 1.7px。

## Phases

### Phase 1: 键帽图集增强 (src/keyboard3d.ts)
- CELL 96→192,字体放大,启用各向异性过滤
- 配色微调贴近实拍
- 键帽顶面增加更明显的低矮巧克力轮廓渐变

### Phase 2: Magic Mouse logo (src/keyboard3d.ts)
- 新增 makeAppleLogoTexture(),绘制白色鼠标上的灰色 logo
- 贴到鼠标顶面,确认不破坏按压反馈

### Phase 3: 2D 路径一致性 (src/catEngine.ts)
- 2D 键盘图集同步 CELL/字体/配色
- 2D 鼠标补充 logo 提示(浅灰椭圆/苹果剪影)

### Phase 4: 状态栏微调 (src/catEngine.ts)
- COMPACT_KB/COMPACT_MOUSE/PAW 坐标左移
- 真机截图验证无裁切

### Phase 5: 验证
- npm run build + cargo check
- 真机截图:桌面键盘字母可辨、鼠标 logo 可见、状态栏左移
