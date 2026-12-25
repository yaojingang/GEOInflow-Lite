#!/bin/sh
# 在 Linux 服务器上安装或升级为系统服务：在解压后的目录里执行 sudo sh deploy/install.sh
# 程序放在 /opt/geoinflow-lite，数据放在 /var/lib/geoinflow；升级不会改动数据
set -eu
[ "$(id -u)" = 0 ] || { echo '请使用 root 或 sudo 执行' >&2; exit 1; }
command -v systemctl >/dev/null 2>&1 || { echo '没有检测到 systemd，请改用 Docker 或直接运行 node geoinflow.mjs' >&2; exit 1; }
SRC=$(cd "$(dirname "$0")/.." && pwd); APP=/opt/geoinflow-lite; DATA=/var/lib/geoinflow; UNIT=/etc/systemd/system/geoinflow.service
NODE=$(command -v node || true)
[ -n "$NODE" ] || { echo '没有找到 Node.js，请先安装 22.16 或更高版本：https://nodejs.org/' >&2; exit 1; }
NODE=$(readlink -f "$NODE")
"$NODE" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||a===22&&b>=16?0:1)' || { echo "Node.js 版本过低（$("$NODE" -v)），需要 22.16 或更高版本" >&2; exit 1; }
case "$NODE" in /root/*|/home/*) echo "Node.js 安装在 $NODE，系统服务的专用用户无法读取；请安装到 /usr/local 或使用系统软件包" >&2; exit 1;; esac
id geoinflow >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin geoinflow

if [ "$SRC" != "$APP" ]; then
  rm -rf "$APP.new"; mkdir -p "$APP.new"
  for x in geoinflow.mjs package.json src public assets integrations LICENSE THIRD_PARTY.md; do cp -R "$SRC/$x" "$APP.new/"; done
  chown -R root:root "$APP.new"; chmod -R a+rX,go-w "$APP.new"
  systemctl stop geoinflow 2>/dev/null || true
  rm -rf "$APP.old"; [ ! -d "$APP" ] || mv "$APP" "$APP.old"; mv "$APP.new" "$APP" # 上一版保留在 .old，便于回退
fi
GROUPS_=''; for g in adm www-data www nginx; do getent group "$g" >/dev/null 2>&1 && GROUPS_="$GROUPS_ $g"; done
sed "s|__NODE__|$NODE|; s|__GROUPS__|${GROUPS_# }|" "$SRC/deploy/geoinflow.service" >"$UNIT"
systemctl daemon-reload; systemctl enable --now geoinflow; systemctl restart geoinflow
i=0; until "$NODE" -e 'fetch("http://127.0.0.1:8931/healthz").then(r=>process.exit(r.ok?0:1),()=>process.exit(1))'; do i=$((i + 1)); [ $i -lt 20 ] || { echo '启动失败，请查看：journalctl -u geoinflow -n 50' >&2; exit 1; }; sleep 1; done
echo '已启动，只监听本机 8931 端口；请按 deploy/nginx.conf 配置域名与 HTTPS'
[ ! -f "$DATA/setup-code.txt" ] || echo "首次设置的安装码：$(cat "$DATA/setup-code.txt")"
