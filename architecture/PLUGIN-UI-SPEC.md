# WhaleLife 插件 UI 规范

> 适用于通过 `ctx.web.page()` 注册、在控制台 iframe 中展示的插件页面。
> 核心原则：**所有方案都以响应式适配为前提**（320px 手机到 1440px+ 桌面、侧栏折叠/展开、iframe 尺寸动态变化均须可用），在此前提下提供**两种开箱即用的基础方案**与**一套高度自定义方案**，不限制插件自己的品牌色、视觉风格和交互形态。
> 页面注册、路径、鉴权和生命周期契约见 [PLUGINS.md](PLUGINS.md#设置页与独立页面)；控制台自身的视觉基准见 [UI-SPEC.md](UI-SPEC.md)。

## 0. 三种开发路径总览（两种基础 + 高度自定义）

| 路径 | 定位 | 适合场景 | 你需要做什么 |
| --- | --- | --- | --- |
| **基础方案 A1：轻量表单 / 设置页** | 零构建、单栏卡片 | 简单设置页、密钥配置、开关表单、轻量状态查看 | 引入 `/ui/plugin-base.css` + `/ui/plugin-theme.js`，使用 `.wl-page` + `.wl-card` + `.wl-field` 等类写纯 HTML。响应式、主题、表单控件与触屏命中区开箱即用。 |
| **基础方案 A2：数据工作台 / 多分区页** | 零构建、宽屏分栏与多页签 | 规则列表、日志/任务监控、多子模块配置、列表 + 详情管理页 | 同样基于 `/ui/plugin-base.css` + `/ui/plugin-theme.js`，使用 `.wl-page.wl-page-wide`、`.wl-tabs`、`.wl-split`、`.wl-grid`、`.wl-stat`、`.wl-table-wrap`，并可覆盖 `--wl-*` 变量体现插件特色。 |
| **高级方案 B：高度自定义插件页** | 自建 UI / 任意框架 | 游戏、画布、可视化编排、聊天/语音工作台、独立品牌视觉或 Vue/React/Canvas 应用 | 完全保留自己的 HTML/CSS/JS、框架、主题色与布局；**只需严格满足第 1 节响应式前提与第 4 节自定义必选基线**。可选单独引入 `/ui/plugin-theme.js` 同步明暗主题。 |

三种路径允许平滑过渡与混用：可以从 A1 起步，业务变复杂后加 `.wl-tabs` / `.wl-split` 升级到 A2，或保留 `/ui/plugin-theme.js` 切换为 B。**无论选哪条路径，响应式与 iframe 容器适配都是不可省略的硬前提。**

## 1. 共同前提：响应式与 iframe 容器适配（所有方案必选）

插件页面挂载在控制台主内容区的同源 `<iframe>` 内，宽度会随左侧导航栏折叠、窗口缩放、平板/手机视口持续变化。任何插件页都必须满足以下前提：

1. **视口声明**：`<head>` 必须包含 `<meta name="viewport" content="width=device-width, initial-scale=1" />`。
2. **全宽度区间可用（320px – 1440px+）**：
   - 页面级不得出现横向溢出：任意宽度下 `document.documentElement.scrollWidth <= window.innerWidth`。
   - 不写死超过 `320px` 的固定宽度（如 `width: 900px`、`min-width: 600px`）；容器使用 `width: 100%; max-width: 100%`。
   - 所有 Flex/Grid 子项设置 `min-width: 0`，长链接、ID、日志、JSON 使用 `overflow-wrap: anywhere` 或局部滚动容器。
3. **窄屏自动降级（≤ 640px）与容器响应**：
   - 多列网格和左右分栏在窄屏必须自动改为单列或上下堆叠；推荐使用 `repeat(auto-fit, minmax(min(100%, 220px), 1fr))`、媒体查询或 CSS 容器查询（`@container`），不要在窄屏强行并排挤压。
   - 工具栏、标签栏、按钮操作区使用 `flex-wrap: wrap`，允许自动换行。
   - 不要用 `screen.width` 或固定桌面假设决定布局；iframe 内的 `window.innerWidth` 与容器内联宽度就是实际可用宽度。
4. **表格、媒体与画布**：
   - 宽表格放入独立的横向滚动容器（`overflow-x: auto; max-width: 100%`），禁止由表格撑破整页。
   - 图片、视频、SVG、`<canvas>` 不超过容器宽度（`max-width: 100%; height: auto`）；canvas/图表必须用 `ResizeObserver` 监听容器尺寸变化重绘（同时考虑 `devicePixelRatio`）。
5. **触屏与动态视口**：
   - 在触屏设备上（`@media (pointer: coarse)`），可点击的按钮、标签、输入框、复选框命中高度不小于 `44px`。
   - 使用 `min-height: 100dvh`（或 `100%`）而非仅靠 `100vh`，避免移动端地址栏收放裁切底部操作。
6. **iframe 容器礼仪**：
   - 宿主已经在 iframe 外提供页面标题、路径、父子插件切换条与重新加载按钮；**插件页不要重复绘制控制台侧栏或全局顶栏**。
   - 内容超出高度时在 iframe 内正常滚动，不要在 `html`/`body` 上写死 `overflow: hidden` 导致底部操作不可达（全屏画布/游戏除外，见第 4.2 节）。
   - 避免整页 `position: fixed` 遮挡；使用底部吸底操作条时必须给主内容留出足够的 `padding-bottom`。
   - 直接在浏览器新标签打开 `/plugins/<完整插件ID>/...` 时也应正常显示，不依赖宿主未承诺的全局变量。

## 2. 基础方案 A1：轻量表单 / 设置页（零构建）

适合绝大多数小插件和单页设置。引入宿主公开的 `/ui/plugin-base.css` 与 `/ui/plugin-theme.js`，即可获得完整的响应式、明暗主题、表单排版和触屏适配。

### 2.1 最小模板

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>示例插件设置</title>
    <link rel="stylesheet" href="/ui/plugin-base.css" />
    <script src="/ui/plugin-theme.js"></script>
  </head>
  <body>
    <main class="wl-page">
      <header class="wl-header">
        <div>
          <h1 class="wl-title">示例插件</h1>
          <p class="wl-desc">说明这个设置页做什么。</p>
        </div>
        <span class="wl-badge wl-badge-success">运行中</span>
      </header>

      <section class="wl-card wl-stack">
        <h2 class="wl-card-title">基础设置</h2>
        <div class="wl-field">
          <label class="wl-label" for="token">访问令牌</label>
          <input class="wl-input" id="token" type="password" autocomplete="off" />
          <p class="wl-hint">留空表示保持已保存的值不变。</p>
        </div>
        <div class="wl-field">
          <label class="wl-label" for="interval">同步间隔（秒）</label>
          <input class="wl-input" id="interval" type="number" min="5" step="1" />
        </div>
        <p class="wl-alert wl-alert-error" id="error" role="alert" hidden></p>
        <p class="wl-alert wl-alert-success" id="notice" role="status" hidden></p>
        <div class="wl-actions">
          <button class="wl-btn wl-btn-primary" id="save" type="button">保存设置</button>
        </div>
      </section>
    </main>
    <!-- 业务脚本由本插件自己注册：ctx.web.page('/plugins/example/settings.js', ...) -->
    <script src="/plugins/example/settings.js"></script>
  </body>
</html>
```

宿主只提供通用基座与 `/ui/` 资源；插件自己的脚本和接口仍按 [PLUGINS.md](PLUGINS.md#设置页与独立页面) 注册在 `/plugins/<完整ID>/` 下：

```ts
ctx.web.page('/plugins/example/settings', (_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(html);
}, { title: '示例设置', settings: true, navigation: true });

ctx.web.page('/plugins/example/settings.js', (_req, res) => {
  res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(script);
});
```

## 3. 基础方案 A2：数据工作台 / 多分区页（零构建增强）

适合需要**指标概览 + 多分区标签 + 列表与详情分栏 + 数据表格**的插件，同样零构建，直接复用 `/ui/plugin-base.css` 的扩展布局类，并可通过覆盖 `--wl-*` 变量自定义品牌色。

### 3.1 工作台模板骨架

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>规则与状态工作台</title>
    <link rel="stylesheet" href="/ui/plugin-base.css" />
    <script src="/ui/plugin-theme.js"></script>
    <style>
      /* 可选：覆盖品牌主色，其余明暗表面与响应式规则由基座提供 */
      :root { --wl-primary: oklch(0.56 0.16 200); --wl-ring: var(--wl-primary); }
      :root.dark { --wl-primary: oklch(0.68 0.15 200); }
    </style>
  </head>
  <body>
    <main class="wl-page wl-page-wide">
      <header class="wl-header">
        <div>
          <h1 class="wl-title">自动化工作台</h1>
          <p class="wl-desc">管理触发规则并查看近期执行记录。</p>
        </div>
        <div class="wl-row">
          <span class="wl-badge wl-badge-success">已连接</span>
          <button class="wl-btn wl-btn-primary" type="button">新建规则</button>
        </div>
      </header>

      <!-- 响应式指标卡：宽屏多列，窄屏自动单列 -->
      <section class="wl-grid">
        <div class="wl-card wl-stat"><span class="wl-stat-label">启用规则</span><span class="wl-stat-value">12</span></div>
        <div class="wl-card wl-stat"><span class="wl-stat-label">今日触发</span><span class="wl-stat-value">348</span></div>
        <div class="wl-card wl-stat"><span class="wl-stat-label">失败次数</span><span class="wl-stat-value">0</span></div>
      </section>

      <!-- 分区标签：窄屏自动换行，触屏 44px 命中区 -->
      <div class="wl-tabs" role="tablist" aria-label="工作台分区">
        <button class="wl-tab" role="tab" aria-selected="true" type="button">规则列表</button>
        <button class="wl-tab" role="tab" aria-selected="false" type="button">执行记录</button>
      </div>

      <!-- 主从分栏：>= 860px 左右分栏，< 860px 自动上下堆叠 -->
      <section class="wl-split">
        <aside class="wl-card wl-stack">
          <h2 class="wl-card-title">筛选条件</h2>
          <div class="wl-field">
            <label class="wl-label" for="q">关键词</label>
            <input class="wl-input" id="q" type="search" placeholder="按名称或 ID 过滤" />
          </div>
        </aside>
        <div class="wl-card wl-stack">
          <h2 class="wl-card-title">规则明细</h2>
          <div class="wl-table-wrap">
            <table class="wl-table">
              <thead><tr><th>名称</th><th>状态</th><th>最近触发</th></tr></thead>
              <tbody><tr><td>每日摘要</td><td><span class="wl-badge wl-badge-success">启用</span></td><td class="wl-mono">09:00</td></tr></tbody>
            </table>
          </div>
        </div>
      </section>
    </main>
  </body>
</html>
```

### 3.2 基座完整可用类一览（A1 / A2 共用）

所有类以 `.wl-` 为前缀，定义见 `/ui/plugin-base.css`，可按需覆盖：

| 分类 | 类名 | 说明 |
| --- | --- | --- |
| 页面 | `.wl-page`、`.wl-page-wide` | 居中内容容器（带 `container-type: inline-size`），标准 1080px / 宽工作台 1360px，窄屏自动收窄 |
| 页头 | `.wl-header`、`.wl-title`、`.wl-desc` | 标题 + 说明 + 右侧状态/操作自动换行 |
| 布局 | `.wl-stack`、`.wl-row`、`.wl-row-between`、`.wl-grid`、`.wl-split` | 纵向堆叠、横向换行、两端对齐、自适应网格、宽屏左右/窄屏上下分栏 |
| 导航/指标 | `.wl-tabs`、`.wl-tab`、`.wl-stat`、`.wl-stat-label`、`.wl-stat-value` | 分区标签栏（`aria-selected="true"` 或 `.is-active` 高亮）、等宽数字指标卡 |
| 卡片 | `.wl-card`、`.wl-card-title`、`.wl-card-desc` | 边框、圆角、主题底色 |
| 表单 | `.wl-field`、`.wl-label`、`.wl-input`、`.wl-select`、`.wl-textarea`、`.wl-check`、`.wl-hint` | 纵向字段布局、输入控件、复选行、说明文字 |
| 按钮 | `.wl-actions`、`.wl-btn`、`.wl-btn-primary`、`.wl-btn-danger`、`.wl-btn-ghost` | 操作栏自动换行；≤ 640px 按钮自动拉伸；触屏 44px 命中区 |
| 反馈 | `.wl-alert`、`.wl-alert-error`、`.wl-alert-success`、`.wl-alert-warning`、`.wl-badge`、`.wl-badge-success`、`.wl-badge-warning`、`.wl-badge-danger` | 错误/成功/警告提示和状态徽章 |
| 数据 | `.wl-table-wrap`、`.wl-table`、`.wl-code`、`.wl-pre`、`.wl-empty` | 表格横向滚动容器、表格、等宽文本/代码块、空态 |
| 工具 | `.wl-muted`、`.wl-mono`、`.wl-break`、`.wl-sr-only` | 辅助文字、等宽、强断行、屏幕阅读器专用文字 |

### 3.3 可覆盖的 CSS 变量

基座内置与主控制台一致的浅色/深色 Token，插件只需覆盖想改的变量，不需要复制整套颜色：

- 基础：`--wl-bg`、`--wl-fg`、`--wl-card`、`--wl-card-fg`、`--wl-muted`、`--wl-muted-fg`、`--wl-border`、`--wl-input`
- 品牌/状态：`--wl-primary`、`--wl-primary-fg`、`--wl-primary-hover`、`--wl-primary-soft`、`--wl-danger`、`--wl-danger-fg`、`--wl-danger-soft`、`--wl-success`、`--wl-success-soft`、`--wl-warning`、`--wl-warning-soft`、`--wl-ring`
- 形状/字体：`--wl-radius`、`--wl-font-sans`、`--wl-font-mono`

## 4. 高级方案 B：高度自定义插件页（自由设计与必选基线）

如果你的插件需要完全独立的视觉设计、前端框架（Vue / React / Svelte / Lit / 纯 Canvas / WebGL）或复杂交互（如跑团面板、角色卡、音视频控制台、可视化流程编辑器），**无需引入 `/ui/plugin-base.css`，也不必沿用宿主配色或 `.wl-*` 类**。

在满足**第 1 节响应式与 iframe 容器前提**的基础上，遵守以下必选基线即可：

### B1 响应式断点与容器适配（高自由度下的实操规范）

- **优先使用容器查询与流式布局**：iframe 宽度受侧栏展开/收起影响，可能处于 680px–960px 的过渡区间；对内部模块使用 `container-type: inline-size` + `@container` 比单纯依赖视口媒体查询更稳。
- **移动端抽屉或折叠面板**：复杂工作台如果有内部侧栏/属性检查器，在 `<= 768px` 下应改为可折叠抽屉、底部弹窗或分页签，而不是把主画布压成一条细缝。
- **全屏画布 / 沉浸式工作区例外**：如果页面本身是充满整个 iframe 的画布/棋盘/聊天窗，可使用 `height: 100dvh; display: flex; flex-direction: column; overflow: hidden`，但必须保证内部消息区/工具面板可独立滚动，且在 320px 宽与 560px 高的窄矮屏下主操作区不被裁切。
- **动态重绘**：Canvas / SVG / 图表用 `ResizeObserver` 观察容器尺寸变化并按 `window.devicePixelRatio` 重设缓冲区，避免拉伸模糊或裁剪。

### B2 明暗主题与品牌视觉共存

- 至少设置 `:root { color-scheme: light dark; }` 并提供 `@media (prefers-color-scheme: dark)` 回退。
- **推荐只引入 `/ui/plugin-theme.js`**（约 2KB，无样式侵入）：它会根据控制台主题切换维护 `html.dark`、`data-theme-mode` 并派发 `whalelife:theme-change` 事件；你可以将自己的设计 Token 映射到 `:root` 与 `:root.dark`。
- **固定暗色/特定主题画布**：如果某插件核心体验本身是深色舞台（例如赛博风仪表盘、游戏画面），允许保留专属背景色，但必须保证所有文字、边框与控件在浅色和深色宿主外壳下都边界清晰，且正文与背景对比度满足 WCAG AA（正文 ≥ 4.5:1，大字/图标 ≥ 3:1）。
- 透明底图标、徽章、二维码在深色模式下必须提供浅色衬底或切换深色版本。

### B3 构建产物与离线可用（使用打包工具时）

- 插件若使用 Vite / esbuild 等构建工具，**发行包中必须直接包含构建后的静态产物**，运行期禁止依赖 `npm`/`pnpm` 现装或外部 CDN（离线、内网和隐私环境也要可用）。
- 所有静态资源路径均应以本插件前缀 `/plugins/<完整插件ID>/...` 注册并提供（或内联/相对路径加载），并正确设置 `Content-Type` 与合理的缓存头；HTML 入口建议 `Cache-Control: no-store`。
- 不要依赖外部字体 CDN；中文字体栈应提供本机系统字体回退。

### B4 交互、无障碍与安全边界

- **键盘与焦点**：所有可操作元素可用 Tab 聚焦，`:focus-visible` 清晰可见；不要只靠 hover 展示必要操作（触屏无 hover）。
- **语义与状态**：表单控件有 `<label>` 或 `aria-label`；错误用 `role="alert"`，状态/成功用 `role="status"`；不要只靠颜色表达状态。
- **防误触与稳健性**：破坏性操作二次确认；请求进行中禁用重复提交；失败提供可读错误与重试；遵循 `prefers-reduced-motion: reduce`。
- **安全隔离**：所有用户数据与错误文案输出前转义；不把密钥/令牌回传到 HTML；写操作使用 JSON POST 并校验大小与字段；不读取 `window.parent` 的 DOM、私有状态或控制台内部 API；不另开无鉴权管理端口。
- **入口与生命周期**：`ctx.web.page(path, handler, { title, settings?, navigation? })` 的 `path` 必须在 `/plugins/<完整插件ID>/` 下且不含 `?`、`#`、`%`、反斜杠或空白；每插件最多一个 `settings: true` 页面；停用/故障时清理定时器、轮询与 WebSocket；刷新后能独立恢复状态。

## 5. 宿主公开资源与主题同步协议

### 5.1 公开静态资源（新宿主提供，同源）

| 路径 | 用途 | 适用方案 |
| --- | --- | --- |
| `/ui/plugin-base.css` | 轻量基座：`--wl-*` 变量、`.wl-*` 响应式表单/工作台/分栏/标签/表格类 | 方案 A1、A2（或 B 局部参考） |
| `/ui/plugin-theme.js` | 主题同步：读取 `localStorage('wl-theme')`、接收宿主消息、监听系统偏好，维护 `html.dark` / `data-theme-mode` / `color-scheme`，派发 `whalelife:theme-change` | 方案 A1、A2、B 通用 |
| `/ui/theme-init.js` | 首屏初始化经典脚本（仅设置初始模式，后续变化需自行监听） | 方案 B 按需选用 |

这些资源是**可选增强**：旧宿主可能返回 404 或不发主题消息；插件页不能因为它们缺失而白屏或不可用，至少保留 `@media (prefers-color-scheme: dark)` 与基础 HTML 可用性。

### 5.2 DOM 约定与同源消息协议

- `document.documentElement.classList.contains('dark')`：当前是否深色；
- `document.documentElement.dataset.themeMode`：`system` / `light` / `dark`；
- `document.documentElement.style.colorScheme`：`light` / `dark`；
- 窗口事件 `whalelife:theme-change`：`event.detail = { mode, dark }`。

宿主 → 插件 iframe（在 iframe `load`、控制台手动切主题、`system` 模式下系统偏好变化时发送）：

```json
{ "type": "whalelife:theme", "mode": "system|light|dark", "dark": true }
```

插件 → 宿主（脚本晚于 iframe `load` 挂载时可主动请求补发；宿主只接受同源且来自当前 iframe 的消息）：

```json
{ "type": "whalelife:theme-request" }
```

### 5.3 高度自定义 UI 的最小主题 + 尺寸监听示例

```js
const root = document.documentElement;
const readTheme = () => ({
  dark: root.classList.contains('dark'),
  mode: root.dataset.themeMode || 'system',
});

// 1. 响应主题切换（配合 /ui/plugin-theme.js）
window.addEventListener('whalelife:theme-change', () => {
  renderStage(readTheme());
});

// 2. 响应 iframe 尺寸与侧栏折叠变化（Canvas / 图表 / 自定义布局）
const stage = document.getElementById('stage');
if (stage && typeof ResizeObserver !== 'undefined') {
  const ro = new ResizeObserver(() => renderStage(readTheme()));
  ro.observe(stage);
}
```

若不引入 `/ui/plugin-theme.js`，需自行读取 `localStorage('wl-theme')`（异常时回退 `matchMedia('(prefers-color-scheme: dark)')`），监听同源 `message` 与 `storage` 事件，并在 `<html>` 上维护 `.dark`、`data-theme-mode` 与 `color-scheme`。

## 6. 提交前自检清单

- [ ] **响应式前提**：在 320px、375px、768px、1024px、1440px 宽度下无页面级横向滚动（`document.documentElement.scrollWidth <= window.innerWidth`）。
- [ ] **容器变化**：控制台侧栏展开/收起、窗口缩放时布局平滑重排，无挤压、重叠或裁切；Canvas/图表随容器尺寸重绘。
- [ ] **触屏与动态高度**：触屏模式下按钮、标签、表单控件命中高度 ≥ 44px；不使用写死的固定像素宽度或破坏滚动的 `overflow: hidden`。
- [ ] **明暗可读性**：浅色、深色、跟随系统三种模式下文字与控件清晰可读；控制台手动切主题时即时同步（或有明确回退）。
- [ ] **无重复壳层**：iframe 内没有重复的控制台侧栏/顶栏，底部操作区可正常滚动触达。
- [ ] **无障碍与交互**：键盘 Tab 可达全部操作，焦点可见；错误/成功分别使用 `role="alert"` / `role="status"`；破坏性操作有二次确认。
- [ ] **向后兼容**：旧宿主下（`/ui/plugin-base.css`、`/ui/plugin-theme.js` 返回 404，无 `postMessage`）页面仍可正常使用；离线无外网 CDN 亦可运行。
- [ ] **安全与契约**：所有接口与静态资源位于 `/plugins/<完整ID>/...`，未访问 `window.parent` 私有 DOM/API，未泄露密钥；`ctx.web.page` 元数据配置正确。

## 7. 相关文档

- [插件契约](PLUGINS.md#设置页与独立页面)
- [控制台 UI 设计规范](UI-SPEC.md)
- [使用说明](USAGE.md)
