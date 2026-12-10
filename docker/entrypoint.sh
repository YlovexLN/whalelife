#!/bin/sh
# Copyright (c) 2026 iinukami and contributors.
# SPDX-License-Identifier: AGPL-3.0-only
# Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
#
# 容器入口：准备数据目录、初始化配置，然后把 PID 1 交给应用进程（exec，信号能直达 Node）。
set -eu

ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"

mkdir -p config memory logs plugins backups .artifacts .whalelife-updates

node docker/init-config.mjs "$ROOT"

echo "[whalelife] 应用目录 $ROOT（数据卷：config memory logs plugins backups）"
echo "[whalelife] 浏览器访问 http://<宿主机地址>:<端口映射>/，端口由 config/config.json 的 web.port 决定"

exec "$@"
