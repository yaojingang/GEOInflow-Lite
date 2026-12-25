// 报表：未筛选时读汇总表，带筛选时读近期明细。只使用只读连接，运行在查询线程
import { AI_PURPOSES } from './catalog.mjs';
import { CH, CH_KEY, CH_NAME, PLATFORMS } from './channel.mjs';
import { DIM } from './engine.mjs';
import { VER_KEY } from './ip.mjs';
import { listRaw } from './db.mjs';
import { CHINA, PROVINCES, aliases, isDomesticCity, placeName } from './places.mjs';
import { HLL_M, addDays, dayKey, dayNum, dayStart, fromIso, hllCount, hourKey, isoDay, monthStart, numDay, tzOffset, weekStart } from './util.mjs';

const WD = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'], EV_LABEL = { outbound: '点击外链', download: '下载文件' };
const div = (a, b) => b ? a / b : null, sum = a => a.reduce((x, y) => x + (y || 0), 0), md = d => `${Math.floor(d / 100) % 100}/${d % 100}`, cnd = d => `${Math.floor(d / 100) % 100}月${d % 100}日`;
const platName = (vid, cat) => PLATFORMS[vid] || cat.bots.find(b => b.vid === vid)?.vendor || vid;

export function parseRange(q, tz, now) {
  const today = dayKey(now, tz), r = q.get('r') || '7d'; let from = today, to = today;
  if (r === 'yesterday') from = to = addDays(today, -1); else if (r === '7d') from = addDays(today, -6); else if (r === '30d') from = addDays(today, -29); else if (r === '90d') from = addDays(today, -89);
  else if (r === '12m') { const y = Math.floor(today / 10000), m = Math.floor(today / 100) % 100; from = m === 12 ? y * 10000 + 101 : (y - 1) * 10000 + (m + 1) * 100 + 1; }
  else if (r === 'custom') { from = fromIso(q.get('from')) || today; to = Math.min(fromIso(q.get('to')) || today, today); if (from > to) from = to; if (dayNum(to) - dayNum(from) > 1100) from = addDays(to, -1100); }
  return span(from, to, tz, now, today, r === '12m');
}
function span(from, to, tz, now, today, yearly) {
  const days = dayNum(to) - dayNum(from) + 1, unit = days === 1 ? 'hour' : days <= 92 ? 'day' : 'month', mi = d => Math.floor(d / 10000) * 12 + Math.floor(d / 100) % 100 - 1, base = unit === 'month' ? mi(from) : dayNum(from);
  const R = { from, to, days, unit, tz, live: to === today, t0: dayStart(from, tz), t1: dayStart(addDays(to, 1), tz) };
  R.n = unit === 'hour' ? 24 : unit === 'day' ? days : mi(to) - base + 1; R.ix = d => unit === 'day' ? dayNum(d) - base : unit === 'month' ? mi(d) - base : 0;
  R.labels = Array.from({ length: R.n }, (_, i) => { if (unit === 'hour') return `${i}:00`; if (unit === 'day') return md(addDays(from, i)); const m = base + i; return `${Math.floor(m / 12)}/${m % 12 + 1}`; });
  R.full = Array.from({ length: R.n }, (_, i) => { if (unit === 'hour') return `${cnd(from)} ${i}:00–${i + 1}:00`; if (unit === 'day') { const d = addDays(from, i); return `${cnd(d)} ${WD[(dayNum(d) + 3) % 7]}`; } const m = base + i; return `${Math.floor(m / 12)}年${m % 12 + 1}月`; });
  R.cut = R.live && unit === 'hour' ? hourKey(now, tz) % 100 : null; // 今天尚未到来的小时不画
  if (R.live) R.full[R.cut ?? R.n - 1] += '（进行中）';
  R.prev = () => { const pf = yearly ? from - 10000 : addDays(from, -days), pt = yearly ? to - 10000 : addDays(from, -1), P = span(pf, pt, tz, now, today, yearly); if (R.live) { const h = hourKey(now, tz) % 100, frac = (now + tzOffset(now, tz)) % 36e5 / 36e5; P.stop = { dh: pt * 100 + h, frac }; } P.live = false; P.cut = null; P.full = P.full.map(t => t.replace('（进行中）', '')); return P; };
  return R;
}

export class Report {
  constructor(store, catalog, site, q, now = Date.now(), name = '') {
    Object.assign(this, { s: store, cat: catalog, site, q, now, tz: site.tz }); this.R = parseRange(q, site.tz, now); this.P = this.R.prev(); const first = t => { const d = store.get(`SELECT min(dh) d FROM ${t} WHERE site=?`, site.id)?.d; return !d || Math.floor(d / 100) <= this.P.from; }; this.okH = first('h_human'); this.okB = first('h_bot'); const c = q.get('c') !== '0'; this.wantCmp = c; this.cmpH = c && this.okH; this.cmpB = c && this.okB;
    this.F = q.getAll('f').map(x => { const [dim, op, ...v] = x.split('~'); return { dim, op, value: v.join('~') }; }).filter(f => FCOL[f.dim] && f.value).slice(0, 8); if (name && !FILTERED.has(name)) this.F = []; this.ai = new Set(catalog.aiIds); this.se = new Set(catalog.seIds);
    this.aiIn = `(${catalog.aiIds.join()})`; const m = listRaw(store.dir)[0]; this.hot = m ? monthStart(m) : now; this.notes = [];
  }
  S(i) { return this.s.str(i); }
  title(p) { return this.s.get('SELECT t FROM title WHERE site=? AND path=?', this.site.id, p)?.t || ''; }
  fill(rows, R, k, get = r => r.v) { const a = Array(R.n).fill(0); for (const r of rows) { const i = R.unit === 'hour' ? r.h : R.ix(r.d); if (i >= 0 && i < R.n) a[i] += get(r) || 0; } if (R.cut != null) for (let i = R.cut + 1; i < R.n; i++) a[i] = null; return a; }

  /** 迷你趋势线去掉还没结束的一格 */
  spark(a) { a = a.filter(v => v != null); return this.R.live && a.length > 3 ? a.slice(0, -1) : a; }

  /* —— 筛选：把符合条件的访问放进临时表 —— */
  offs(a, b) { const out = [[a, tzOffset(a, this.tz)]]; for (let t = a; t < b; t += 36e5) { const o = tzOffset(t, this.tz); if (o !== out.at(-1)[1]) out.push([t, o]); } return out.length === 1 ? String(out[0][1]) : 'CASE ' + out.slice(1).reverse().map(([t, o]) => `WHEN ts>=${t} THEN ${o}`).join(' ') + ` ELSE ${out[0][1]} END`; }
  ids(f) {
    const has = f.op === 'has', like = v => this.s.all('SELECT id FROM dict WHERE instr(lower(s),lower(?))>0 LIMIT 5000', v).map(r => r.id);
    if (f.dim === 'channel') { const e = Object.entries(CH_NAME).filter(([k, n]) => has ? n.includes(f.value) : n === f.value || k === f.value); return e.map(([k]) => CH[k]); }
    if (f.dim === 'aiplat') { const e = Object.entries(PLATFORMS).filter(([k, n]) => has ? n.toLowerCase().includes(f.value.toLowerCase()) : n === f.value || k === f.value); return e.map(([k]) => this.s.find(k)); }
    if (f.value === '直接访问' && f.dim === 'source') return [0]; if (f.value === '未知') return [0]; return has ? like(f.value) : aliases(f.dim, f.value).map(x => this.s.find(x));
  }
  temp(name, R) {
    if (this[name]) return name; const a = Math.max(R.t0, this.hot), b = R.t1, S = this.site.id; if (a > R.t0) this.clipped = true; const w = []; let pages = null;
    for (const f of this.F) { const l = `(${this.ids(f).join() || -1})`, not = f.op === 'not' ? 'NOT ' : ''; if (f.dim === 'page') { const P = this.s.src('pv', a, b + 864e5); w.push(`id ${not}IN (SELECT v FROM ${P} WHERE site=${S} AND ts>=${a} AND ts<${b + 864e5} AND path IN ${l})`); if (!not) pages = l; } else w.push(`${FCOL[f.dim]} ${not}IN ${l}`); }
    const stop = R.stop ? ` AND ts<${dayStart(R.to, this.tz) + (R.stop.dh % 100 + R.stop.frac) * 36e5}` : '';
    this.s.db.exec(`DROP TABLE IF EXISTS temp.${name}; CREATE TEMP TABLE ${name} AS SELECT *,(ts+${this.offs(a, b)}) lt FROM ${this.s.src('visit', a, b)} WHERE site=${S} AND ts>=${a} AND ts<${b}${stop} ${w.length ? 'AND ' + w.join(' AND ') : ''};
      DROP TABLE IF EXISTS temp.${name}p; CREATE TEMP TABLE ${name}p AS SELECT p.ts,p.v,p.u,p.path,p.eng,p.scroll,(p.ts+${this.offs(a, b).replaceAll('ts>=', 'p.ts>=')}) lt FROM ${this.s.src('pv', a, b + 864e5)} p WHERE p.site=${S} AND p.ts>=${a} AND p.ts<${b + 864e5} AND p.v IN (SELECT id FROM ${name}) ${pages ? `AND p.path IN ${pages}` : ''};`);
    this.s.st.clear(); this[name] = true; return name;
  }
  bucket(R) { return R.unit === 'hour' ? '(lt/3600000)%24 h, 0 d' : '0 h, lt/86400000 dn'; }
  fold(rows) { for (const r of rows) if (r.dn != null) r.d = numDay(r.dn); return rows; }

  /* —— 人类：按时间 —— */
  human(R) {
    const id = this.site.id;
    if (this.F.length) {
      const t = this.temp(R === this.R ? 'fv' : 'fp', R), g = this.bucket(R), a = this.fold(this.s.all(`SELECT ${g},count(*) visits,count(DISTINCT u) uv,sum(pv<=1 AND ev=0) bounces,sum(eng) eng,sum(conv) conv,sum(ch=2) aiv FROM ${t} GROUP BY 1,2`)), p = this.fold(this.s.all(`SELECT ${g},count(*) pv FROM ${t}p GROUP BY 1,2`)), T = this.s.get(`SELECT count(*) visits,count(DISTINCT u) uv,sum(pv<=1 AND ev=0) bounces,sum(eng) eng,sum(conv) conv,sum(ch=2) aiv FROM ${t}`);
      const pf = this.F.some(f => f.dim === 'page'); if (pf) T.eng = this.s.get(`SELECT sum(eng) e FROM ${t}p`).e; return { rows: a, pvRows: p, tot: { ...T, pv: this.s.get(`SELECT count(*) n FROM ${t}p`).n } };
    }
    const rows = this.s.all('SELECT dh,pv,uv,nuv,visits,bounces,eng,conv,aiv,fresh FROM h_human WHERE site=? AND dh BETWEEN ? AND ?', id, R.from * 100, R.to * 100 + 23).map(r => ({ ...r, d: Math.floor(r.dh / 100), h: r.dh % 100 }));
    const tot = { pv: 0, uv: 0, visits: 0, bounces: 0, eng: 0, conv: 0, aiv: 0, fresh: 0 }; for (const r of rows) { const w = !R.stop || r.dh < R.stop.dh ? 1 : r.dh === R.stop.dh ? R.stop.frac : 0; for (const k in tot) tot[k] += (k === 'uv' ? r.nuv : r[k]) * w; } for (const k in tot) tot[k] = Math.round(tot[k]);
    if (this.site.opt.persist && R.days > 1) tot.uv = this.dedupe(R, rows, tot.uv);
    for (const r of rows) r.uv = R.unit === 'hour' ? r.uv : r.nuv; return { rows, pvRows: rows, tot };
  }
  /** 访客标识模式：合并每日去重草图；没有草图的日期仍按天相加 */
  dedupe(R, rows, naive) {
    const reg = new Uint8Array(HLL_M), have = new Set(), last = R.stop ? R.to : 0; let before = 0; for (const x of this.s.q('SELECT day,reg FROM hll WHERE site=? AND day BETWEEN ? AND ? ORDER BY day').iterate(this.site.id, R.from, R.to)) { have.add(x.day); if (x.day === last) before = hllCount(reg); for (let i = 0; i < HLL_M; i++) if (x.reg[i] > reg[i]) reg[i] = x.reg[i]; }
    if (!have.size) return naive; let rest = 0; for (const r of rows) if (!have.has(r.d)) rest += r.nuv; let n = hllCount(reg);
    if (have.has(last)) { let all = 0, part = 0; for (const r of rows) if (r.d === last) { all += r.nuv; part += r.nuv * (r.dh < R.stop.dh ? 1 : r.dh === R.stop.dh ? R.stop.frac : 0); } n = before + (n - before) * (all ? part / all : 0); } // 上期最后一天只算到同一时刻
    return Math.min(naive, Math.round(n + rest));
  }
  dim(dim, R, { limit = 200 } = {}) {
    if (this.F.length) { const t = this.temp(R === this.R ? 'fv' : 'fp', R); return this.s.all(`SELECT ${DCOL[dim]} k,sum(pv) pv,count(DISTINCT u) uv,count(*) visits,sum(pv<=1 AND ev=0) bounces,sum(eng) eng,sum(conv) conv FROM ${t} ${['usrc', 'umed', 'campaign', 'screen', 'lang'].includes(dim) ? `WHERE ${DCOL[dim]}<>0` : ''} GROUP BY 1 ORDER BY visits DESC LIMIT ${limit}`); }
    return this.s.all(`SELECT k,sum(pv) pv,sum(uv) uv,sum(visits) visits,sum(bounces) bounces,sum(eng) eng,sum(conv) conv FROM d_dim WHERE site=? AND dim=? AND day BETWEEN ? AND ? GROUP BY k HAVING visits>0 ORDER BY visits DESC LIMIT ${limit}`, this.site.id, DIM[dim], R.from, R.to);
  }
  /** 某个维度各取值的时间序列（单日按小时时改读明细） */
  dimSeries(dim, R) {
    if (this.F.length || (R.unit === 'hour' && R.t0 >= this.hot)) { let t; if (this.F.length) t = this.temp(R === this.R ? 'fv' : 'fp', R); else t = `(SELECT *,(ts+${this.offs(R.t0, R.t1)}) lt FROM ${this.s.src('visit', R.t0, R.t1)} WHERE site=${this.site.id} AND ts>=${R.t0} AND ts<${R.t1})`; return this.fold(this.s.all(`SELECT ${this.bucket(R)},${DCOL[dim]} k,count(*) visits FROM ${t} GROUP BY 1,2,3`)); }
    return this.s.all('SELECT day d,0 h,k,visits FROM d_dim WHERE site=? AND dim=? AND day BETWEEN ? AND ?', this.site.id, DIM[dim], R.from, R.to);
  }
  named(rows, f = k => this.S(k)) { return rows.map(r => ({ ...r, name: f(r.k) || '未知' })); }
  channels(R) { return this.dim('channel', R).map(r => ({ ...r, key: CH_KEY[r.k] })).filter(r => r.key); }
  sourceRows(R, limit = 300) { return this.dim('source', R, { limit }).map(r => { const ch = r.k % 8; return { ...r, channel: CH_KEY[ch], name: this.S(Math.floor(r.k / 8)) || (ch === 1 ? '直接访问' : '未知') }; }); }
  pagesHuman(R, limit = 500) {
    if (this.F.length) {
      const t = this.temp(R === this.R ? 'fv' : 'fp', R), m = new Map(), g = k => { let x = m.get(k); if (!x) m.set(k, x = { path: k, pv: 0, uv: 0, entries: 0, bounces: 0, exits: 0, eng: 0, scroll: 0, scrolln: 0, airef: 0 }); return x; };
      for (const r of this.s.all(`SELECT path,count(*) pv,count(DISTINCT u) uv,sum(eng) eng,sum(scroll) scroll,sum(scroll>0) scrolln FROM ${t}p GROUP BY path ORDER BY pv DESC LIMIT ${limit}`)) Object.assign(g(r.path), r);
      for (const r of this.s.all(`SELECT entry path,count(*) entries,sum(pv<=1 AND ev=0) bounces,sum(ch=2) airef FROM ${t} GROUP BY 1`)) if (m.has(r.path)) Object.assign(g(r.path), r); for (const r of this.s.all(`SELECT exit path,count(*) exits FROM ${t} GROUP BY 1`)) if (m.has(r.path)) Object.assign(g(r.path), r); return [...m.values()];
    }
    return this.s.all(`SELECT path,sum(pv) pv,sum(uv) uv,sum(entries) entries,sum(bounces) bounces,sum(exits) exits,sum(eng) eng,sum(scroll) scroll,sum(scrolln) scrolln,sum(airef) airef FROM d_page WHERE site=? AND day BETWEEN ? AND ? GROUP BY path ORDER BY pv DESC LIMIT ${limit}`, this.site.id, R.from, R.to);
  }

  /* —— 机器人 —— */
  bots(R) {
    const C = ['hits', 'bytes', 'ok', 'redir', 'e4', 'e5', 'vok', 'vfake', 'vweak', 'vnone'], hour = R.unit === 'hour', W = 'FROM h_bot WHERE site=? AND dh BETWEEN ? AND ?', m = new Map(), sums = w => C.map(c => `sum(${c}${w}) ${c}`).join();
    const rows = this.s.all(`SELECT dh/100 d,${hour ? 'dh%100' : '0'} h,bot,${sums('')},max(last) last ${W} GROUP BY 1,2,3`, this.site.id, R.from * 100, R.to * 100 + 23); // 按天汇总交给 SQLite，避免逐小时搬运
    const src = R.stop ? this.s.all(`SELECT bot,${sums(`*(CASE WHEN dh=${R.stop.dh} THEN ${R.stop.frac} ELSE 1 END)`)},max(last) last ${W} GROUP BY bot`, this.site.id, R.from * 100, R.stop.dh) : rows;
    for (const r of src) { let x = m.get(r.bot); if (!x) m.set(r.bot, x = { id: r.bot, last: 0, ...Object.fromEntries(C.map(c => [c, 0])) }); for (const c of C) x[c] += r[c]; x.last = Math.max(x.last, r.last); }
    for (const x of m.values()) for (const c of C) x[c] = Math.round(x[c]); return { rows, by: m, group: b => this.ai.has(b) ? 'ai' : this.se.has(b) ? 'search' : 'other', ai: [...m.values()].filter(x => this.ai.has(x.id) && x.hits) };
  }
  /** 星期 × 小时的 AI 抓取次数 */
  aiHeat(R) { const g = Array.from({ length: 7 }, () => Array(24).fill(0)); for (const r of this.s.all(`SELECT dh,sum(hits) n FROM h_bot WHERE site=? AND dh BETWEEN ? AND ? AND bot IN ${this.aiIn} GROUP BY dh`, this.site.id, R.from * 100, R.to * 100 + 23)) g[(dayNum(Math.floor(r.dh / 100)) + 3) % 7][r.dh % 100] += r.n; return g; }
  aiPages(R) { return this.s.get(`SELECT count(DISTINCT path) n FROM d_bpage WHERE site=? AND day BETWEEN ? AND ? AND bot IN ${this.aiIn} AND hits>errs`, this.site.id, R.from, R.to).n; }
  connected() { return !!(this.s.get('SELECT 1 FROM h_bot WHERE site=? LIMIT 1', this.site.id) || this.s.get("SELECT 1 FROM source WHERE site=? AND kind<>'ended' LIMIT 1", this.site.id)); }
  aiByPath(R, limit = 1000) { return this.s.all(`SELECT path,sum(hits) hits,sum(errs) errs,max(last) last FROM d_bpage WHERE site=? AND day BETWEEN ? AND ? AND bot IN ${this.aiIn} GROUP BY path ORDER BY hits DESC LIMIT ${limit}`, this.site.id, R.from, R.to); }
  crawlByVendor(b) { const m = new Map(); for (const x of b.ai) { const v = this.cat.get(x.id).vid || 'custom'; m.set(v, (m.get(v) || 0) + x.hits); } return m; }
  platforms(R, b) {
    const crawl = this.crawlByVendor(b), ref = new Map(), byName = Object.fromEntries(Object.entries(PLATFORMS).map(([k, v]) => [v, k])); for (const r of this.sourceRows(R, 1000)) if (r.channel === 'ai') ref.set(byName[r.name] || r.name, r);
    return [...new Set([...crawl.keys(), ...ref.keys()])].map(id => ({ id, name: platName(id, this.cat), crawl: crawl.get(id) || 0, ref: ref.get(id)?.visits || 0, r: ref.get(id) }));
  }

  /* —— 各页面 —— */
  overview() {
    const { R, P } = this, h = this.human(R), p = this.human(P), b = this.bots(R), pb = this.bots(P), S = (rows, X, k) => this.fill(rows, X, k, r => r[k]), kv = (v, q) => ({ v, p: this.cmpH ? q : null }), kb = (v, q) => ({ v, p: this.cmpB ? q : null }), H = f => this.cmpH ? f() : null;
    const A = X => sum(X.ai.map(x => x.hits)), G = (B, X, g) => this.fill(B.rows.filter(r => B.group(r.bot) === g), X, 'hits', r => r.hits), pf = this.F.some(f => f.dim === 'page' && f.op !== 'not');
    let ai = A(b), aiP = A(pb), aiS = G(b, R, 'ai'), aiSP = G(pb, P, 'ai');
    if (pf) { const l = `(${this.F.filter(f => f.dim === 'page' && f.op !== 'not').flatMap(f => this.ids(f)).join() || -1})`, q = X => this.s.all(`SELECT day d,0 h,sum(hits) v FROM d_bpage WHERE site=? AND day BETWEEN ? AND ? AND bot IN ${this.aiIn} AND path IN ${l} GROUP BY day`, this.site.id, X.from, X.to), x = q(R), y = q(P); aiS = this.fill(x, R); aiSP = this.fill(y, P); ai = sum(x.map(r => r.v)); aiP = sum(y.map(r => r.v)); }
    const eng = t => this.site.opt.humanFromLog ? null : div(t.eng, t.visits), plats = this.platforms(R, b), mc = Math.max(1, ...plats.map(x => x.crawl)), mr = Math.max(1, ...plats.map(x => x.ref));
    const setup = this.setup(h, b); if (this.F.length) { setup.unshift({ text: `筛选作用于人类访客${pf ? '；AI 抓取只按页面筛选' : '，AI 抓取显示的是全部数据'}` }); if (this.clipped) setup.unshift({ text: '筛选依赖逐条明细，所选时间超出了明细保留范围，只计算了仍保留的部分' }); }
    const pages = this.pagesHuman(R, 60), aiBy = new Map(this.aiByPath(R).map(r => [r.path, r.hits])), hu = h.rows, grid = () => Array.from({ length: 7 }, () => Array(24).fill(0)), hg = grid(), ag = this.aiHeat(R), wd = d => (dayNum(d) + 3) % 7;
    if (this.F.length) for (const r of this.s.all('SELECT (lt/86400000+3)%7 w,(lt/3600000)%24 h,count(*) n FROM fvp GROUP BY 1,2')) hg[r.w][r.h] = r.n; else for (const r of hu) hg[wd(r.d)][r.h] += r.pv;
    const chans = this.channels(R), regions = this.named(this.dim('region', R, { limit: 400 })).filter(r => PROVINCES.has(r.name)), countries = this.named(this.dim('country', R)).filter(r => r.name !== CHINA && r.name !== '未知');
    return {
      kpi: { uv: kv(h.tot.uv, p.tot.uv), pv: kv(h.tot.pv, p.tot.pv), visits: kv(h.tot.visits, p.tot.visits), bounce: kv(div(h.tot.bounces, h.tot.visits), div(p.tot.bounces, p.tot.visits)), eng: kv(eng(h.tot), eng(p.tot)), ai: kb(ai, aiP), aiRef: kv(h.tot.aiv || 0, p.tot.aiv || 0), aiPages: kb(this.aiPages(R), R.live && R.unit === 'hour' ? null : this.aiPages(P)), ratio: kb(div(ai, h.tot.aiv), this.okH ? div(aiP, p.tot.aiv) : null) },
      uvNote: this.site.opt.persist ? (R.days > 1 ? '跨天去重，误差约 ±2%' : '当天去重') : R.days > 1 ? '按天去重后相加；开启访客标识后可跨天去重' : '当天去重',
      series: { labels: R.labels, full: R.full, uv: S(h.rows, R, 'uv'), pv: S(h.pvRows, R, 'pv'), visits: S(h.rows, R, 'visits'), ai: aiS, search: G(b, R, 'search'), other: G(b, R, 'other'), aiRef: S(h.rows, R, 'aiv'), prev: this.cmpH || this.cmpB ? { uv: H(() => S(p.rows, P, 'uv')), pv: H(() => S(p.pvRows, P, 'pv')), visits: H(() => S(p.rows, P, 'visits')), ai: this.cmpB ? aiSP : null, aiRef: H(() => S(p.rows, P, 'aiv')) } : null },
      platforms: plats.map(({ r, ...x }) => x).sort((x, y) => y.crawl / mc + y.ref / mr - x.crawl / mc - x.ref / mr).slice(0, 12), pages: pages.slice(0, 8).map(r => ({ path: this.S(r.path), title: this.title(r.path), pv: r.pv, ai: aiBy.get(r.path) || 0 })),
      channels: chans.map(c => ({ key: c.key, visits: c.visits })), heat: R.days > 1 ? { human: hg, ai: ag } : null, insights: this.F.length ? [] : this.insights({ h, p, b, pb, plats }), setup, places: [...regions, ...countries].sort((x, y) => y.uv - x.uv).slice(0, 6).map(r => ({ name: r.name, uv: r.uv }))
    };
  }
  setup(h, b) {
    const out = [], any = this.s.get('SELECT 1 FROM h_human WHERE site=? AND pv>0 LIMIT 1', this.site.id);
    if (!any) out.push({ text: this.site.opt.humanFromLog ? '还没有从日志中读到人类访问' : '还没有收到网页脚本的数据', action: '去接入' }); if (!this.connected()) out.push({ text: '还没有接入服务器日志，暂时看不到 AI 爬虫', action: '去接入' }); return out;
  }
  insights({ h, p, b, pb, plats }) {
    const out = [], pc = (a, b) => Math.round(Math.abs(a - b) / b * 100), add = (w, tone, text, page, extra) => out.push({ w, tone, text, page, extra }), A = X => sum(X.ai.map(x => x.hits)), a = A(b), ap = A(pb), n = i => this.cat.get(i).name, id = this.site.id, { R, P } = this;
    const verif = b.ai.reduce((s, x) => ({ ok: s.ok + x.vok, fake: s.fake + x.vfake }), { ok: 0, fake: 0 }), older = this.s.get('SELECT min(dh) d FROM h_bot WHERE site=?', id)?.d;
    if (verif.fake >= 50 && verif.fake > verif.ok * 4) add(10, 'warn', '大部分爬虫的来源 IP 与官方公布的不符，日志记录的可能是 CDN 节点 IP；可在系统设置中开启「网站使用了 CDN」', 'settings');
    else for (const x of b.ai.filter(x => x.vfake >= 20).sort((x, y) => y.vfake - x.vfake).slice(0, 1)) add(8, 'warn', `有 ${x.vfake.toLocaleString('en-US')} 次请求自称 ${n(x.id)}，但来源 IP 不在官方范围内`, 'hits', { bot: x.id });
    for (const x of b.ai.filter(x => x.hits >= 50 && (x.e4 + x.e5) / x.hits > 0.05).sort((x, y) => y.e4 + y.e5 - x.e4 - x.e5).slice(0, 1)) { const e = this.s.get('SELECT path FROM d_bpage WHERE site=? AND bot=? AND day BETWEEN ? AND ? GROUP BY path ORDER BY sum(errs) DESC LIMIT 1', id, x.id, R.from, R.to); add(9, 'warn', `${n(x.id)} 有 ${((x.e4 + x.e5) / x.hits * 100).toFixed(1)}% 的请求失败${e ? '，集中在 ' + this.S(e.path) : ''}`, 'crawled'); }
    if (this.okB && ap >= 50 && Math.abs(a - ap) / ap >= 0.2) { const d = b.ai.map(x => [n(x.id), x.hits - (pb.by.get(x.id)?.hits || 0)]).sort((x, y) => a > ap ? y[1] - x[1] : x[1] - y[1]).filter(x => a > ap ? x[1] > 0 : x[1] < 0).slice(0, 2).map(x => x[0]); add(6, a > ap ? 'up' : 'down', `AI 抓取比上期${a > ap ? '增加' : '减少'} ${pc(a, ap)}%${d.length ? '，主要来自 ' + d.join(' 与 ') : ''}`, 'crawlers'); }
    if (this.okH && p.tot.uv >= 30 && Math.abs(h.tot.uv - p.tot.uv) / p.tot.uv >= 0.2) add(6, h.tot.uv > p.tot.uv ? 'up' : 'down', `独立访客比上期${h.tot.uv > p.tot.uv ? '增加' : '减少'} ${pc(h.tot.uv, p.tot.uv)}%`, 'sources');
    const pr = new Map(this.sourceRows(P, 1000).filter(r => r.channel === 'ai').map(r => [r.name, r.visits]));
    if (this.okH) for (const x of plats.filter(x => x.ref >= 10 && x.ref >= 1.5 * (pr.get(x.name) || 0) && !P.stop).sort((x, y) => y.ref - x.ref).slice(0, 1)) { const t = this.s.get('SELECT path FROM d_land WHERE site=? AND plat=? AND day BETWEEN ? AND ? GROUP BY path ORDER BY sum(visits) DESC LIMIT 1', id, this.s.find(x.id), R.from, R.to), was = pr.get(x.name) || 0; add(7, 'up', `来自${/^[A-Z]/.test(x.name) ? ' ' + x.name + ' ' : x.name}的访问${was ? `增加 ${pc(x.ref, was)}%` : `有 ${x.ref} 次，上期没有`}${t ? `，多数落在「${this.title(t.path) || this.S(t.path)}」` : ''}`, 'referrals'); }
    const pch = Object.fromEntries(this.channels(P).map(c => [c.key, c.visits])); if (!P.stop && this.okH) for (const c of this.channels(R)) if (c.key !== 'ai' && pch[c.key] >= 50 && c.visits < pch[c.key] * 0.8) { add(4, 'down', `${CH_NAME[c.key]}带来的访问比上期减少 ${pc(c.visits, pch[c.key])}%`, 'sources'); break; }
    if (older && older < R.from * 100 && b.ai.length) { const fresh = b.ai.filter(x => x.hits >= 3 && !this.s.get('SELECT 1 FROM h_bot WHERE site=? AND bot=? AND dh<? LIMIT 1', id, x.id, R.from * 100)).map(x => n(x.id)); if (fresh.length) add(5, 'info', `首次出现 ${fresh.slice(0, 3).join('、')}${fresh.length > 3 ? ` 等 ${fresh.length} 个` : ''} AI 爬虫`, 'crawlers'); }
    const vi = this.s.get(`SELECT sum(n) n FROM d_viol WHERE site=? AND day BETWEEN ? AND ? AND bot IN ${this.aiIn}`, id, R.from, R.to).n; if (vi) add(7, 'warn', `AI 爬虫有 ${vi.toLocaleString('en-US')} 次请求违反了 robots.txt`, 'audit');
    const nv = this.sitemapState(R); if (nv?.never) add(3, 'info', `站点地图中有 ${nv.never.toLocaleString('en-US')} 个页面从未被 AI 抓取`, 'crawled');
    return out.sort((x, y) => y.w - x.w).slice(0, 6).map(({ w, ...x }) => x);
  }
  sitemapState(R) {
    const id = this.site.id, n = this.s.get('SELECT count(*) n FROM sitemap WHERE site=?', id).n; if (!n) return null;
    const cov = this.s.get(`SELECT count(*) n FROM sitemap m WHERE m.site=? AND m.path IN (SELECT path FROM d_bpage WHERE site=? AND day BETWEEN ? AND ? AND bot IN ${this.aiIn} AND hits>errs)`, id, id, R.from, R.to).n, W = `FROM sitemap m WHERE m.site=? AND m.path NOT IN (SELECT path FROM d_bpage WHERE site=? AND bot IN ${this.aiIn})`;
    return { count: n, covered: cov, never: this.s.get(`SELECT count(*) n ${W}`, id, id).n, list: () => this.s.all(`SELECT m.path,(SELECT sum(pv) FROM d_page p WHERE p.site=m.site AND p.path=m.path AND p.day BETWEEN ? AND ?) pv ${W} ORDER BY pv DESC LIMIT 200`, R.from, R.to, id, id).map(r => ({ path: this.S(r.path), title: this.title(r.path), pv: r.pv || 0 })), at: this.s.kv('sitemap:' + id)?.at || null };
  }
  page() {
    const path = this.q.get('path') || '/', id = this.site.id, k = this.s.find(path), { R, P } = this, g = X => this.s.get('SELECT sum(pv) pv,sum(eng) eng,sum(airef) airef FROM d_page WHERE site=? AND path=? AND day BETWEEN ? AND ?', id, k, X.from, X.to), c = X => this.s.all(`SELECT bot,sum(hits) n FROM d_bpage WHERE site=? AND path=? AND day BETWEEN ? AND ? AND bot IN ${this.aiIn} GROUP BY bot ORDER BY n DESC`, id, k, X.from, X.to), a = g(R), b = g(P), x = c(R), y = c(P), H = R.unit === 'hour' && R.t0 >= this.hot, L = `(ts+${this.offs(R.t0, R.t1)})/3600000%24 h`;
    const hs = H ? this.s.all(`SELECT ${L},count(*) v FROM ${this.s.src('pv', R.t0, R.t1)} WHERE site=? AND ts>=? AND ts<? AND path=? GROUP BY 1`, id, R.t0, R.t1, k) : this.s.all('SELECT day d,0 h,pv v FROM d_page WHERE site=? AND path=? AND day BETWEEN ? AND ?', id, k, R.from, R.to), as = H ? this.s.all(`SELECT ${L},count(*) v FROM ${this.s.src('hit', R.t0, R.t1)} WHERE site=? AND ts>=? AND ts<? AND path=? AND bot IN ${this.aiIn} GROUP BY 1`, id, R.t0, R.t1, k) : this.s.all(`SELECT day d,0 h,sum(hits) v FROM d_bpage WHERE site=? AND path=? AND day BETWEEN ? AND ? AND bot IN ${this.aiIn} GROUP BY day`, id, k, R.from, R.to);
    const a0 = Math.max(R.t0, this.hot), src = this.s.all(`SELECT src,count(*) n FROM ${this.s.src('visit', a0, R.t1)} WHERE site=? AND ts>=? AND ts<? AND entry=? GROUP BY src ORDER BY n DESC LIMIT 8`, id, a0, R.t1, k).map(r => ({ name: this.S(r.src >> 3) || '直接访问', n: r.n }));
    return { title: this.title(k), url: `https://${this.site.domains[0]}${path}`, pv: a.pv || 0, pvPrev: this.cmpH ? b.pv || 0 : null, eng: div(a.eng, a.pv), ai: sum(x.map(r => r.n)), aiPrev: this.cmpB ? sum(y.map(r => r.n)) : null, aiRef: a.airef || 0, series: { labels: R.labels, full: R.full, pv: this.fill(hs, R), ai: this.fill(as, R) }, sources: src, bots: x.slice(0, 10).map(r => ({ name: this.cat.get(r.bot).name, n: r.n })) };
  }
  sources() {
    const { R } = this, rows = this.sourceRows(R).map(({ k, ...r }) => r), by = c => rows.filter(r => r.channel === c), ch = this.channels(R), cs = this.dimSeries('channel', R), u = d => this.named(this.dim(d, R, { limit: 50 })).map(({ k, ...r }) => r);
    return { series: { labels: R.labels, full: R.full, channels: Object.fromEntries(Object.entries(CH).map(([k, i]) => [k, this.fill(cs.filter(r => r.k === i), R, 0, r => r.visits).map(v => v || 0)])) }, channels: ch.map(c => ({ key: c.key, visits: c.visits })), search: by('search'), ai: by('ai'), social: by('social'), referral: by('referral'), utm: { campaign: u('campaign'), source: u('usrc'), medium: u('umed') }, all: rows };
  }
  pages() {
    const { R } = this, ai = new Map(this.aiByPath(R, 3000).map(r => [r.path, r.hits])), rows = this.pagesHuman(R), have = new Set(rows.map(r => r.path)), nm = r => ({ path: this.S(r.path), title: this.title(r.path) }); for (const [p, n] of ai) if (!have.has(p) && !this.F.length && rows.length < 600 && n > 2) rows.push({ path: p, pv: 0, uv: 0, entries: 0, bounces: 0, exits: 0, eng: 0, scroll: 0, scrolln: 0, airef: 0 });
    const dirs = new Map(); for (const r of rows) { const d = dirOf(this.S(r.path)); dirs.set(d, (dirs.get(d) || 0) + r.pv); }
    return { pages: rows.map(r => ({ ...nm(r), pv: r.pv, uv: r.uv, entries: r.entries, bounces: r.bounces, exits: r.exits, eng: r.eng, scroll: r.scroll, scrollN: r.scrolln, ai: ai.get(r.path) || 0, aiRef: r.airef })), entry: rows.filter(r => r.entries > 0).sort((a, b) => b.entries - a.entries).slice(0, 30).map(r => ({ ...nm(r), n: r.entries })), exit: rows.filter(r => r.exits > 0).sort((a, b) => b.exits - a.exits).slice(0, 30).map(r => ({ ...nm(r), n: r.exits })), dirs: [...dirs].filter(x => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([name, pv]) => ({ name, pv })) };
  }
  /** 省内城市按同一条访问记录的省、市归属统计，避免同名地名串入。 */
  provinceCities(province) {
    if (!PROVINCES.has(province)) throw Object.assign(new Error('请选择有效的省级行政区'), { status: 400 });
    const { R, s, site } = this, region = s.find(province), country = s.find(CHINA);
    const start = Math.max(this.hot, R.t0);
    // 与地域排行保持一致。有筛选时按整个时间段去重，其余按站点本地日去重后加总。
    const rows = this.F.length
      ? s.all(`SELECT city, count(DISTINCT u) uv FROM ${this.temp('fv', R)}
               WHERE region=? AND country=? GROUP BY city`, region, country)
      : s.all(`SELECT city, sum(n) uv, sum(visits) visits FROM (
                 SELECT city, count(DISTINCT u) n, count(*) visits FROM ${s.src('visit', start, R.t1)}
                 WHERE site=? AND ts>=? AND ts<? AND region=? AND country=?
                 GROUP BY city, (ts+${this.offs(start, R.t1)})/86400000
               ) GROUP BY city`, site.id, start, R.t1, region, country);
    const cities = []; let unknown = 0;
    for (const r of rows) {
      const name = this.S(r.city);
      if (!name || name[0] === '(' || name === '未知') unknown += r.uv;
      else cities.push({ name, uv: r.uv });
    }
    // 已归档或只恢复部分月份时，省级日汇总仍在。用访问次数校验明细是否齐全。
    const visits = to => s.get('SELECT sum(visits) n FROM d_dim WHERE site=? AND dim=? AND k=? AND day BETWEEN ? AND ?', site.id, DIM.region, region, R.from, to).n || 0;
    const clipped = this.F.length
      ? start > R.t0 && visits(Math.min(R.to, addDays(dayKey(start, this.tz), -1))) > 0
      : visits(R.to) > sum(rows.map(r => r.visits));
    return { cities: cities.sort((a, b) => b.uv - a.uv), unknown, clipped };
  }
  audience() {
    if (this.q.has('province')) return this.provinceCities(this.q.get('province'));
    const { R } = this, g = (d, l = 60) => this.named(this.dim(d, R, { limit: l })).sort((a, b) => b.uv - a.uv).map(r => ({ name: r.name, uv: r.uv })), region = !!this.q.get('_geo'), city = g('city', 2000).filter(r => r.name !== '未知' && r.name[0] !== '(');
    return { geo: { region }, countries: g('country', 300), regions: g('region', 400).filter(r => PROVINCES.has(r.name)), cities: city.filter(r => isDomesticCity(r.name)), abroad: city.filter(r => !isDomesticCity(r.name)).slice(0, 200), browsers: g('browser'), os: g('os'), devices: g('device'), screens: g('screen', 30), langs: g('lang') };
  }
  goals() {
    const { R, P } = this, id = this.site.id, h = this.human(R), p = this.human(P), g = X => new Map(this.s.all('SELECT goal,sum(hits) hits,sum(visits) visits FROM d_goal WHERE site=? AND day BETWEEN ? AND ? GROUP BY goal', id, X.from, X.to).map(r => [r.goal, r])), a = g(R), b = g(P), C = (x, X) => this.fill(x.rows, X, 'conv', r => r.conv);
    return { visits: h.tot.visits, goals: this.s.all('SELECT id,name,type,match FROM goal WHERE site=? ORDER BY id', id).map(x => ({ ...x, hits: a.get(x.id)?.hits || 0, visits: a.get(x.id)?.visits || 0, prev: this.cmpH ? b.get(x.id)?.visits || 0 : null })), series: { labels: R.labels, full: R.full, conv: C(h, R), prev: this.cmpH ? C(p, P) : null }, channels: this.channels(R).map(c => ({ key: c.key, visits: c.visits, conv: c.conv })), funnels: this.s.all('SELECT id,name,steps FROM funnel WHERE site=? ORDER BY id', id).map(f => this.funnel(f)),
      events: this.s.all('SELECT name,sum(hits) hits,sum(uv) uv FROM d_event WHERE site=? AND day BETWEEN ? AND ? GROUP BY name ORDER BY hits DESC LIMIT 60', id, R.from, R.to).map(r => ({ name: this.S(r.name), label: EV_LABEL[this.S(r.name)] || '', hits: r.hits, uv: r.uv })), props: this.s.all('SELECT name,prop,val,sum(hits) hits FROM d_prop WHERE site=? AND day BETWEEN ? AND ? GROUP BY 1,2,3 ORDER BY hits DESC LIMIT 60', id, R.from, R.to).map(r => ({ event: this.S(r.name), prop: this.S(r.prop), value: this.S(r.val), hits: r.hits })) };
  }
  funnel(f) {
    const steps = JSON.parse(f.steps), a = Math.max(this.R.t0, this.hot), b = this.R.t1, id = this.site.id, P = this.s.src('pv', a, b), E = this.s.src('ev', a, b), g = p => p.replace(/[[?]/g, '[$&]'), ctes = [], args = [];
    steps.forEach((x, i) => { const ev = x.startsWith('event:'), src = ev ? E : P, col = ev ? 'name' : 'path'; ctes.push(`k${i} AS MATERIALIZED (SELECT id FROM dict WHERE ${ev ? 's=?' : 's GLOB ?'})`, `s${i} AS MATERIALIZED (SELECT x.v v,min(x.ts) t FROM ${src} x ${i ? `JOIN s${i - 1} p ON p.v=x.v AND x.ts>=p.t` : ''} WHERE x.site=${id} AND x.ts>=${a} AND x.ts<${b} AND x.${col} IN (SELECT id FROM k${i}) GROUP BY x.v)`); args.push(ev ? x.slice(6) : g(x)); });
    const r = this.s.get(`WITH ${ctes.join(', ')} SELECT ${steps.map((_, i) => `(SELECT count(*) FROM s${i}) n${i}`).join(', ')}`, ...args); return { id: f.id, name: f.name, steps: steps.map((name, i) => ({ name, value: r['n' + i] })) };
  }
  retention() {
    if (!this.site.opt.persist) return { enabled: false }; const { R } = this, h = this.human(R), wk = weekStart(dayKey(this.now, this.tz)), N = 8, m = new Map(); for (const r of this.s.all('SELECT wk,off,n FROM cohort WHERE site=? AND wk>=?', this.site.id, addDays(wk, -7 * (N - 1)))) m.set(r.wk + ':' + r.off, r.n);
    const rows = []; for (let i = N - 1; i >= 0; i--) { const w = addDays(wk, -7 * i), size = m.get(w + ':0') || 0; if (size || rows.length) rows.push({ label: cnd(w), size, cells: Array.from({ length: N }, (_, j) => j <= i ? m.get(w + ':' + j) || 0 : null) }); }
    const width = rows.length ? Math.max(...rows.map(r => r.cells.filter(x => x != null).length)) : 1; for (const r of rows) r.cells.length = width;
    const fresh = this.fill(h.rows, R, 0, r => r.fresh).map(v => v || 0), back = this.fill(h.rows, R, 0, r => Math.max(0, r.nuv - r.fresh)).map(v => v || 0); // 占比与趋势图同一口径：按天统计，当天不是首次到访即为回访
    return { enabled: true, fresh: sum(fresh), back: sum(back), series: { labels: R.labels, full: R.full, fresh, back }, head: Array.from({ length: width }, (_, i) => i ? `第 ${i} 周` : '首周'), cohorts: rows };
  }
  place(v, full) { return placeName({ country: this.S(v.country), region: this.S(v.region), city: this.S(v.city) }, full) || '未知'; }
  visits() {
    const { R } = this, a = Math.max(R.t0, this.hot), id = this.site.id, [bt, bi] = (this.q.get('before') || '').split('-').map(Number), w = []; for (const f of this.F) { const l = `(${this.ids(f).join() || -1})`, not = f.op === 'not' ? 'NOT ' : ''; w.push(f.dim === 'page' ? `id ${not}IN (SELECT v FROM ${this.s.src('pv', a, R.t1 + 864e5)} WHERE site=${id} AND ts>=${a} AND ts<${R.t1 + 864e5} AND path IN ${l})` : `${FCOL[f.dim]} ${not}IN ${l}`); }
    const rows = this.s.all(`SELECT * FROM ${this.s.src('visit', a, R.t1)} WHERE site=? AND ts>=? AND ts<? ${bt ? 'AND (ts<? OR (ts=? AND id<?))' : ''} ${w.length ? 'AND ' + w.join(' AND ') : ''} ORDER BY ts DESC,id DESC LIMIT 51`, id, a, R.t1, ...(bt ? [bt, bt, bi || 0] : [])), more = rows.length > 50; if (more) rows.pop(); const l = rows.at(-1);
    return { days: this.s.kv('settings', {}).rawDays || 90, clipped: a > R.t0 && !!this.s.get('SELECT 1 FROM h_human WHERE site=? AND dh<? LIMIT 1', id, dayKey(a, this.tz) * 100), next: more ? `${l.ts}-${l.id}` : null, rows: rows.map(v => ({ id: `${v.ts}-${v.id}`, ts: v.ts, place: this.place(v), channel: CH_KEY[v.ch], source: this.S(v.src >> 3), entry: this.S(v.entry), title: this.title(v.entry), browser: this.S(v.br), os: this.S(v.os), pv: v.pv, eng: v.eng, conv: v.conv, fresh: !!v.fresh })) };
  }
  visit() {
    const [ts, vid] = (this.q.get('id') || '').split('-').map(Number), id = this.site.id, v = ts && this.s.get(`SELECT * FROM ${this.s.src('visit', ts, ts + 1)} WHERE site=? AND ts=? AND id=?`, id, ts, vid); if (!v) throw Object.assign(new Error('这次访问的明细已经归档'), { status: 404 }); const to = v.last + 1;
    const pv = this.s.all(`SELECT ts,path,eng FROM ${this.s.src('pv', ts, to)} WHERE site=? AND ts>=? AND ts<? AND v=? LIMIT 300`, id, ts, to, vid).map(p => ({ ts: p.ts, type: 'view', path: this.S(p.path), title: this.title(p.path), eng: p.eng })), ev = this.s.all(`SELECT ts,name,props FROM ${this.s.src('ev', ts, to)} WHERE site=? AND ts>=? AND ts<? AND v=? LIMIT 300`, id, ts, to, vid).map(e => ({ ts: e.ts, type: 'event', name: EV_LABEL[this.S(e.name)] || this.S(e.name), props: e.props ? Object.entries(JSON.parse(e.props)).map(([k, x]) => `${k}=${x}`).join('　') : '' }));
    return { visit: { place: this.place(v, true), source: this.S(v.src >> 3), ref: this.S(v.ref) ? 'https://' + this.S(v.ref) : '', device: this.S(v.dev), os: this.S(v.os), browser: this.S(v.br), screen: this.S(v.scr), lang: this.S(v.lang), dur: Math.round((v.last - v.ts) / 1000), eng: v.eng }, timeline: [...pv, ...ev].sort((a, b) => a.ts - b.ts) };
  }
  options() {
    const d = this.q.get('dim'), F = this.F; this.F = []; let v = []; if (d === 'channel') v = Object.values(CH_NAME); else if (d === 'aiplat') v = this.sourceRows(this.R).filter(r => r.channel === 'ai').map(r => r.name); else if (d === 'page' || d === 'entry') v = this.pagesHuman(this.R, 100).filter(r => d === 'page' || r.entries).map(r => this.S(r.path)); else if (d === 'source') v = this.sourceRows(this.R).map(r => r.name); else if (DIM[d]) v = this.named(this.dim(d, this.R, { limit: 100 })).map(r => r.name); this.F = F; return { values: [...new Set(v)].slice(0, 100) };
  }

  crawlers() {
    const { R, P } = this; if (!this.connected()) return { connected: false }; const b = this.bots(R), pb = this.bots(P), id = this.site.id, T = (X, k) => sum(X.ai.map(x => x[k])), kv = (v, p) => ({ v, p: this.cmpB ? p : null }), hit = T(b, 'hits'), ph = T(pb, 'hits'), as = X => this.s.get(`SELECT sum(bytes) n FROM h_asset WHERE site=? AND dh BETWEEN ? AND ? AND bot IN ${this.aiIn}`, id, X.from * 100, X.stop ? X.stop.dh : X.to * 100 + 23).n || 0;
    const pages = new Map(this.s.all('SELECT bot,count(DISTINCT path) n FROM d_bpage WHERE site=? AND day BETWEEN ? AND ? AND hits>errs GROUP BY bot', id, R.from, R.to).map(r => [r.bot, r.n])), ps = {}, pt = {}; for (const p of AI_PURPOSES) { const rs = b.rows.filter(r => this.ai.has(r.bot) && this.cat.get(r.bot).purpose === p); ps[p] = this.fill(rs, R, 0, r => r.hits).map(v => v || 0); pt[p] = sum(rs.map(r => r.hits)); }
    return { connected: true, kpi: { hits: kv(hit, ph), bots: kv(b.ai.length, pb.ai.length), pages: kv(this.aiPages(R), R.live && R.unit === 'hour' ? null : this.aiPages(P)), err: kv(div(T(b, 'e4') + T(b, 'e5'), hit), div(T(pb, 'e4') + T(pb, 'e5'), ph)), verified: kv(div(T(b, 'vok'), hit), div(T(pb, 'vok'), ph)), bytes: kv(T(b, 'bytes') + as(R), T(pb, 'bytes') + as(P)) }, series: { labels: R.labels, full: R.full, purposes: ps }, purposes: pt,
      bots: [...b.by.values()].filter(x => x.hits).map(x => { const c = this.cat.get(x.id); return { id: x.id, name: c.name, vendor: c.vendor, purpose: c.purpose, ai: !!c.ai, evidence: c.evidence, hits: x.hits, prev: this.cmpB ? pb.by.get(x.id)?.hits || 0 : null, pages: pages.get(x.id) || 0, ok: x.ok, redir: x.redir, e4: x.e4, e5: x.e5, bytes: x.bytes, verify: verdict(x), vok: x.vok, vfake: x.vfake, last: x.last, trend: this.spark(this.fill(b.rows.filter(r => r.bot === x.id), R, 0, r => r.hits)) }; }).sort((x, y) => y.hits - x.hits),
      status: { ok: T(b, 'ok'), redir: T(b, 'redir'), e4: T(b, 'e4'), e5: T(b, 'e5') }, heat: R.days > 1 ? this.aiHeat(R) : null, unknown: this.s.all('SELECT ua,sum(n) hits FROM d_ua WHERE site=? AND day BETWEEN ? AND ? GROUP BY ua ORDER BY hits DESC LIMIT 40', id, R.from, R.to).map(r => ({ ua: this.S(r.ua), hits: r.hits })) };
  }
  bot() {
    const { R } = this, k = +this.q.get('bot'), c = this.cat.get(k), id = this.site.id, hs = this.s.all('SELECT dh/100 d,dh%100 h,sum(hits) v FROM h_bot WHERE site=? AND bot=? AND dh BETWEEN ? AND ? GROUP BY 1,2', id, k, R.from * 100, R.to * 100 + 23);
    return { info: { name: c.name, vendor: c.vendor, purpose: c.purpose, pattern: c.ua || (c.sig ? `请求头 Signature-Agent: https://${c.sig}` : '通用机器人特征'), doc: c.doc, evidence: c.evidence, robots: c.robots ?? null, note: c.note || '' }, series: { labels: R.labels, full: R.full, hits: this.fill(hs, R) }, pages: this.s.all('SELECT path,sum(hits) n FROM d_bpage WHERE site=? AND bot=? AND day BETWEEN ? AND ? GROUP BY path ORDER BY n DESC LIMIT 20', id, k, R.from, R.to).map(r => ({ path: this.S(r.path), title: this.title(r.path), n: r.n })), status: this.s.all('SELECT st code,sum(n) n FROM d_bstat WHERE site=? AND bot=? AND day BETWEEN ? AND ? GROUP BY st ORDER BY n DESC', id, k, R.from, R.to) };
  }
  crawled() {
    if (!this.connected()) return { connected: false }; const { R, P } = this, id = this.site.id, rows = this.s.all(`SELECT bot,path,sum(hits) hits,sum(errs) errs,max(last) last FROM d_bpage WHERE site=? AND day BETWEEN ? AND ? AND bot IN ${this.aiIn} GROUP BY bot,path`, id, R.from, R.to), m = new Map(), bt = new Map();
    for (const r of rows) { let x = m.get(r.path); if (!x) m.set(r.path, x = { k: r.path, hits: 0, training: 0, search: 0, user: 0, bots: 0, err: 0, last: 0, by: new Map() }); const p = this.cat.get(r.bot).purpose; x.hits += r.hits; if (p in x) x[p] += r.hits; x.bots++; x.err += r.errs; x.last = Math.max(x.last, r.last); x.by.set(r.bot, r.hits); bt.set(r.bot, (bt.get(r.bot) || 0) + r.hits); }
    const all = [...m.values()].sort((a, b) => b.hits - a.hits), good = all.filter(x => x.hits > x.err), top = [...bt].sort((a, b) => b[1] - a[1]).slice(0, 7).map(x => x[0]), pv = new Map(this.s.all('SELECT path,sum(pv) pv FROM d_page WHERE site=? AND day BETWEEN ? AND ? GROUP BY path', id, R.from, R.to).map(r => [r.path, r.pv])), dirs = new Map(); for (const x of good) { const d = dirOf(this.S(x.k)); dirs.set(d, (dirs.get(d) || 0) + x.hits); }
    const sm = this.sitemapState(R), dl = [...dirs].sort((a, b) => b[1] - a[1]), dtop = dl.slice(0, 11).map(([name, value]) => ({ name, value })); if (dl.length > 11) dtop.push({ name: '其他目录', value: sum(dl.slice(11).map(x => x[1])) });
    return { connected: true, kpi: { pages: { v: good.length, p: this.cmpB && !(R.live && R.unit === 'hour') ? this.aiPages(P) : null }, coverage: sm ? sm.covered / sm.count : null, never: sm ? sm.never : null, errPages: all.filter(x => x.err).length }, matrix: { cols: top.map(b => this.cat.get(b).name), rows: good.slice(0, 10).map(x => ({ path: this.S(x.k), title: this.title(x.k), values: top.map(b => x.by.get(b) || 0) })) }, dirs: dtop,
      pages: good.slice(0, 500).map(x => ({ path: this.S(x.k), title: this.title(x.k), hits: x.hits, training: x.training, search: x.search, user: x.user, bots: x.bots, err: x.err, pv: pv.get(x.k) || 0, last: x.last })), sitemap: sm ? { count: sm.count, at: sm.at } : null, never: sm ? sm.list() : [], errors: this.s.all('SELECT path,st status,sum(n) n FROM d_berr WHERE site=? AND day BETWEEN ? AND ? GROUP BY path,st ORDER BY n DESC LIMIT 200', id, R.from, R.to).map(r => ({ ...r, path: this.S(r.path) })) };
  }
  referrals() {
    const { R, P } = this, b = this.bots(R), h = this.human(R), p = this.human(P), A = (rows, f) => rows.filter(f).reduce((a, r) => { for (const k of ['visits', 'pv', 'bounces', 'eng', 'conv']) a[k] += r[k]; return a; }, { visits: 0, pv: 0, bounces: 0, eng: 0, conv: 0 }), cr = this.channels(R), cp = this.channels(P), ai = A(cr, c => c.key === 'ai'), rest = A(cr, c => c.key !== 'ai'), aip = A(cp, c => c.key === 'ai'), all = h.tot.visits, kv = (v, q) => ({ v, p: this.cmpH ? q : null }), m = x => ({ bounce: div(x.bounces, x.visits), eng: div(x.eng, x.visits), ppv: div(x.pv, x.visits), conv: div(x.conv, x.visits) }), a = m(ai), q = m(aip), pa = A(cp, () => true).visits;
    const ser = this.dimSeries('source', R).filter(r => r.k % 8 === CH.ai), plats = this.platforms(R, b).map(x => ({ id: x.id, name: x.name, visits: x.ref, uv: x.r?.uv || 0, pv: x.r?.pv || 0, bounces: x.r?.bounces || 0, eng: x.r?.eng || 0, conv: x.r?.conv || 0, crawl: x.crawl, trend: x.r ? this.spark(this.fill(ser.filter(r => r.k === x.r.k), R, 0, r => r.visits)) : [] })).sort((x, y) => y.visits - x.visits || y.crawl - x.crawl);
    const land = this.s.all('SELECT plat,path,sum(visits) n FROM d_land WHERE site=? AND day BETWEEN ? AND ? GROUP BY plat,path', this.site.id, R.from, R.to), lt = new Map(); for (const l of land) lt.set(l.path, (lt.get(l.path) || 0) + l.n); const top = [...lt].sort((x, y) => y[1] - x[1]).slice(0, 7), T = new Set(top.map(x => x[0])), links = land.filter(l => T.has(l.path)).map(l => ({ from: this.S(l.plat), to: this.S(l.path), value: l.n })), L = top.map(([k]) => ({ path: this.S(k), title: this.title(k) }));
    const others = new Map(); for (const l of land) if (!T.has(l.path)) others.set(l.plat, (others.get(l.plat) || 0) + l.n); if (others.size) { L.push({ path: '其他页面', title: '其他页面' }); for (const [k, v] of others) links.push({ from: this.S(k), to: '其他页面', value: v }); }
    return { kpi: { visits: kv(ai.visits, P.stop ? p.tot.aiv : aip.visits), share: kv(div(ai.visits, all), div(aip.visits, pa)), bounce: kv(a.bounce, q.bounce), eng: kv(a.eng, q.eng), conv: kv(a.conv, q.conv) }, series: { labels: R.labels, full: R.full, visits: this.fill(h.rows, R, 0, r => r.aiv), prev: this.cmpH ? this.fill(p.rows, P, 0, r => r.aiv) : null }, compare: { ai: a, rest: m(rest) }, platforms: plats, landing: L, links };
  }
  hits() {
    if (!this.connected()) return { connected: false }; const { R, q } = this, a = Math.max(R.t0, this.hot), id = this.site.id, w = [], args = [], [bt, bi] = (q.get('before') || '').split('-').map(Number); if (q.get('bot')) { w.push('bot=?'); args.push(+q.get('bot')); } if (/^[2-5]$/.test(q.get('st') || '')) { w.push('st>=? AND st<?'); args.push(+q.get('st') * 100, +q.get('st') * 100 + 100); } if (q.get('q')) { w.push('path IN (SELECT id FROM dict WHERE instr(lower(s),lower(?))>0)'); args.push(q.get('q')); } if (bt) { w.push('(ts<? OR (ts=? AND id<?))'); args.push(bt, bt, bi || 0); }
    const rows = this.s.all(`SELECT * FROM ${this.s.src('hit', a, R.t1)} WHERE site=? AND ts>=? AND ts<? ${w.length ? 'AND ' + w.join(' AND ') : ''} ORDER BY ts DESC,id DESC LIMIT 101`, id, a, R.t1, ...args), more = rows.length > 100; if (more) rows.pop(); const l = rows.at(-1);
    return { connected: true, next: more ? `${l.ts}-${l.id}` : null, bots: this.s.all('SELECT bot,sum(hits) n FROM h_bot WHERE site=? AND bot<>0 AND dh BETWEEN ? AND ? GROUP BY bot ORDER BY n DESC', id, R.from * 100, R.to * 100 + 23).map(r => ({ id: r.bot, name: this.cat.get(r.bot).name })), rows: rows.map(r => { const c = this.cat.get(r.bot); return { ts: r.ts, bot: c.name, purpose: c.purpose, path: this.S(r.path), status: r.st, bytes: r.bytes, ms: r.ms, verify: VER_KEY[r.ver], ip: r.ip }; }) };
  }
  summary() { const h = this.human(this.R), b = this.bots(this.R); return { uv: h.tot.uv, pv: h.tot.pv, ai: sum(b.ai.map(x => x.hits)), aiRef: h.tot.aiv, up: this.spark(this.fill(h.rows, this.R, 0, r => r.uv)), down: this.spark(this.fill(b.rows.filter(r => this.ai.has(r.bot)), this.R, 0, r => r.hits)) }; }
  /** 体检页用：近 30 天各爬虫抓取与违规次数 */
  auditStats() { const { R } = this, id = this.site.id, b = this.bots(R), v = new Map(this.s.all('SELECT bot,sum(n) n FROM d_viol WHERE site=? AND day BETWEEN ? AND ? GROUP BY bot', id, R.from, R.to).map(r => [r.bot, r.n])), e = this.s.get('SELECT path FROM d_berr WHERE site=? AND day BETWEEN ? AND ? GROUP BY path ORDER BY sum(n) DESC LIMIT 1', id, R.from, R.to), files = this.s.all('SELECT bot,path,sum(n) n FROM d_file WHERE site=? GROUP BY 1,2', id).map(r => ({ bot: r.bot, path: this.S(r.path), n: r.n })), ai = b.ai; return { by: Object.fromEntries([...b.by].map(([k, x]) => [k, x.hits])), viol: Object.fromEntries(v), hits: sum(ai.map(x => x.hits)), err: sum(ai.map(x => x.e4 + x.e5)), errPath: e ? this.S(e.path) : '', files, connected: this.connected() }; }
}
const verdict = x => { const s = [['ok', x.vok], ['fake', x.vfake], ['weak', x.vweak], ['none', x.vnone], ['wait', x.hits - x.vok - x.vfake - x.vweak - x.vnone]].sort((a, b) => b[1] - a[1]); return s[0][0]; };
const dirOf = p => { const s = p.split('?')[0].split('/').filter(Boolean); return s.length > 1 ? '/' + s[0] : s.length ? '/' + s[0] : '/'; };
const FCOL = { page: 'path', entry: 'entry', channel: 'ch', source: '(src>>3)', country: 'country', region: 'region', city: 'city', browser: 'br', os: 'os', device: 'dev', lang: 'lang', campaign: 'ucmp', aiplat: 'plat' };
const DCOL = { channel: 'ch', source: 'src', usrc: 'usrc', umed: 'umed', campaign: 'ucmp', country: 'country', region: 'region', city: 'city', browser: 'br', os: 'os', device: 'dev', screen: 'scr', lang: 'lang' };
/** 支持筛选的报表；其余报表的部分数字无法按访问筛选，忽略筛选以免口径混用 */
export const FILTERED = new Set(['overview', 'sources', 'pages', 'audience', 'visits']);
export const REPORTS = ['overview', 'page', 'sources', 'pages', 'audience', 'goals', 'retention', 'visits', 'visit', 'options', 'crawlers', 'bot', 'crawled', 'referrals', 'hits', 'summary', 'auditStats'];
export { isoDay };
