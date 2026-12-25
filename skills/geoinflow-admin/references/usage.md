# 统计管理命令

在项目内可以用 `node geoinflow.mjs` 代替 `geoinflow`。将整个 `skills/geoinflow-admin` 目录以符号链接安装到用户技能目录，保留项目位置。入口位于 `scripts/geoinflow.sh`，与项目共用同一套 CLI。

## 连接

默认配置为 `~/.config/geoinflow/profile.json`，支持 `GI_PROFILE` 或 `--profile 文件`。文件路径相对于配置文件，使用权限 0600。远端使用 HTTPS，本机测试可用回环 HTTP。地址可以带子目录。每次请求组单独登录并注销，浏览器登录不受影响。

```json
{"url":"https://stats.example.com/analytics","site":"demo","passwordFile":"admin.txt","signingKey":"release.pem"}
```

管理员口令保存在单独的纯文本文件中。仅需读取报表可将 `passwordFile` 替换为 `tokenFile`。发布仅使用签名私钥，查询无需提供私钥。将不同环境的配置分开保存，先用 `admin sites` 和 `release status` 确认目标。

## 读取

```sh
geoinflow admin sites
geoinflow admin summary
geoinflow admin site --site demo
geoinflow admin install --site demo
geoinflow report overview --range 7d --compare 1
geoinflow report crawlers --from 2026-01-01 --to 2026-01-07
geoinflow report hits --query 'st=2' --all --out hits.json
geoinflow report audience --query 'province=广东'
geoinflow report sources --query 'f=country~is~中国'
geoinflow admin system
geoinflow admin account
geoinflow admin backup --out core.db
```

省市下钻使用 `report audience --query 'province=广东'`，CLI 接受省级行政区简称和全称。直接请求 HTTP 接口时使用规范全称，如 `广东省`。

报表名以 `report help` 为准。支持 today、yesterday、7d、30d、90d、12m 和起止日期。日期按站点时区计算并含首尾两天。`--query` 透传后台查询参数，可重复传入 f。单次访问用 visit 和 id，单页用 page 和 path，爬虫用 bot 和 bot 编号。hits 与 visits 支持 `--all`，大范围查询优先用 before 游标逐页读取。已归档的明细受保留期限制。

`install` 默认隐藏接收密钥和含密钥的代码，`site` 默认隐藏分享串。完整信息、WordPress 插件和只读令牌用 `--out` 写到新建私有文件。backup 仅含核心库，完整回退需另外备份按月存储的明细和压缩归档。

## 修改

`admin help` 列出管理命令与 HTTP 接口。写入站点必须显式填写编号。先预览，确认目标及授权后原样追加 `--apply`。可通过 `--input 文件` 或 `--input -` 传入与后台相同的 JSON。命令行 JSON 仅用于非敏感字段。

```sh
geoinflow admin create --json '{"name":"演示","domain":"shop.example","timezone":"Asia/Shanghai"}'
geoinflow admin update --site demo --json '{"dnt":true}'
geoinflow admin goal-add --site demo --json '{"name":"预约","type":"event","match":"booking"}'
geoinflow admin funnel-add --site demo --json '{"name":"预约路径","steps":["/","event:booking"]}'
geoinflow admin settings --json '{"rawDays":90,"archiveMonths":12,"autoRanges":true}'
geoinflow admin log-add --site demo --json '{"path":"/logs/shop.log"}'
geoinflow admin import --site demo --input shop.log.gz
geoinflow admin log-stop --site demo --id 2
```

- 站点用 create、update、delete、clear、verify、sitemap。update 支持域名、时区、分享、访客标识、DNT、CDN、保留参数、排除路径及日志真人统计。已经埋点的站点默认保持 humanFromLog 关闭。
- 目标用 goals、goal-add、goal-update、goal-delete，漏斗用 report goals、funnel-add、funnel-delete。修改目标后等重算完成。
- 爬虫规则用 bots、bot-add、bot-delete。添加字段为 name、pattern、purpose。体检用 audit、audit-run。系统用 refresh 更新来源范围，restore 需要归档 name。
- setup 从私有输入获取 code、password、name、domain、timezone。password 从私有输入获取 next，成功后同步当前配置的口令文件。token-new 写入新文件，token-delete 撤销令牌，revoke 指定会话 id。轮换前说明对其他设备的影响。
- 历史导入读取本地文件，按已接入区间去重。检查各文件内部和跨文件重复，确认时区和完整性。变更后回读来源、抓取明细和真人指标。清空和删除前保留可恢复副本。

## 热发布

在目标 Git 工作区中执行全量测试，检查已提交版本与远端目标分支一致，再执行以下命令。发布只读取 CLI 所在仓库的 HEAD，未提交的改动不会进入发布包。

```sh
geoinflow release status
geoinflow release plan
geoinflow release deploy --expect "$CURRENT" --apply
geoinflow release status
geoinflow admin me
geoinflow report overview
```

CURRENT 取自刚查到的 current。确认返回版本、后台、采集脚本、日志进度和连续请求。失败时先核实 current 和 previous，再按授权运行 `geoinflow release rollback --expect "$CURRENT" --apply`。回滚切换上一版程序，保留当前业务数据。基础入口、数据库结构、地域库和运行时升级需独立维护。
