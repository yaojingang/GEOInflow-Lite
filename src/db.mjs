// 存储层：core.db（配置 + 汇总，长期）+ 按月分文件的明细 raw-YYYYMM.db
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { legacyIssues } from './issues.mjs';
import { LRU, monthOf, monthStart, nextMonth } from './util.mjs';

const CORE = `
CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS site(id INTEGER PRIMARY KEY, pid TEXT NOT NULL UNIQUE, name TEXT NOT NULL, domain TEXT NOT NULL, timezone TEXT NOT NULL, key TEXT NOT NULL, share TEXT, opt TEXT NOT NULL DEFAULT '{}', created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS dict(id INTEGER PRIMARY KEY, s TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS title(site INTEGER, path INTEGER, t TEXT, PRIMARY KEY(site,path)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS session(id INTEGER PRIMARY KEY, hash TEXT NOT NULL UNIQUE, device TEXT, created INTEGER, seen INTEGER);
CREATE TABLE IF NOT EXISTS bot(id INTEGER PRIMARY KEY, name TEXT NOT NULL, pattern TEXT NOT NULL, purpose TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS goal(id INTEGER PRIMARY KEY, site INTEGER, name TEXT, type TEXT, match TEXT);
CREATE TABLE IF NOT EXISTS funnel(id INTEGER PRIMARY KEY, site INTEGER, name TEXT, steps TEXT);
CREATE TABLE IF NOT EXISTS source(id INTEGER PRIMARY KEY, site INTEGER, kind TEXT, name TEXT, format TEXT, ino TEXT, off INTEGER DEFAULT 0, lines INTEGER DEFAULT 0, bad INTEGER DEFAULT 0, since INTEGER, until INTEGER, last INTEGER, error TEXT, UNIQUE(site,kind,name));
CREATE TABLE IF NOT EXISTS robots(site INTEGER, at INTEGER, body TEXT, PRIMARY KEY(site,at)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS audit(site INTEGER PRIMARY KEY, at INTEGER, body TEXT);
CREATE TABLE IF NOT EXISTS sitemap(site INTEGER, path INTEGER, PRIMARY KEY(site,path)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS ip_cache(ip TEXT PRIMARY KEY, host TEXT, at INTEGER) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS h_human(site INTEGER, dh INTEGER, pv INTEGER DEFAULT 0, uv INTEGER DEFAULT 0, nuv INTEGER DEFAULT 0, visits INTEGER DEFAULT 0, bounces INTEGER DEFAULT 0, eng INTEGER DEFAULT 0, conv INTEGER DEFAULT 0, aiv INTEGER DEFAULT 0, fresh INTEGER DEFAULT 0, PRIMARY KEY(site,dh)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS d_page(site INTEGER, day INTEGER, path INTEGER, pv INTEGER DEFAULT 0, uv INTEGER DEFAULT 0, entries INTEGER DEFAULT 0, bounces INTEGER DEFAULT 0, exits INTEGER DEFAULT 0, eng INTEGER DEFAULT 0, scroll INTEGER DEFAULT 0, scrolln INTEGER DEFAULT 0, airef INTEGER DEFAULT 0, PRIMARY KEY(site,day,path)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS d_dim(site INTEGER, dim INTEGER, day INTEGER, k INTEGER, pv INTEGER DEFAULT 0, uv INTEGER DEFAULT 0, visits INTEGER DEFAULT 0, bounces INTEGER DEFAULT 0, eng INTEGER DEFAULT 0, conv INTEGER DEFAULT 0, PRIMARY KEY(site,dim,day,k)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS d_land(site INTEGER, day INTEGER, plat INTEGER, path INTEGER, visits INTEGER DEFAULT 0, PRIMARY KEY(site,day,plat,path)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS d_event(site INTEGER, day INTEGER, name INTEGER, hits INTEGER DEFAULT 0, uv INTEGER DEFAULT 0, PRIMARY KEY(site,day,name)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS d_prop(site INTEGER, day INTEGER, name INTEGER, prop INTEGER, val INTEGER, hits INTEGER DEFAULT 0, PRIMARY KEY(site,day,name,prop,val)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS d_goal(site INTEGER, day INTEGER, goal INTEGER, hits INTEGER DEFAULT 0, visits INTEGER DEFAULT 0, PRIMARY KEY(site,day,goal)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS h_bot(site INTEGER, dh INTEGER, bot INTEGER, hits INTEGER DEFAULT 0, bytes INTEGER DEFAULT 0, ok INTEGER DEFAULT 0, redir INTEGER DEFAULT 0, e4 INTEGER DEFAULT 0, e5 INTEGER DEFAULT 0, vok INTEGER DEFAULT 0, vfake INTEGER DEFAULT 0, vweak INTEGER DEFAULT 0, vnone INTEGER DEFAULT 0, last INTEGER DEFAULT 0, PRIMARY KEY(site,dh,bot)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS h_asset(site INTEGER, dh INTEGER, bot INTEGER, hits INTEGER DEFAULT 0, bytes INTEGER DEFAULT 0, PRIMARY KEY(site,dh,bot)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS d_bpage(site INTEGER, day INTEGER, bot INTEGER, path INTEGER, hits INTEGER DEFAULT 0, errs INTEGER DEFAULT 0, last INTEGER DEFAULT 0, PRIMARY KEY(site,day,bot,path)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS d_bstat(site INTEGER, day INTEGER, bot INTEGER, st INTEGER, n INTEGER DEFAULT 0, PRIMARY KEY(site,day,bot,st)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS d_berr(site INTEGER, day INTEGER, path INTEGER, st INTEGER, n INTEGER DEFAULT 0, PRIMARY KEY(site,day,path,st)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS d_file(site INTEGER, day INTEGER, bot INTEGER, path INTEGER, n INTEGER DEFAULT 0, PRIMARY KEY(site,day,bot,path)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS d_viol(site INTEGER, day INTEGER, bot INTEGER, n INTEGER DEFAULT 0, PRIMARY KEY(site,day,bot)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS d_ua(site INTEGER, day INTEGER, ua INTEGER, n INTEGER DEFAULT 0, PRIMARY KEY(site,day,ua)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS hll(site INTEGER, day INTEGER, reg BLOB, PRIMARY KEY(site,day)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS visitor(site INTEGER, u INTEGER, first INTEGER, last INTEGER, PRIMARY KEY(site,u)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS cohort(site INTEGER, wk INTEGER, off INTEGER, n INTEGER DEFAULT 0, PRIMARY KEY(site,wk,off)) WITHOUT ROWID;
`;
export const VISIT_COLS = ['site', 'ts', 'id', 'u', 'last', 'pv', 'ev', 'eng', 'conv', 'entry', 'exit', 'ch', 'src', 'ref', 'usrc', 'umed', 'ucmp', 'country', 'region', 'city', 'br', 'os', 'dev', 'scr', 'lang', 'plat', 'fresh'];
const RAW = s => `
CREATE TABLE IF NOT EXISTS ${s}.meta(k TEXT PRIMARY KEY, v INTEGER) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS ${s}.visit(${VISIT_COLS.map(c => c + ' INTEGER').join(', ')}, PRIMARY KEY(site,ts,id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS ${s}.pv(site INTEGER, ts INTEGER, id INTEGER, v INTEGER, u INTEGER, path INTEGER, eng INTEGER, scroll INTEGER, PRIMARY KEY(site,ts,id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS ${s}.ev(site INTEGER, ts INTEGER, id INTEGER, v INTEGER, u INTEGER, name INTEGER, path INTEGER, props TEXT, PRIMARY KEY(site,ts,id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS ${s}.hit(site INTEGER, ts INTEGER, id INTEGER, bot INTEGER, path INTEGER, st INTEGER, bytes INTEGER, ms INTEGER, ver INTEGER, ip TEXT, viol INTEGER, ua INTEGER, PRIMARY KEY(site,ts,id)) WITHOUT ROWID;
`;
export const ROLLUPS = ['h_human', 'd_page', 'd_dim', 'd_land', 'd_event', 'd_prop', 'd_goal', 'h_bot', 'h_asset', 'd_bpage', 'd_bstat', 'd_berr', 'd_file', 'd_viol', 'd_ua', 'hll', 'visitor', 'cohort'];

export const rawFile = (dir, m) => path.join(dir, `raw-${m}.db`);
export const listRaw = dir => fs.existsSync(dir) ? fs.readdirSync(dir).map(f => /^raw-(\d{6})\.db$/.exec(f)?.[1]).filter(Boolean).map(Number).sort((a, b) => a - b) : [];

export class Store {
  constructor(dir, { readOnly = false } = {}) {
    this.dir = dir; this.readOnly = readOnly; if (!readOnly) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(path.join(dir, 'core.db'), { readOnly }); try { this.db.exec('SELECT count(*) FROM sqlite_master'); } catch (e) { if (e.errcode === 26 || e.errcode === 11) throw new Error(`数据库文件已损坏：${path.join(dir, 'core.db')}；请先移走它，再用下载过的备份改名为 core.db 放回原处`); throw e; }
    this.db.exec(`PRAGMA busy_timeout=8000; PRAGMA cache_size=${readOnly ? -16000 : -12000}; PRAGMA temp_store=MEMORY; PRAGMA mmap_size=134217728;`);
    if (!readOnly) { this.db.exec('PRAGMA auto_vacuum=INCREMENTAL; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA journal_size_limit=33554432;'); this.db.exec(CORE); }
    this.st = new Map(); this.parts = []; this.ids = new LRU(60000); this.strs = new LRU(60000); this.seq = 0;
  }
  q(sql) { let s = this.st.get(sql); if (!s) { if (this.st.size > 400) this.st.clear(); this.st.set(sql, s = this.db.prepare(sql)); } return s; }
  get(sql, ...a) { return this.q(sql).get(...a); }
  all(sql, ...a) { return this.q(sql).all(...a); }
  run(sql, ...a) { return this.q(sql).run(...a); }
  tx(fn) { this.db.exec('BEGIN IMMEDIATE'); try { const r = fn(); this.db.exec('COMMIT'); return r; } catch (e) { try { this.db.exec('ROLLBACK'); } catch { /* 已回滚 */ } throw e; } }

  kv(k, d = null) { const r = this.get('SELECT v FROM kv WHERE k=?', k); return r ? JSON.parse(r.v) : d; }
  setKv(k, v) { if (v == null) this.run('DELETE FROM kv WHERE k=?', k); else this.run('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, JSON.stringify(v)); }

  /** 文本 → 整数编号（0 = 空） */
  id(s) {
    if (!s) return 0; let i = this.ids.get(s); if (i !== undefined) return i;
    i = this.get('SELECT id FROM dict WHERE s=?', s)?.id; if (i === undefined) i = Number(this.run('INSERT INTO dict(s) VALUES(?)', s).lastInsertRowid);
    return this.ids.set(s, i);
  }
  find(s) { if (!s) return 0; return this.ids.get(s) ?? this.get('SELECT id FROM dict WHERE s=?', s)?.id ?? -1; }
  str(i) { if (!i) return ''; let s = this.strs.get(i); if (s === undefined) s = this.strs.set(i, this.get('SELECT s FROM dict WHERE id=?', i)?.s ?? ''); return s; }

  /* —— 明细分区 —— */
  attach(m) {
    const n = 'r' + m; if (this.parts.includes(m)) { if (this.parts.at(-1) !== m) this.parts = [...this.parts.filter(x => x !== m), m]; return n; } // 最近使用的排在末尾
    if (this.parts.length >= 8) this.detach(this.parts[0]);
    const f = rawFile(this.dir, m); if (this.readOnly && !fs.existsSync(f)) return null;
    this.db.exec(`ATTACH '${f.replaceAll("'", "''")}' AS ${n}`); this.db.exec(`PRAGMA ${n}.cache_size=-8000;`);
    if (!this.readOnly) {
      this.db.exec(`PRAGMA ${n}.journal_mode=WAL; PRAGMA ${n}.synchronous=NORMAL; PRAGMA ${n}.journal_size_limit=33554432; ${RAW(n)}`);
      // 建表与补齐同一事务完成，重启或重新挂载不会重复计数。
      if (!this.hasIssues(n)) this.tx(() => this.db.exec(`
        CREATE TABLE ${n}.issue(site INTEGER, ts INTEGER, id INTEGER, bot INTEGER, path TEXT, st INTEGER, ms INTEGER, ref TEXT, target TEXT, PRIMARY KEY(site,ts,id)) WITHOUT ROWID;
        INSERT INTO ${n}.issue ${legacyIssues(n)};`));
    }
    this.parts.push(m); return n;
  }
  hasIssues(n) { return !!this.get(`SELECT 1 FROM ${n}.sqlite_master WHERE type='table' AND name='issue'`); }
  detach(m) { if (!this.parts.includes(m)) return; this.st.clear(); this.db.exec(`DETACH r${m}`); this.parts = this.parts.filter(x => x !== m); }
  /** 覆盖 [from, to) 的明细来源，可直接写在 FROM 后面 */
  src(table, from, to) {
    const have = new Set(listRaw(this.dir)), out = [];
    for (let m = monthOf(from); monthStart(m) < to; m = nextMonth(m)) if (have.has(m)) out.push(m);
    const use = out.slice(-8); // SQLite 默认最多同时挂载 10 个文件
    if (!use.length) return table === 'visit' ? `(SELECT ${VISIT_COLS.map(c => '0 AS ' + c).join(',')} WHERE 0)` : `(SELECT * FROM ${this.stub(table)} WHERE 0)`;
    return '(' + use.map(m => {
      const n = this.attach(m);
      if (table === 'issue' && !this.hasIssues(n)) return legacyIssues(n);
      return `SELECT * FROM ${n}.${table}`;
    }).join(' UNION ALL ') + ')';
  }
  // 恢复归档后可能超过挂载上限。按月复制本站所选范围，查询结束即清理。
  issueSource(site, from, to, snapshot) {
    const months = listRaw(this.dir).filter(m => monthOf(from) <= m && monthStart(m) < to);
    if (months.length <= 8) return this.src('issue', from, to);
    this.db.exec(`DROP TABLE IF EXISTS temp.issue_range; CREATE TEMP TABLE issue_range AS SELECT * FROM ${this.stub('issue')} WHERE 0`);
    for (const m of months) {
      const src = this.src('issue', monthStart(m), monthStart(nextMonth(m)));
      this.run(`INSERT INTO temp.issue_range SELECT * FROM ${src} WHERE site=? AND ts>=? AND ts<? AND id<=?`, site, from, to, snapshot);
    }
    return 'temp.issue_range';
  }
  stub(t) { const c = { pv: 'site,ts,id,v,u,path,eng,scroll', ev: 'site,ts,id,v,u,name,path,props', hit: 'site,ts,id,bot,path,st,bytes,ms,ver,ip,viol,ua', issue: 'site,ts,id,bot,path,st,ms,ref,target' }[t].split(','); return `(SELECT ${c.map(x => '0 AS ' + x).join(',')})`; }
  close() { try { if (!this.readOnly) this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* 读者占用时跳过 */ } this.st.clear(); this.db.close(); }
}
