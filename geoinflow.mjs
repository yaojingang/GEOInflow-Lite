#!/usr/bin/env node
// 命令行入口
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 16)) { console.error(`需要 Node.js 22.16 或更高版本，当前是 ${process.versions.node}`); process.exit(1); }
const emit = process.emitWarning; process.emitWarning = (w, ...a) => { if (!/SQLite is an experimental/.test(String(w?.message || w))) emit.call(process, w, ...a); };

const { ROOT, VERSION, loadConfig, log, parseArgs } = await import('./src/config.mjs'), args = parseArgs(process.argv.slice(2)), cmd = ['admin', 'report', 'release'].includes(process.argv[2]) ? process.argv[2] : args.help ? 'help' : args.version ? 'version' : args._[0] || 'start';
const HELP = `GEOInflow Lite ${VERSION}

用法：node geoinflow.mjs <命令> [选项]

  start               启动服务（默认）
  serve               启动可热发布的常驻入口
  admin help          后台管理与配置
  report help         查询报表与实时数据
  release help        发布预检、切换、状态与回退
  reset-password      重设管理员密码
  import <日志文件>   导入历史日志，需配合 --site 站点编号
  demo                生成演示数据，默认写入 ./demo-data 并监听 127.0.0.1
  version             显示版本
  help                显示这份说明

选项：--port 端口（8931）  --host 地址（正式服务默认 0.0.0.0）  --data 数据目录（./data）  --url 对外地址`;
try {
  if (['admin', 'report', 'release'].includes(cmd)) {
    const { cli } = await import('./src/cli.mjs');
    await cli(process.argv.slice(2));
  } else if (cmd === 'serve') {
    const { serve } = await import('./src/gateway.mjs');
    const edge = await serve(loadConfig(args));
    for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => edge.close().then(() => process.exit(0)));
  } else {
    const cfg = loadConfig(args);
    if (cmd === 'help') console.log(HELP);
    else if (cmd === 'version') console.log(VERSION);
    else if (cmd === 'start') {
      const { start } = await import('./src/app.mjs'), app = await start(cfg); let n = 0;
      for (const s of ['SIGINT', 'SIGTERM']) process.on(s, async () => { if (n++) process.exit(1); log('正在保存数据并退出'); await app.close(); process.exit(0); });
      process.on('unhandledRejection', e => console.error('[错误]', e)); process.on('uncaughtException', e => { console.error('[错误]', e); try { app.engine.flush(); } catch { /* 尽力保存 */ } process.exit(1); });
    } else if (cmd === 'reset-password') {
      (await import('./src/app.mjs')).existing(cfg.dir); const { Store } = await import('./src/db.mjs'), { Auth } = await import('./src/auth.mjs'), { token } = await import('./src/util.mjs'), s = new Store(cfg.dir), a = new Auth(s), pw = typeof args.password === 'string' ? args.password : token(9); await a.setPassword(pw); s.run('DELETE FROM session'); s.close(); console.log(typeof args.password === 'string' ? '密码已更新，请重新登录' : `新密码：${pw}\n登录后可在「系统设置 · 账户与安全」中修改`);
    } else if (cmd === 'import') {
      const fs = await import('node:fs'), { core, existing, lock } = await import('./src/app.mjs'); if (!args._[1] || !args.site) throw new Error('用法：import <日志文件> --site 站点编号'); if (!fs.existsSync(args._[1])) throw new Error(`找不到日志文件 ${args._[1]}`); existing(cfg.dir); const un = lock(cfg.dir), a = core(cfg); try { const site = a.engine.byPid.get(String(args.site)); if (!site) throw new Error('没有这个站点；可用的编号：' + [...a.engine.byPid.keys()].join('、')); const r = await a.logs.import(site, String(args._[1]).split('/').pop(), fs.createReadStream(args._[1])); console.log(`读取 ${r.lines} 行，机器人请求 ${r.bots} 次，人类访问 ${r.views} 次，已统计过而跳过 ${r.skipped} 行，无法解析 ${r.bad} 行`); } finally { a.engine.stop(); a.store.close(); un(); }
    } else if (cmd === 'demo') { const { demo } = await import('./src/demo.mjs'); await demo({ ...cfg, dir: args.data ? cfg.dir : (await import('node:path')).join(ROOT, 'demo-data') }, args); }
    else { console.error(`没有 ${cmd} 这个命令\n`); console.log(HELP); process.exitCode = 1; }
  }
} catch (e) { console.error('[错误]', e.message); if (args.debug) console.error(e.stack); process.exit(1); }
