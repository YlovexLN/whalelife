# Copyright (c) 2026 iinukami and contributors.
# SPDX-License-Identifier: AGPL-3.0-only
# Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.

# WhaleLife 最小运行镜像：Node 24 直接运行 core/index.ts（无编译步骤），只装生产依赖。
# 代码在镜像层只读；config/memory/logs/plugins/backups 由卷提供。
FROM node:24-alpine

ENV NODE_ENV=production \
    LANG=C.UTF-8

WORKDIR /app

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

# 挂载点先在镜像里建好并归属 node：命名卷首次创建会继承该归属，非 root 容器也能直接写。
RUN mkdir -p config memory logs plugins backups .artifacts .whalelife-updates \
 && chmod +x docker/entrypoint.sh \
 && chown -R node:node /app

# 以 root 起步：入口脚本先把数据目录（含 bind mount）的属主对齐到 node，
# 再用 su-exec 降到 uid 1000 重新执行自己，应用进程始终不是 root。
# 若确实想全程以 root 运行，给容器设置 WHALELIFE_RUN_AS=root。

EXPOSE 9270

ENTRYPOINT ["sh","/app/docker/entrypoint.sh"]
CMD ["node","core/index.ts"]
