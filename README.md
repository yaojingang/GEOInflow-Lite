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

## 下载安装包

[下载最新版 ZIP](https://github.com/yaojingang/GEOInflow-Lite/releases/latest/download/GEOInflow-Lite.zip) · [SHA-256 校验文件](https://github.com/yaojingang/GEOInflow-Lite/releases/latest/download/SHA256SUMS.txt) · [所有版本](https://github.com/yaojingang/GEOInflow-Lite/releases)

安装包包含程序、离线 IP 库和部署配置。准备好 Node.js 22.16 或更高版本，或使用 Docker Compose。无需安装 npm 依赖或单独构建前端。

在 Linux 上可用以下命令下载并校验。升级已有实例请先看[升级说明](#升级说明)。

```sh
release=https://github.com/yaojingang/GEOInflow-Lite/releases/latest/download
curl -fLO "$release/GEOInflow-Lite.zip" &&
curl -fLO "$release/SHA256SUMS.txt" &&
sha256sum -c SHA256SUMS.txt &&
unzip GEOInflow-Lite.zip &&
cd GEOInflow-Lite
```

也可以直接克隆源码，后续启动步骤相同。

```sh
git clone https://github.com/yaojingang/GEOInflow-Lite.git
cd GEOInflow-Lite
```

**首页和资源由 Node.js 在启动时生成并直接提供。** `public/` 存放前端源码，目录中没有 `index.html` 和带哈希的 `app.*.js`、`app.*.css` 属于正常情况。请通过下方地址访问后台，勿将项目目录或 `public/` 设为网站根目录。

## 本地演示

```sh
node geoinflow.mjs demo --host 127.0.0.1
```

打开 [http://127.0.0.1:8931](http://127.0.0.1:8931)，用演示密码 `geoinflow-demo` 登录，选择「青禾照明官网」查看报表。模拟数据保存在 `demo-data/`。

演示密码公开，请只在本机运行。按 `Ctrl+C` 结束演示后即可用同一端口正式启动。若要同时运行，可在正式启动命令后加 `--port 8932`。

## 正式安装

在解压或克隆得到的 `GEOInflow-Lite/` 目录里，选择一种方式启动。

**Node.js 直接运行**。保持终端打开，首次启动时记下安装码。

```sh
node geoinflow.mjs start --host 127.0.0.1
```

**Linux 系统服务**。适用于使用 systemd 的服务器。请在系统路径安装 Node.js，确保 `sudo node -v` 显示 22.16 或更高版本。安装脚本会设置开机启动并显示安装码。

```sh
sudo sh deploy/install.sh
```

**Docker Compose**。宿主机只需 Docker 和 Compose，第二条命令可查看安装码。

```sh
docker compose up -d --build
docker compose logs geoinflow
```

### 首次设置

在服务器上运行 `curl -fsS http://127.0.0.1:8931/healthz`，正常时返回 `ok`。以上三种方式默认只在本机提供访问，无需对公网开放 8931 端口。

- 装在本机时，打开 [http://127.0.0.1:8931](http://127.0.0.1:8931)。
- 装在远程服务器时，可先在自己的电脑运行 `ssh -N -L 18931:127.0.0.1:8931 user@server`，将 `user@server` 换成 SSH 登录地址。保持连接，打开 [http://127.0.0.1:18931](http://127.0.0.1:18931)。配置好 HTTPS 后可以直接用域名访问。

在「首次设置」页输入安装码，设置管理员密码并添加第一个网站。请勿公开安装码或包含安装码的日志。

### Nginx 和宝塔反向代理

正式接入 HTTPS 网站时，统计脚本也需要 HTTPS。将域名解析到服务器，配置证书，按访问地址选择一份配置。示例假设 Nginx 和统计服务在同一台主机上。

| 后台地址 | 配置方法 |
|---|---|
| `https://stats.example.com/` | 用[独立域名配置](deploy/nginx.conf)，替换 `server_name`，在 HTTPS 站点保留 `location ^~ /`。只用于统计专用域名 |
| `https://example.com/stats/` | 把[子路径配置](deploy/nginx-subpath.conf)放进现有网站的 `server` 块。保留 `location ^~ /stats/`、`proxy_pass` 末尾的斜杠和 `X-Forwarded-Prefix /stats` |

`^~` 让后台资源优先走代理，避免站点的通用 JS、CSS 正则规则在磁盘上查找这些文件。子路径方式请用带末尾斜杠的 `/stats/` 访问。若手动设置了 `GI_URL`，请填写完整的对外地址，包含实际使用的子路径。

**宝塔使用 Nginx 时**，在「网站」中打开对应站点的设置，先配置 SSL，再编辑该站点的反向代理配置。独立域名的目标地址填 `http://127.0.0.1:8931`。已有相同路径的 `location` 时，按上表修改原规则，避免重复添加。子路径方式只调整 `/stats/`，保留主站的路由和静态文件规则。

保存后在面板检查配置并重载 Nginx。使用系统服务管理 Nginx 时可执行 `sudo nginx -t && sudo systemctl reload nginx`。

### 后台白屏或提示加载失败

先在服务器检查本机服务，再把 `base` 换成实际的 HTTPS 地址重试，例如 `https://example.com/stats`，末尾不加斜杠。命令会从当前首页读取真实的脚本和样式文件名。

```sh
base=http://127.0.0.1:8931
curl -fsS "$base/healthz"
echo
curl -fsS "$base/" | grep -oE '(src|href)="app\.[a-zA-Z0-9_-]+\.(js|css)"' | cut -d'"' -f2 |
while read -r file; do
  curl -sS -o /dev/null -w "$file  %{http_code}  %{content_type}\n" "$base/$file"
done
```

- 本机 `/healthz` 无响应时，先看启动日志，确认服务和端口。系统服务可用 `sudo journalctl -u geoinflow -n 50`。
- 正常时会看到 `ok` 和两条 `200`，类型分别为 `text/css` 和 `text/javascript`。若本机正常，域名下返回 `404` 或 `text/html`，请检查上面的代理规则、静态文件缓存和主站的首页回退规则。
- 若域名首页仍引用旧文件名，请清除反向代理和 CDN 的首页缓存，再强制刷新浏览器。打开开发者工具的「网络」面板，确认脚本、样式和 `api/me` 都能加载。

### 升级说明

先按[日常维护](#日常维护)备份数据。将新版解压到空目录，保留原配置和数据。直接运行时停止旧进程，用 `--data` 指向原数据目录的绝对路径。系统服务在新版目录重新执行 `sudo sh deploy/install.sh`。Docker 保持原 Compose 项目名和数据卷，重新执行 `docker compose up -d --build`。

**已有 Nginx 或宝塔配置需手动更新**。升级程序不会改写站点配置。对照新版示例补上 `^~`，检查并重载 Nginx，再用上面的命令验证。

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

开发和测试请使用 Git 克隆的完整源码。在项目根目录执行 `npm test` 运行测试，`npm run bench` 运行性能测试。服务端在 `src/`，后台界面在 `public/`。执行 `npm run prototype` 可生成支持离线浏览的 `prototype/原型-单文件.html`。

欢迎提交 [Issue](https://github.com/yaojingang/GEOInflow-Lite/issues) 或 Pull Request。详见[贡献指南](CONTRIBUTING.md)和[安全报告说明](SECURITY.md)。

## 许可

项目代码采用 [MIT 许可证](LICENSE)。随附的 IP 库、世界地图和其他数据的来源及许可见 [THIRD_PARTY.md](THIRD_PARTY.md)。
