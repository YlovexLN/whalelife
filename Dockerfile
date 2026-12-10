# Copyright (c) 2026 iinukami and contributors.
# SPDX-License-Identifier: AGPL-3.0-only
# Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.

# WhaleLife 最小运行镜像：Node 24 直接运行 core/index.ts（无编译步骤），只装生产依赖。
#
# 目录布局：
#   /opt/whalelife  镜像里的程序文件（只读，随新镜像升级）
#   /app            数据卷，也是运行根目录；入口脚本在启动时把程序文件同步进来
#
# 程序与数据必须处在同一个文件系统里：主干安装插件时在 plugins/ 与 .artifacts/ 之间
# 建硬链接，恢复记忆时把整个 memory 目录改名为同级回滚目录，跨挂载点都无法完成。
FROM node:24-alpine

ENV NODE_ENV=production \
    LANG=C.UTF-8

WORKDIR /opt/whalelife

# 运行时依赖只有 4 个纯 JavaScript 包（@cordisjs/core / undici / ws / yaml），无原生模块。
# su-exec 只有几十 KB，供入口脚本修正数据目录属主后降到 uid 1000 使用。
# 同层清掉 npm 缓存和 npm 自身：运行期不需要 npm，能省约 20 MB。
COPY package.json package-lock.json ./
RUN apk add --no-cache su-exec \
 && npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
 && npm cache clean --force \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

# 运行期程序文件与许可文件（与本体发行包同一份清单：core、market、四个许可文件）。
COPY core ./core
COPY market ./market
COPY config.example.json LICENSE LICENSE-ADDITIONAL NOTICE.md THIRD_PARTY_NOTICES.md ./
COPY docker ./docker

# 程序指纹：入口脚本据此判断数据卷里的程序文件要不要随镜像刷新。
# 只覆盖程序文件；node_modules 由 package-lock.json 决定，不进指纹。
RUN node docker/program-stamp.mjs . > .program-stamp \
 && chmod +x docker/entrypoint.sh

# 数据卷挂载点。卷首次创建会继承这里的归属；未挂卷时容器内 /app 也能直接用。
RUN mkdir -p /app \
 && chown node:node /app

# 以 root 起步：入口脚本先把程序文件同步进数据卷、把数据目录属主对齐到 node，
# 再用 su-exec 降到 uid 1000 重新执行自己，应用进程始终不是 root。
# 若确实想全程以 root 运行，给容器设置 WHALELIFE_RUN_AS=root。
ENV WHALELIFE_ROOT=/app

EXPOSE 9270

ENTRYPOINT ["sh","/opt/whalelife/docker/entrypoint.sh"]
CMD ["node","core/index.ts"]
