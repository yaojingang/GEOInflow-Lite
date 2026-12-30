// 查询线程：只读连接，专门跑报表，重查询不影响数据接收
import { parentPort, workerData } from 'node:worker_threads';
import { Catalog } from './catalog.mjs';
import { Store } from './db.mjs';
import { REPORTS, Report } from './report.mjs';
import { siteOf } from './site.mjs';

const store = new Store(workerData.dir, { readOnly: true });
let catalog; const load = () => { catalog = new Catalog(store.all('SELECT * FROM bot')); }; load();
parentPort.on('message', m => {
  try {
    let r;
    if (m.type === 'report') {
      const row = store.get('SELECT * FROM site WHERE pid=?', m.pid); if (!row) throw Object.assign(new Error('站点不存在'), { status: 404 }); if (!REPORTS.includes(m.name)) throw Object.assign(new Error('没有这个报表'), { status: 404 });
      // 任意长度的网址参与分组时允许 SQLite 将临时排序写到磁盘。跨月报表用序号限定快照，逐批释放分区。
      const t = performance.now(), issues = m.name === 'issues';
      store.db.exec(issues ? 'PRAGMA temp_store=FILE' : 'BEGIN');
      try {
        const rep = new Report(store, catalog, siteOf(row), new URLSearchParams(m.q), m.now, m.name);
        const out = rep[m.name](), need = { overview: 'HB', goals: 'H', referrals: 'H', crawlers: 'B', crawled: 'B' }[m.name];
        const bad = need && rep.wantCmp ? [...need].filter(k => !rep['ok' + k]) : [];
        if (bad.length) out.noPrev = bad.length === need.length ? 'all' : bad[0];
        r = JSON.stringify(out);
      } finally {
        if (issues) store.db.exec('PRAGMA temp_store=MEMORY');
        else try { store.db.exec('COMMIT'); } catch { /* 无事务 */ }
      }
      parentPort.postMessage({ id: m.id, body: r, ms: performance.now() - t }); return;
    }
    if (m.type === 'detach') { for (const x of m.months) store.detach(x); r = true; }
    if (m.type === 'reload') { load(); store.strs.clear(); store.ids.clear(); r = true; }
    if (m.type === 'backup') { store.run('VACUUM INTO ?', m.file); r = true; }
    parentPort.postMessage({ id: m.id, body: r });
  } catch (e) { parentPort.postMessage({ id: m.id, error: e.message, status: e.status || 500 }); }
});
