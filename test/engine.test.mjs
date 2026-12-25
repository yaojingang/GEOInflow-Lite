import test from 'node:test';
import { UA, addSite, assert, bare, tables } from './helper.mjs';
import { classify } from '../src/channel.mjs';
import { ROLLUPS } from '../src/db.mjs';
import { seedDemo } from '../src/demo.mjs';
import { REPORTS, Report } from '../src/report.mjs';
import { dayKey, dayStart, monthOf } from '../src/util.mjs';

const env = (ref = '', query = '') => () => ({ ...classify({ ref, query, domains: ['shop.example'], app: '' }), country: '中国', region: '浙江省', city: '杭州市', browser: 'Chrome', os: 'Windows', device: '电脑', screen: '', lang: '简体中文' });
const who = { ip: '1.2.3.4', ua: UA.chrome }, H = 36e5, M = 6e4;
const rep = (a, name, q) => { a.engine.flush(); return new Report(a.store, a.catalog, a.engine.sites.get(a.site.id), new URLSearchParams(q))[name](); };
const T = (a, day, h, m = 0) => dayStart(day, a.site.tz) + h * H + m * M, Y = a => { const d = dayKey(Date.now() - 864e5, a.site.tz); return d; };

test('访问归并：30 分钟内算一次，超过另起；第二页会撤销跳出', t => {
  const a = bare(t), d = Y(a), v = (h, m, p) => a.engine.view(a.site, { ...who, ts: T(a, d, h, m), path: p, env: env('https://www.baidu.com/') });
  v(10, 0, '/'); let k = rep(a, 'overview', 'r=yesterday').kpi; assert.deepEqual([k.uv.v, k.visits.v, k.pv.v, k.bounce.v], [1, 1, 1, 1]);
  v(10, 20, '/b'); k = rep(a, 'overview', 'r=yesterday').kpi; assert.deepEqual([k.uv.v, k.visits.v, k.pv.v, k.bounce.v], [1, 1, 2, 0]);
  v(10, 51, '/c'); k = rep(a, 'overview', 'r=yesterday').kpi; assert.deepEqual([k.uv.v, k.visits.v, k.pv.v, k.bounce.v], [1, 2, 3, .5]);
});

test('途中从 AI 或搜索再次进入另起一次访问；支付跳回与站内跳转不拆分', t => {
  const a = bare(t), d = Y(a), v = (m, p, e) => a.engine.view(a.site, { ...who, ts: T(a, d, 10, m), path: p, cid: 'c' + m, enter: true, env: e });
  v(0, '/', env()); v(3, '/guide', env('https://chatgpt.com/')); v(5, '/buy', env('https://shop.example/guide')); v(8, '/paid', env('https://pay.example/done')); v(9, '/guide', env('https://chatgpt.com/'));
  a.engine.engage(a.site, { ...who, ts: T(a, d, 10, 1), cid: 'c0', eng: 20, scroll: 50 });
  const r = rep(a, 'visits', 'r=yesterday').rows; assert.deepEqual(r.map(x => [x.source || '直接访问', x.pv, x.eng]), [['ChatGPT', 4, 0], ['直接访问', 1, 20]]); assert.equal(rep(a, 'overview', 'r=yesterday').kpi.aiRef.v, 1); assert.equal(rep(a, 'overview', 'r=yesterday').kpi.uv.v, 1);
});

test('从交接恢复的页面句柄也能在改换来源后继续归属原访问', t => {
  const a = bare(t), ts = Date.now() - 60e3;
  const v = a.engine.view(a.site, { ...who, ts, path: '/old', cid: 'old', env: env() });
  const page = v.x.pvs.get('old'), restored = JSON.parse(JSON.stringify(page));
  Object.defineProperty(restored, 'day', { value: page.day }); v.x.pvs.set('old', restored);
  a.engine.view(a.site, { ...who, ts: ts + 5e3, path: '/new', cid: 'new', enter: true, env: env('https://chatgpt.com/') });
  a.engine.engage(a.site, { ...who, ts: ts + 15e3, cid: 'old', eng: 15, scroll: 50 });
  assert.deepEqual(Object.fromEntries(rep(a, 'visits', 'r=7d').rows.map(x => [x.entry, x.eng])), { '/old': 15, '/new': 0 });
});

test('重算汇总后仍能按原访问归属旧标签页阅读时长', t => {
  const a = bare(t), ts = Date.now() - 60e3, d = dayKey(ts, a.site.tz);
  for (const [i, ref] of ['', 'https://chatgpt.com/', 'https://www.google.com/'].entries()) {
    a.engine.view(a.site, { ...who, ts: ts + i * 5e3, path: '/p' + i, cid: 'c' + i, enter: true, env: env(ref) });
  }
  const engage = (i, e, dt) => a.engine.engage(a.site, { ...who, ts: ts + dt * 1000, cid: 'c' + i, eng: e, scroll: 50 });
  engage(0, 10, 15);
  a.engine.rebuild(a.site, d, dayKey(Date.now(), a.site.tz));
  engage(0, 25, 30);
  engage(1, 15, 30);
  engage(2, 20, 30);
  const r = rep(a, 'visits', 'r=7d');
  assert.deepEqual(Object.fromEntries(r.rows.map(x => [x.entry, x.eng])), { '/p0': 25, '/p1': 15, '/p2': 20 });
  const total = rep(a, 'overview', 'r=7d').kpi;
  assert.equal(total.visits.v, 3); assert.equal(total.pv.v, 3); assert.equal(total.eng.v, 20);
});

test('跨零点的访问不拆分，计入开始那天', t => {
  const a = bare(t), d = Y(a), v = (ts, p) => a.engine.view(a.site, { ...who, ts, path: p, env: env() }), z = dayStart(d, a.site.tz); v(z - 5 * M, '/'); v(z + 5 * M, '/b');
  assert.equal(rep(a, 'visits', 'r=30d').rows.length, 1); const k = rep(a, 'overview', 'r=yesterday').kpi; assert.equal(k.visits.v, 0); assert.equal(k.pv.v, 1);
});

test('阅读时长只累加差额，并受真实经过时间限制', t => {
  const a = bare(t), d = Y(a), ts = T(a, d, 9); a.engine.view(a.site, { ...who, ts, path: '/', cid: 'x', env: env() }); const g = (s, eng) => a.engine.engage(a.site, { ...who, ts: ts + s * 1000, cid: 'x', eng, scroll: 80 });
  g(10, 10); g(20, 20); g(20, 20); g(21, 99999); const e = rep(a, 'overview', 'r=yesterday').kpi.eng.v; assert.ok(e >= 20 && e <= 27, String(e));
});

test('抓取计数：静态资源与 robots.txt 不算抓取，失败与伪造分别记录', t => {
  const a = bare(t), d = Y(a), b = a.catalog.match(UA.gpt), hit = (p, status, ip = '203.0.113.9') => a.engine.hit(a.site, { ts: T(a, d, 8), ip, ua: UA.gpt, bot: b, path: p, status, bytes: 10 });
  hit('/a', 200); hit('/a', 304); hit('/gone', 404); hit('/x.png', 200); hit('/style.css', 200); hit('/robots.txt', 200);
  const r = rep(a, 'crawlers', 'r=yesterday'); assert.equal(r.kpi.hits.v, 3); const x = r.bots.find(x => x.name === 'GPTBot'); assert.equal(x.verify, 'fake'); assert.equal(x.pages, 1); assert.deepEqual(rep(a, 'crawled', 'r=yesterday').errors.map(e => [e.path, e.status, e.n ?? e.hits]), [['/gone', 404, 1]]);
});

test('访客标识：跨天去重、新老访客与留存', t => {
  const a = bare(t, { opt: { persist: true } }), d = Y(a), z = dayStart(d, a.site.tz); for (let i = 0; i < 3; i++) a.engine.view(a.site, { ...who, vid: 'visitor-aaaaaaaa', ts: z - i * 864e5 + H, path: '/', env: env() }); a.engine.view(a.site, { ...who, vid: 'visitor-bbbbbbbb', ts: z + H, path: '/', env: env() });
  assert.equal(rep(a, 'overview', 'r=7d').kpi.uv.v, 2); assert.equal(rep(a, 'retention', 'r=7d').enabled, true); const b = bare(t); assert.equal(rep(b, 'retention', 'r=7d').enabled, false);
});

test('无痕标识每天更换，数据库里没有访客 IP', t => {
  const a = bare(t), d = Y(a), z = dayStart(d, a.site.tz); a.engine.view(a.site, { ...who, ts: z - H, path: '/', env: env() }); a.engine.view(a.site, { ...who, ts: z + 5 * H, path: '/', env: env() }); a.engine.flush();
  const r = a.store.all(`SELECT u FROM ${a.store.src('visit', z - 864e5, z + 864e5)}`); assert.equal(new Set(r.map(x => x.u)).size, 2); const dump = JSON.stringify([...a.store.all('SELECT s FROM dict'), ...a.store.all(`SELECT * FROM ${a.store.src('visit', z - 864e5, z + 864e5)}`)]); assert.ok(!dump.includes('1.2.3.4')); assert.ok(!dump.includes('Mozilla'));
});

test('多站点数据互不影响，清空只作用于一个站点', t => {
  const a = bare(t); addSite(a, { pid: 'site2', domain: 'b.example' }); const s2 = a.engine.byPid.get('site2'), d = Y(a); for (const s of [a.site, s2]) a.engine.view(s, { ...who, ts: T(a, d, 9), path: '/', env: env() }); a.engine.flush(); a.engine.clear(a.site);
  assert.equal(rep(a, 'overview', 'r=yesterday').kpi.pv.v, 0); assert.equal(new Report(a.store, a.catalog, s2, new URLSearchParams('r=yesterday')).overview().kpi.pv.v, 1);
});

test('增量汇总与用明细重算的结果逐行一致；所有报表在各种条件下都能算出', async t => {
  const a = bare(t); a.store.run('DELETE FROM site'); a.engine.loadSites(); const { events } = await seedDemo(a, { days: 24 }); assert.ok(events > 5e4); a.engine.flush();
  const list = ROLLUPS.filter(x => !['h_asset', 'd_file', 'd_ua', 'hll', 'visitor', 'cohort'].includes(x)), keys = { h_human: 2, d_page: 3, d_dim: 4, d_land: 4, d_event: 3, d_prop: 5, d_goal: 3, h_bot: 3, d_bpage: 4, d_bstat: 4, d_berr: 4, d_viol: 3 };
  const snap = () => { const x = tables(a.store, list), o = {}; for (const k of list) for (const r of x[k]) { const v = r.slice(keys[k]); if (v.some(Boolean)) o[k + ':' + r.slice(0, keys[k])] = v.join(); } return o; };
  const before = snap(), to = dayKey(Date.now(), 'Asia/Shanghai'); for (const s of a.engine.sites.values()) a.engine.rebuild(s, 20200101, to); const after = snap(), diff = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(k => before[k] !== after[k]);
  assert.deepEqual(diff.slice(0, 5).map(k => [k, before[k], after[k]]), []); assert.ok(Object.keys(before).length > 3e4);

  const site = a.engine.byPid.get('demo'), bad = [];
  for (const f of ['', 'f=channel~is~ai', 'f=page~is~/contact', 'f=region~is~浙江&f=device~not~手机', "f=source~has~' OR 1=1 --"]) for (const r of ['today', 'yesterday', '7d', '30d', '12m', 'custom&from=2026-99-99&to=x']) for (const n of REPORTS) {
    try { const j = JSON.stringify(new Report(a.store, a.catalog, site, new URLSearchParams(`r=${r}&${f}${n === 'page' ? '&path=/contact' : n === 'bot' ? '&bot=55' : n === 'options' ? '&dim=source' : n === 'visit' ? '&id=1-1' : ''}`))[n]()); if (/NaN|Infinity/.test(j)) bad.push([n, r, f, 'NaN']); } catch (e) { if (!e.status) bad.push([n, r, f, e.message]); }
  }
  assert.deepEqual(bad, []);
  // 分组之和等于总数
  const q = new URLSearchParams('r=7d'), o = new Report(a.store, a.catalog, site, q).overview(), s = new Report(a.store, a.catalog, site, q).sources(), c = new Report(a.store, a.catalog, site, q).crawlers(), sum = (l, k) => l.reduce((x, y) => x + y[k], 0);
  assert.equal(sum(s.channels, 'visits'), o.kpi.visits.v); assert.equal(sum(o.series.pv.map(v => ({ v })), 'v'), o.kpi.pv.v); assert.equal(sum(c.bots.filter(b => ['training', 'search', 'user', 'agent', 'mixed'].includes(b.purpose)), 'hits'), o.kpi.ai.v);
});

test('进程交接恢复页面明细和日志接收时间，归档后保留小时级兜底', t => {
  const a = bare(t), { engine, site, store } = a, day = Y(a);
  const ts = T(a, day, 15, 48) + 1234, received = ts + 60000;
  engine.view(site, { ...who, ts, path: '/recent', env: env() });
  engine.flush();
  store.run("INSERT INTO source(site,kind,name,last) VALUES(?, 'agent', 'live', ?)",site.id,received);
  const read = () => {
    engine.lastSeen.clear();
    engine.recover();
    return ['t','l'].map(prefix => engine.lastSeen.get(prefix + site.id));
  };
  assert.deepEqual(read(), [ts,received]);
  const month = monthOf(ts);
  store.run(`DELETE FROM r${month}.pv WHERE site=?`, site.id);
  assert.deepEqual(read(), [T(a,day,15),received]);
});
