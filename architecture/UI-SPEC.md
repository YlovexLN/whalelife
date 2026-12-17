# WhaleLife 前端 UI 设计规范

> 分支：`ui` · 目标技术栈：`pnpm` + `Vue 3.6 (Vapor Interop)` + `Tailwind CSS v4` + `shadcn-vue (reka-ui)`
> 本文档为后续前端重构与开发（包括 DeepSeek v4.1 Flash 等模型协作编写代码）的唯一 UI/UX、配色、排版、对齐与响应式约束基准。

---

## 1. 技术栈与工程边界

1. **包管理与构建**：
   - 前端工程使用 **`pnpm`** 管理依赖，在构建期打包为静态资源（输出至 `core/ui/dist` 或 `core/ui/`），禁止在运行时要求宿主执行 `pnpm` / `npm`。
   - 遵循 WhaleLife 安全策略（见 `core/web.ts` CSP：`script-src 'self'`）：**禁止运行时 CDN 外链**、禁止内联 `<script>` 与 `eval`，所有图标（`lucide-vue-next`）、字体配置与样式均打包进本地产物。
2. **Vue 3.6 Vapor 混合模式约定**：
   - 入口（`main.ts`）必须挂载 `vaporInteropPlugin`：`createApp(App).use(vaporInteropPlugin).mount('#app')`。
   - **业务视图、列表、卡片、状态面板、纯 HTML 展示组件**：使用 `<script setup vapor lang="ts">`，最大化减少虚拟 DOM 开销。
   - **`shadcn-vue` 复杂交互原语（`Dialog` / `Select` / `Popover` / `DropdownMenu` / `Tabs` / `Sheet` 等依赖 `reka-ui` 的组件）**：保留标准 `<script setup lang="ts">`（不加 `vapor`），避免破坏 `reka-ui` 依赖的 VNode/Slot 机制。
3. **插件扩展隔离（iframe 契约）**：
   - 控制台 `#extension:<path>` 与 `#plugin:<id>` 仍通过 `<iframe>` 挂载插件页面，主干不强行注入样式到插件 iframe；插件侧可自行复用本规范的 CSS Token，但**不要求插件统一主题色和布局**。
   - 插件页面的响应式、iframe 容器适配、明暗主题同步及面向小插件的轻量基座见[插件 UI 规范](PLUGIN-UI-SPEC.md)：小插件可使用宿主公开的 `/ui/plugin-base.css` 与 `/ui/plugin-theme.js`，自定义 UI 插件只需遵守其中的必选基线。

---

## 2. 色彩系统与明暗主题规范（Light / Dark Tokens）

沿用 WhaleLife 标志性的**「鸢尾紫（Iris Violet）」**作为品牌主色，采用 **`oklch` 色彩空间**（Tailwind CSS v4 原生推荐）定义语义化 Token，确保明暗切换时视觉亮度一致、对比度达到 **WCAG AA（正文 >= 4.5:1，大字/图标 >= 3:1）**。

### 2.1 主题切换机制
- 根元素 `<html>` 通过 `class="dark"` 与 `color-scheme: light dark` 控制主题；支持 **跟随系统（System） / 浅色（Light） / 深色（Dark）** 三态切换，持久化至 `localStorage('wl-theme')`。
- **防闪烁（FOUC）**：在 `index.html` 挂载首屏前根据 `localStorage` 与 `prefers-color-scheme` 同步设置 `dark` 类名（因 CSP 禁止内联脚本，应作为独立外部小脚本或首屏模块最先同步执行）。

### 2.2 核心语义 Token 对照表（对接 `shadcn-vue` 与 Tailwind v4 `@theme inline`）

| Token 变量 | 浅色模式 (Light) | 深色模式 (Dark) | 用途说明 |
| :--- | :--- | :--- | :--- |
| `--background` | `#f7f8fc` (`oklch(0.978 0.006 270)`) | `#0f1117` (`oklch(0.175 0.012 265)`) | 全局画布底色 |
| `--foreground` | `#272b39` (`oklch(0.285 0.025 268)`) | `#eceef4` (`oklch(0.945 0.008 265)`) | 主文本、标题 |
| `--card` | `#ffffff` (`oklch(1 0 0)`) | `#171a23` (`oklch(0.215 0.015 265)`) | 卡片、Panel、侧边栏底色 |
| `--card-foreground` | `#272b39` | `#eceef4` | 卡片内主文本 |
| `--popover` | `#ffffff` | `#1c202b` (`oklch(0.24 0.016 265)`) | 浮层、下拉菜单、Tooltip |
| `--popover-foreground` | `#272b39` | `#eceef4` | 浮层文本 |
| `--primary` | `#6158d9` (`oklch(0.54 0.19 278)`) | `#7c74e6` (`oklch(0.64 0.18 278)`) | 主按钮、激活态、品牌强调色 |
| `--primary-foreground` | `#ffffff` | `#ffffff` | 主按钮文字（对比度 > 4.5:1） |
| `--primary-hover` | `#5047c4` | `#8f88ed` | 主色悬停态 |
| `--primary-soft` | `#f0edfc` | `oklch(0.64 0.18 278 / 0.16)` | 导航激活背景、标签底色、品牌徽章底 |
| `--secondary` | `#f1f2f8` | `#222634` | 次级按钮、静态徽章底色 |
| `--secondary-foreground` | `#3d4254` | `#d2d6e3` | 次级容器文本 |
| `--muted` | `#f3f4f9` | `#1e222e` | 禁用区域、代码块底色、骨架屏 |
| `--muted-foreground` | `#6c7284` | `#949ab0` | 辅助说明、时间戳、面包屑 |
| `--accent` | `#f0edfc` | `#25233d` | 列表/菜单项悬停高亮背景 |
| `--accent-foreground` | `#6158d9` | `#a9a3f5` | 高亮项文字 |
| `--destructive` | `#c04d59` | `#f27480` | 危险操作主色 |
| `--destructive-foreground` | `#ffffff` | `#171a23` | 危险按钮文字 |
| `--border` | `#e9ebf1` | `#282d3d` | 卡片描边、分割线（禁止纯白/纯黑生硬边框） |
| `--input` | `#dfe2ec` | `#31374a` | 表单输入框边框 |
| `--ring` | `#6158d9` | `#7c74e6` | Focus-visible 焦点环 |

### 2.3 功能状态色（Semantic Status）
| 状态 | 浅色 (Text / Bg / Border) | 深色 (Text / Bg / Border) | 适用场景 |
| :--- | :--- | :--- | :--- |
| **Success** | `#1f8563` / `#eaf7f2` / `#c5ebd9` | `#4fd1a5` / `oklch(0.76 0.14 162 / 0.14)` / `#245443` | 核心已连接、插件运行中、保存成功 |
| **Warning** | `#b26b00` / `#fff7e6` / `#fae1b3` | `#f5b841` / `oklch(0.80 0.15 75 / 0.14)` / `#594218` | 代理异常、待更新、上下文预警 |
| **Destructive** | `#c04d59` / `#fff5f6` / `#fae3e6` | `#f27480` / `oklch(0.68 0.18 18 / 0.16)` / `#5e2830` | 停止/卸载/删除、插件报错、断开连接 |
| **Info** | `#4f46c5` / `#f0edfc` / `#dcd6f9` | `#9992f5` / `oklch(0.64 0.18 278 / 0.15)` / `#38346e` | 提示横幅、插件来源说明 |

### 2.4 深色模式细节要求
- **禁止纯黑（`#000000`）做背景**：最深底色为 `#0f1117`，通过层级递进（画布 `#0f1117` -> 卡片 `#171a23` -> 浮层 `#1c202b`）表达纵深；深色下弱化外部投影，改用 `1px solid var(--border)` 与微弱顶部内高光（`inset 0 1px 0 oklch(1 0 0 / 0.04)`）区分层次。
- **图片与二维码**：深色模式下插件图标或二维码若为透明底黑图，容器需保留浅色衬底（如 `bg-white/95 p-1.5 rounded-lg`）。

### 2.5 Tailwind v4 CSS 模板（`src/styles/main.css` 直接复用）
```css
@import "tailwindcss";

@custom-variant dark (&:where(.dark, .dark *));

:root {
  color-scheme: light;
  --background: oklch(0.978 0.006 270);
  --foreground: oklch(0.285 0.025 268);
  --card: oklch(1 0 0);
  --card-foreground: oklch(0.285 0.025 268);
  --popover: oklch(1 0 0);
  --popover-foreground: oklch(0.285 0.025 268);
  --primary: oklch(0.54 0.19 278);
  --primary-foreground: oklch(1 0 0);
  --primary-hover: oklch(0.47 0.19 278);
  --primary-soft: oklch(0.955 0.028 282);
  --secondary: oklch(0.958 0.008 270);
  --secondary-foreground: oklch(0.37 0.025 268);
  --muted: oklch(0.962 0.006 270);
  --muted-foreground: oklch(0.55 0.022 268);
  --accent: oklch(0.955 0.028 282);
  --accent-foreground: oklch(0.54 0.19 278);
  --destructive: oklch(0.58 0.16 14);
  --destructive-foreground: oklch(1 0 0);
  --border: oklch(0.935 0.008 270);
  --input: oklch(0.905 0.012 270);
  --ring: oklch(0.54 0.19 278);
  --radius: 0.75rem;
}

.dark {
  color-scheme: dark;
  --background: oklch(0.175 0.012 265);
  --foreground: oklch(0.945 0.008 265);
  --card: oklch(0.215 0.015 265);
  --card-foreground: oklch(0.945 0.008 265);
  --popover: oklch(0.24 0.016 265);
  --popover-foreground: oklch(0.945 0.008 265);
  --primary: oklch(0.64 0.18 278);
  --primary-foreground: oklch(1 0 0);
  --primary-hover: oklch(0.70 0.17 278);
  --primary-soft: oklch(0.64 0.18 278 / 0.16);
  --secondary: oklch(0.265 0.018 265);
  --secondary-foreground: oklch(0.875 0.012 265);
  --muted: oklch(0.245 0.015 265);
  --muted-foreground: oklch(0.68 0.02 265);
  --accent: oklch(0.275 0.04 278);
  --accent-foreground: oklch(0.76 0.14 278);
  --destructive: oklch(0.68 0.17 18);
  --destructive-foreground: oklch(0.215 0.015 265);
  --border: oklch(0.295 0.018 265);
  --input: oklch(0.335 0.02 265);
  --ring: oklch(0.64 0.18 278);
}

@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-primary-hover: var(--primary-hover);
  --color-primary-soft: var(--primary-soft);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-destructive-foreground: var(--destructive-foreground);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);
}
```

---

## 3. 排版规范（Typography）

### 3.1 字体栈
- **无衬线正文字体**：`Inter, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, -apple-system, sans-serif`
- **等宽字体（代码、日志、模型 ID、Token 计数）**：`"JetBrains Mono", "Cascadia Code", Consolas, "Courier New", monospace`

### 3.2 字号与行高阶梯（严格使用 Tailwind 语义类，禁止随意写 `13.5px` 等零散数值）
| 角色 | Tailwind 类 | 字号 / 行高 | 字重 / 字距 | 适用场景 |
| :--- | :--- | :--- | :--- | :--- |
| **Page H1** | `text-2xl leading-tight` | `24px / 1.25` | `font-semibold tracking-tight` | 页面主标题（如「概览」「模型服务」） |
| **Section H2** | `text-lg leading-snug` | `18px / 1.35` | `font-semibold tracking-tight` | 区块/卡片主标题 |
| **Card H3** | `text-sm leading-snug` | `14px / 1.4` | `font-semibold` | 子面板标题、卡片标题 |
| **Body** | `text-sm leading-relaxed` | `14px / 1.6` | `font-normal` | 正文、聊天气泡、表单标签值 |
| **Compact / UI** | `text-[13px] leading-normal` 或 `text-xs` | `12px–13px / 1.5` | `font-medium` | 导航项、按钮、表格单元格、标签页 |
| **Caption / Meta** | `text-xs leading-normal` | `12px / 1.5` | `font-normal text-muted-foreground` | 表单说明、副标题、面包屑、时间戳 |
| **Eyebrow / Badge** | `text-[11px] leading-none` | `11px / 1` | `font-semibold tracking-wider uppercase` | 侧栏分组标题、极小数字角标 |

### 3.3 排版硬规则
1. **数字等宽对齐**：所有统计数值、分页页码、Token 用量、时间戳、日志行号必须加 `tabular-nums`（`font-variant-numeric: tabular-nums`），防止数据刷新时抖动。
2. **长文本与溢出防护**：
   - 模型 ID、文件路径、URL、JSON 键名必须加 `break-all` 或 `overflow-wrap: anywhere`。
   - Flex / Grid 子项内的单行截断文本必须在父容器加 `min-w-0`，文本自身加 `truncate`。
   - 多行标题与提示说明配合 `text-balance` 或 `text-pretty` 防止孤字换行。

---

## 4. 间距、圆角、网格与对齐规范（Layout & Alignment）

### 4.1 基准网格与容器尺寸
- 采用 **4px 基准网格**（Tailwind 默认 `1 = 4px`），核心间距梯度为 `4px (1)`、`8px (2)`、`12px (3)`、`16px (4)`、`20px (5)`、`24px (6)`、`32px (8)`。
- **全局框架尺寸**：
  - 左侧固定侧边栏：`w-[232px]`（平板收窄至 `w-[208px]`，移动端转为抽屉 `Sheet`）。
  - 顶部栏（Topbar）：`h-14`（`56px`）或 `h-16`（`64px`），`sticky top-0 z-20`，`backdrop-blur-md bg-card/85 border-b`。
  - 主内容区（`<main>`）：`max-w-[1440px] mx-auto w-full`，内边距桌面 `p-6 lg:p-8`、移动端 `p-4`。

### 4.2 圆角体系（Radius Hierarchy，外大内小）
| 层级 | Tailwind 类 | 实际圆角 | 适用对象 |
| :--- | :--- | :--- | :--- |
| **大容器** | `rounded-xl` | `12px–14px` | Card、Panel、Dialog、欢迎页、登录卡片 |
| **中控件** | `rounded-lg` | `8px` | Button、Input、Select、导航项、通知横幅 |
| **小元素** | `rounded-md` / `rounded-full` | `6px` / `9999px` | Badge、Tag、IconButton、开关、头像 |

### 4.3 对齐原则（严禁视觉错位）
1. **页头对齐（Page Header）**：
   - 左侧：标题 `h1` + 一行简短副标题 `p`（`mt-1 text-xs text-muted-foreground`）。
   - 右侧：操作按钮组（`flex items-center gap-2 shrink-0`），与左侧标题顶部对齐（`items-start`）或在单行时垂直居中；移动端空间不足时自动换行（`flex-wrap`），操作组不挤压标题。
2. **卡片内部结构对齐**：
   - 标准卡片采用三段式纵向 Flex：`flex flex-col` -> `CardHeader` -> `CardContent (flex-1)` -> `CardFooter (mt-auto pt-4 border-t)`，确保网格中多张卡片的**底部操作按钮始终处于同一水平线**。
   - 卡片内文字与图标左边缘严格对齐在同一基准线（`px-5` 或 `px-6`）。
3. **表单对齐与标签规范**：
   - **统一采用「上标签 + 下控件」纵向结构**（`grid gap-1.5`），避免左右混排导致不同字段宽度参差不齐。
   - 多列表单使用 `grid grid-cols-1 md:grid-cols-2 gap-4`（或 3 列 `lg:grid-cols-3`），底部保存栏统一**右对齐**（`flex justify-end gap-2 pt-4 border-t`），主操作按钮在最右侧（符合 `shadcn-vue` DialogFooter 规范）。
   - 开关（Switch / Checkbox）行采用左右两端对齐（`flex items-center justify-between gap-4`），左侧为「标题 + 说明」，右侧为控件。
4. **图标与文字对齐**：
   - 按钮、导航、面包屑中的图标与文字统一 `inline-flex items-center gap-2`，图标固定 `size-4 shrink-0`（`16px`），严禁被长文本压扁。
5. **列表与表格对齐**：
   - 文本列左对齐，数值/价格/Token/耗时列右对齐且加 `tabular-nums`，状态徽章列居中或左对齐，操作列右对齐。

---

## 5. 响应式设计方案（Responsive & Container Queries）

WhaleLife 需同时兼容 **宽屏桌面（>= 1440px）**、**普通笔记本（1024px–1280px）**、**平板/窄窗口（768px–1023px）** 以及 **手机端（< 768px）**。

### 5.1 断点策略（Tailwind Mobile-First）
| 断点 | 宽度范围 | 布局行为 |
| :--- | :--- | :--- |
| **默认（Mobile）** | `< 768px` | 侧边栏隐藏为抽屉（`Sheet`），Topbar 显示汉堡菜单按钮；统计卡 1–2 列；表单单列；对话框居中留白 `mx-4`；聊天页面高度 `h-[calc(100dvh-3.5rem)]`。 |
| **`md:`（Tablet）** | `768px – 1023px` | 侧边栏默认收起或窄栏；`overview-grid` 单列；`stats-grid` 2 列；插件卡片 2 列；Topbar 隐藏非关键文字状态（保留状态点）。 |
| **`lg:`（Desktop）** | `1024px – 1439px` | 侧边栏固定显示（支持折叠）；`stats-grid` 4 列；双栏布局恢复（如概览主/侧栏、绑定配置双列）。 |
| **`xl:` / `2xl:`** | `>= 1280px` | 宽屏呼吸感增强（`px-8 py-8`），插件网格自适应 3–4 列。 |

### 5.2 容器查询（`@container`）优先原则
- 由于左侧边栏可折叠（Collapsed），主工作区宽度不仅取决于视口，也取决于侧边栏状态。因此**卡片网格、聊天消息栏、模型配置表单容器**应标注 `@container`：
  - 示例：`@container` 容器内使用 `grid-cols-1 @md:grid-cols-2 @xl:grid-cols-3`，确保侧边栏展开/收起时内部排版自动重排而不出现横向溢出。

### 5.3 触控与无障碍（A11y）
- 移动端及触屏设备（`pointer: coarse`）下，所有可点击元素（按钮、导航项、菜单项、图标按钮）最小命中区域为 **`44px x 44px`**（可用 `min-h-11` 或透明扩展区域实现）。
- 禁止水平滚动条泄漏（`overflow-x-hidden` 仅作为兜底，根本解法是所有 Grid/Flex 子项加 `min-w-0`）。
- 所有交互控件必须支持键盘导航与清晰的 `:focus-visible` 轮廓（`focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2`）。

---

## 6. 核心视图组件与布局模板（供代码生成参照）

### 6.1 App Shell（全局骨架）
- **结构**：`Sidebar (固定/抽屉)` + `Main Column (Topbar + Scrollable Content)`。
- **聊天页（`#chat`）与插件页（`#extension` / `#plugin`）特殊高度**：必须占满剩余视口高度（`h-[calc(100dvh-3.5rem)] flex flex-col overflow-hidden`），内部消息流或 `<iframe>` 独立滚动，外部页面不出现双滚动条。

### 6.2 对话工作台（Chat View）
- **消息气泡**：用户消息右对齐（`bg-primary text-primary-foreground rounded-2xl rounded-br-sm`），助手消息左对齐（`bg-card border rounded-2xl rounded-bl-sm`），最大宽度 `max-w-[85%] lg:max-w-[75%]`。
- **输入框（Composer）**：底部吸底，带阴影/边框聚焦态，支持自适应高度 `textarea` + 底部工具栏（左：模型/上下文指示器；右：附件/发送按钮）。
- **时间轴/跳转导轨（Chat Rail）**：仅在 `md:` 及以上显示，移动端自动隐藏。

### 6.3 推荐 `shadcn-vue` 组件映射表
| 原生手写组件 | 替换为 `shadcn-vue` 组件 | 说明 |
| :--- | :--- | :--- |
| `.panel` / `.stat-card` / `.plugin-card` | `Card`, `CardHeader`, `CardTitle`, `CardContent`, `CardFooter` | 统一圆角、描边与间距 |
| `.btn` | `Button` (`default` / `secondary` / `outline` / `ghost` / `destructive`) | 统一尺寸 `sm` / `default` / `icon` |
| `.tabs` | `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent` | 自带键盘左右切换与无障碍属性 |
| `<dialog>` | `Dialog` / `AlertDialog` / `Sheet` | 确认框用 `AlertDialog`，插件商店抽屉用 `Sheet` |
| `.plugin-nav-menu` | `DropdownMenu` | 自动处理边界碰撞、Esc 关闭与焦点恢复 |
| `.toast` | `Sonner` (`vue-sonner`) | 替换手写单一 Toast，支持堆叠、明暗主题同步与自动消失 |
| 表单控件 | `Input`, `Textarea`, `Select`, `Switch`, `Label`, `Badge` | 统一高度（`h-9`）与焦点环 |

---

## 7. 推荐目录结构（前端工程拆分参考）

```text
frontend/                 # 或 apps/web（由 pnpm 管理）
├── package.json          # vue@^3.6.0-rc, tailwindcss@^4, @tailwindcss/vite, reka-ui
├── vite.config.ts        # 输出至 core/ui/dist 或独立静态目录，禁止外部 CDN
├── components.json       # shadcn-vue 配置（Tailwind v4 + TypeScript）
└── src/
    ├── styles/
    │   └── main.css      # @import "tailwindcss"; @theme inline { ... } 明暗 Token
    ├── components/
    │   ├── ui/           # shadcn-vue 基础组件（按需生成）
    │   └── layout/       # AppShell, AppSidebar, Topbar, ThemeToggle (可用 vapor)
    ├── composables/      # useTheme, useApi, useMediaQuery
    ├── views/            # Overview, Models, Bindings, Personas, Chat, Memory, Plugins, Logs
    ├── App.vue
    └── main.ts           # 注册 vaporInteropPlugin
```
