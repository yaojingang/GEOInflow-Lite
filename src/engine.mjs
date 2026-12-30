// 统计引擎：事件与日志 → 内存归并 → 每秒一个事务写入汇总与明细
import { warn, log } from './config.mjs';
import { CH, CH_KEY } from './channel.mjs';
import { VER, VER_KEY } from './ip.mjs';
import { placeName } from './places.mjs';
import { allowed, parseRobots } from './robots.mjs';
import { ROLLUPS, listRaw } from './db.mjs';
import { isIssue, issueRecord } from './issues.mjs';
import { siteOf } from './site.mjs';
import { LRU, SeenSet, HLL_M, addDays, clip, dayKey, dayNum, dayStart, glob, hllAdd, hourKey, monthOf, monthStart, normPath, token, visitorHash, weekStart } from './util.mjs';

const IDLE = 30 * 60e3, KEEP = 40 * 60e3, MAX_ACTIVE = 40000, PATH_CAP = 10000, MISC_CAP = 4000, OTHER = '(其他)';
export const DIM = { channel: 1, source: 2, usrc: 3, umed: 4, campaign: 5, country: 6, region: 7, city: 8, browser: 9, os: 10, device: 11, screen: 12, lang: 13 };
// 维度 → 明细列；第三项表示「空值不计」。src 列 = 来源名称编号 × 8 + 渠道编号
export const DIM_COL = [['channel', 'ch', 0], ['source', 'src', 0], ['usrc', 'usrc', 1], ['umed', 'umed', 1], ['campaign', 'ucmp', 1], ['country', 'country', 0], ['region', 'region', 0], ['city', 'city', 0], ['browser', 'br', 0], ['os', 'os', 0], ['device', 'dev', 0], ['screen', 'scr', 1], ['lang', 'lang', 1]];
const T = {
  h_human: [['site', 'dh'], ['pv', 'uv', 'nuv', 'visits', 'bounces', 'eng', 'conv', 'aiv', 'fresh']],
  d_page: [['site', 'day', 'path'], ['pv', 'uv', 'entries', 'bounces', 'exits', 'eng', 'scroll', 'scrolln', 'airef']],
  d_dim: [['site', 'dim', 'day', 'k'], ['pv', 'uv', 'visits', 'bounces', 'eng', 'conv']],
  d_land: [['site', 'day', 'plat', 'path'], ['visits']], d_event: [['site', 'day', 'name'], ['hits', 'uv']], d_prop: [['site', 'day', 'name', 'prop', 'val'], ['hits']], d_goal: [['site', 'day', 'goal'], ['hits', 'visits']],
  h_bot: [['site', 'dh', 'bot'], ['hits', 'bytes', 'ok', 'redir', 'e4', 'e5', 'vok', 'vfake', 'vweak', 'vnone', 'last']], h_asset: [['site', 'dh', 'bot'], ['hits', 'bytes']],
  d_bpage: [['site', 'day', 'bot', 'path'], ['hits', 'errs', 'last']], d_bstat: [['site', 'day', 'bot', 'st'], ['n']], d_berr: [['site', 'day', 'path', 'st'], ['n']], d_viol: [['site', 'day', 'bot'], ['n']], d_ua: [['site', 'day', 'ua'], ['n']], d_file: [['site', 'day', 'bot', 'path'], ['n']], cohort: [['site', 'wk', 'off'], ['n']]
};
for (const [t, [k, v]] of Object.entries(T)) T[t] = { k, v, ix: Object.fromEntries(v.map((c, i) => [c, i])), sql: `INSERT INTO ${t}(${[...k, ...v]}) VALUES(${[...k, ...v].map(() => '?')}) ON CONFLICT DO UPDATE SET ${v.map(c => c === 'last' ? 'last=max(last,excluded.last)' : `${c}=${c}+excluded.${c}`)}` };
const ASSET = /\.(?:css|js|mjs|map|json|png|jpe?g|gif|webp|avif|svg|ico|bmp|woff2?|ttf|otf|eot|mp4|webm|mp3|wav|ogg|m3u8|ts|zip|gz|rar|7z|wasm|webmanifest)$/i;
const META = /^\/(?:robots\.txt|llms(?:-full)?\.txt|ads\.txt|sitemap[^/]*\.xml(?:\.gz)?|favicon\.ico|\.well-known\/.*)$/i;
export const isAsset = p => ASSET.test(p.split('?')[0]);

export class Engine {
  constructor({ store, catalog, verifier, geo, flushMs = 1000 }) {
    Object.assign(this, { store, catalog, verifier, geo, flushMs }); this.sites = new Map(); this.byPid = new Map(); this.byKey = new Map();
    this.active = new Map(); this.seen = new Map(); this.rt = new Map(); this.waiting = new Map(); this.waitN = 0; this.salts = new Map(); this.after = []; this.written = store.kv('written', 0); this.batch = store.kv('batch', 0);
    this.reset(); this.seq = store.kv('seq', 0) + 1e6; this.secret = store.kv('secret'); if (!this.secret) store.setKv('secret', this.secret = token(32));
    this.documentViews = new Map(); this.dirtyTracker = new Set();
    this.jobs = new Map(); this.rejects = new Map(); this.lastSeen = new Map(); this.vers = new Map(); this.loadSites();
    verifier.onresolve = (ip, v) => this.resolved(ip, v);
  }
  reset() { this.acc = {}; for (const t in T) this.acc[t] = new Map(); this.dirtyV = new Set(); this.dirtyP = new Set(); this.evs = []; this.hits = []; this.issues = []; this.fixes = []; this.titles = new Map(); this.visitors = new Map(); this.hllDirty = new Set(); this.pend = 0; }

  /* —— 站点 —— */
  loadSites() {
    this.sites.clear(); this.byPid.clear(); this.byKey.clear();
    for (const r of this.store.all('SELECT * FROM site ORDER BY id')) {
      const s = siteOf(r);
      s.goals = this.store.all('SELECT id,name,type,match FROM goal WHERE site=? ORDER BY id', r.id).map(g => ({ ...g, re: g.type === 'path' ? glob(g.match) : null })); s.robots = this.robotsAt(s.id);
      this.sites.set(s.id, s); this.byPid.set(s.pid, s); this.byKey.set(s.key, s);
    }
  }
  robotsAt(id) { const r = this.store.get('SELECT at,body FROM robots WHERE site=? ORDER BY at DESC LIMIT 1', id); return r && r.body ? { at: r.at, rules: parseRobots(r.body) } : null; }
  bump(site) { this.vers.set(site, (this.vers.get(site) || 0) + 1); }

  salt(day) {
    let s = this.salts.get(day); if (s) return s; const k = 'salt:' + day; s = this.store.kv(k); if (!s) this.store.setKv(k, s = token(24)); this.salts.set(day, s); return s;
  }
  purgeSalts() { const keep = addDays(dayKey(Date.now(), 'UTC'), -2); this.salts.clear(); this.store.run("DELETE FROM kv WHERE k LIKE 'salt:%' AND CAST(substr(k,6) AS INTEGER)<?", keep); }

  add(t, k, d) { const m = this.acc[t], s = k.join(','), x = T[t]; let r = m.get(s); if (!r) m.set(s, r = { k, d: new Array(x.v.length).fill(0) }); for (const c in d) { const i = x.ix[c]; r.d[i] = c === 'last' ? Math.max(r.d[i], d[c]) : r.d[i] + d[c]; } this.pend++; }

  /* —— 当日去重集合：不在内存时由明细重建 —— */
  day(site, day) {
    const key = site.id * 1e8 + day; let r = this.seen.get(key); if (r) { r.at = ++this.clock || (this.clock = 1); return r; }
    if (this.seen.size >= Math.max(8, this.sites.size * 3)) { this.flush(); const old = [...this.seen].sort((a, b) => a[1].at - b[1].at)[0]; this.seen.delete(old[0]); }
    r = { set: new SeenSet(), paths: new Set(), misc: new Set(), hll: null, at: ++this.clock || (this.clock = 1), key }; this.seen.set(key, r);
    const a = dayStart(day, site.tz), b = dayStart(addDays(day, 1), site.tz), s = this.store;
    for (const x of s.all('SELECT path FROM d_page WHERE site=? AND day=? UNION SELECT path FROM d_bpage WHERE site=? AND day=?', site.id, day, site.id, day)) r.paths.add(x.path);
    if (r.paths.size || s.get('SELECT 1 FROM h_human WHERE site=? AND dh BETWEEN ? AND ? LIMIT 1', site.id, day * 100, day * 100 + 23)) {
      for (const x of s.all(`SELECT ts,u,path FROM ${s.src('pv', a, b)} WHERE site=? AND ts>=? AND ts<?`, site.id, a, b)) { r.set.add(0, 0, x.u); r.set.add(1, hourKey(x.ts, site.tz) % 100, x.u); r.set.add(2, x.path, x.u); }
      for (const x of s.all(`SELECT * FROM ${s.src('visit', a, b)} WHERE site=? AND ts>=? AND ts<?`, site.id, a, b)) { r.set.add(0, 0, x.u); r.set.add(1, hourKey(x.ts, site.tz) % 100, x.u); for (const [d, c, skip] of DIM_COL) if (x[c] || !skip) r.set.add(10 + DIM[d], x[c], x.u); }
      for (const x of s.all(`SELECT name,u FROM ${s.src('ev', a, b)} WHERE site=? AND ts>=? AND ts<?`, site.id, a, b)) r.set.add(40, x.name, x.u);
    }
    return r;
  }
  pathId(rec, p) { let i = this.store.find(p); if (i > 0 && rec.paths.has(i)) return i; if (rec.paths.size >= PATH_CAP) return this.store.id(OTHER); i = this.store.id(p); rec.paths.add(i); return i; }
  miscId(rec, s) { if (!s) return 0; let i = this.store.find(s); if (i > 0 && rec.misc.has(i)) return i; if (rec.misc.size >= MISC_CAP && i <= 0) return this.store.id(OTHER); i = this.store.id(s); rec.misc.add(i); return i; }
  excluded(site, path) { return site.excl.some(r => r.test(path)); }

  /* —— 人类访问 —— */
  visitorOf(site, ts, { vid, ip, ua }) {
    if (site.opt.persist && vid) return { u: visitorHash(this.secret, site.id, vid), known: true };
    const day = dayKey(ts, site.tz), u = visitorHash(this.salt(day), site.id, ip, ua);
    // 跨零点的访问沿用前一天的标识，不被拆成两次
    if (!this.active.has(site.id + ':' + u) && ts - dayStart(day, site.tz) < IDLE) { const p = visitorHash(this.salt(addDays(day, -1)), site.id, ip, ua); if (this.live(site, p, ts)) return { u: p, known: false }; }
    return { u, known: false };
  }
  live(site, u, ts) { const v = this.active.get(site.id + ':' + u); return v && ts - v.last <= IDLE && v.ts - ts <= IDLE ? v : null; }

  open(site, ts, who, path, env) {
    const day = dayKey(ts, site.tz), rec = this.day(site, day), id = ++this.seq, e = env(), m = s => this.miscId(rec, s);
    const v = { site: site.id, ts, id, u: who.u, last: ts, pv: 0, ev: 0, eng: 0, conv: 0, entry: this.pathId(rec, path), exit: 0, ch: e.ch, src: m(e.src) * 8 + e.ch, ref: m(e.ref), usrc: m(e.usrc), umed: m(e.umed), ucmp: m(e.ucmp), country: this.store.id(e.country), region: this.store.id(e.region), city: m(e.city), br: m(e.browser), os: m(e.os), dev: m(e.device), scr: m(e.screen), lang: m(e.lang), plat: m(e.plat), fresh: 0 };
    v.exit = v.entry; Object.defineProperty(v, 'x', { value: { day, dh: hourKey(ts, site.tz), pvs: new Map(), goals: new Set(), s: { visits: 0, bounces: 0, eng: 0, conv: 0, pv: 0, exit: 0 }, who: `${placeName(e) || '未知地区'} · ${e.browser}`, note: e.src || '直接访问', known: who.known }, enumerable: false });
    this.active.set(site.id + ':' + who.u, v); return v;
  }
  /** 访客当天 / 当小时首次出现 */
  touch(site, v, ts) {
    const dh = hourKey(ts, site.tz), day = Math.floor(dh / 100), rec = this.day(site, day), first = rec.set.add(0, 0, v.u);
    if (rec.set.add(1, dh % 100, v.u)) this.add('h_human', [site.id, dh], { uv: 1 });
    if (first) { let fresh = 0; if (v.x.known) fresh = this.remember(site, v.u, day); this.add('h_human', [site.id, dh], { nuv: 1, fresh }); if (site.opt.persist) this.sketch(site, day, rec, v.u); }
    if (v.x.known && !v.x.fr) { v.x.fr = 1; const p = this.visitorRow(site, v.u); v.fresh = p && p.first === v.x.day ? 1 : 0; }
    return { dh, day, rec };
  }
  visitorRow(site, u) { return this.visitors.get(site.id + ':' + u) || this.store.get('SELECT first,last FROM visitor WHERE site=? AND u=?', site.id, u); }
  remember(site, u, day) {
    const k = site.id + ':' + u, r = this.visitorRow(site, u), wk = weekStart(day);
    if (!r) { this.visitors.set(k, { site: site.id, u, first: day, last: day }); this.add('cohort', [site.id, wk, 0], { n: 1 }); return 1; }
    if (day > r.last) { if (weekStart(r.last) !== wk) this.add('cohort', [site.id, weekStart(r.first), (dayNum(wk) - dayNum(weekStart(r.first))) / 7], { n: 1 }); this.visitors.set(k, { site: site.id, u, first: r.first, last: day }); }
    return r.first === day ? 1 : 0;
  }
  sketch(site, day, rec, u) { if (!rec.hll) { const b = this.store.get('SELECT reg FROM hll WHERE site=? AND day=?', site.id, day)?.reg; rec.hll = b ? new Uint8Array(b) : new Uint8Array(HLL_M); rec.sd = [site.id, day]; } if (hllAdd(rec.hll, u)) this.hllDirty.add(rec); }

  /** 访问途中又从新的 AI、搜索、社交或活动来源进入时另起一次访问，来源才不会漏记；普通外链不算，例如支付后跳回 */
  rejoin(v, e) { return (e.ref || e.usrc || e.ch === CH.ai) && e.ch !== CH.direct && e.ch !== CH.referral && (e.ch !== v.ch || this.store.find(e.src) !== v.src >> 3); }
  view(site, { ts, vid, ip, ua, path, title, cid, env, enter, documentView = false }) {
    const p = normPath(path, site.opt.keepQuery); if (this.excluded(site, p)) return null;
    this.day(site, dayKey(ts, site.tz)); const who = this.visitorOf(site, ts, { vid, ip, ua });
    // PDF 阅读器可能对同一文件连续发起多次首段请求。只缓存已匿名化的访客标识。
    if (documentView) {
      if (!this.documentViews.has(site.id)) this.documentViews.set(site.id, new LRU(10000));
      const recent = this.documentViews.get(site.id), key = who.u + ':' + p;
      if (Math.abs(ts - recent.get(key)) < 10000) return null;
      recent.set(key, ts);
    }
    let v = this.live(site, who.u, ts), old = null, e = null; if (v && enter && this.rejoin(v, e = env())) { old = v; v = null; } if (!v) v = this.open(site, ts, who, p, e ? () => e : env); if (old) { v.x.pvs = old.x.pvs; v.x.prev = old; old.x.prev = null; } ts = Math.max(ts, v.ts);
    const { dh, day, rec } = this.touch(site, v, ts), pid = this.pathId(rec, p);
    const x = { site: site.id, ts, id: ++this.seq, v: v.id, u: v.u, path: pid, eng: 0, scroll: 0 }; Object.defineProperty(x, 'day', { value: day, enumerable: false });
    if (v.x.pvs.size > 200) v.x.pvs.delete(v.x.pvs.keys().next().value); v.x.pvs.set(cid || x.id, x); this.dirtyP.add(x);
    v.pv++; v.last = Math.max(v.last, ts); v.exit = pid; this.dirtyV.add(v);
    this.add('h_human', [site.id, dh], { pv: 1 }); this.add('d_page', [site.id, day, pid], { pv: 1, uv: rec.set.add(2, pid, v.u) ? 1 : 0 });
    if (title) this.titles.set(site.id + ',' + pid, [site.id, pid, clip(title.replace(/\s+/g, ' ').trim(), 160)]);
    for (const g of site.goals) if (g.re?.test(p)) this.goal(site, v, g);
    this.ring(site.id, { ts, kind: 'human', u: v.u, who: v.x.who, path: p, title, note: v.x.note, src: v.x.note });
    if (!documentView && !site.opt.humanFromLog) this.lastSeen.set('t' + site.id, Date.now());
    if (this.documentViews.has(site.id)) this.dirtyTracker.add(site.id);
    return v;
  }
  event(site, { ts, vid, ip, ua, path, name, props, env }) {
    const p = normPath(path, site.opt.keepQuery); name = clip(name, 60).trim(); if (!name || this.excluded(site, p)) return null;
    this.day(site, dayKey(ts, site.tz)); const who = this.visitorOf(site, ts, { vid, ip, ua });
    let v = this.live(site, who.u, ts); if (!v) v = this.open(site, ts, who, p, env); ts = Math.max(ts, v.ts);
    const { day, rec } = this.touch(site, v, ts), n = this.miscId(rec, name), pp = {};
    if (props && typeof props === 'object') for (const [k, x] of Object.entries(props).slice(0, 10)) if (x != null && typeof x !== 'object') pp[clip(k, 40)] = clip(x, 160);
    v.ev++; v.last = Math.max(v.last, ts); this.dirtyV.add(v); this.evs.push({ site: site.id, ts, id: ++this.seq, v: v.id, u: v.u, name: n, path: this.pathId(rec, p), props: Object.keys(pp).length ? JSON.stringify(pp) : null });
    this.add('d_event', [site.id, day, n], { hits: 1, uv: rec.set.add(40, n, v.u) ? 1 : 0 }); for (const [k, x] of Object.entries(pp)) this.add('d_prop', [site.id, day, n, this.miscId(rec, k), this.miscId(rec, x)], { hits: 1 });
    for (const g of site.goals) if (g.type === 'event' && g.match === name) this.goal(site, v, g);
    this.ring(site.id, { ts, kind: 'human', u: v.u, who: v.x.who, path: p, note: '事件 ' + name, ev: 1 }); return v;
  }
  /** 阅读时长与滚动深度：客户端发送累计值，这里只加差额 */
  engage(site, { ts, vid, ip, ua, cid, eng, scroll }) {
    const who = this.visitorOf(site, ts, { vid, ip, ua }), cur = this.active.get(site.id + ':' + who.u), x = cur?.x.pvs.get(cid); if (!x) return; const v = x.v === cur.id ? cur : cur.x.prev?.id === x.v ? cur.x.prev : null;
    const max = Math.min(7200, Math.ceil((ts - x.ts) / 1000) + 5), e = Math.min(max, Math.max(0, Math.round(eng) || 0)), sc = Math.min(100, Math.max(0, Math.round(scroll) || 0)), de = Math.max(0, e - x.eng), ds = Math.max(0, sc - x.scroll); if (!de && !ds) return;
    this.add('d_page', [site.id, x.day, x.path], { eng: de, scroll: ds, scrolln: !x.scroll && sc ? 1 : 0 }); x.eng += de; x.scroll += ds; this.dirtyP.add(x); if (v) { v.eng += de; v.last = Math.max(v.last, ts); this.dirtyV.add(v); }
    this.ring(site.id, { ts, kind: 'ping', u: v.u });
  }
  goal(site, v, g) { const first = !v.x.goals.has(g.id); v.x.goals.add(g.id); v.conv = 1; this.add('d_goal', [site.id, v.x.day, g.id], { hits: 1, visits: first ? 1 : 0 }); }

  /** 把一次访问自上次写入以来的变化计入汇总；跳出、时长随访问推进自动修正 */
  settle(v) {
    const x = v.x, s = x.s, c = { visits: 1, bounces: v.pv <= 1 && !v.ev ? 1 : 0, eng: v.eng, conv: v.conv, pv: v.pv }, d = {}; let any = false;
    for (const k in c) { d[k] = c[k] - s[k]; if (d[k]) any = true; }
    const first = !s.visits, site = v.site, ai = v.ch === CH.ai;
    if (any) {
      this.add('h_human', [site, x.dh], { visits: d.visits, bounces: d.bounces, eng: d.eng, conv: d.conv, aiv: ai ? d.visits : 0 }); const rec = this.seen.get(site * 1e8 + x.day);
      for (const [dim, col, skip] of DIM_COL) if (v[col] || !skip) this.add('d_dim', [site, DIM[dim], x.day, v[col]], first ? { ...d, uv: rec ? +rec.set.add(10 + DIM[dim], v[col], v.u) : 1 } : d);
      if (d.visits || d.bounces) this.add('d_page', [site, x.day, v.entry], { entries: d.visits, bounces: d.bounces, airef: ai ? d.visits : 0 });
      if (first && ai) this.add('d_land', [site, x.day, v.plat, v.entry], { visits: 1 });
    }
    if (s.exit !== v.exit) { if (s.exit) this.add('d_page', [site, x.day, s.exit], { exits: -1 }); this.add('d_page', [site, x.day, v.exit], { exits: 1 }); }
    x.s = { ...c, exit: v.exit };
  }

  issue(site, r, pageChecked = false) {
    if (!isIssue(r.status, r.ms) || r.method && !['GET', 'HEAD'].includes(r.method)) return;
    if (site.opt.dnt && (String(r.dnt) === '1' || String(r.gpc) === '1') || /prefetch|prerender/i.test(r.purpose)) return;
    if (!pageChecked) {
      const bare = normPath(r.path);
      if (META.test(bare) || isAsset(bare) || this.excluded(site, bare)) return;
    }
    this.issues.push(issueRecord(site, r, ++this.seq));
    this.pend++;
  }

  /* —— 机器人请求 —— */
  hit(site, r) {
    let { ts, ip, ua, bot, path, status, bytes = 0, ms = null, ver } = r;
    const dh = hourKey(ts, site.tz), day = Math.floor(dh / 100), raw = String(path || '/'), bare = normPath(raw), rec = this.day(site, day); bytes = Math.max(0, bytes | 0); status = status | 0; if (this.excluded(site, bare)) return;
    if (META.test(bare)) { this.add('h_asset', [site.id, dh, bot.id], { hits: 1, bytes }); if (bot.id) this.add('d_file', [site.id, day, bot.id, this.store.id(bare.toLowerCase())], { n: 1 }); return; }
    if (isAsset(bare)) return this.add('h_asset', [site.id, dh, bot.id], { hits: 1, bytes });
    this.issue(site, r, true);
    const p = normPath(raw, site.opt.keepQuery), v = ver ?? this.verifier.check(bot, ip), g = status >= 500 ? 'e5' : status >= 400 ? 'e4' : status >= 300 ? 'redir' : 'ok', err = status >= 400 ? 1 : 0;
    const vk = v === VER.ok ? { vok: 1 } : v === VER.fake ? { vfake: 1 } : v === VER.weak ? { vweak: 1 } : v === VER.none ? { vnone: 1 } : {};
    this.add('h_bot', [site.id, dh, bot.id], { hits: 1, bytes, [g]: 1, ...vk, last: ts });
    if (!bot.id) { if (ua) this.add('d_ua', [site.id, day, this.miscId(rec, clip(ua, 300))], { n: 1 }); }
    else {
      const pid = this.pathId(rec, p), viol = site.robots && ts >= site.robots.at && !allowed(site.robots.rules, bot.name, p) ? 1 : 0, id = ++this.seq;
      this.add('d_bpage', [site.id, day, bot.id, pid], { hits: 1, errs: err, last: ts }); this.add('d_bstat', [site.id, day, bot.id, status], { n: 1 }); if (err && bot.ai) this.add('d_berr', [site.id, day, pid, status], { n: 1 }); if (viol) this.add('d_viol', [site.id, day, bot.id], { n: 1 });
      this.hits.push({ site: site.id, ts, id, bot: bot.id, path: pid, st: status, bytes, ms, ver: v, ip: ip || null, viol, ua: 0 });
      if (v === VER.wait && ip && bot.rdns && this.waitN < 50000) { let a = this.waiting.get(ip); if (!a) this.waiting.set(ip, a = []); a.push([site.id, ts, id, bot.id, dh]); this.waitN++; }
    }
    this.ring(site.id, { ts, kind: bot.ai ? 'ai' : bot.purpose === 'seo_search' ? 'search' : 'other', who: bot.name, path: p, status, note: bot.vendor || clip(ua, 40) });
  }
  /** 反向解析完成后，补正之前记为「待核验」的请求 */
  resolved(ip, { host, at }) {
    this.after.push(() => this.store.run('INSERT INTO ip_cache(ip,host,at) VALUES(?,?,?) ON CONFLICT(ip) DO UPDATE SET host=excluded.host,at=excluded.at', ip, host, at)); this.pend++;
    const a = this.waiting.get(ip); if (!a) return; this.waiting.delete(ip); this.waitN -= a.length;
    for (const [site, ts, id, bot, dh] of a) { const v = this.verifier.check(this.catalog.get(bot), ip); if (v === VER.wait) continue; this.fixes.push([v, site, ts, id]); this.add('h_bot', [site, dh, bot], v === VER.ok ? { vok: 1 } : v === VER.fake ? { vfake: 1 } : { vweak: 1 }); }
  }

  /* —— 实时 —— */
  ring(site, x) { if (Date.now() - x.ts > 18e5) return; let r = this.rt.get(site); if (!r) this.rt.set(site, r = []); r.push(x); if (r.length > 12000) r.splice(0, 4000); }
  recent(id) { const r = this.rt.get(id) || [], cut = Date.now() - 18e5; let i = 0; while (i < r.length && r[i].ts < cut) i++; if (i) r.splice(0, i); return r; }
  liveCount(id) { const cut = Date.now() - 3e5, s = new Set(); for (const x of this.recent(id)) if (x.u && x.ts >= cut) s.add(x.u); return s.size; }
  realtime(id) {
    const now = Date.now(), r = this.recent(id), M = k => Array(30).fill(0), human = M(), ai = M(), top = () => new Map(), pg = top(), sr = top(), bt = top(), titles = {}; let pv = 0, a = 0, se = 0; const last = new Map();
    for (const x of r) {
      const i = 29 - Math.min(29, Math.floor((now - x.ts) / 6e4));
      if (x.kind === 'human' && !x.ev) { pv++; human[i]++; last.set(x.u, x); if (x.title) titles[x.path] = x.title; } else if (x.kind === 'ai') { a++; ai[i]++; bt.set(x.who, (bt.get(x.who) || 0) + 1); } else if (x.kind === 'search') se++;
    }
    for (const x of last.values()) { if (now - x.ts < 6e5) pg.set(x.path, (pg.get(x.path) || 0) + 1); sr.set(x.src, (sr.get(x.src) || 0) + 1); }
    const list = m => [...m].sort((p, q) => q[1] - p[1]).slice(0, 7).map(([name, n]) => ({ name, n, title: titles[name] }));
    return { active: this.liveCount(id), pv30: pv, ai30: a, search30: se, minutes: { human, ai }, pages: list(pg).map(x => ({ ...x, title: x.title || this.store.get('SELECT t FROM title WHERE site=? AND path=(SELECT id FROM dict WHERE s=?)', id, x.name)?.t || '' })), sources: list(sr), bots: list(bt), feed: r.filter(x => x.kind !== 'ping').slice(-160).sort((p, q) => q.ts - p.ts).map(({ ts, kind, who, path, status, note }) => ({ ts, kind, who, path, status, note })) };
  }

  /* —— 写入 —— */
  flush() {
    if (!this.pend && !this.dirtyV.size && !this.hits.length && !this.after.length) return 0;
    const s = this.store, dv = this.dirtyV; for (const v of dv) this.settle(v);
    const byM = new Map(), g = m => { let x = byM.get(m); if (!x) byM.set(m, x = { v: [], p: [], e: [], h: [], i: [], f: [] }); return x; };
    for (const v of dv) g(monthOf(v.ts)).v.push(v); for (const p of this.dirtyP) g(monthOf(p.ts)).p.push(p); for (const e of this.evs) g(monthOf(e.ts)).e.push(e); for (const h of this.hits) g(monthOf(h.ts)).h.push(h); for (const f of this.fixes) g(monthOf(f[2])).f.push(f);
    for (const i of this.issues) g(monthOf(i.ts)).i.push(i);
    const n = this.dirtyP.size + this.evs.length + this.hits.length + this.issues.length; this.batch++; let groups = [...byM]; const have = groups.length > 6 ? new Set(listRaw(s.dir)) : null;
    const put = (m, x) => {
      const r = 'r' + m;
      if (x.v.length) { const q = s.q(`INSERT OR REPLACE INTO ${r}.visit VALUES(${'?,'.repeat(26)}?)`); for (const v of x.v) q.run(v.site, v.ts, v.id, v.u, v.last, v.pv, v.ev, v.eng, v.conv, v.entry, v.exit, v.ch, v.src, v.ref, v.usrc, v.umed, v.ucmp, v.country, v.region, v.city, v.br, v.os, v.dev, v.scr, v.lang, v.plat, v.fresh); }
      if (x.p.length) { const q = s.q(`INSERT OR REPLACE INTO ${r}.pv VALUES(?,?,?,?,?,?,?,?)`); for (const p of x.p) q.run(p.site, p.ts, p.id, p.v, p.u, p.path, p.eng, p.scroll); }
      if (x.e.length) { const q = s.q(`INSERT OR REPLACE INTO ${r}.ev VALUES(?,?,?,?,?,?,?,?)`); for (const e of x.e) q.run(e.site, e.ts, e.id, e.v, e.u, e.name, e.path, e.props); }
      if (x.h.length) { const q = s.q(`INSERT OR REPLACE INTO ${r}.hit VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`); for (const h of x.h) q.run(h.site, h.ts, h.id, h.bot, h.path, h.st, h.bytes, h.ms, h.ver, h.ip, h.viol, h.ua); }
      if (x.i.length) { const q = s.q(`INSERT OR REPLACE INTO ${r}.issue VALUES(?,?,?,?,?,?,?,?,?)`); for (const i of x.i) q.run(i.site, i.ts, i.id, i.bot, i.path, i.st, i.ms, i.ref, i.target); }
      if (x.f.length) { const q = s.q(`UPDATE ${r}.hit SET ver=? WHERE site=? AND ts=? AND id=?`); for (const f of x.f) q.run(...f); }
      s.run(`INSERT OR REPLACE INTO ${r}.meta VALUES('batch',?)`, this.batch);
    };
    if (have) { for (const [m, x] of groups.splice(0, groups.length - 5)) { s.attach(m); s.tx(() => put(m, x)); } } // 一批跨很多个月（导入历史日志）时分开提交
    for (const [m] of groups) s.attach(m);
    s.tx(() => {
      for (const [m, x] of groups) put(m, x);
      for (const t in T) { const m = this.acc[t]; if (!m.size) continue; const q = s.q(T[t].sql); for (const r of m.values()) if (r.d.some(Boolean)) q.run(...r.k, ...r.d); }
      if (this.titles.size) { const q = s.q('INSERT INTO title(site,path,t) VALUES(?,?,?) ON CONFLICT DO UPDATE SET t=excluded.t WHERE t<>excluded.t'); for (const t of this.titles.values()) if (t[2]) q.run(...t); }
      if (this.visitors.size) { const q = s.q('INSERT INTO visitor(site,u,first,last) VALUES(?,?,?,?) ON CONFLICT DO UPDATE SET last=max(last,excluded.last)'); for (const v of this.visitors.values()) q.run(v.site, v.u, v.first, v.last); }
      for (const r of this.hllDirty) s.run('INSERT OR REPLACE INTO hll(site,day,reg) VALUES(?,?,?)', ...r.sd, r.hll);
      // 混合统计中，文档日志不能更新网页脚本的接入状态。
      for (const id of this.dirtyTracker) s.setKv('scriptSeen:' + id, this.lastSeen.get('t' + id) || 0);
      for (const f of this.after) f(); this.written += n; s.setKv('batch', this.batch); s.setKv('seq', this.seq); s.setKv('written', this.written); s.setKv('at', Date.now()); if (groups.length) { s.setKv('month', Math.max(...groups.map(x => x[0]))); s.setKv('rawBatch', this.batch); }
    });
    this.dirtyTracker.clear(); this.after = []; this.reset(); return n;
  }
  start() { this.timer = setInterval(() => { try { this.flush(); this.sweep(); } catch (e) { warn('写入失败，将在下一秒重试：' + e.message); } }, this.flushMs); }
  /** 每次写入后调用：先保证内存有上限，再按时间清理。访问按开始顺序排列，超限时结束最早的（约 50 MB 封顶） */
  sweep() {
    let over = this.active.size - MAX_ACTIVE; if (over > 0) for (const [k, v] of this.active) { if (!this.dirtyV.has(v)) this.active.delete(k); if (--over <= 0) break; }
    const now = Date.now(); if (now - (this.swept || 0) < 3e4) return; this.swept = now; for (const [k, v] of this.active) if (now - v.last > KEEP) this.active.delete(k); }
  /** 批量导入时使用：清掉早于 ts 的访问，避免内存堆积 */
  expire(ts) { for (const [k, v] of this.active) if (ts - v.last > KEEP) { if (this.dirtyV.has(v)) continue; this.active.delete(k); } }
  stop() { this.jobs.clear(); clearInterval(this.timer); this.flush(); }

  /* —— 启动恢复 —— */
  recover() {
    const s = this.store, now = Date.now(), months = listRaw(s.dir), m = s.kv('month'); let redo = false;
    if (m && months.includes(m)) { const n = s.attach(m), b = s.get(`SELECT v FROM ${n}.meta WHERE k='batch'`)?.v; if (b !== undefined && b !== s.kv('rawBatch', b)) redo = true; }
    const imp = s.kv('importing');
    if (redo || imp) { log('检测到上次未正常结束，正在用明细校正汇总'); for (const site of this.sites.values()) { const to = dayKey(now, site.tz); let from = addDays(to, -1); if (imp?.site === site.id && imp.from) from = Math.min(from, imp.from); this.rebuild(site, from, to); } s.setKv('importing', null); }
    for (const site of this.sites.values()) {
      for (const r of s.all(`SELECT * FROM ${s.src('visit', now - 864e5, now + 1)} WHERE site=? AND ts>=? AND last>=?`, site.id, now - 864e5, now - KEEP)) this.revive(site, r);
      const cut = now - 18e5, S = i => s.str(i);
      for (const p of s.all(`SELECT p.ts,p.u,p.path,v.city,v.region,v.country,v.br,v.src FROM ${s.src('pv', cut, now + 1)} p JOIN ${s.src('visit', cut - 864e5, now + 1)} v ON v.site=p.site AND v.id=p.v WHERE p.site=? AND p.ts>=? AND v.site=? AND v.ts>=? ORDER BY p.ts`, site.id, cut, site.id, cut - 864e5)) this.ring(site.id, { ts: p.ts, kind: 'human', u: p.u, who: `${this.place(p)} · ${S(p.br)}`, path: S(p.path), note: S(p.src >> 3) || '直接访问', src: S(p.src >> 3) || '直接访问' });
      for (const h of s.all(`SELECT ts,bot,path,st FROM ${s.src('hit', cut, now + 1)} WHERE site=? AND ts>=? ORDER BY ts`, site.id, cut)) { const b = this.catalog.get(h.bot); this.ring(site.id, { ts: h.ts, kind: b.ai ? 'ai' : b.purpose === 'seo_search' ? 'search' : 'other', who: b.name, path: S(h.path), status: h.st, note: b.vendor }); }
      this.rt.get(site.id)?.sort((a, b) => a.ts - b.ts);
      // 接入检查依赖最近一次上报时间。明细已归档时才退回小时汇总。
      const dh = s.get('SELECT max(dh) d FROM h_human WHERE site=? AND pv>0', site.id)?.d;
      if (dh) {
        const day = Math.floor(dh / 100), from = dayStart(day, site.tz), to = dayStart(addDays(day, 1), site.tz);
        const recent = s.get(`SELECT max(ts) ts FROM ${s.src('pv', from, to)} WHERE site=? AND ts>=? AND ts<?`, site.id, from, to);
        const tracked = s.kv('scriptSeen:' + site.id);
        if (tracked !== null) this.documentViews.set(site.id, new LRU(10000));
        const scriptTime = tracked ?? recent?.ts ?? (from + dh % 100 * 36e5);
        if (scriptTime) this.lastSeen.set('t' + site.id, scriptTime);
      }
      const logTime = s.get('SELECT max(last) ts FROM source WHERE site=?', site.id)?.ts
        ?? s.get('SELECT max(last) ts FROM h_bot WHERE site=?', site.id)?.ts;
      if (logTime) this.lastSeen.set('l' + site.id, logTime);
    }
  }
  place(v) { const S = i => this.store.str(i); return placeName({ country: S(v.country), region: S(v.region), city: S(v.city) }) || '未知地区'; }
  revive(site, r) {
    const s = this.store, v = { ...r }, day = dayKey(v.ts, site.tz);
    Object.defineProperty(v, 'x', { value: { day, dh: hourKey(v.ts, site.tz), pvs: new Map(), goals: new Set(), s: { visits: 1, bounces: v.pv <= 1 && !v.ev ? 1 : 0, eng: v.eng, conv: v.conv, pv: v.pv, exit: v.exit }, who: `${this.place(v)} · ${s.str(v.br)}`, note: s.str(v.src >> 3) || '直接访问', known: site.opt.persist, fr: 1 }, enumerable: false });
    if (v.conv) { const to = v.last + 1; for (const p of s.all(`SELECT path FROM ${s.src('pv', v.ts, to)} WHERE site=? AND ts>=? AND ts<? AND v=?`, site.id, v.ts, to, v.id)) for (const g of site.goals) if (g.re?.test(s.str(p.path))) v.x.goals.add(g.id); for (const p of s.all(`SELECT name FROM ${s.src('ev', v.ts, to)} WHERE site=? AND ts>=? AND ts<? AND v=?`, site.id, v.ts, to, v.id)) for (const g of site.goals) if (g.type === 'event' && g.match === s.str(p.name)) v.x.goals.add(g.id); }
    const k = site.id + ':' + v.u, o = this.active.get(k); if (!o || o.last < v.last) this.active.set(k, v);
  }

  /* —— 用明细重算汇总：崩溃恢复、修改目标后使用；测试用它校验增量结果 —— */
  rebuild(site, from, to) {
    this.flush(); const s = this.store, months = listRaw(s.dir); if (!months.length) return 0;
    const min = dayKey(monthStart(months[0]) + 864e5 - 1, site.tz); if (from < min) from = min; let n = 0;
    for (let d = from; d <= to; d = addDays(d, 1), n++) this.rebuildDay(site, d);
    for (const k of [...this.seen.keys()]) if (Math.floor(k / 1e8) === site.id) this.seen.delete(k);
    this.reload(site); this.bump(site.id); return n;
  }
  /** 从明细重新载入进行中的访问，保留页面句柄以便继续接收阅读时长 */
  reload(site) {
    const old = new Map(), s = this.store, now = Date.now(); for (const [k, v] of this.active) if (v.site === site.id) { old.set(v.id, v.x.pvs); this.active.delete(k); }
    for (const r of s.all(`SELECT * FROM ${s.src('visit', now - 864e5, now + 1)} WHERE site=? AND ts>=? AND last>=?`, site.id, now - 864e5, now - KEEP)) { this.revive(site, r); const v = this.active.get(site.id + ':' + r.u); if (v?.id === r.id && old.has(r.id)) v.x.pvs = old.get(r.id); }
  }
  /** 目标变更：最近两天立即重算，更早的日期逐日让出主线程 */
  async rebuildHot(site) {
    const to = dayKey(Date.now(), site.tz), months = listRaw(this.store.dir); this.rebuild(site, addDays(to, -1), to); if (!months.length) return; const min = dayKey(monthStart(months[0]) + 864e5 - 1, site.tz), run = {}; this.jobs.set(site.id, run);
    for (let d = addDays(to, -2); d >= min; d = addDays(d, -1)) { await new Promise(r => setImmediate(r)); if (this.jobs.get(site.id) !== run) return; if (!this.sites.has(site.id)) break; this.flush(); this.rebuildDay(this.sites.get(site.id), d); }
    this.jobs.delete(site.id); this.bump(site.id);
  }
  rebuildDay(site, day) {
    const s = this.store, id = site.id, a = dayStart(day, site.tz), b = dayStart(addDays(day, 1), site.tz), V = s.src('visit', a, b), P = s.src('pv', a, b), E = s.src('ev', a, b), H = s.src('hit', a, b), W = 'WHERE site=? AND ts>=? AND ts<?', A = [id, a, b], PX = s.src('pv', a, b + 864e5), EX = s.src('ev', a, b + 864e5);
    const goals = site.goals.map(g => ({ ...g, ids: g.type === 'event' ? [s.find(g.match)] : s.all(`SELECT DISTINCT path FROM ${P} ${W}`, ...A).map(x => x.path).filter(p => g.re.test(s.str(p))) }));
    const vm = monthOf(a) === monthOf(b - 1) ? [monthOf(a)] : [monthOf(a), monthOf(b - 1)], have = listRaw(s.dir);
    s.tx(() => {
      // 目标：先更新每次访问的转化标记
      for (const m of vm) if (have.includes(m) && s.parts.includes(m)) s.run(`UPDATE r${m}.visit SET conv=0 ${W} AND conv<>0`, ...A);
      s.run('DELETE FROM d_goal WHERE site=? AND day=?', id, day);
      for (const g of goals) {
        if (!g.ids.length || g.ids[0] < 0) continue; const [src, col] = g.type === 'event' ? [EX, 'name'] : [PX, 'path'], inn = g.ids.join(',');
        const r = s.get(`SELECT count(*) hits, count(DISTINCT x.v) visits FROM ${src} x JOIN ${V} v ON v.id=x.v WHERE x.site=? AND x.ts>=? AND x.ts<? AND x.${col} IN (${inn}) AND v.site=? AND v.ts>=? AND v.ts<?`, id, a, b + 864e5, ...A);
        if (r.hits) s.run('INSERT INTO d_goal VALUES(?,?,?,?,?)', id, day, g.id, r.hits, r.visits);
        for (const m of vm) if (have.includes(m) && s.parts.includes(m)) s.run(`UPDATE r${m}.visit SET conv=1 ${W} AND id IN (SELECT v FROM ${src} WHERE site=? AND ts>=? AND ts<? AND ${col} IN (${inn}))`, ...A, id, a, b + 864e5);
      }
      for (const t of ['d_page', 'd_dim', 'd_land', 'd_event', 'd_prop']) s.run(`DELETE FROM ${t} WHERE site=? AND day=?`, id, day); s.run('DELETE FROM h_human WHERE site=? AND dh BETWEEN ? AND ?', id, day * 100, day * 100 + 23);
      for (const t of ['d_bpage', 'd_bstat', 'd_berr', 'd_viol']) s.run(`DELETE FROM ${t} WHERE site=? AND day=?`, id, day); s.run('DELETE FROM h_bot WHERE site=? AND bot<>0 AND dh BETWEEN ? AND ?', id, day * 100, day * 100 + 23);
      const bounce = '(CASE WHEN pv<=1 AND ev=0 THEN 1 ELSE 0 END)';
      for (let t = a; t < b; t += 36e5) { // 逐小时，兼容夏令时
        const dh = hourKey(t, site.tz), e = Math.min(b, t + 36e5), R = [id, t, e], v = s.get(`SELECT count(*) visits,sum(${bounce}) bounces,sum(eng) eng,sum(conv) conv,sum(ch=${CH.ai}) aiv FROM ${V} ${W}`, ...R), p = s.get(`SELECT count(*) pv FROM ${P} ${W}`, ...R), u = s.get(`SELECT count(DISTINCT u) uv FROM (SELECT u FROM ${P} ${W} UNION ALL SELECT u FROM ${E} ${W})`, ...R, ...R);
        if (v.visits || p.pv || u.uv) this.add('h_human', [id, dh], { pv: p.pv, uv: u.uv, visits: v.visits, bounces: v.bounces || 0, eng: v.eng || 0, conv: v.conv || 0, aiv: v.aiv || 0 });
      }
      for (const x of s.all(`SELECT u,min(ts) t FROM (SELECT u,ts FROM ${P} ${W} UNION ALL SELECT u,ts FROM ${E} ${W}) GROUP BY u`, ...A, ...A)) this.add('h_human', [id, hourKey(x.t, site.tz)], { nuv: 1, fresh: site.opt.persist && s.get('SELECT first FROM visitor WHERE site=? AND u=?', id, x.u)?.first === day ? 1 : 0 });
      for (const [dim, col, skip] of DIM_COL) s.run(`INSERT INTO d_dim SELECT ?,?,?,${col},sum(pv),count(DISTINCT u),count(*),sum(${bounce}),sum(eng),sum(conv) FROM ${V} ${W} ${skip ? `AND ${col}<>0` : ''} GROUP BY ${col}`, id, DIM[dim], day, ...A);
      const pg = 'INSERT INTO d_page(site,day,path,%c) SELECT ?,?,%k,%e FROM %t WHERE site=? AND ts>=? AND ts<? GROUP BY %k ON CONFLICT DO UPDATE SET %u', ins = (cols, key, exprs, t) => s.run(pg.replace('%c', cols.join()).replaceAll('%k', key).replace('%e', exprs.join()).replace('%t', () => t).replace('%u', cols.map(c => `${c}=excluded.${c}`).join()), id, day, ...A);
      ins(['pv', 'uv', 'eng', 'scroll', 'scrolln'], 'path', ['count(*)', 'count(DISTINCT u)', 'sum(eng)', 'sum(scroll)', 'sum(scroll>0)'], P); ins(['entries', 'bounces', 'airef'], 'entry', ['count(*)', `sum(${bounce})`, `sum(ch=${CH.ai})`], V); ins(['exits'], 'exit', ['count(*)'], V);
      s.run(`INSERT INTO d_land SELECT ?,?,plat,entry,count(*) FROM ${V} ${W} AND ch=${CH.ai} GROUP BY plat,entry`, id, day, ...A); s.run(`INSERT INTO d_event SELECT ?,?,name,count(*),count(DISTINCT u) FROM ${E} ${W} GROUP BY name`, id, day, ...A);
      for (const e of s.all(`SELECT name,props FROM ${E} ${W} AND props IS NOT NULL`, ...A)) for (const [k, v] of Object.entries(JSON.parse(e.props))) this.add('d_prop', [id, day, e.name, s.id(k), s.id(v)], { hits: 1 });
      const ai = this.catalog.aiIds.join(); s.run(`INSERT INTO d_bpage SELECT ?,?,bot,path,count(*),sum(st>=400),max(ts) FROM ${H} ${W} GROUP BY bot,path`, id, day, ...A); s.run(`INSERT INTO d_bstat SELECT ?,?,bot,st,count(*) FROM ${H} ${W} GROUP BY bot,st`, id, day, ...A); s.run(`INSERT INTO d_berr SELECT ?,?,path,st,count(*) FROM ${H} ${W} AND st>=400 AND bot IN (${ai}) GROUP BY path,st`, id, day, ...A); s.run(`INSERT INTO d_viol SELECT ?,?,bot,count(*) FROM ${H} ${W} AND viol=1 GROUP BY bot`, id, day, ...A);
      for (let t = a; t < b; t += 36e5) for (const x of s.all(`SELECT bot,count(*) hits,sum(bytes) bytes,sum(st<300) ok,sum(st>=300 AND st<400) redir,sum(st>=400 AND st<500) e4,sum(st>=500) e5,sum(ver=1) vok,sum(ver=2) vfake,sum(ver=3) vweak,sum(ver=0) vnone,max(ts) last FROM ${H} ${W} GROUP BY bot`, id, t, Math.min(b, t + 36e5))) { const { bot, ...d } = x; this.add('h_bot', [id, hourKey(t, site.tz), bot], d); }
      for (const t of ['h_human', 'h_bot', 'd_prop']) { const q = s.q(T[t].sql); for (const r of this.acc[t].values()) q.run(...r.k, ...r.d); this.acc[t].clear(); }
    }); this.pend = 0;
  }
  clear(site) {
    this.flush(); this.documentViews.delete(site.id); this.lastSeen.delete('t' + site.id);
    this.store.setKv('scriptSeen:' + site.id, null);
    const s = this.store; for (const m of listRaw(s.dir)) { const n = s.attach(m); s.tx(() => { for (const t of ['visit', 'pv', 'ev', 'hit', 'issue']) s.run(`DELETE FROM ${n}.${t} WHERE site=?`, site.id); }); }
    s.tx(() => { for (const t of [...ROLLUPS, 'title']) s.run(`DELETE FROM ${t} WHERE site=?`, site.id); s.run('UPDATE source SET lines=0,bad=0,since=NULL,until=NULL WHERE site=?', site.id); s.run("DELETE FROM source WHERE site=? AND kind='upload'", site.id); });
    for (const k of [...this.seen.keys()]) if (Math.floor(k / 1e8) === site.id) this.seen.delete(k); for (const [k, v] of this.active) if (v.site === site.id) this.active.delete(k); this.rt.delete(site.id); this.bump(site.id);
  }
}
export { CH_KEY, VER_KEY };
