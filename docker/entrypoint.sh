#!/bin/sh
# Copyright (c) 2026 iinukami and contributors.
# SPDX-License-Identifier: AGPL-3.0-only
# Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
#
# 容器入口：以 root 起步时先把数据目录属主对齐到 node，再降权重新执行自己；
# 之后初始化配置，最后把 PID 1 交给应用进程（exec，信号能直达 Node）。
set -eu

ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"

DATA_DIRS="config memory logs plugins backups .artifacts .whalelife-updates"

# bind mount 的目录由宿主机创建，属主常常是 root；镜像里的程序文件归 node。
# 统一修正属主后在 uid 1000 下重新执行自己，宿主机就不必再手动 chown。
# 想全程以 root 运行：给容器设置 WHALELIFE_RUN_AS=root。
if [ "$(id -u)" = "0" ] && [ "${WHALELIFE_RUN_AS:-node}" != "root" ]; then
  mkdir -p $DATA_DIRS
  for dir in $DATA_DIRS; do
    if [ -n "$(find "$dir" ! -user node -print -quit 2>/dev/null)" ]; then
      chown -R node:node "$dir" 2>/dev/null \
        || echo "[whalelife] 警告：无法修正 $dir 的属主，若是只读挂载请检查宿主机目录" >&2
    fi
  done
  exec su-exec node "$0" "$@"
fi

mkdir -p $DATA_DIRS

node docker/init-config.mjs "$ROOT"

echo "[whalelife] 应用目录 $ROOT（数据卷：config memory logs plugins backups）"
echo "[whalelife] 浏览器访问 http://<宿主机地址>:<端口映射>/，端口由 config/config.json 的 web.port 决定"

exec "$@"
