/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
// 审核用：下载商店条目的发行包附件，核对字节数、SHA-256、包内清单与 plugin.yaml。
// 审核流程要求「从该 Release 下载将给用户安装的同一附件」并交叉验证，这里把它自动化。
//
// 用法（从主仓根目录运行）：
//   node market/tools/verify-catalog-releases.mjs              只核对每个条目最新的已审核版本
//   node market/tools/verify-catalog-releases.mjs schedule qq  只核对指定插件
//   node market/tools/verify-catalog-releases.mjs --all        核对每条记录的全部版本
// 需要 Node 24（内置 fetch）与网络访问 GitHub  Releases。
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { parse as parseYAML } from "yaml";

// 与 core/host-release.ts 的量级保持一致：压缩包 40 MiB、解压后 120 MiB、清单 2 MiB。
const archiveLimit = 40 * 1024 ** 2;
const expandedLimit = 120 * 1024 ** 2;
const headerLimit = 2 * 1024 ** 2;
const args = process.argv.slice(2);
const all = args.includes("--all");
const wanted = args.filter(arg => !arg.startsWith("--"));
const catalog = JSON.parse(readFileSync(new URL("../catalog.json", import.meta.url), "utf8"));
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const compareVersions = (a, b) => a.localeCompare(b, "en", { numeric: true });

function safePath(path) {
  if (typeof path !== "string" || !path || path.startsWith("/") || path.includes("\\")) return false;
  return path.split("/").every(part => part && part !== "." && part !== "..");
}

async function download(url, attempts = 3) {
  let response;
  for (let attempt = 1; ; attempt++) {
    try {
      response = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(120_000) });
      break;
    } catch (error) {
      // 断流、超时等瞬时故障重试；状态码错误留给下面统一报告。
      if (attempt >= attempts) throw error;
      await new Promise(resolve => setTimeout(resolve, 2000 * attempt));
    }
  }
  assert.ok(response.ok, "下载失败：" + response.status + " " + response.statusText);
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    total += chunk.length;
    assert.ok(total <= archiveLimit, "附件超过大小上限");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// 包格式：gzip 解压后首行是 JSON 清单，换行后紧接各文件原始字节。
function decodePackage(archive) {
  const raw = gunzipSync(archive, { maxOutputLength: expandedLimit });
  const end = raw.subarray(0, headerLimit + 1).indexOf(10);
  assert.ok(end > 0, "包内缺少完整的文件清单");
  const header = JSON.parse(raw.subarray(0, end).toString("utf8"));
  assert.equal(header?.format, 1, "包格式不是 1");
  assert.ok(Array.isArray(header.files) && header.files.length, "文件清单为空");
  const files = new Map();
  let offset = end + 1;
  for (const item of header.files) {
    assert.ok(safePath(item?.path), "清单包含无效路径：" + item?.path);
    assert.ok(Number.isSafeInteger(item.size) && item.size >= 0, "清单大小无效：" + item.path);
    assert.ok(/^[a-f0-9]{64}$/.test(item.sha256 ?? ""), "清单缺少摘要：" + item.path);
    assert.ok(offset + item.size <= raw.length, "包长度与清单不符：" + item.path);
    const bytes = raw.subarray(offset, offset + item.size);
    assert.equal(sha256(bytes), item.sha256, "文件摘要不符：" + item.path);
    files.set(item.path, bytes);
    offset += item.size;
  }
  assert.equal(offset, raw.length, "包尾部有多余字节");
  return files;
}

function checkPluginYaml(files, path, expectedId, expectedVersion) {
  const bytes = files.get(path);
  assert.ok(bytes, "缺少 " + path);
  const manifest = parseYAML(bytes.toString("utf8"));
  assert.equal(manifest?.id, expectedId, path + " 的 id 应为 " + expectedId + "，实际是 " + manifest?.id);
  if (expectedVersion !== undefined)
    assert.equal(String(manifest?.version), expectedVersion,
      path + " 的 version 应为 " + expectedVersion + "，实际是 " + manifest?.version);
  return manifest;
}

async function verifyRelease(id, repository, release) {
  const prefix = repository.replace(/\/$/, "") + "/releases/download/v" + release.version + "/";
  assert.ok(release.assetUrl.startsWith(prefix), "附件地址不在本仓库对应版本目录下");
  const archive = await download(release.assetUrl);
  assert.equal(archive.length, release.sizeBytes, "字节数不符：记录 " + release.sizeBytes + "，实际 " + archive.length);
  assert.equal(sha256(archive), release.sha256, "SHA-256 不符");
  const files = decodePackage(archive);
  // 子插件包的根 manifest 写自己的短 ID，完整 ID 由父插件关系决定。
  const shortId = id.slice(id.lastIndexOf("/") + 1);
  const manifest = checkPluginYaml(files, "plugin.yaml", shortId, release.version);
  // manifest 里若声明了仓库，必须就是条目登记的仓库，避免套用别人的包。
  const declared = manifest?.repository;
  if (declared !== undefined) {
    const normalize = url => String(url).replace(/\/$/, "").replace(/\.git$/, "");
    assert.equal(normalize(declared), normalize(repository),
      "plugin.yaml 的 repository 与条目不一致：" + declared);
  }
  for (const child of release.bundledPluginIds ?? []) {
    const short = child.slice(id.length + 1);
    checkPluginYaml(files, "sub/" + short + "/plugin.yaml", short, undefined);
  }
  return { files: files.size, manifest };
}

const targets = catalog.community
  .filter(entry => Array.isArray(entry.verifiedReleases) && entry.verifiedReleases.length)
  .filter(entry => !wanted.length || wanted.includes(entry.id));
if (!targets.length) {
  console.error(wanted.length ? "没有找到这些插件的已审核发行包：" + wanted.join("、") : "目录里没有已审核的社区发行包");
  process.exit(2);
}

let failed = 0;
let checked = 0;
for (const entry of targets) {
  const releases = [...entry.verifiedReleases].sort((a, b) => compareVersions(b.version, a.version));
  for (const release of all ? releases : releases.slice(0, 1)) {
    checked += 1;
    try {
      const result = await verifyRelease(entry.id, entry.repository, release);
      console.log("✔ " + entry.id + " " + release.version + "（" + result.files + " 个文件，" + release.platform + "/" + release.arch + "）");
    } catch (error) {
      failed += 1;
      console.log("✘ " + entry.id + " " + release.version + "：" + (error instanceof Error ? error.message : String(error)));
    }
  }
}
console.log("共核对 " + checked + " 个发行包，失败 " + failed + " 个");
if (failed) process.exitCode = 1;
