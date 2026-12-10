/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
// 计算镜像内程序文件的指纹，写到 .program-stamp。
// 入口脚本拿它和数据卷里的副本比对：一致就跳过同步，不一致就把程序文件换成本镜像的版本。
// 只统计程序文件；node_modules 由 package-lock.json 决定，不逐个算。
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2] ?? ".";
const directories = ["core", "market", "docker"];
const files = [
  "package.json",
  "package-lock.json",
  "config.example.json",
  "LICENSE",
  "LICENSE-ADDITIONAL",
  "NOTICE.md",
  "THIRD_PARTY_NOTICES.md",
];

function walk(directory) {
  for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
    const path = directory + "/" + entry.name;
    if (entry.isDirectory()) walk(path);
    else if (entry.isFile()) files.push(path);
  }
}
for (const directory of directories) walk(directory);

const hash = createHash("sha256");
for (const path of [...files].sort()) {
  hash.update(path);
  hash.update(readFileSync(join(root, path)));
}
const stamp = hash.digest("hex");
writeFileSync(join(root, ".program-stamp"), stamp + "\n");
console.log(stamp);
