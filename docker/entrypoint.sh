#!/bin/sh
# Copyright (c) 2026 iinukami and contributors.
# SPDX-License-Identifier: AGPL-3.0-only
# Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
#
# 容器入口：
#   1. 以 root 起步时，把镜像里的程序文件同步进数据卷（只有镜像变化时才做；两种运行模式都做）；
#   2. 默认把程序与数据目录的属主对齐到 node，再用 su-exec 降到 uid 1000 重新执行自己；
#      WHALELIFE_RUN_AS=root 时跳过这一步，程序照常同步，应用进程保持 root；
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
}

# 程序同步与运行模式无关：root 模式同样要把镜像里的程序文件放进卷。
# 否则空卷首启时卷里没有 core/ 与 config.example.json，初始化配置直接失败；
# 已有卷换镜像时也会跳过复制，继续运行卷里的旧程序。
if [ "$(id -u)" = "0" ]; then
  sync_program
  cd "$ROOT"
  mkdir -p $DATA_DIRS
  if [ "${WHALELIFE_RUN_AS:-node}" != "root" ]; then
    # bind mount 的目录由宿主机创建，属主常常是 root；镜像里的程序文件归 node。
    # 统一修正属主后在 uid 1000 下重新执行自己，宿主机就不必再手动 chown。
    # $ROOT 本身也要归 node：全新宿主上 Docker 会把绑定目录建成 root:root 0755，
    # 而记忆恢复要先把备份复制到 $ROOT/.whalelife-memory-restore-*，再与 memory 同级原子换入。
    if [ -n "$(find "$ROOT" -maxdepth 0 ! -user node -print -quit 2>/dev/null)" ]; then
      chown node:node "$ROOT" 2>/dev/null \
        || echo "[whalelife] 警告：无法修正 $ROOT 的属主，记忆恢复可能失败" >&2
    fi
    # 程序文件也一起核对：从 root 模式切回默认模式时属主会留在 root。
    for item in $DATA_DIRS $PROGRAM_ENTRIES .program-stamp; do
      if [ -n "$(find "$item" ! -user node -print -quit 2>/dev/null)" ]; then
        chown -R node:node "$item" 2>/dev/null \
          || echo "[whalelife] 警告：无法修正 $item 的属主，若是只读挂载请检查宿主机目录" >&2
      fi
    done
    exec su-exec node "$0" "$@"
  fi
  echo "[whalelife] WHALELIFE_RUN_AS=root：跳过降权，应用进程以 root 运行" >&2
fi

cd "$ROOT"
mkdir -p $DATA_DIRS

node "$PROGRAM/docker/init-config.mjs" "$ROOT"

echo "[whalelife] 应用目录 $ROOT（程序来自 $PROGRAM，数据卷：config memory logs plugins backups .artifacts）"
echo "[whalelife] 浏览器访问 http://<宿主机地址>:<端口映射>/，端口由 config/config.json 的 web.port 决定"

exec "$@"
