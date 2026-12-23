# WhaleLife 控制台前端

按 [UI 设计规范](../architecture/UI-SPEC.md) 实现的控制台前端：`pnpm` + Vue 3.6（Vapor 互操作）+ Tailwind CSS v4 + reka-ui。

## 构建

```sh
pnpm install
pnpm run typecheck   # vue-tsc --noEmit
pnpm run build       # 产物写入 ../core/ui
```

构建产物为 `core/ui/console.js`、`core/ui/style.css`、`core/ui/theme-init.js`、`core/ui/plugin-base.css`、`core/ui/plugin-theme.js` 与 `core/ui/console.html`，**这些文件需要一并提交**：
主干发行包与镜像只收 Git 跟踪文件，运行期不执行 pnpm 或前端构建。

## 本地预览（不启动主干）

```sh
pnpm run build && node scripts/preview.mjs
# 浏览器打开 http://127.0.0.1:4180/ui/
```

`scripts/preview.mjs` 只读 `core/ui` 静态产物并返回固定的样例 API，用于视觉验收；它不参与生产托管，也不代表真实接口。
URL 加 `?theme=light|dark` 可强制主题，便于截图比对。

## 目录

- `src/components/ui/`：基础件（Button/Card/Badge/Input/Select/Textarea/Switch/Checkbox/Field/Alert/ConfirmBar/Icon）
- `src/components/layout/`：AppShell、侧边栏、顶栏、页头、统计卡、主题切换
- `src/views/`：概览、模型服务、使用配置、人格、对话、记忆、插件管理、插件商店、插件页面、运行日志、系统设置
- `src/lib/`：`api` 请求封装、hash 路由、主题、模型配置草稿工具
- `src/styles/main.css`：明暗色 Token 与 Tailwind v4 `@theme inline`

## 与主干的关系

- 默认入口 `/` 仍是旧版 `core/ui/index.html`（引用 `/ui/app.js` 等原生模块）；新版入口为 `/new`（`core/ui/console.html`，引用 `/ui/console.js` 与 `/ui/style.css`）。旧版有「新版控制台」、新版有「旧版控制台」链接可互切，刷新保持当前入口。
- 插件页面仍由主干通过 iframe 挂载，前端不向插件页注入样式；宿主通过公开的 `/ui/plugin-base.css` 与 `/ui/plugin-theme.js` 提供可选轻量基座和主题同步，规范见 [插件 UI 规范](../architecture/PLUGIN-UI-SPEC.md)。
- 任何新增资源都要同时加入 `core/web.ts` 的 `/ui/` 静态白名单。
