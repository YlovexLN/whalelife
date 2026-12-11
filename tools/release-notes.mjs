/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
// 从 Git 历史生成发版更新日志：按提交前缀分组，附提交链接与版本对比链接。
// 用法：node tools/release-notes.mjs [--to <标签或提交>] [--from <标签或提交>] [--repository <owner/repo>]
import { execFileSync } from "node:child_process";

const argv = process.argv.slice(2);
function option(name) {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : undefined;
}
function git(args) {
  return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

const to = option("--to") || "HEAD";
const explicitFrom = option("--from");

function repositoryFromRemote() {
  try {
    const url = git(["remote", "get-url", "origin"]);
    const match = /github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?$/.exec(url);
    if (match) return match[1] + "/" + match[2];
  } catch {}
  return "";
}
const repository = option("--repository") || process.env.GITHUB_REPOSITORY || repositoryFromRemote();
const base = repository ? "https://github.com/" + repository : "";

function previousTag() {
  if (explicitFrom) return explicitFrom;
  try {
    return git(["describe", "--tags", "--abbrev=0", "--match", "v[0-9]*", to + "^"]);
  } catch {
    return "";
  }
}
const previous = previousTag();

const groups = [
  ["feat", "新功能"],
  ["fix", "修复"],
  ["perf", "性能"],
  ["refactor", "重构"],
  ["docs", "文档"],
  ["test", "测试"],
  ["ci", "构建与集成"],
  ["build", "构建与集成"],
];
const titles = new Map(groups);
const other = "其他变更";

const log = git(["log", "--no-merges", "--format=%H%x09%s", previous ? previous + ".." + to : to]);
const commits = log ? log.split("\n").map(line => {
  const [sha, subject] = line.split("\t");
  return { sha, subject: subject ?? "" };
}) : [];

const titlesOrder = [];
for (const [, title] of groups) if (!titlesOrder.includes(title)) titlesOrder.push(title);
const buckets = new Map();
for (const title of [...titlesOrder, other]) buckets.set(title, []);
for (const commit of commits) {
  const match = /^([a-zA-Z]+)(?:\([^)]*\))?!?:\s*(.+)$/.exec(commit.subject);
  const title = match ? titles.get(match[1].toLowerCase()) ?? other : other;
  const text = match ? match[2] : commit.subject;
  buckets.get(title).push({ sha: commit.sha, text });
}

function link(sha, text) {
  return base ? "[" + text + "](" + base + "/commit/" + sha + ")" : text;
}

const lines = ["## 更新内容", ""];
if (!commits.length) lines.push("本次没有代码提交。", "");
for (const title of titlesOrder) {
  const items = buckets.get(title);
  if (!items.length) continue;
  lines.push("### " + title, "");
  for (const item of items) lines.push("- " + link(item.sha, item.text));
  lines.push("");
}
const rest = buckets.get(other);
if (rest.length) {
  lines.push("### " + other, "");
  for (const item of rest) lines.push("- " + link(item.sha, item.text));
  lines.push("");
}
if (base) {
  lines.push(previous
    ? "**完整对比**：[" + previous + "..." + to + "](" + base + "/compare/" + previous + "..." + to + ")"
    : "**完整对比**：[" + to + "](" + base + "/commits/" + to + ")");
} else {
  lines.push(previous ? "**完整对比**：" + previous + "..." + to : "");
}
process.stdout.write(lines.join("\n").replace(/\n+$/, "\n"));
