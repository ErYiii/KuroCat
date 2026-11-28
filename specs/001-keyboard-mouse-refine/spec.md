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

## 追加需求(2026-11-28 09:30): 新增 75% 完整键盘布局

用户明确要求:之前只在 65% 布局上修图集是错误的;用户实拍是 **Keychron K3 Max 75% 配列(带完整 F 区)**,要求新增该布局,逐键 1:1 复刻,包含每个键的标签、二级符号、功能图标、配色、尺寸。

**用户确认的范围决策**:
- 新增 `75` 作为**第三选项**,不替换默认 65%(用户在设置里手动切换)。
- 精细度:**逐键完整复刻**(约 84 键),F1-F12 带亮度/音量等功能图标,数字行带二级符号。

### 从实拍照片提取的完整键位表(15U × 6 行)

照片来源:`IMG_6078/6079/6080/6081.HEIC`,俯视图清晰可读。

**Row 0 — F 行(14 键)**:
`Esc`(红) · `F1`(亮度) · `F2`(亮度) · `F3`(任务) · `F4`(窗口) · `F5`(背光) · `F6`(背光) · `F7`(媒体) · `F8`(媒体) · `F9`(媒体) · `F10`(音量) · `F11`(音量) · `F12`(音量) · `Del` · `PgUp` · `PgDn`
实际照片数:第 0 行 Esc + F1~F12 + Del + PgUp + PgDn = 16 键(15U 宽,F1-F12 各 1U)

**Row 1 — 数字行(14 键)**:
`~` · `1` · `2` · `3` · `4` · `5` · `6` · `7` · `8` · `9` · `0` · `-` · `=` · `Backspace`(2U,灰) · `Home`

**Row 2 — Q 行(14 键)**:
`Tab`(1.5U,灰) · `Q` `W` `E` `R` `T` `Y` `U` `I` `O` `P` · `[` · `]` · `\`(1.5U,灰) · `End`

**Row 3 — A 行(13 键)**:
`Caps Lock`(1.75U,灰) · `A` `S` `D` `F` `G` `H` `J` `K` `L` · `;` · `'` · `Enter`(2.25U,红) · `↑`

**Row 4 — Z 行(13 键)**:
`Shift`(2.25U,灰) · `Z` `X` `C` `V` `B` `N` `M` · `,` · `.` · `/` · `Shift`(1.75U,灰) · `←` · `↓` · `→`

**Row 5 — 底行(8 键)**:
`Ctrl`(1.25U,灰) · `Option`(1.25U,灰) · `Cmd`(1.25U,灰) · `Space`(6.25U,白) · `Cmd`(1U,灰) · `Fn`(1U,灰) · `Ctrl`(1U,灰) · `→`

**配色规则(按实拍)**:
- 米白 `#f7f5ef`:所有字母、数字、标点键
- 灰色 `#d7d7d1`:所有修饰键(F1-F12、Tab、Caps、Shift、Ctrl、Option、Cmd、Fn、Backspace、`~`、Del、PgUp/PgDn、方向键)
- 红色 `#e0443c` + 白字:`Esc`、`Enter`

**二级符号(照片可见)**:数字行每个键有上下两行符号(如 `1` 上方 `!`,`2` 上方 `@`,`4` 上方 `$` 等);字母键无二级符号。

### 需要改动的文件(跨层)

1. `src/keyboardLayout.ts`:新增 `'75'` 类型、`KEYBOARD_KEYS_75` 完整数组、`KEYBOARD_LAYOUTS['75']`、vkLookups 注册、resolveKeyByVk 对 75 的 F 键映射。
2. `src/main.ts`:所有 `settings.keyboardLayout === '108' ? '108' : '65'` 判断都要纳入 `'75'`;右键菜单 `data-kblayout` 接受 `'75'`;菜单项加"75% 键盘(完整 F 区)"。
3. `src-tauri/src/config.rs`:`normalize_keyboard_layout` 接受 `"75"`。
4. `locales/*.json`:新增 `keyboard_75` 菜单文案(5 语言)。
5. `src/keyboard3d.ts` / `src/catEngine.ts`:图集 CELL=192 已就绪,二级符号需要图集 tile 支持双行标签(text 顶部 + text 底部)。

---

## 实拍照片复核结论(2026-11-28 10:20)

对 `IMG_6078/6079/6080/6081.HEIC` 逐张放大 + 提高饱和度 + 逐键采样像素亮度后确认,覆盖了此前凭印象写下的三处错误。

### 配列(16U × 6 行,84 键,已 100% 对齐照片)

- **Row 0(16 键,1U×16 满排)**:`esc` F1…F12 ▣ `del` 💡 —— F 区**无分组空隙**,连续 16 个 1U 键。
- **Row 1(15 键)**:`` ` `` 1…0 `-` `=` `backspace`(2U) `pgup`
- **Row 2(15 键)**:`tab`(1.5U) Q…P `[` `]` `\`(1.5U) `pgdn`
- **Row 3(14 键)**:`capslock`(1.75U) A…L `;` `'` `enter`(2.25U) `home`
- **Row 4(14 键)**:`shift`(2.25U) Z…M `,` `.` `/` `shift`(1.75U) `↑` `end`
- **Row 5(10 键)**:`ctrl` `option` `⌘` Space(6.25U) `⌘` `fn` `ctrl` `←` `↓` `→`

右侧独立列(第 1–4 行最右)**自上而下为 `pgup` / `pgdn` / `home` / `end`**,不是常见的 Home/PgUp/PgDn/End 顺序。

### 配色(逐键采样确认)

- 红色**仅 `esc` 与 `enter`** 两个键。
- **F 区是分段配色,不是整排灰**:`F1–F4` 米白、`F5–F8` 灰、`F9–F12` 米白;`▣` / `del` / `💡` 三个为灰。
  (三张不同角度照片一致,饱和度提升后边界清晰,可排除阴影干扰。)
- 其余:字母/数字/标点/空格 = 米白;所有修饰键 = 灰。

### 字体

键帽文字**全小写**:`esc` `tab` `capslock` `shift` `ctrl` `option` `enter` `backspace` `del` `pgup` `pgdn` `home` `end`。
长词(`capslock` / `backspace`)在 192px tile 内需按宽度自动缩字号,否则会溢出。

### 功能图标

F 区与 `▣` / `💡` 用**矢量绘制**而非 Unicode 字符(字符在 ~10px 缩放下会糊成一团):
亮度−、亮度+、双窗口、九宫格、背光−、背光+、上一曲、播放/暂停、下一曲、静音、音量−、音量+、截屏、灯泡。
