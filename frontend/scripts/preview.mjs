/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
// 本地视觉验收用静态服务：只服务 dist 产物 + 一个只读的 /api/status 样例。
// 它不参与生产托管，也不模拟任何写操作；真实控制台由主干 core/web.ts 提供。
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dist = fileURLToPath(new URL('../../core/ui/', import.meta.url))
const port = Number(process.env.PORT || 4180)

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
}

const sampleStatus = {
  core: "running",
  clock: "2026-12-17 01:05 +08:00",
  models: [
    { id: "main", model: "deepseek-v4.1-flash" },
    { id: "vision", model: "gemini-4-hydrogen" },
    { id: "local", model: "qwen3.5-32b-instruct" },
  ],
  persona: "whale",
  personaName: "鲸鲸",
  permission: "允许工具调用",
  memory: { files: 42, bytes: 18874368, updatedAt: "2026-12-17 00:58" },
  plugins: [
    { id: "magpie", name: "Magpie 网关", version: "0.4.2", status: "active", enabled: true, description: "把 Magpie 的模型目录、网页搜索和 MCP 工具接入 WhaleLife。" },
    { id: "qqbot", name: "QQ 接入", version: "0.6.10", status: "active", enabled: true, description: "通过官方 QQ 机器人接入群聊与私聊消息。" },
    { id: "surf", name: "网上冲浪", version: "0.1.2", status: "stopped", enabled: false, description: "网页浏览与搜索能力。" },
    { id: "core-demo", name: "核心示例", version: "0.0.1", status: "blocked", enabled: true, builtin: false, description: "演示被阻止状态。", error: "缺少依赖的父插件：games" },
  ],
  pluginPages: [{ path: "/plugins/magpie/settings", title: "Magpie 设置" }],
}

const sampleHostUpdate = {
  current: "0.1.26",
  latest: { version: "0.1.27", url: "https://github.com/iinukami/whalelife/releases/tag/v0.1.27" },
  lastCheckedAt: "2026-12-17 01:40",
  checked: true,
  phase: "idle",
  supported: true,
  lastResult: { status: "updated", version: "0.1.26", message: "已更新到 v0.1.26", at: "2026-12-16 22:10" },
}

const sampleConsoleAccess = {
  revision: "rev-1",
  lanEnabled: false,
  address: "",
  interfaces: [{ name: "eth0", address: "192.168.1.20" }],
  localUrl: "http://127.0.0.1:9270",
  hasPassword: false,
  lanUrls: [],
}

const sampleNetwork = {
  revision: "rev-1",
  settings: { enabled: false, url: "", no_proxy: "", download_mode: "multi", mirror_url: "" },
  effective: { enabled: false, source: null, url: "", noProxy: [] },
}

const sampleCatalogMarket = {
  official: [
    { id: "qq", version: "0.6.10", name: "QQ 接入", author: "iinukami", description: "通过官方 QQ 机器人接入群聊与私聊消息。", repository: "https://github.com/iinukami/whalelife-plugin-qqbot", dependencies: [] },
    { id: "magpie", version: "0.4.2", name: "Magpie 网关", author: "iinukami", description: "把模型目录、网页搜索与 MCP 工具接入 WhaleLife。", repository: "https://github.com/iinukami/whalelife-plugin-magpie", dependencies: [] },
  ],
  community: [
    { id: "surf", version: "0.1.2", name: "网上冲浪", author: "community", description: "网页浏览与搜索能力。", repository: "https://github.com/example/surf", dependencies: [], stars: 42, collected: "2026-12-01" },
  ],
}

const sampleConfig = {
  revision: "rev-1",
  timezone: "Asia/Shanghai",
  providers: [{ id: "official", name: "官方直连", has_key: true }],
  models: [
    { id: "main", name: "主模型", provider: "official", model: "deepseek-v4.1-flash", type: "chat", enabled: true },
    { id: "vision", name: "图像模型", provider: "official", model: "gemini-4-hydrogen", type: "image", enabled: true },
    { id: "embed", name: "向量模型", provider: "official", model: "bge-m3", type: "embedding", enabled: true },
  ],
  bindings: { chat: "main", embedding: "embed", rerank: null, image: "vision", stt: null, tts: null },
  activePersona: "whale",
  personas: [
    { id: "whale", name: "鲸鲸", model: null },
    { id: "coder", name: "码鲸", model: "main" },
  ],
}

const samplePersona = {
  id: "whale",
  revision: "persona-rev-1",
  prompt: "# 鲸鲸\n\n你是 WhaleLife 的本地助手，说话温和、直接，先给结论再给理由。\n- 不确定就说不确定，不编造事实。\n- 涉及删除、外发、花钱的动作，先确认再执行。",
}

const sampleFacts = {
  text: "- 用户偏好中文回答\n- 主要使用 Node 24 与 pnpm\n- 项目位于 /workspace/whalelife",
  revision: "facts-rev-1",
  count: 3,
  bytes: 96,
  updated_at: "2026-12-17 00:58",
}

const sampleBackups = {
  directory: "memory/backups",
  items: [
    { id: "20261217-0100", created_at: "2026-12-17 01:00", kind: "manual", files: 42, bytes: 18874368, includes_personas: true, valid: true },
    { id: "20261216-2300", created_at: "2026-12-16 23:00", kind: "auto", files: 38, bytes: 16777216, includes_personas: false, valid: true },
  ],
}

const sampleCatalog = {
  root: "memory",
  files: 42,
  bytes: 18874368,
  updated_at: "2026-12-17 01:10",
  facts: { count: 3, bytes: 96, updated_at: "2026-12-17 00:58" },
  sessions: {
    count: 3, bytes: 12582912, updated_at: "2026-12-17 01:10", total: 3, offset: 0, limit: 25,
    items: [
      { id: "main", name: "默认会话", last_persona: { id: "whale", name: "鲸鲸" }, bytes: 6291456, updated_at: "2026-12-17 01:10" },
      { id: "web_2f8a", name: "前端重构讨论", last_persona: { id: "coder", name: "码鲸" }, bytes: 4194304, updated_at: "2026-12-16 22:40" },
      { id: "qq_1001", name: "QQ 群聊", last_persona: null, bytes: 2097152, updated_at: "2026-12-15 19:02" },
    ],
  },
  summaries: { count: 2, bytes: 8192, updated_at: "2026-12-16 23:30" },
  busy: false,
  restoring: false,
}

const sampleSessionDetail = {
  id: "main",
  name: "默认会话",
  items: [
    { id: "m1", type: "message", role: "user", text: "帮我看看 UI 规范的配色是否达标", ts: "2026-12-17 01:02", persona_name: "鲸鲸" },
    { id: "m2", type: "message", role: "assistant", text: "正文对比度都在 4.5:1 以上；深色模式最底色用 oklch(0.175 0.012 265)，没有用纯黑。", ts: "2026-12-17 01:02", persona_name: "鲸鲸" },
    { id: "m3", type: "message", role: "user", text: "很好，继续迁移记忆页", ts: "2026-12-17 01:05", persona_name: "鲸鲸" },
  ],
  tool_projections: [],
  total: 3,
  offset: 0,
  limit: 50,
  bytes: 6291456,
  updated_at: "2026-12-17 01:10",
  warnings: [],
}

const sampleConversation = {
  items: [
    { id: "m1", type: "message", role: "user", text: "你好，先介绍一下本轮能做什么", ts: "2026-12-17 01:02" },
    { id: "m2", type: "message", role: "assistant", text: "可以读写文件、跑测试、检索资料，也能调用插件工具。", ts: "2026-12-17 01:02" },
  ],
  positions: [0, 1],
  total: 2,
  start: 0,
  end: 2,
  hasMore: false,
}
const sampleLogs = [
  "2026-12-17 01:02:11 INFO 核心已启动",
  "2026-12-17 01:02:12 INFO 插件 magpie 已加载",
  "2026-12-17 01:02:12 INFO 插件 qqbot 已加载",
  "2026-12-17 01:03:40 WARN 插件 surf 已停止",
  "2026-12-17 01:04:02 INFO 模型连接已刷新",
]

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1")
  if (url.pathname === "/api/status") {
    const body = JSON.stringify(sampleStatus)
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" })
    response.end(body)
    return
  }
  if (url.pathname === "/api/host-update") {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" })
    response.end(JSON.stringify(sampleHostUpdate))
    return
  }
  if (url.pathname === "/api/console/access") {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" })
    response.end(JSON.stringify(sampleConsoleAccess))
    return
  }
  if (url.pathname === "/api/network") {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" })
    response.end(JSON.stringify(sampleNetwork))
    return
  }
  if (url.pathname === "/api/market-catalog") {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" })
    response.end(JSON.stringify(sampleCatalogMarket))
    return
  }
  if (url.pathname === "/api/official-plugins") {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" })
    response.end(JSON.stringify({ plugins: [], recognizedRuntimeIds: [] }))
    return
  }
  if (url.pathname === "/api/community-plugins") {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" })
    response.end(JSON.stringify({ plugins: [] }))
    return
  }
  if (url.pathname === "/api/plugin-updates") {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" })
    response.end(JSON.stringify({ updates: [], checked: false }))
    return
  }
  if (url.pathname === "/api/logs") {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" })
    response.end(JSON.stringify(sampleLogs))
    return
  }
  if (url.pathname === "/api/plugin") {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" })
    response.end(JSON.stringify({ ok: true }))
    return
  }
  if (url.pathname === "/api/model-config") {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" })
    response.end(JSON.stringify(sampleConfig))
    return
  }
  if (url.pathname === "/api/persona") {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" })
    response.end(JSON.stringify(samplePersona))
    return
  }
  if (url.pathname === "/api/memory/facts") {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" })
    response.end(JSON.stringify(sampleFacts))
    return
  }
  if (url.pathname === "/api/memory/backups") {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" })
    response.end(JSON.stringify(sampleBackups))
    return
  }
  if (url.pathname === "/api/memory/session") {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" })
    response.end(JSON.stringify(sampleSessionDetail))
    return
  }
  if (url.pathname === "/api/memory") {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" })
    response.end(JSON.stringify(sampleCatalog))
    return
  }
  if (url.pathname === "/api/session/list") {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" })
    response.end(JSON.stringify({ items: [{ id: "main", name: "默认会话", updatedAt: "2026-12-17 01:10" }] }))
    return
  }
  if (url.pathname === "/api/session/current") {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" })
    response.end(JSON.stringify({ id: "main" }))
    return
  }
  if (url.pathname === "/api/session") {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" })
    response.end(JSON.stringify(sampleConversation))
    return
  }
  if (url.pathname.startsWith("/api/")) {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" })
    response.end("{}")
    return
  }
  const relative = url.pathname.replace(/^\/ui\/?/, "") || "index.html"
  const file = join(dist, relative === "" ? "index.html" : relative)
  try {
    const data = await readFile(file)
    response.writeHead(200, {
      "content-type": types[extname(file)] ?? "application/octet-stream",
      "cache-control": "no-store",
    })
    response.end(data)
  } catch {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" })
    response.end("not found")
  }
})

server.listen(port, '127.0.0.1', () => {
  console.log("preview ready http://127.0.0.1:" + port + "/ui/")
})