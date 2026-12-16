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

const dist = fileURLToPath(new URL('../dist/', import.meta.url))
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
    { id: "magpie", name: "Magpie 网关", state: "running" },
    { id: "qqbot", name: "QQ 接入", state: "running" },
    { id: "surf", name: "网上冲浪", state: "stopped" },
  ],
  pluginPages: [{ path: "/plugins/magpie/settings", title: "Magpie 设置" }],
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1")
  if (url.pathname === "/api/status") {
    const body = JSON.stringify(sampleStatus)
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" })
    response.end(body)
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
