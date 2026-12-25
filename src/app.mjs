// 组装各模块；测试与命令行共用
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Auth } from './auth.mjs';
import { Catalog } from './catalog.mjs';
import { log } from './config.mjs';
import { Store } from './db.mjs';
import { Engine } from './engine.mjs';
import { Geo } from './geo.mjs';
import { Verifier } from './ip.mjs';
import { Logs } from './logs.mjs';
import { Maintainer } from './maintain.mjs';
import { Query } from './query.mjs';
import { Server } from './server.mjs';
import { upgradePlaces } from './upgrade.mjs';

/**
 * 同一个数据目录只允许一个进程写入。用独占文件锁而不是进程号：容器之间的进程号会重复，
 * 文件锁由操作系统管理，跨容器有效，进程崩溃时自动释放
 */
const held = new Set(); // 保持引用，避免连接被回收后锁提前释放
export function lock(dir) {
  try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.accessSync(dir, fs.constants.R_OK | fs.constants.W_OK | fs.constants.X_OK); } catch (e) {
    if (e.code === 'EEXIST' || e.code === 'ENOTDIR') throw new Error(`数据目录 ${dir} 不是文件夹，请用 --data 指定其他位置`); if (e.code !== 'EACCES' && e.code !== 'EPERM' && e.code !== 'EROFS') throw e; const u = process.getuid?.(); throw new Error(`没有权限写入数据目录 ${dir}` + (u ? `，请执行：chown -R ${u} 数据目录` : ''));
  }
  const d = new DatabaseSync(path.join(dir, 'lock.db'), { timeout: 0 });
  try { d.exec('BEGIN EXCLUSIVE'); } catch (e) { d.close(); if (e.errcode === 5) throw new Error('数据目录正在被另一个进程使用，请先停止正在运行的服务'); throw e; }
  held.add(d); return () => { if (held.delete(d)) d.close(); };
}
/** 只用于已有数据的命令，避免目录写错时悄悄新建一个空库 */
export function existing(dir) { if (!fs.existsSync(path.join(dir, 'core.db'))) throw new Error(`${dir} 里没有统计数据，请用 --data 指定正确的数据目录`); }
export function core(cfg) {
  const store = new Store(cfg.dir), catalog = new Catalog(store.all('SELECT * FROM bot')), verifier = new Verifier(store, cfg.dir, { offline: cfg.offline }), geo = new Geo(cfg.dir), engine = new Engine({ store, catalog, verifier, geo, flushMs: cfg.flushMs }); upgradePlaces(engine); return { cfg, store, catalog, verifier, geo, engine, logs: new Logs(engine), auth: new Auth(store) };
}
export async function start(cfg) {
  const unlock = lock(cfg.dir); for (const f of fs.readdirSync(cfg.dir)) if (/^backup-\d+\.tmp$|\.db\.tmp$/.test(f)) fs.rmSync(path.join(cfg.dir, f)); const a = core(cfg); a.engine.recover();
  if (!a.auth.ready && cfg.password) await a.auth.setPassword(cfg.password); a.query = new Query(a.engine, cfg.dir); a.maintainer = new Maintainer(a); a.server = new Server(a); const addr = await a.server.listen().catch(e => { throw new Error({ EADDRINUSE: `端口 ${cfg.port} 已被占用，请停止占用它的程序，或用 --port 换一个端口`, EACCES: `没有权限使用端口 ${cfg.port}，请换成 1024 以上的端口，再用反向代理转发`, EADDRNOTAVAIL: `这台机器没有地址 ${cfg.host}，请检查 --host`, ENOTFOUND: `无法识别地址 ${cfg.host}，请检查 --host` }[e.code] || e.message); }); a.port = addr.port; a.engine.start(); a.logs.start(); a.maintainer.start();
  const at = `http://${cfg.host === '0.0.0.0' ? 'localhost' : cfg.host}:${a.port}`; log(`GEOInflow Lite 已启动：${at}`); if (!a.auth.ready) { const c = a.auth.setupCode(); fs.writeFileSync(path.join(cfg.dir, 'setup-code.txt'), c + '\n', { mode: 0o600 }); log(`首次使用请打开 ${at}/#/setup?code=${c}`); log(`安装码：${c}`); }
  let closing; a.close = () => closing ||= (async () => { a.maintainer.stop(); a.logs.stop(); await a.server.close(); a.engine.stop(); await a.query.close(); a.store.close(); unlock(); })(); return a;
}
