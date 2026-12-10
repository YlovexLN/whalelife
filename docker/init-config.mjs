/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { join, resolve } from "node:path";

// 容器初始化：首次启动按 config.example.json 生成 config/config.json；
// 之后只按环境变量覆盖 web.host / web.port / web.password，其余配置一字不改，已有文件永不重写。
const root = resolve(process.argv[2] ?? ".");
const file = join(root, "config", "config.json");
const example = join(root, "config.example.json");

const text = (value) => {
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed || undefined;
};
function portOf(raw) {
  const value = text(raw);
  if (value === undefined) return undefined;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error("WHALELIFE_WEB_PORT 必须是 1-65535 的整数，当前是 " + JSON.stringify(value));
  return port;
}
const isLoopback = (host) => host === "127.0.0.1" || host === "localhost" || host === "::1";
const generate = () => randomBytes(12).toString("hex");

async function readJSON(path) {
  return JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));
}
async function replace(path, value) {
  const temporary = path + "." + randomBytes(6).toString("hex") + ".tmp";
  try {
    await writeFile(temporary, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
    await rename(temporary, path);
  } finally {
    await unlink(temporary).catch((error) => { if (error.code !== "ENOENT") throw error; });
  }
}

try {
  const envHost = text(process.env.WHALELIFE_WEB_HOST);
  const envPort = portOf(process.env.WHALELIFE_WEB_PORT);
  const envPassword = text(process.env.WHALELIFE_WEB_PASSWORD);
  let config, created = false;
  try {
    config = await readJSON(file);
  } catch (error) {
    if (error.code !== "ENOENT")
      throw Error("无法读取 " + file + "：" + error.message + "。请修正或移走该文件后重启；容器不会覆盖已有配置。");
    config = await readJSON(example);
    created = true;
  }
  if (!config || typeof config !== "object" || Array.isArray(config)) throw Error(file + " 不是 JSON 对象");
  const web = (config.web = config.web && typeof config.web === "object" && !Array.isArray(config.web) ? config.web : {});
  const before = JSON.stringify(web);
  let createdPassword;
  if (created) {
    web.host = envHost ?? "0.0.0.0";
    web.port = envPort ?? 9270;
    web.open_browser_on_start = false;
    web.lan_enabled = true;
    if (!envPassword) {
      web.password = generate();
      createdPassword = web.password;
    }
  }
  if (envHost !== undefined && web.host !== envHost) web.host = envHost;
  if (envPort !== undefined && web.port !== envPort) web.port = envPort;
  if (envPassword !== undefined && web.password !== envPassword) web.password = envPassword;
  if (typeof web.host !== "string" || !web.host.trim()) web.host = "0.0.0.0";
  if (!Number.isInteger(web.port) || web.port < 1 || web.port > 65535) web.port = envPort ?? 9270;
  // 主干规定：监听非回环地址必须开启局域网模式并设置访问密码，否则直接拒绝启动。
  if (!isLoopback(web.host)) {
    if (web.lan_enabled !== true) web.lan_enabled = true;
    if (typeof web.password !== "string" || !web.password) {
      web.password = generate();
      if (!createdPassword) createdPassword = web.password;
    }
  }
  const changed = created || JSON.stringify(web) !== before;
  if (changed) {
    await mkdir(join(root, "config"), { recursive: true });
    await replace(file, config);
  }
  console.log("[whalelife] " + (changed ? "已写入 " : "沿用已有配置 ") + file + "（web=" + web.host + ":" + web.port + "）");
  if (created) console.log("[whalelife] 首次启动已按 config.example.json 生成配置；模型与人格请在控制台继续配置。");
  if (isLoopback(web.host))
    console.log("[whalelife] 注意：web.host 是回环地址，容器端口映射无法从宿主机访问；需要外部访问请设 WHALELIFE_WEB_HOST=0.0.0.0");
  if (createdPassword) console.log("[whalelife] 控制台访问密码（首次生成，只显示这一次）：" + createdPassword);
} catch (error) {
  console.error("[whalelife] 容器初始化失败：" + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
}
