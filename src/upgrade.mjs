// 数据升级：把旧版本写入的地域名称统一成现行写法。可重复执行，中途断电后再次启动会接着完成
import { log } from './config.mjs';
import { listRaw } from './db.mjs';
import { DIM, DIM_COL } from './engine.mjs';
import { guessPlace, upgradePlace } from './places.mjs';
import { addDays, dayKey, dayStart, monthStart } from './util.mjs';

const VERSION = 2, // 名称规则或译名表有变化时加一，下次启动重新统一一遍
   DIMS = ['country', 'region', 'city'];
export function upgradePlaces(engine) {
  const s = engine.store; if (s.kv('places', 0) >= VERSION) return false; const months = listRaw(s.dir), pm = new Map(), votes = DIMS.map(() => new Map());
  for (const m of months) for (const r of s.all(`SELECT country,region,city,count(*) n FROM ${s.attach(m)}.visit GROUP BY 1,2,3`)) {
    const o = DIMS.map(d => r[d]), u = upgradePlace(...o.map(i => s.str(i))), n = DIMS.map(d => s.id(u[d]));
    if (n.some((x, i) => x !== o[i])) pm.set(o.join(), [...o, ...n]); o.forEach((x, i) => { if (!x) return; const v = votes[i].get(x) || votes[i].set(x, new Map()).get(x); v.set(n[i], (v.get(n[i]) || 0) + r.n); });
  }
  const dm = []; DIMS.forEach((d, i) => { for (const { k } of s.all('SELECT DISTINCT k FROM d_dim WHERE dim=? AND k<>0', DIM[d])) { const v = votes[i].get(k), n = v ? [...v].sort((a, b) => b[1] - a[1])[0][0] : s.id(guessPlace(d, s.str(k))); if (n !== k) dm.push([DIM[d], k, n]); } });
  if (pm.size || dm.length) {
    log('正在统一历史数据的地域名称，数据较多时需要几分钟'); const dims = DIMS.map(d => DIM[d]).join(), sums = ['pv', 'uv', 'visits', 'bounces', 'eng', 'conv'].map(c => `sum(${c})`).join();
    s.db.exec('CREATE TEMP TABLE pm(a,b,c,x,y,z,PRIMARY KEY(a,b,c)) WITHOUT ROWID; CREATE TEMP TABLE dm(dim,k,n,PRIMARY KEY(dim,k)) WITHOUT ROWID;'); for (const r of pm.values()) s.run('INSERT INTO temp.pm VALUES(?,?,?,?,?,?)', ...r); for (const r of dm) s.run('INSERT INTO temp.dm VALUES(?,?,?)', ...r);
    s.tx(() => { s.db.exec(`CREATE TEMP TABLE dd AS SELECT d.site,d.dim,d.day,coalesce(m.n,d.k) k,${sums} FROM d_dim d LEFT JOIN temp.dm m ON m.dim=d.dim AND m.k=d.k WHERE d.dim IN (${dims}) GROUP BY 1,2,3,4; DELETE FROM d_dim WHERE dim IN (${dims}); INSERT INTO d_dim SELECT * FROM temp.dd;`); }); // 只剩汇总的日期按名称换算
    for (const m of months) { const n = s.attach(m), on = 'temp.pm WHERE a=country AND b=region AND c=city'; s.tx(() => s.db.exec(`UPDATE ${n}.visit SET (country,region,city)=(SELECT x,y,z FROM ${on}) WHERE EXISTS (SELECT 1 FROM ${on})`)); }
    if (months.length) for (const site of engine.sites.values()) { // 还有明细的日期直接重算，同名城市各归各国
      const min = dayKey(monthStart(months[0]) + 864e5 - 1, site.tz), to = dayKey(Date.now(), site.tz);
      for (let d = min; d <= to; d = addDays(d, 1)) { const a = dayStart(d, site.tz), b = dayStart(addDays(d, 1), site.tz), V = s.src('visit', a, b); s.tx(() => { for (const [dim, col] of DIM_COL) if (DIMS.includes(dim)) { s.run('DELETE FROM d_dim WHERE site=? AND dim=? AND day=?', site.id, DIM[dim], d); s.run(`INSERT INTO d_dim SELECT ?,?,?,${col},sum(pv),count(DISTINCT u),count(*),sum(CASE WHEN pv<=1 AND ev=0 THEN 1 ELSE 0 END),sum(eng),sum(conv) FROM ${V} WHERE site=? AND ts>=? AND ts<? GROUP BY ${col}`, site.id, DIM[dim], d, site.id, a, b); } }); }
    }
    s.st.clear(); s.db.exec('DROP TABLE temp.pm; DROP TABLE temp.dm; DROP TABLE temp.dd;');
  }
  s.setKv('places', VERSION); return pm.size + dm.length > 0;
}
