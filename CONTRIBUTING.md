# 参与 GEOInflow Lite

欢迎在 [Issues](https://github.com/yaojingang/GEOInflow-Lite/issues) 报告问题、补充爬虫标识或讨论功能。报告问题时请写明 Node.js 版本、部署方式、复现步骤和预期结果。示例请使用模拟数据，删去真实域名、IP、密钥、Cookie 和后台链接中的安装码。

涉及安全问题时，请按[安全报告说明](SECURITY.md)私下提交。

## 本地开发

安装 Node.js 22.16 或更高版本，进入项目根目录。服务使用 Node.js 内置的 SQLite，无需安装 npm 依赖。

```sh
node geoinflow.mjs demo --host 127.0.0.1
```

打开 [本地演示](http://127.0.0.1:8931)，使用演示密码 `geoinflow-demo`。设置 `GI_DEV=1` 后，修改前端文件并刷新页面即可看到变化。开发时请使用独立的数据目录。

## 提交改动

1. 从 `main` 新建分支，每个 Pull Request 解决一个问题。修复缺陷时，请加上能复现问题的测试。
2. 在根目录运行 `npm test`。改动界面后再运行 `npm run prototype`，用浏览器打开生成的单文件原型，检查桌面和手机布局。
3. 在 Pull Request 里说明用户能看到的变化和验证结果。界面改动可以附上使用模拟数据的截图。

补充 AI 爬虫时，请提供可核查的厂商文档、User-Agent 样例和用途依据。如果厂商公开了 IP 段，也请附上来源。只提交有权公开分发的代码和数据，新增第三方数据请同步更新 [THIRD_PARTY.md](THIRD_PARTY.md)。
