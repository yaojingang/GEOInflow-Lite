#!/bin/sh
# GEOInflow Lite 日志传送：把访问日志的新增内容发送到统计服务
# 只依赖 curl；续传位置由服务端记录，断网或重启后不会漏传或重复
set -u
BASE='__BASE__'; KEY=''; LOG=''; NAME=''; MODE='install'
while [ $# -gt 0 ]; do case "$1" in
  --key) KEY="$2"; shift 2;; --log) LOG="$2"; shift 2;; --url) BASE="${2%/}"; shift 2;; --name) NAME="$2"; shift 2;;
  --run) MODE='run'; shift;; --once) MODE='once'; shift;; --uninstall) MODE='uninstall'; shift;; *) echo "未知参数：$1" >&2; exit 2;; esac; done
command -v curl >/dev/null 2>&1 || { echo '需要先安装 curl' >&2; exit 1; }

DIR=/usr/local/lib/geoinflow-agent; UNIT=/etc/systemd/system/geoinflow-agent@.service
if [ "$MODE" = uninstall ]; then
  for u in $(systemctl list-units --all --plain --no-legend 'geoinflow-agent@*' 2>/dev/null | awk '{print $1}'); do systemctl disable --now "$u"; done
  rm -rf "$DIR" "$UNIT"; systemctl daemon-reload 2>/dev/null; echo '已卸载'; exit 0
fi
[ -n "$KEY" ] && [ -n "$LOG" ] || { echo '用法：agent.sh --key 站点密钥 --log 日志路径' >&2; exit 2; }
case "$KEY$BASE$NAME" in *[!A-Za-z0-9_.:/%-]*) echo '参数中有不支持的字符' >&2; exit 2;; esac
[ -r "$LOG" ] || { echo "无法读取 $LOG，请检查路径与权限" >&2; exit 1; }
[ -n "$NAME" ] || NAME="$(hostname 2>/dev/null | tr -cd 'A-Za-z0-9.-'):$(printf %s "$LOG" | tr -c 'A-Za-z0-9_./-' '_')"
api() { printf '%s/log?k=%s&n=%s&i=%s' "$BASE" "$KEY" "$(printf %s "$NAME" | sed 's/:/%3A/g;s,/,%2F,g')" "$1"; }
ino() { ls -i "$1" 2>/dev/null | awk '{print $1}'; }

# send <文件> <inode>：从服务端记录的位置开始，分块发送
send() {
  off=$(curl -fsS --max-time 20 "$(api "$2")") || return 1
  while :; do
    size=$(wc -c <"$1" | tr -d ' '); [ "$off" -gt "$size" ] && { off=$(curl -fsS --max-time 20 "$(api "$2")&reset=1") || return 1; }
    [ "$off" -ge "$size" ] && return 0
    new=$(tail -c +$((off + 1)) "$1" | head -c 1000000 | gzip -c | curl -fsS --max-time 60 -H 'Content-Encoding: gzip' -H 'Content-Type: text/plain' --data-binary @- "$(api "$2")&o=$off") || return 1
    [ "$new" = "$off" ] && return 0; off=$new
  done
}
loop() {
  last=''
  while :; do
    now=$(ino "$LOG")
    if [ -n "$last" ] && [ -n "$now" ] && [ "$now" != "$last" ]; then # 日志已轮转，先补完旧文件
      for f in "$LOG".1 "$LOG"-* "$LOG".*; do [ -f "$f" ] && [ "$(ino "$f")" = "$last" ] && { send "$f" "$last"; break; }; done
    fi
    if [ -n "$now" ]; then send "$LOG" "$now" && last=$now; fi
    [ "$MODE" = once ] && return 0; sleep 10
  done
}
[ "$MODE" = install ] || { loop; exit $?; }

send "$LOG" "$(ino "$LOG")" || { echo '连接统计服务失败，请检查地址与密钥' >&2; exit 1; }
if [ "$(id -u)" = 0 ] && command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  mkdir -p "$DIR"; curl -fsS "$BASE/agent.sh" -o "$DIR/agent.sh" || exit 1; ID=$(printf %s "$KEY$LOG" | cksum | awk '{print $1}')
  umask 077; printf 'GI_KEY=%s\nGI_LOG="%s"\nGI_URL=%s\nGI_NAME="%s"\n' "$KEY" "$LOG" "$BASE" "$NAME" >"$DIR/$ID.env"
  cat >"$UNIT" <<UNITFILE
[Unit]
Description=GEOInflow Lite log agent (%i)
After=network-online.target
[Service]
EnvironmentFile=$DIR/%i.env
ExecStart=/bin/sh $DIR/agent.sh --run --key \${GI_KEY} --log \${GI_LOG} --url \${GI_URL} --name \${GI_NAME}
Restart=always
RestartSec=10
Nice=10
[Install]
WantedBy=multi-user.target
UNITFILE
  systemctl daemon-reload; systemctl enable --now "geoinflow-agent@$ID" && echo "已安装为系统服务，正在持续传送 $LOG"
else
  echo '没有检测到 systemd（或不是 root），已完成一次传送'
  echo "持续运行请使用：curl -fsSL '$BASE/agent.sh' -o agent.sh && nohup sh agent.sh --run --key $KEY --log '$LOG' >/dev/null 2>&1 &"
fi
