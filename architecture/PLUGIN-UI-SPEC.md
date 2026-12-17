# WhaleLife 插件 UI 规范

> 适用于通过 `ctx.web.page()` 注册、在控制台 iframe 中展示的插件页面。
> 目标：让插件页面适配新控制台（可折叠侧栏、响应式主区、浅色/深色主题、iframe 容器），同时**不限制插件自己的主题色、视觉风格和业务布局**。
> 页面注册、路径、鉴权和生命周期契约见 [PLUGINS.md](PLUGINS.md#设置页与独立页面)；控制台自身的视觉基准见 [UI-SPEC.md](UI-SPEC.md)。

## 0. 先选一种开发方式

| 方案 | 适合 | 你需要做什么 |
| --- | --- | --- |
| **方案 A：标准插件页（轻量基座）** | 小插件、设置页、表单页、配置页、简单列表/状态页 | 引入宿主公开的 `/ui/plugin-base.css` 与 `/ui/plugin-theme.js`，用少量 `.wl-*` 类写业务 HTML。响应式、明暗主题和基础控件已由基座处理。 |
| **方案 B：自定义插件页（基线约束）** | 游戏、画布、聊天、媒体、复杂工作台等需要专属 UI 的插件 | 保留自己的 HTML/CSS/JS 和视觉风格，只需遵守第 3 节「必选条目」。 |

两种方案可以混合：可以在方案 A 的基座上覆盖自己的样式，也可以只引入 `/ui/plugin-theme.js` 做主题同步。**唯一不可省略的是响应式与 iframe 容器适配。**

## 1. 插件页运行在什么容器里

- 宿主在新控制台主内容区内用同源 `<iframe>` 挂载 `/plugins/<完整插件ID>/...` 页面。
- 宿主已经在 iframe 外提供了页面标题、描述、路径和重新加载按钮；插件页不要重复绘制控制台侧边栏、顶栏或全局导航。
- iframe 的宽度会随左侧栏折叠、浏览器窗口缩放、平板/手机视口变化；高度由宿主控制，页面内部独立滚动。
- 页面继承控制台登录 Cookie 和来源校验；请求只应发往本插件自己的 `/plugins/<完整插件ID>/...` 地址，不要另开无鉴权端口。
- iframe 不是不可信插件的安全沙箱；插件仍须自行校验输入、限制请求大小、转义输出。

## 2. 方案 A：标准插件页（小插件 / 简单配置页）

### 2.1 最小引入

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

### 2.2 可直接使用的类

所有类以 `.wl-` 为前缀，完整定义见 `/ui/plugin-base.css`，可按需覆盖。

| 分类 | 类名 | 说明 |
| --- | --- | --- |
| 页面 | `.wl-page` | 居中内容容器，流式内边距，窄屏自动收窄 |
| 页头 | `.wl-header`、`.wl-title`、`.wl-desc` | 标题 + 说明 + 右侧状态/操作自动换行 |
| 布局 | `.wl-stack`、`.wl-row`、`.wl-row-between`、`.wl-grid` | 纵向堆叠、横向换行、两端对齐、自动列数网格（窄屏单列） |
| 卡片 | `.wl-card`、`.wl-card-title`、`.wl-card-desc` | 边框、圆角、主题底色 |
| 表单 | `.wl-field`、`.wl-label`、`.wl-input`、`.wl-select`、`.wl-textarea`、`.wl-check`、`.wl-hint` | 纵向字段布局、输入控件、复选行、说明文字 |
| 按钮 | `.wl-actions`、`.wl-btn`、`.wl-btn-primary`、`.wl-btn-danger`、`.wl-btn-ghost` | 操作栏自动换行；触屏自动 44px 命中区 |
| 反馈 | `.wl-alert`、`.wl-alert-error`、`.wl-alert-success`、`.wl-alert-warning`、`.wl-badge`、`.wl-badge-success`、`.wl-badge-warning`、`.wl-badge-danger` | 错误/成功/警告提示和状态徽章 |
| 数据 | `.wl-table-wrap`、`.wl-table`、`.wl-code`、`.wl-pre`、`.wl-empty` | 表格横向滚动容器、表格、等宽文本/代码块、空态 |
| 工具 | `.wl-muted`、`.wl-mono`、`.wl-break`、`.wl-sr-only` | 辅助文字、等宽、强断行、屏幕阅读器专用文字 |

### 2.3 可覆盖的 CSS 变量

基座内置与主控制台一致的浅色/深色 Token，插件只需覆盖想改的变量，不需要复制整套颜色：

- 基础：`--wl-bg`、`--wl-fg`、`--wl-card`、`--wl-card-fg`、`--wl-muted`、`--wl-muted-fg`、`--wl-border`、`--wl-input`
- 品牌/状态：`--wl-primary`、`--wl-primary-fg`、`--wl-primary-hover`、`--wl-primary-soft`、`--wl-danger`、`--wl-danger-fg`、`--wl-danger-soft`、`--wl-success`、`--wl-success-soft`、`--wl-warning`、`--wl-warning-soft`、`--wl-ring`
- 形状/字体：`--wl-radius`、`--wl-font-sans`、`--wl-font-mono`

例如只改品牌强调色：在引入基座之后追加 `:root { --wl-primary: oklch(0.58 0.16 200); }`。颜色并非强制；这是为了方便小插件快速适配。

### 2.4 方案 A 已经替你处理的响应式

- `.wl-grid` 默认使用 `repeat(auto-fit, minmax(min(100%, 220px), 1fr))`，宽屏多列、窄屏自动单列。
- `.wl-actions` / `.wl-row` 自动换行，640px 以下按钮拉伸填满操作区。
- `.wl-table-wrap` 横向滚动，表格不撑破页面。
- 触屏（`pointer: coarse`）下按钮、输入框、下拉框、文本域最小高度 44px。
- 长文本与代码使用 `overflow-wrap: anywhere`，网格/弹性子项带 `min-width: 0`。

插件作者仍须保证：字段顺序合理、标签齐全、不要在页面内再写死固定宽度。

### 2.5 主题脚本行为

`/ui/plugin-theme.js` 会读取同源 `localStorage('wl-theme')`（与主控制台相同），并监听宿主 `postMessage`、`storage` 事件和系统偏好变化，在 `<html>` 上维护：

- `.dark` 类：当前是否深色；
- `data-theme-mode`：`system` / `light` / `dark`；
- `color-scheme`：`light` / `dark`；
- 窗口事件 `whalelife:theme-change`：`event.detail = { mode, dark }`，供 canvas、图表或自定义组件重绘。

## 3. 方案 B：自定义插件页（必须遵守的条目）

以下条目是必选基线，**不要求使用宿主配色或 `.wl-*` 类**；插件可以保留自己的品牌色、整体布局和专属交互，但必须满足响应式与容器适配约束。

### B1 响应式（必须）

- 页面 `<head>` 必须有 `<meta name="viewport" content="width=device-width, initial-scale=1" />`。
- 从 **320px** 到 **1440px+** 都可用；支持左侧栏展开/收起和浏览器缩放造成的 iframe 宽度变化。
- 窄屏（<= 640px）主布局自动改为单列；使用 `width: 100%`、`max-width: 100%`、`min-width: 0`、`overflow-wrap: anywhere`，不要写死超过 320px 的布局宽度。
- 多列区域使用媒体查询/容器查询或 `grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr))` 等自适应方案，不能在窄屏强行并排挤压。
- 表格放入横向滚动容器（`overflow-x: auto; max-width: 100%`）；图片、视频、canvas 不超出容器；canvas 通过 `ResizeObserver` 随容器尺寸重绘。
- 按钮/操作区 `flex-wrap: wrap`；触屏（`@media (pointer: coarse)`）可点击元素最小命中高度 44px。
- 不要依赖 `window.innerWidth` 判断桌面布局；iframe 内可用宽度就是视口宽度。提交前自检：`document.documentElement.scrollWidth <= window.innerWidth`。

### B2 iframe 容器适配

- 不要重复绘制控制台侧栏、顶栏或外层页面壳；页面内只保留插件自己的业务标题和分区标题。
- `body { margin: 0; min-height: 100%; }`（或 `100dvh`）；内容超出时在 iframe 内正常滚动，不要用 `overflow: hidden` 隐藏内容。
- 避免整体 `position: fixed` 覆盖视口；需要底部操作条时给内容保留足够的底部留白，避免遮挡最后一项。
- 直接打开 `/plugins/<完整插件ID>/...` 时也应正常显示，不依赖宿主框架的全局变量。

### B3 明暗主题与可读性

- 至少设置 `:root { color-scheme: light dark; }`，并支持 `@media (prefers-color-scheme: dark)` 回退。
- 推荐引入 `/ui/plugin-theme.js`（或 `/ui/theme-init.js` 加自己的监听），跟随控制台手动切换的主题，处理同源 `postMessage` / `storage` 变化。
- 不强制使用宿主颜色；保留品牌色时，正文与背景对比度在浅色和深色下都需满足 WCAG AA（正文 ≥ 4.5:1，大字/图标 ≥ 3:1）。
- 不要把文字颜色/背景写死成只在一种模式下可读；透明底图标或二维码在深色模式下使用浅色衬底。
- 需要重绘 canvas/图表时，监听 `whalelife:theme-change` 或观察 `html.dark` 变化。

### B4 交互与无障碍

- 所有可操作元素可用键盘聚焦，`:focus-visible` 清晰可见；不要只靠 hover 才显示必要操作。
- 表单控件必须有 `<label>` 或 `aria-label`；错误用 `role="alert"`，状态/成功用 `role="status"`；不要只靠颜色表达状态。
- 破坏性操作必须二次确认；提交中禁用重复提交；请求失败提供可读错误与重试入口。
- 遵循 `prefers-reduced-motion: reduce`；触屏设备遵守上面的 44px 命中区要求。

### B5 安全与边界

- 页面、脚本、样式和接口全部注册在本插件 `/plugins/<完整ID>/...` 下；关键脚本/样式/字体不要依赖外部 CDN（离线、内网和隐私环境也要可用）。
- 所有用户内容、插件数据和错误文案输出前转义；不要把密钥/令牌回传到 HTML；写操作使用 JSON POST 并校验大小和字段。
- 不读取 `window.parent` 的 DOM、私有状态或控制台内部 API；只使用宿主公开静态资源和本插件接口。控制台不保证内部 DOM 结构。
- 不另开无鉴权管理端口；鉴权沿用控制台 Cookie 和来源校验。

### B6 入口与生命周期

- 使用 `ctx.web.page(path, handler, { title, settings?, navigation? })` 注册；`path` 必须在 `/plugins/<完整插件ID>/` 下，不能包含 `?`、`#`、`%`、反斜杠或空白。
- 每个插件最多一个 `settings: true` 页面；`navigation: true` 才会进入侧栏。`title` 不超过 80 字符。
- 静态脚本/样式/图片用无入口参数的 `ctx.web.page` 注册（不显示设置/导航按钮）。
- 停用或故障时页面与接口会被撤销，进行中的请求会收到 `signal`；脚本应清理定时器、事件监听、WebSocket 或轮询请求。
- 页面刷新或切换后能独立恢复状态，不依赖宿主未承诺的 `history.state`。

## 4. 宿主公开资源与主题同步协议

### 4.1 公开静态资源（新宿主提供，同源）

| 路径 | 用途 |
| --- | --- |
| `/ui/plugin-base.css` | 方案 A 轻量基座：`--wl-*` 变量与 `.wl-*` 响应式基础类 |
| `/ui/plugin-theme.js` | 主题同步：读取 `localStorage('wl-theme')`、接收宿主消息、监听系统偏好，维护 `html.dark` / `data-theme-mode` / `color-scheme`，派发 `whalelife:theme-change` |
| `/ui/theme-init.js` | 首屏初始化经典脚本（可单独用于旧式自定义页；后续变化需自行监听） |

这些资源是**可选增强**：旧宿主可能没有（返回 404）或没有主题消息；插件页不能依赖它们才能渲染，至少保留 `@media (prefers-color-scheme: dark)` 与基本 HTML 可用性。

### 4.2 DOM 约定

- `document.documentElement.classList.contains('dark')`：当前是否深色；
- `document.documentElement.dataset.themeMode`：`system` / `light` / `dark`；
- `document.documentElement.style.colorScheme`：`light` / `dark`；
- 窗口事件 `whalelife:theme-change`：`event.detail = { mode, dark }`。

### 4.3 消息协议（同源）

宿主 → 插件 iframe：

```json
{ "type": "whalelife:theme", "mode": "system|light|dark", "dark": true }
```

发送时机：iframe 加载完成时、控制台主题切换时、系统偏好变化且模式为 `system` 时。

插件 → 宿主：

```json
{ "type": "whalelife:theme-request" }
```

用于插件脚本晚于 iframe load 挂载时请求宿主补发当前主题。宿主只接受同源且 `event.source` 等于当前 iframe 窗口的消息。

### 4.4 自定义 UI 的最小主题监听示例

```js
const root = document.documentElement
function readTheme() {
  return {
    dark: root.classList.contains('dark'),
    mode: root.dataset.themeMode || 'system',
  }
}
window.addEventListener('whalelife:theme-change', () => {
  const { dark } = readTheme()
  // 按 dark 重绘 canvas / 图表 / 自定义组件
})
```

若不使用 `/ui/plugin-theme.js`，需自行实现等价行为：读取 `localStorage('wl-theme')`（不可用时回退 `matchMedia('(prefers-color-scheme: dark)')`），监听 `postMessage` 和 `storage`，并在 `<html>` 上维护 `.dark`、`data-theme-mode` 与 `color-scheme`。

## 5. 自检清单（提交插件前）

- [ ] 320px、375px、768px、1024px、1440px 宽度下无页面级横向滚动（`document.documentElement.scrollWidth <= window.innerWidth`）。
- [ ] 侧栏展开/收起、窗口缩放时布局自动重排，不出现挤压或空白。
- [ ] 浅色、深色、跟随系统三种模式下文字和控件都清晰可读；控制台手动切主题时插件页即时跟随（或已有明确回退）。
- [ ] iframe 内没有重复的控制台侧栏/顶栏，内容可以正常滚动到底部操作区。
- [ ] 键盘 Tab 可达所有操作，焦点可见；错误/成功信息有 `role="alert"` / `role="status"`。
- [ ] 触屏设备按钮/输入框命中区 ≥ 44px。
- [ ] 页面在旧宿主（无 `/ui/plugin-base.css`、`/ui/plugin-theme.js` 返回 404、无 `postMessage`）仍能显示并使用基本功能。
- [ ] 所有接口位于本插件 `/plugins/<完整ID>/...`，未读取宿主私有 DOM/API，未暴露密钥。
- [ ] `ctx.web.page` 的 `title`、`settings`、`navigation` 配置正确；静态资源无入口元数据。

## 6. 相关文档

- [插件契约](PLUGINS.md#设置页与独立页面)
- [控制台 UI 设计规范](UI-SPEC.md)
- [使用说明](USAGE.md)
