# GEOInflow Lite

[![Tests](https://github.com/yaojingang/GEOInflow-Lite/actions/workflows/test.yml/badge.svg)](https://github.com/yaojingang/GEOInflow-Lite/actions/workflows/test.yml)
[![MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[作者博客](https://www.laoyao.cn) · [作者 X @yaojingang](https://x.com/yaojingang) · [猎看科技官网](https://www.liekan.com)

GEOInflow Lite 是 [GEOInflow](https://github.com/yaojingang/GEOInflow) 的轻量版，适合个人站长和小型网站自托管。一个 Node.js 进程就能运行，数据保存在本机 SQLite 中，无需另装数据库或 npm 依赖。

在同一张图里，橙色表示真人访问，蓝色表示 AI 抓取。你可以按平台对照抓取次数和引荐访问，查看哪些页面被 AI 读过，哪些页面带来了访客。

![模拟站点最近七天的真人访问、AI 抓取与各平台引荐数据](docs/images/overview.png)

- **真人访客** 查看来源、页面、设备、事件转化、漏斗和留存。地域报表支持世界地图、国内省市热力格和城市排行。
- **AI 爬虫** 内置 183 个爬虫标识，区分模型训练、搜索索引和用户触发等用途。对提供验证依据的爬虫核验来源 IP。
- **AI 引荐** 查看 ChatGPT、豆包、Kimi、DeepSeek 等平台带来的访问和转化。
- **站点体检** 检查 robots.txt、站点地图、首页正文和抓取失败记录。

## 本地演示

需要 Node.js 22.16 或更高版本。

```sh
git clone https://github.com/yaojingang/GEOInflow-Lite.git
cd GEOInflow-Lite
node geoinflow.mjs demo --host 127.0.0.1
```

首次运行会在 `demo-data/` 生成模拟数据。打开 [http://127.0.0.1:8931](http://127.0.0.1:8931)，用演示密码 `geoinflow-demo` 登录，选择「青禾照明官网」即可查看上图中的报表。

演示密码公开，请只在本机运行。按 `Ctrl+C` 结束演示后，就可以用同一端口正式启动。直接用 Node.js 同时运行两个实例时，可在 `start` 命令后加 `--port 8932`，通过 [http://127.0.0.1:8932](http://127.0.0.1:8932) 打开正式后台。

## 正式安装

在项目根目录选择以下一种方式启动。默认后台地址为 [http://127.0.0.1:8931](http://127.0.0.1:8931)。首次打开时，输入终端显示的安装码，设置管理员密码并添加网站。

**直接运行**

```bash
node geoinflow.mjs start --host 127.0.0.1
```

**Linux 系统服务**

适用于使用 systemd 的服务器。升级时在新版源码目录执行同一条命令，保留原数据。

```bash
sudo sh deploy/install.sh
```

**Docker**

```bash
docker compose up -d --build
```

用 `docker compose logs geoinflow` 查看安装码。Docker 方式只需安装 Docker 和 Compose。

正式使用请配置 HTTPS，否则 HTTPS 网站无法加载统计脚本。[deploy/nginx.conf](deploy/nginx.conf) 用于独立域名。需要使用现有域名时，选用 [deploy/nginx-subpath.conf](deploy/nginx-subpath.conf)，后台地址是 `https://你的网站/stats/`。宝塔用户可以在「网站 · 反向代理」中填写 `http://127.0.0.1:8931`。

## 接入网站

后台的「数据接入」页会给出填好的代码。

1. 把后台生成的统计脚本放进网页的 `<head>`，用于统计真人访问。
2. 从服务器访问日志识别 AI 爬虫。根据部署环境选择一种接入方式。

| 你的情况 | 方式 |
|---|---|
| 统计服务和网站在同一台服务器 | 填写访问日志的路径 |
| 网站在另一台服务器 | 在那台服务器上执行一条命令 |
| 使用 Cloudflare | 部署一个 Worker |
| WordPress，或只有 PHP 空间 | 安装插件，或在入口文件加一段代码 |
| 补录以前的数据 | 上传日志文件，支持 `.gz` |

支持 Nginx、Apache、Caddy、IIS 和 JSON 格式的日志，会自动识别，日志切割后自动续读。

网站在 CDN 后面时，日志里要有真实访客 IP，否则所有爬虫都会显示为「疑似伪造」。Nginx 可以在日志格式末尾加上 `"$http_x_forwarded_for"`，再到「系统设置」里打开「网站使用了 CDN」。

## 服务器要求

| 日浏览量 | 建议 |
|---|---|
| 10 万以内 | 1 核 512 MB |
| 100 万以内 | 1 核 1 GB |

以上根据[性能测试](docs/性能报告.md)估算，其中 1 核 512 MB 在容器里实测过，真实云服务器的单核会更慢。每百万条记录约占 45 MB 磁盘。

## 日常维护

| 操作 | 方法 |
|---|---|
| 备份 | 「系统设置 · 数据」下载核心数据库。完整备份请停止服务后复制整个数据目录 |
| 忘记密码 | `node geoinflow.mjs reset-password --data 数据目录`，服务运行时也可以执行。Docker 用 `docker compose exec geoinflow node geoinflow.mjs reset-password` |
| 数据目录 | 直接运行是 `./data`，系统服务是 `/var/lib/geoinflow`，Docker 是 `geoinflow-data` 卷 |
| 导入大日志 | 先停止服务，再执行 `node geoinflow.mjs import 日志文件 --site 站点编号`。Docker 见下方 |
| 检查是否正常 | 访问 `/healthz`，返回 `ok` |

使用 Docker 导入历史日志时，请替换以下命令中的日志路径和站点编号。导入完成后用 `docker compose up -d` 恢复服务。

```bash
docker compose stop && docker compose run --rm -v /var/log/nginx/access.log.1:/tmp/old.log:ro geoinflow node geoinflow.mjs import /tmp/old.log --site 站点编号
```

明细默认保留 90 天，之后压缩归档 12 个月，可以在「系统设置 · 数据」中调整。汇总数据长期保留，不受影响。

### 管理 CLI 和 Skill

使用 Node.js 22.16 或更高版本。在仓库内运行 `node geoinflow.mjs admin help` 查看管理命令，运行 `node geoinflow.mjs report help` 查看报表。配置文件、管理员口令和发布私钥分别保存在仓库外，只允许当前用户读取。参见[连接配置和操作示例](skills/geoinflow-admin/references/usage.md)。

```sh
mkdir -p "$HOME/.local/bin" "$HOME/.agents/skills"
ln -s "$PWD/geoinflow.mjs" "$HOME/.local/bin/geoinflow"
ln -s "$PWD/skills/geoinflow-admin" "$HOME/.agents/skills/geoinflow-admin"
"$HOME/.local/bin/geoinflow" admin help
```

将 `~/.local/bin` 加入 PATH 后可以直接运行 `geoinflow`。站点写入需指定 `--site`，变更默认预览，加 `--apply` 后执行。只读报表可单独配置访问令牌。

### 启用热发布

1. 在可信的本地 Git 工作区执行 `mkdir -p ~/.config/geoinflow` 和 `geoinflow release keygen --out ~/.config/geoinflow/release.pem`。把私钥路径填入本机配置的 `signingKey`。发布权限允许执行服务代码，私钥应与后台密码分开保管。
2. 在服务端设置 `GI_RELEASE_PUBLIC_KEY` 为命令输出的公钥，设置 `GI_RELEASE_DIR` 为独立、可写的持久目录。用 `node geoinflow.mjs serve` 启动常驻入口，保留原有 `GI_DATA`。基础代码目录应保持只读，服务以普通用户运行。已有实例首次迁移需安排单写入进程交接，切勿同时启动两个实例写同一数据库。
3. 反向代理须通过 HTTPS 转发服务子路径下的 `/_gi/release`，保留签名请求头，允许最多 5 MiB 的发布包。未配置公钥时该接口关闭。执行 `geoinflow release status` 确认服务就绪，再按[发布与回滚步骤](skills/geoinflow-admin/references/usage.md#热发布)操作。

入口保持监听。新版本先用临时数据库预检，交接期间最多排队 1024 个请求。旧进程完成在途请求、落盘并释放锁后，新进程接管原库。启动检查失败时入口尝试恢复上一版，外部访问验证失败时需核实版本并决定是否回滚。回滚只切换代码。发布目录保留历史版本，清理时保留当前版和上一版。数据库结构、常驻入口、发布协议、地域库及 Node.js 升级需单独安排维护。

### 可用的环境变量

| 名称 | 默认值 | 说明 |
|---|---|---|
| `GI_PORT` `GI_HOST` | `8931` `0.0.0.0` | 正式服务的监听端口与地址。演示模式默认监听 `127.0.0.1` |
| `GI_DATA` | `./data` | 数据目录 |
| `GI_URL` | 自动判断 | 对外访问地址，例如 `https://stats.example.com` |
| `GI_PASSWORD` | 无 | 首次启动时直接设置管理员密码，不再需要安装码 |
| `GI_OFFLINE` | `0` | 设为 `1` 时停止自动更新爬虫 IP 段，手动站点体检仍会访问目标网站 |

## 隐私

网页统计脚本默认不写 Cookie。服务端用站点编号、IP、浏览器标识和每日随机值计算访客标识，真人访问记录不保存原始 IP。爬虫请求会保存 IP，用于核验身份。

开启「访客标识」后，会在访客浏览器里保存一个随机编号，用来计算留存。是否需要告知访客或征得同意，请按你所在地区的规定判断。

## 开发与贡献

在项目根目录执行 `npm test` 运行测试，`npm run bench` 运行性能测试。服务端在 `src/`，后台界面在 `public/`。执行 `npm run prototype` 可生成支持离线浏览的 `prototype/原型-单文件.html`。

欢迎提交 [Issue](https://github.com/yaojingang/GEOInflow-Lite/issues) 或 Pull Request。详见[贡献指南](CONTRIBUTING.md)和[安全报告说明](SECURITY.md)。

## 许可

项目代码采用 [MIT 许可证](LICENSE)。随附的 IP 库、世界地图和其他数据的来源及许可见 [THIRD_PARTY.md](THIRD_PARTY.md)。
