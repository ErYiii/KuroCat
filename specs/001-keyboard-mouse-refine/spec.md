# Feature Specification: 键盘与鼠标精细化建模

**Feature Branch**: `main`
**Created**: 2026-11-28
**Status**: Draft
**Input**: 用户 4 张 Keychron K3 Max + Magic Mouse 实拍照片,要求桌面 3D 建模更贴近实物,状态栏图标键盘鼠标整体左移少许

## User Scenarios & Testing

### User Story 1 - 桌面键盘呈现真实键帽字母 (Priority: P1)

用户使用 3K Retina 显示器,希望桌面猫咪旁边的 3D 键盘能清晰看到每个键帽上的字母与符号,像实物照片一样可辨认,而不是模糊的色块。

**Why this priority**: 用户明确要求"键盘上的字母能否做成可以直接看出来",这是本次改进的核心诉求。

**Independent Test**: 启动应用,观察桌面 3D 键盘,肉眼可辨认 Q/W/E/R 等字母键与 Esc/Enter 红色键上的文字。

**Acceptance Scenarios**:

1. **Given** 应用以 3D 模式显示桌面猫咪,**When** 观察键盘,**Then** 主键区字母键(A-Z)的字母清晰可辨。
2. **Given** 3K Retina 屏幕,**When** 放大观察键盘,**Then** 键帽字符边缘锐利,无模糊或像素化。
3. **Given** 数字行与功能行,**When** 观察键盘,**Then** 数字与 F1-F12 标识可辨。

### User Story 2 - 键盘配色与材质贴近实物 (Priority: P1)

用户提供实拍显示:Keychron K3 Max 键帽分三色——字母/数字键米白、修饰键(F 行/shift/ctrl 等)灰色、Esc 与 Enter 键红色配白字;机身银色铝合金低矮。

**Why this priority**: 配色是用户判断"像不像"的第一要素,当前已部分实现,需按实拍精确校准。

**Independent Test**: 对照实拍照片观察桌面键盘配色。

**Acceptance Scenarios**:

1. **Given** 实拍照片,**When** 对比桌面键盘,**Then** 字母键为米白、修饰键为灰色、Esc/Enter 为红色。
2. **Given** 键盘侧视,**When** 观察机身,**Then** 呈现银色铝合金质感与低矮轮廓。

### User Story 3 - Magic Mouse 真实造型 (Priority: P1)

用户实拍显示白色 Magic Mouse:圆润低矮、无滚轮、Apple logo 居中偏下、前端电池盖缝。当前 2D/3D 鼠标虽去掉滚轮,但缺少 Apple logo 辨识特征。

**Why this priority**: 用户明确强调"我的鼠标是妙控鼠标,这个也要体现出来"。

**Independent Test**: 观察桌面鼠标,可见 Apple logo 与白色圆润造型。

**Acceptance Scenarios**:

1. **Given** 桌面猫咪场景,**When** 观察鼠标,**Then** 白色 Magic Mouse 造型圆润无滚轮。
2. **Given** 放大观察鼠标,**When** 查看表面,**Then** 可见 Apple logo 轮廓。

### User Story 4 - 状态栏图标整体左移 (Priority: P2)

从用户面对屏幕视角,当前状态栏图标中键盘+鼠标整体略偏右,需稍微左移。

**Why this priority**: 用户明确要求"稍微往左移一点点",属视觉微调。

**Independent Test**: 对比调整前后菜单栏截图,图标内容整体左移约 2-4 像素。

**Acceptance Scenarios**:

1. **Given** 当前菜单栏图标,**When** 调整后截图对比,**Then** 键盘+鼠标整体向左移动少量,鼠标仍在键盘左侧且不被裁切。

### Edge Cases

- 键帽字母图集分辨率提升不能导致显存暴涨或首屏卡顿。
- 状态栏图标左移不能让鼠标左缘被裁切。
- 3D/2D 两种渲染模式的键盘配色需保持一致。

## Requirements

### Functional Requirements

- **FR-001**: 系统必须让桌面 3D 键盘的每个键帽显示可辨认的字母/符号字符。
- **FR-002**: 系统必须在 3K Retina 屏幕下保持键帽字符清晰锐利。
- **FR-003**: 系统必须按实拍校准键帽配色:主键米白 `#f7f5ef` 左右、修饰键灰色 `#d6d5cf` 左右、Esc/Enter 红色配白字。
- **FR-004**: 系统必须让键盘机身呈现银色铝合金低矮质感。
- **FR-005**: 系统必须让 3D 鼠标呈现 Magic Mouse 特征:白色圆润、无滚轮、Apple logo、电池盖缝。
- **FR-006**: 系统必须将状态栏图标中键盘+鼠标整体向观察者左侧微调。
- **FR-007**: 系统必须保持 2D 与 3D 渲染路径的键盘/鼠标配色一致。

### Key Entities

- **键帽图集(Keycap Atlas)**: 每布局一张纹理图集,含所有唯一键帽的字符与配色。
- **键位规格(KeySpec)**: 每个键的标签、颜色类别(accent)、位置、尺寸。
- **紧凑图标布局(Compact Layout)**: 状态栏图标内猫头/键盘/鼠标的坐标与尺寸。

## Success Criteria

- **SC-001**: 桌面 3D 键盘上至少 26 个字母键的字符在正常观看距离下可辨认。
- **SC-002**: 键帽配色与实拍照片的色相/明度差异在肉眼可接受范围。
- **SC-003**: Magic Mouse 的 Apple logo 在正常观看距离下可辨认。
- **SC-004**: 状态栏图标键盘鼠标整体左移 2-4 物理像素,无元素被裁切。
- **SC-005**: 改动后构建通过,无明显帧率下降。

## Assumptions

- 用户显示器为 3K Retina,允许更高分辨率纹理(图集单元从 96px 提升到 192px 或更高)。
- 键盘布局为 75%(Keychron K3 Max),现有 `keyboardLayout.ts` 已建模。
- 状态栏图标物理尺寸受 macOS 菜单栏限制,左移通过紧凑坐标微调实现。

## Scope

**In Scope**: 桌面 3D 键盘字母/配色/材质、3D Magic Mouse、状态栏图标位置微调、2D 路径配色一致性。
**Out of Scope**: 键盘物理布局重新设计、猫咪本体建模、交互逻辑改动。
