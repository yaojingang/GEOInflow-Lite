// 维护：过期明细压缩归档、归档恢复、IP 段与 robots 更新、备份
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { base, readRobots, readSitemap } from './audit.mjs';
import { log, warn } from './config.mjs';
import { listRaw, rawFile } from './db.mjs';
import { parseRobots } from './robots.mjs';
import { addDays, dayKey, monthOf, monthStart, nextMonth } from './util.mjs';

export const DEFAULTS = { rawDays: 90, archiveMonths: 12, autoRanges: true };
export class Maintainer {
  constructor({ store, engine, query, verifier, cfg }) { Object.assign(this, { store, engine, query, verifier, cfg }); this.arch = path.join(store.dir, 'archive'); fs.mkdirSync(this.arch, { recursive: true, mode: 0o700 }); for (const f of fs.readdirSync(this.arch)) if (f.endsWith('.tmp')) fs.rmSync(path.join(this.arch, f)); }
  get settings() { return { ...DEFAULTS, ...this.store.kv('settings', {}) }; }
  start() { this.t1 = setTimeout(() => this.run(), 20e3); this.t2 = setInterval(() => this.run(), 36e5); this.t1.unref(); this.t2.unref(); }
  stop() { clearTimeout(this.t1); clearInterval(this.t2); }
  archives() { return fs.readdirSync(this.arch).filter(f => /^raw-\d{6}\.db\.zst$/.test(f)).sort().reverse().map(f => ({ name: f.slice(0, 10), size: fs.statSync(path.join(this.arch, f)).size, restored: fs.existsSync(rawFile(this.store.dir, +f.slice(4, 10))) })); }
  storage() { const sz = f => { let n = 0; for (const x of ['', '-wal']) try { n += fs.statSync(f + x).size; } catch { /* 不存在 */ } return n; }; return { rollup: sz(path.join(this.store.dir, 'core.db')), hot: listRaw(this.store.dir).reduce((a, m) => a + sz(rawFile(this.store.dir, m)), 0), cold: this.archives().reduce((a, x) => a + x.size, 0) }; }

  async run() {
    if (this.busy) return; this.busy = true; const s = this.store, now = Date.now();
    try {
      await this.rotate(now); this.engine.purgeSalts();
      if (now - s.kv('daily', 0) > 20 * 36e5) {
        s.setKv('daily', now); const old = addDays(dayKey(now, 'UTC'), -120);
        s.tx(() => { s.run('DELETE FROM d_ua WHERE day<?', old); s.run('DELETE FROM ip_cache WHERE at<?', now - 30 * 864e5); s.run('DELETE FROM visitor WHERE last<?', addDays(old, -300)); s.run('DELETE FROM session WHERE seen<?', now - 30 * 864e5); });
        s.db.exec('PRAGMA incremental_vacuum(2000); PRAGMA optimize;');
        if (!this.cfg.offline) { if (this.settings.autoRanges) await this.verifier.refresh(); for (const site of [...this.engine.sites.values()]) await this.watch(site).catch(e => warn(`${site.name} 的 robots.txt 未更新：${e.message}`)); }
      }
      s.setKv('maintained', now);
    } catch (e) { warn('维护任务出错：' + e.message); } finally { this.busy = false; }
  }
  /** 保存 robots.txt 的每个版本，违规抓取按请求当时的版本判断 */
  saveRobots(site, body) { if (body == null) return; const s = this.store, l = s.get('SELECT body FROM robots WHERE site=? ORDER BY at DESC LIMIT 1', site.id); if (l && l.body === body) return; s.run('INSERT OR REPLACE INTO robots(site,at,body) VALUES(?,?,?)', site.id, Date.now(), body); s.run('DELETE FROM robots WHERE site=? AND at NOT IN (SELECT at FROM robots WHERE site=? ORDER BY at DESC LIMIT 30)', site.id, site.id); const x = this.engine.sites.get(site.id); if (x) x.robots = body ? this.engine.robotsAt(site.id) : null; }
  saveSitemap(site, paths) { if (!paths.length) return; const s = this.store; s.tx(() => { s.run('DELETE FROM sitemap WHERE site=?', site.id); for (const p of paths) s.run('INSERT OR IGNORE INTO sitemap(site,path) VALUES(?,?)', site.id, s.id(p)); s.setKv('sitemap:' + site.id, { at: Date.now() }); }); this.engine.bump(site.id); }
  async watch(site) { const o = { allowPrivate: this.cfg.allowPrivate }, { origin } = await base(site, o), body = await readRobots(site, origin, o); this.saveRobots(site, body); if (this.store.kv('sitemap:' + site.id)) this.saveSitemap(site, (await readSitemap(site, origin, parseRobots(body || ''), o)).paths); }

  /* —— 冷热分离 —— */
  async rotate(now) {
    const { rawDays, archiveMonths } = this.settings, s = this.store, keep = s.kv('restored', {}), hot = monthOf(now - rawDays * 864e5); let ch = false;
    for (const m of listRaw(s.dir)) { if (m >= hot) continue; if (keep[m] > now) continue; delete keep[m]; ch = true; await this.archive(m, archiveMonths > 0 && nextMonth(m) >= monthOf(now - archiveMonths * 30.5 * 864e5)); }
    if (ch) s.setKv('restored', keep); const min = monthOf(now - (archiveMonths * 30.5 + rawDays) * 864e5); for (const a of this.archives()) if (!archiveMonths || +a.name.slice(4) < min) { fs.rmSync(path.join(this.arch, a.name + '.db.zst')); log(`归档 ${a.name} 已到期删除`); }
  }
  async release(m) { this.engine.flush(); await this.query.ask({ type: 'detach', months: [m] }); this.store.detach(m); }
  async archive(m, keep) {
    const f = rawFile(this.store.dir, m), out = path.join(this.arch, `raw-${m}.db.zst`); await this.release(m);
    if (keep && !fs.existsSync(out)) {
      const db = new DatabaseSync(f); db.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode=DELETE;'); db.close(); const size = fs.statSync(f).size;
      await pipeline(fs.createReadStream(f, { highWaterMark: 1 << 20 }), zlib.createZstdCompress({ params: { [zlib.constants.ZSTD_c_compressionLevel]: 9 } }), fs.createWriteStream(out + '.tmp', { mode: 0o600 }));
      let n = 0; for await (const c of fs.createReadStream(out + '.tmp').pipe(zlib.createZstdDecompress())) n += c.length; if (n !== size) throw new Error(`归档 ${m} 校验失败，已保留原文件`); // 能完整解压才删除原文件
      fs.renameSync(out + '.tmp', out); log(`明细 raw-${m} 已归档：${(size / 1048576).toFixed(1)} MB → ${(fs.statSync(out).size / 1048576).toFixed(1)} MB`);
    }
    await this.release(m); for (const x of ['', '-wal', '-shm']) fs.rmSync(f + x, { force: true });
  }
  async restore(name) {
    const m = +/^raw-(\d{6})$/.exec(name || '')?.[1]; if (!m) throw Object.assign(new Error('归档名称不正确'), { status: 400 }); const src = path.join(this.arch, `raw-${m}.db.zst`), f = rawFile(this.store.dir, m); if (!fs.existsSync(src)) throw Object.assign(new Error('归档文件不存在'), { status: 404 }); if (fs.existsSync(f)) return '这个月的明细已经在线';
    await pipeline(fs.createReadStream(src), zlib.createZstdDecompress(), fs.createWriteStream(f + '.tmp', { mode: 0o600 }));
    // 旧版删除的编号可能被新站复用。只清理临时副本，保留原归档。
    const skip = [...this.engine.sites.values()].filter(s => this.store.kv('priorArchives:' + s.pid, []).includes('raw-' + m));
    if (skip.length) {
      const db = new DatabaseSync(f + '.tmp');
      try {
        for (const table of ['visit', 'pv', 'ev', 'hit', 'issue']) {
          if (table === 'issue' && !db.prepare("SELECT 1 FROM sqlite_master WHERE name='issue'").get()) continue;
          const del = db.prepare(`DELETE FROM ${table} WHERE site=?`);
          for (const site of skip) del.run(site.id);
        }
      } finally { db.close(); }
    }
    fs.renameSync(f + '.tmp', f); this.store.setKv('restored', { ...this.store.kv('restored', {}), [m]: Date.now() + 7 * 864e5 }); for (const id of this.engine.sites.keys()) this.engine.bump(id); return `${Math.floor(m / 100)} 年 ${m % 100} 月的明细已恢复，7 天后自动移回归档`;
  }
  async backup() { this.engine.flush(); const f = path.join(this.store.dir, `backup-${Date.now()}.tmp`); await this.query.ask({ type: 'backup', file: f }); return f; }
}
export { monthStart };
