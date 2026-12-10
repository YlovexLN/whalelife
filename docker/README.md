# Docker 部署

仓库自带镜像构建流水线（[.github/workflows/docker.yml](../.github/workflows/docker.yml)）：**只有打 `v*` 标签时**才会构建（推 `main`、开 PR 都不触发），GitHub Actions 构建 `linux/amd64` 与 `linux/arm64` 镜像并推送到 GitHub Container Registry。宿主机**不需要安装 Node.js，也不需要执行 `npm ci`**。

## 镜像与标签

镜像地址与本仓库同名（GHCR 要求全小写）：`ghcr.io/ylovexln/whalelife`。

| 标签 | 构建来源 | 用法 |
| --- | --- | --- |
| `0.1.15`、`0.1` | `v*` 标签 | 固定版本，生产环境建议锁定到具体版本 |
| `latest` | 最近的 `v*` 标签 | 跟随最新正式版 |
| `sha-xxxxxxx` | 每次 tag 构建 | 精确定位到某次提交 |
| `0.1.16-beta.2` | `v*` 预发布 tag（版本号带 `-`） | 只产出这一个精确版本号，不动 `latest`、不动 `0.1`（`0.1.16-beta.1` 也保留） |

> 推 `main` 不构建，所以也没有 `edge` 跟随主干（旧的 `edge` 标签停在 `sha-bae7755`，需要的话在仓库 **Packages** 里手动删掉）。`0.1.15` / `0.1` / `latest` 只在**正式** `v*` tag（如 `v0.1.16`）上出现；预发布 tag 只产出它自己的精确版本号。因此 `docker-compose.yml` 默认写死具体版本号 `0.1.16-beta.2`，升级时改这一行。

GHCR 的包默认是私有的：要么在仓库的 **Packages** 里把该包设为 public，要么先登录再拉取：

```bash
echo <PAT> | docker login ghcr.io -u <你的 GitHub 用户名> --password-stdin
```

PAT 只需 `read:packages` 权限；拉取公开包不需要登录。

## 快速开始

```bash
docker compose up -d     # 使用仓库根目录的 docker-compose.yml
docker compose logs -f   # 首次启动会打印一次控制台访问密码
```

1. 浏览器打开 `http://<宿主机地址>:9270`。
2. 用日志里那一行「控制台访问密码（首次生成，只显示这一次）」登录；错过了可以看数据卷里的 `config/config.json` 的 `web.password`，或用 `docker compose logs whalelife | grep 访问密码`。
3. 在「模型服务」添加模型、在「使用配置」选择模型与人格，然后打开「对话」。

容器首次启动会按 `config.example.json` 生成 `config/config.json`，并自动设置 `web.host=0.0.0.0`、`web.lan_enabled=true`、`web.open_browser_on_start=false`。**已经存在的 `config.json` 不会被重写**，脚本只按环境变量补 `web.host` / `web.port` / `web.password` 三项。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `WHALELIFE_WEB_HOST` | `0.0.0.0` | 容器内监听地址；设成 `127.0.0.1` 时端口映射无法访问 |
| `WHALELIFE_WEB_PORT` | `9270` | 容器内监听端口；改这里要同步改 `ports` 映射 |
| `WHALELIFE_WEB_PASSWORD` | 首次随机生成 | 控制台访问密码；设置了就以环境变量为准（每次启动写回配置） |
| `WHALELIFE_RUN_AS` | `node` | 设成 `root` 则不降权，容器全程以 root 运行（默认会降到 uid 1000） |

主干要求「监听非回环地址必须同时开启局域网模式并设置访问密码」，否则拒绝启动；初始化脚本会自动补齐这两项，所以默认配置可以直接跑起来。

容器内的系统时区默认为 UTC，只影响日志文件名等容器自身行为；聊天的时区在控制台里配置。想改容器时区可以加环境变量 `TZ: Asia/Shanghai`。

### 模型服务跑在宿主机上

如果模型是宿主机上的 Ollama、LM Studio 等本地服务，容器里的 `127.0.0.1` 指向容器自己。在「模型服务」里填：

- Docker Desktop（Windows/macOS）：`http://host.docker.internal:11434/v1`
- Linux 且用了本仓库的 Compose：先在服务里加 `extra_hosts: ["host.docker.internal:host-gateway"]`，再用上面的地址；也可以直接填宿主机的局域网 IP，例如 `http://192.168.1.10:11434/v1`

记得让本地模型服务监听 `0.0.0.0`，否则容器连不进去。

## 数据卷

数据默认落在宿主机的 `./data` 下（相对 `docker-compose.yml` 所在目录），容器里对应五个子目录：

| 宿主机路径 | 容器内路径 | 内容 |
| --- | --- | --- |
| `./data/config` | `/app/config` | 模型连接、模型条目、人格索引、控制台设置（含访问密码） |
| `./data/memory` | `/app/memory` | 人格文件、共享/独立事实、会话与原始经历 |
| `./data/logs` | `/app/logs` | 运行日志与执行档案 |
| `./data/plugins` | `/app/plugins` | 已安装插件及其 `data/` |
| `./data/backups` | `/app/backups` | 记忆备份与恢复快照 |

**只能挂这五个子目录，不要写成 `./data:/app`**：`/app` 是镜像里的整个程序目录（`core/`、`market/`、`docker/`、`node_modules/`、`package.json`），bind mount 会把它整个盖住，`/app/docker/entrypoint.sh` 直接找不到，容器起不来；就算手工把程序拷进去，换新镜像也不会生效。

目录不用先建，也不用 `sudo chown`：容器先以 root 起步，把 `./data` 下的属主统一对齐到 uid 1000，再用 `su-exec` 降到 node 重新执行自己，应用进程始终不是 root。宿主机目录是 root 属主也能直接 `docker compose up -d`。

想让容器全程以 root 运行（不降权），给服务加 `WHALELIFE_RUN_AS: "root"`。

`/` 下的 `.artifacts`（插件下载缓存）和 `.whalelife-updates`（本体自更新记录）没有挂出来，重建容器即丢弃，不影响业务数据。

备份直接打包宿主目录：

```bash
tar czf whalelife-data-$(date +%Y%m%d).tgz data/
```

想改回 Docker 命名卷：把 `docker-compose.yml` 里那 5 行 `./data/...` 换成 `config:/app/config` 这种写法，并在文件末尾补回 `volumes:` 下的 `config` / `memory` / `logs` / `plugins` / `backups` 五个空定义。

## 升级

```bash
docker compose pull
docker compose up -d
```

数据卷原样保留。**容器里不要在控制台点「检查更新」升级本体**：程序文件在镜像层中，本体自更新是给裸机安装用的；容器请用新镜像升级（`latest` 或锁定具体版本标签）。插件更新仍在插件商店里进行，不受影响。

## 网络与反向代理

- 应用只提供明文 HTTP。放到公网请用 Nginx / Caddy 等反向代理并配置 HTTPS。
- 反代必须保留原始 `Host` 头：控制台按 `Origin` 与 `Host` 判断同源，改写 Host 会让所有请求返回 403。
- 默认端口 9270；局域网访问需要在宿主机防火墙放行。
- 直接用 `http://<局域网 IP>:9270` 访问是受支持的：控制台不依赖只有 HTTPS 才提供的浏览器 API，不需要为了它单独上证书。
- 镜像不内置健康检查，`docker compose ps` 只显示 `Up`（进程在跑）。启动是否正常看 `docker compose logs`，或直接打开控制台确认。

## 从源码构建

```bash
docker build -t whalelife:local .
docker run -d --name whalelife -p 9270:9270 \
  -v whalelife-config:/app/config -v whalelife-memory:/app/memory \
  -v whalelife-logs:/app/logs -v whalelife-plugins:/app/plugins \
  -v whalelife-backups:/app/backups whalelife:local
```

镜像基于 `node:24-alpine`，只安装生产依赖并删除 npm：Node 24 可以直接运行 `core/index.ts`，没有任何编译步骤。

上面的 `docker run` 用的是 Docker 命名卷；想和 `./data` 保持一致，把 `-v whalelife-config:/app/config` 换成 `-v "$PWD/data/config:/app/config"`，其余四个同理（宿主目录的属主由入口脚本自动对齐，不用手动 `chown`）。

## 常见问题

| 现象 | 处理 |
| --- | --- |
| 一直要求登录或提示密码错误 | 密码在 `config/config.json` 的 `web.password`；改完重启容器 |
| 容器启动后马上退出 | `docker compose logs` 看最后几行；常见原因是数据目录被只读挂载、宿主目录被其他进程占用，或 `config.json` 不是合法 JSON。属主不需要手动改，入口脚本会自己对齐 |
| 点「新增」后弹窗不动、点了没反应 | `0.1.16-beta.2` 之前的镜像在非安全上下文（`http://<局域网 IP>`）下生成不了 id；升级后强制刷新控制台（Ctrl/Cmd+Shift+R） |
| 端口被占用 | 改 `ports` 左侧的宿主机端口，例如 `"19270:9270"`，容器内仍是 9270 |
| 插件装不上 | 插件从 GitHub 下载，容器需要能访问外网 |
| 想换访问密码 | 设置 `WHALELIFE_WEB_PASSWORD` 后重启容器，或在 `config/config.json` 改 `web.password` |
