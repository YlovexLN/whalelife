#!/bin/sh
# Copyright (c) 2026 iinukami and contributors.
# SPDX-License-Identifier: AGPL-3.0-only
# Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
#
# 容器入口：
#   1. 以 root 起步时，把镜像里的程序文件同步进数据卷（只有镜像变化时才做）；
#   2. 把数据目录属主对齐到 node，再用 su-exec 降到 uid 1000 重新执行自己；
#   3. 初始化配置，最后把 PID 1 交给应用进程（exec，信号能直达 Node）。
#
# 数据卷 /app 同时是运行根目录：主干安装插件要在 plugins/ 与 .artifacts/ 之间建硬链接，
# 恢复记忆要把整个 memory 目录改名为同级回滚目录，只有同一文件系统内才能原子完成。
set -eu

PROGRAM=$(cd "$(dirname "$0")/.." && pwd)
ROOT=${WHALELIFE_ROOT:-/app}
DATA_DIRS="config memory logs plugins backups .artifacts .whalelife-updates"
PROGRAM_ENTRIES="core market docker node_modules package.json package-lock.json config.example.json LICENSE LICENSE-ADDITIONAL NOTICE.md THIRD_PARTY_NOTICES.md"

sync_program() {
  stamp=$(cat "$PROGRAM/.program-stamp")
  if [ "$(cat "$ROOT/.program-stamp" 2>/dev/null || true)" = "$stamp" ]; then
    return 0
  fi
  echo "[whalelife] 同步程序文件到数据卷 $ROOT（镜像已更新）"
  mkdir -p "$ROOT"
  for entry in $PROGRAM_ENTRIES; do
    rm -rf "$ROOT/.incoming" "$ROOT/.outgoing"
    cp -a "$PROGRAM/$entry" "$ROOT/.incoming"
    if [ -e "$ROOT/$entry" ]; then mv "$ROOT/$entry" "$ROOT/.outgoing"; fi
    mv "$ROOT/.incoming" "$ROOT/$entry"
    rm -rf "$ROOT/.outgoing"
  done
  cp "$PROGRAM/.program-stamp" "$ROOT/.program-stamp"
  chown -R node:node "$ROOT"
}

if [ "$(id -u)" = "0" ] && [ "${WHALELIFE_RUN_AS:-node}" != "root" ]; then
  sync_program
  cd "$ROOT"
  mkdir -p $DATA_DIRS
  # bind mount 的目录由宿主机创建，属主常常是 root；镜像里的程序文件归 node。
  # 统一修正属主后在 uid 1000 下重新执行自己，宿主机就不必再手动 chown。
  for dir in $DATA_DIRS; do
    if [ -n "$(find "$dir" ! -user node -print -quit 2>/dev/null)" ]; then
      chown -R node:node "$dir" 2>/dev/null \
        || echo "[whalelife] 警告：无法修正 $dir 的属主，若是只读挂载请检查宿主机目录" >&2
    fi
  done
  exec su-exec node "$0" "$@"
fi

cd "$ROOT"
mkdir -p $DATA_DIRS

node "$PROGRAM/docker/init-config.mjs" "$ROOT"

echo "[whalelife] 应用目录 $ROOT（程序来自 $PROGRAM，数据卷：config memory logs plugins backups .artifacts）"
echo "[whalelife] 浏览器访问 http://<宿主机地址>:<端口映射>/，端口由 config/config.json 的 web.port 决定"

exec "$@"
