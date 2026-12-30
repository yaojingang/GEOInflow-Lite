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

test('跨零点的访问不拆分，计入开始那天', t => {
  const a = bare(t), d = Y(a), v = (ts, p) => a.engine.view(a.site, { ...who, ts, path: p, env: env() }), z = dayStart(d, a.site.tz); v(z - 5 * M, '/'); v(z + 5 * M, '/b');
  assert.equal(rep(a, 'visits', 'r=30d').rows.length, 1); const k = rep(a, 'overview', 'r=yesterday').kpi; assert.equal(k.visits.v, 0); assert.equal(k.pv.v, 1);
});

test('站点汇总按站点时区统计今日，保留六个完整日供首页拼接', t => {
  const a = bare(t, { opt: { persist: true } }), { site, engine, store, catalog } = a;
  const midnight = dayStart(Y(a), site.tz), now = midnight + 4 * H;
  const report = (r, at = now) => new Report(store, catalog, site, new URLSearchParams({ r }), at);
  const view = (hour, ref) => engine.view(site, { ...who, vid: 'visitor-aaaaaaaa', ts: midnight + hour * H, path: '/', env: env(ref) });
  const hit = (hour, ua) => engine.hit(site, { ts: midnight + hour * H, ip: who.ip, ua, bot: catalog.match(ua), path: '/', status: 200 });
  view(-2, 'https://chatgpt.com/'); view(1, 'https://chatgpt.com/'); view(2);
  hit(-1, UA.gpt); hit(1, UA.gpt); hit(2, UA.claude); hit(3, 'Googlebot/2.1');
  engine.flush();
  const s = report('7d').summary();
  assert.deepEqual(s.today, { uv: 1, pv: 2, ai: 2, aiRef: 1 });
  assert.deepEqual(s.prev, { uv: null, pv: null, ai: null, aiRef: null, today: { uv: 0, pv: 0, ai: 0, aiRef: 0 } });
  assert.deepEqual([s.uv, s.pv, s.ai, s.aiRef], [1, 3, 3, 2]);
  assert.deepEqual(s.up, [0, 0, 0, 0, 0, 1]);
  assert.deepEqual(s.down, [0, 0, 0, 0, 0, 1]);
  for (const [range, data] of [['today', s.today], ['7d', s]]) {
    const { kpi } = report(range).overview();
    for (const k of ['uv', 'pv', 'ai', 'aiRef']) assert.equal(data[k], kpi[k].v);
  }
  assert.deepEqual(report('7d', midnight + 24 * H).summary().today, { uv: 0, pv: 0, ai: 0, aiRef: 0 });
});

test('站点上期值与概览一致，按同期钟点截断，访客与爬虫分别判断历史范围', t => {
  const a = bare(t, { tz: 'Asia/Tokyo', opt: { persist: true } }), { site, engine, store, catalog } = a;
  const midnight = dayStart(Y(a), site.tz), now = midnight + 4.5 * H;
  const report = q => new Report(store, catalog, site, new URLSearchParams(q), now);
  const at = (day, hour) => midnight + (hour - day * 24) * H;
  const view = (day, hour) => engine.view(site, { ...who, vid: 'visitor-aaaaaaaa', ts: at(day, hour), path: '/', env: env('https://chatgpt.com/') });
  const hit = (day, hour) => engine.hit(site, { ts: at(day, hour), ip: who.ip, ua: UA.gpt, bot: catalog.match(UA.gpt), path: '/', status: 200 });
  view(13, 6); view(7, 1); view(7, 10); view(1, 2); view(1, 8);
  hit(1, 2); hit(1, 8);
  engine.flush();
  const partial = report('r=7d&c=1').summary().prev;
  assert.deepEqual(partial, { uv: 1, pv: 2, ai: null, aiRef: 2, today: { uv: 1, pv: 1, ai: 1, aiRef: 1 } });
  hit(13, 5); hit(7, 4); hit(7, 4); hit(7, 6);
  engine.flush();
  const { prev } = report('r=7d&c=1').summary();
  assert.equal(prev.ai, 3); // 4:00 的两次抓取均早于 4:30，全部计入。
  for (const [range, values] of [['today', prev.today], ['7d', prev]]) {
    const { kpi } = report('r=' + range + '&c=1').overview();
    for (const key of ['uv', 'pv', 'ai', 'aiRef']) assert.equal(values[key], kpi[key].p);
  }
  assert.equal(report('r=7d&c=0').summary().prev, undefined);
});

test('首页趋势与详情页七天逐点一致，末日比较七天前的同一时刻', t => {
  const { store, engine, catalog, site } = bare(t, { tz: 'Asia/Kathmandu', opt: { persist: true } });
  const now = dayStart(20260106, site.tz) + 12.5 * H, stop = now - 7 * 24 * H;
  const view = (ts, vid) => engine.view(site, { ...who, vid, ts, path: '/', env: env() });
  const hit = ts => engine.hit(site, { ts, ip: who.ip, ua: UA.gpt, bot: catalog.match(UA.gpt), path: '/', status: 200 });
  view(stop - 6 * 24 * H, 'first');
  view(stop - 13 * H, 'late-evening');
  hit(stop - 13 * H);
  for (const ts of [stop - 1, stop, stop + H, now - 1, now]) {
    view(ts, String(ts));
    hit(ts);
  }
  engine.flush();
  const report = name => new Report(store, catalog, site, new URLSearchParams('r=7d&c=1'), now, name);
  const s = report('summary').summary(), d = report('overview').overview().series;
  assert.deepEqual(s.trend.full, d.full);
  assert.match(s.trend.full.at(-1), /1月6日.*进行中/);
  assert.deepEqual(s.trend.hover, d.hover);
  assert.equal(s.trend.hover[0], '12月31日 周三 对比 12月24日');
  assert.equal(s.trend.hover[1], '1月1日 周四 对比 2025年12月25日');
  assert.equal(s.trend.hover.at(-1), '1月6日 周二 对比 2025年12月30日 · 截至 12:30');
  assert.deepEqual([...s.up, s.today.uv], d.uv);
  assert.deepEqual([...s.down, s.today.ai], d.ai);
  assert.deepEqual(s.trend.uvPrev, [1, 0, 0, 0, 0, 1, 1]);
  assert.deepEqual(s.trend.aiPrev, [null, null, null, null, null, 1, 1]);
  assert.deepEqual(s.trend.uvPrev, d.prev.uv);
  assert.deepEqual(s.trend.aiPrev, d.prev.ai);
  assert.equal(s.prev.today.ai, 0);
  assert.equal(s.prev.ai, null);
  assert.equal(new Report(store, catalog, site, new URLSearchParams('r=7d&c=0'), now).summary().trend, undefined);
});

test('趋势悬停按站点日期标出上期，只有进行中的时段显示报表截止时分', t => {
  const { store, catalog, site } = bare(t, { tz: 'Asia/Kathmandu' });
  const now = dayStart(20260301, site.tz) + 8 * H + 5 * M + 59999;
  const series = (q, name = 'overview', at = now) => new Report(store, catalog, site, new URLSearchParams(q), at, name)[name]().series;
  const today = series('r=today');
  assert.equal(today.hover[7], '3月1日 对比 2月28日 · 7:00–8:00');
  assert.equal(today.hover[8], '3月1日 对比 2月28日 · 8:00 起，截至 08:05');
  assert.equal(today.hover[9], today.full[9]);
  assert.equal(series('r=today', 'overview', dayStart(20260301, site.tz)).hover[0], '3月1日 对比 2月28日 · 0:00 起，截至 00:00');
  const month = series('r=30d').hover;
  assert.equal(month.at(-2), '2月28日 周六 对比 1月29日');
  assert.equal(month.at(-1), '3月1日 周日 对比 1月30日 · 截至 08:05');
  for (const name of ['referrals', 'goals']) assert.deepEqual(series('r=30d', name).hover, month);
  assert.equal(series('r=today&c=0').hover, undefined);
});

test('首页与今日概览按站点同一时刻截断，排除截止后的集中流量', t => {
  const { site, engine, store, catalog } = bare(t, { tz: 'Asia/Kathmandu', opt: { persist: true } });
  const today = dayStart(20260202, site.tz), yesterday = today - 24 * H;
  const view = (ts, vid) => engine.view(site, { ...who, vid, ts, path: '/', env: env('https://chatgpt.com/') });
  const hit = (ts, ua = UA.gpt) => engine.hit(site, { ts, ip: who.ip, ua, bot: catalog.match(ua), path: '/', status: 200 });
  const at = yesterday + 12 * H + 30 * M;
  view(yesterday + M, 'early'); hit(yesterday + M);
  view(at - M, 'early'); view(at - 1, 'early'); hit(at - 1); hit(at - 1, 'Googlebot/2.1');
  engine.event(site, { ...who, vid: 'event', ts: at - 1, name: 'open', path: '/', env: env() });
  for (let i = 0; i < 8; i++) { view(at + i * M, 'late' + i); hit(at + i * M); }
  view(today + M, 'current'); hit(today + M);
  view(today + 13 * H, 'future'); hit(today + 13 * H);
  engine.flush();
  const check = (now, expected) => {
    const report = r => new Report(store, catalog, site, new URLSearchParams({ r, c: '1' }), now);
    const s = report('7d').summary(), { kpi } = report('today').overview();
    assert.deepEqual(s.prev.today, expected);
    assert.deepEqual(s.today, { uv: 1, pv: 1, ai: 1, aiRef: 1 });
    for (const k of Object.keys(expected)) {
      assert.equal(kpi[k].v, s.today[k]);
      assert.equal(kpi[k].p, expected[k]);
    }
  };
  check(today + 12 * H, { uv: 1, pv: 1, ai: 1, aiRef: 1 });
  check(today + 12 * H + 30 * M, { uv: 2, pv: 3, ai: 2, aiRef: 2 });
  check(today + 12 * H + 30 * M + 1, { uv: 3, pv: 4, ai: 3, aiRef: 3 });
});

test('昨日为夏令时切换日时，按当地中午对比，午夜从零开始', t => {
  for (const [day, next, noon] of [[20260308, 20260309, 11], [20261101, 20261102, 13]]) {
    const { site, engine, store, catalog } = bare(t, { tz: 'America/New_York' });
    const cutoff = dayStart(day, site.tz) + noon * H, today = dayStart(next, site.tz);
    for (const ts of [cutoff - M, cutoff + M]) {
      engine.view(site, { ...who, ts, path: '/', env: env('https://chatgpt.com/') });
      engine.hit(site, { ts, ip: who.ip, ua: UA.gpt, bot: catalog.match(UA.gpt), path: '/', status: 200 });
    }
    engine.flush();
    const summary = now => new Report(store, catalog, site, new URLSearchParams('r=7d&c=1'), now).summary();
    assert.deepEqual(summary(today).prev.today, { uv: 0, pv: 0, ai: 0, aiRef: 0 });
    assert.deepEqual(summary(today + 12 * H).prev.today, { uv: 1, pv: 1, ai: 1, aiRef: 1 });
  }
});

for (const [range, days] of [['today', 1], ['7d', 7], ['30d', 30]]) {
  test(`站点概览 ${range} 按当地时刻比较，涨跌与趋势同口径`, t => {
    const { site, engine, store, catalog } = bare(t, { tz: 'Asia/Kathmandu', opt: { persist: true } });
    engine.secret = Buffer.alloc(32); // 固定测试访客的去重草图，避免随机碰撞。
    const today = dayStart(20260303, site.tz), now = today + 12.5 * H;
    const end = now - days * 24 * H, first = today - (2 * days - 1) * 24 * H;
    const view = (ts, vid, path = '/') => engine.view(site, { ...who, vid, ts, path, cid: vid, env: env('https://chatgpt.com/') });
    const hit = (ts, path = '/', status = 200) => engine.hit(site, { ts, ip: who.ip, ua: UA.gpt, bot: catalog.match(UA.gpt), path, status });
    const pair = (ts, vid, path) => { view(ts, vid, path); hit(ts, path); };
    pair(first - M, 'outside', '/outside');
    pair(first, 'repeat');
    if (days > 1) pair(first + 23 * H, 'evening', '/evening');
    pair(end - 29 * M, 'repeat');
    engine.engage(site, { ...who, vid: 'repeat', cid: 'repeat', ts: end - 28 * M, eng: 30, scroll: 10 });
    view(end - M, 'repeat', '/inside');
    hit(end - M, '/error', 404);
    pair(end - 1, 'boundary', '/boundary');
    view(end, 'boundary', '/late'); // 同一次访问，截止后才看第二页
    for (let i = 0; i < 8; i++) pair(end + i * M, 'late' + i, '/late');
    pair(today + M, 'today');
    pair(now, 'future', '/future');
    engine.flush();
    const report = (q = '', at = now) => new Report(store, catalog, site, new URLSearchParams('r=' + range + q), at);
    const { kpi, series } = report().overview(), n = days === 1 ? 3 : 4;
    const expected = { uv: n - 1, pv: n + 1, visits: n, aiRef: n, ai: n + 1, aiPages: n - 1, ratio: (n + 1) / n, bounce: (n - 1) / n, eng: 30 / n };
    for (const [k, v] of Object.entries(expected)) assert.equal(kpi[k].p, v, range + ' ' + k);
    for (const k of ['uv', 'pv', 'visits', 'ai', 'aiRef', 'aiPages']) assert.equal(kpi[k].v, 1, range + ' ' + k);
    for (const k of ['pv', 'visits', 'ai', 'aiRef']) assert.equal(series.prev[k].reduce((a, x) => a + x, 0), expected[k], range + ' ' + k);
    assert.equal(series.prev.pv[days === 1 ? 12 : days - 1], 3);
    if (days === 1) assert.equal(series.prev.ai[13], null);
    const hidden = report('&c=0').overview();
    assert.ok(Object.values(hidden.kpi).every(x => x.p === null));
    assert.equal(hidden.series.prev, null);
    assert.equal(report('&f=page~is~/late').overview().kpi.pv.p, 0);
    assert.equal(report('&f=page~is~/late').overview().kpi.ai.p, 0);
    assert.equal(report('&f=channel~is~ai').overview().kpi.pv.p, expected.pv);
    assert.equal(report('', now + 1).overview().kpi.pv.p, expected.pv + 2);
    if (days > 1) {
      const prev = report().summary().prev;
      for (const k of ['uv', 'pv', 'ai', 'aiRef']) assert.equal(prev[k], expected[k]);
    }
  });
}

test('详情中的单页、AI 报表和转化对比排除上期截止后的活动', t => {
  const a = bare(t, { opt: { persist: true } }), { store, catalog, engine } = a;
  store.run("INSERT INTO goal(site,name,type,match) VALUES(?, '提交', 'event', 'done')", a.site.id);
  engine.loadSites();
  const site = engine.sites.get(a.site.id);
  const now = dayStart(20260312, site.tz) + 10.5 * H, stop = now - 7 * 24 * H;
  const view = (ts, vid, ref = 'https://chatgpt.com/') => engine.view(site, { ...who, vid, ts, path: '/test', env: env(ref) });
  const hit = (ts, path, status) => engine.hit(site, { ts, ip: who.ip, ua: UA.gpt, bot: catalog.match(UA.gpt), path, status });
  const done = (ts, vid) => engine.event(site, { ...who, vid, ts, path: '/test', name: 'done', env: env() });
  view(stop - 6 * 24 * H, 'first', ''); hit(stop - 6 * 24 * H, '/test', 200);
  view(stop - 2 * M, 'before'); done(stop - M, 'before'); hit(stop - M, '/test', 404);
  view(stop - M, 'cross'); done(stop, 'cross'); view(stop + M, 'late'); done(stop + M, 'late');
  hit(stop, '/test', 200); hit(stop + M, '/late', 200);
  engine.flush();
  const report = () => new Report(store, catalog, site, new URLSearchParams('r=7d&path=/test'), now);
  const page = report().page();
  assert.equal(page.pvPrev, 3); assert.equal(page.aiPrev, 2);
  const { kpi } = report().referrals();
  assert.equal(kpi.visits.p, 2); assert.equal(kpi.share.p, 2 / 3); assert.equal(kpi.bounce.p, .5); assert.equal(kpi.conv.p, .5);
  const bot = report().crawlers().kpi;
  assert.equal(bot.hits.p, 2); assert.equal(bot.pages.p, 1); assert.equal(bot.err.p, .5);
  const goals = report().goals();
  assert.equal(goals.goals[0].prev, 1); assert.equal(goals.series.prev.at(-1), 1);
});

test('近 7 天跨午夜的访问只计算截止前的活动，整点排除下一小时', t => {
  const { store, catalog, engine, site } = bare(t, { opt: { persist: true } });
  const now = dayStart(20260108, site.tz), stop = now - 7 * 24 * H;
  const view = (ts, vid) => engine.view(site, { ...who, vid, ts, path: '/', env: env() });
  const asset = ts => engine.hit(site, { ts, ip: who.ip, ua: UA.gpt, bot: catalog.match(UA.gpt), path: '/a.css', status: 200, bytes: 20 });
  engine.hit(site, { ts: stop - 6 * 24 * H, ip: who.ip, ua: UA.gpt, bot: catalog.match(UA.gpt), path: '/', status: 200 });
  view(stop - 6 * 24 * H, 'first'); asset(stop - 6 * 24 * H);
  view(stop - M, 'same'); view(stop + M, 'same'); asset(stop + M);
  engine.flush();
  const report = at => new Report(store, catalog, site, new URLSearchParams('r=7d'), at);
  assert.equal(report(now).overview().kpi.bounce.p, 1);
  assert.equal(report(now + 2 * M).overview().kpi.bounce.p, .5);
  assert.equal(report(now).crawlers().kpi.bytes.p, 20);
  assert.equal(report(now + 2 * M).crawlers().kpi.bytes.p, null);
  assert.equal(report(now + H).crawlers().kpi.bytes.p, 40);
});

test('页面筛选时，跨过对比时刻的阅读时长以截止前经过的秒数为上限', t => {
  const { site, store, catalog, engine } = bare(t);
  const now = dayStart(20260217, site.tz) + 9.5 * H, stop = now - 24 * H;
  engine.view(site, { ...who, ts: stop - 10_000, path: '/read', cid: 'read', env: env() });
  engine.engage(site, { ...who, ts: stop + 20_000, cid: 'read', eng: 30, scroll: 60 });
  engine.flush();
  for (const f of ['', '&f=page~is~/read']) {
    const { kpi } = new Report(store, catalog, site, new URLSearchParams('r=today' + f), now).overview();
    assert.equal(kpi.eng.p, 10);
  }
});

test('趋势图按日取可用的同期，访客和机器人独立判断，整个周期仍需完整历史', t => {
  for (const days of [7, 30]) {
    const { store, engine, catalog, site } = bare(t);
    const now = dayStart(20260303, site.tz) + 12.5 * H, stop = now - days * 24 * H;
    const view = ts => engine.view(site, { ...who, ts, path: '/', env: env() });
    const hit = (ts, ua) => engine.hit(site, { ts, ip: who.ip, ua, bot: catalog.match(ua), path: '/', status: 200 });
    view(stop - 48 * H);
    view(stop - 1);
    view(stop + 1);
    hit(stop - 24 * H, UA.gpt);
    for (const ts of [stop - 1, stop + 1]) hit(ts, 'Googlebot/2.1');
    engine.flush();
    const report = (c = '1') => new Report(store, catalog, site, new URLSearchParams({ r: days + 'd', c }), now).overview();
    const { kpi, series } = report();
    assert.equal(kpi.pv.p, null);
    assert.equal(kpi.ai.p, null);
    assert.deepEqual(series.prev.pv.slice(-4), [null, 1, 0, 1]);
    assert.deepEqual(series.prev.ai.slice(-4), [null, null, 1, 0]);
    assert.deepEqual(series.prev.search.slice(-4), [null, null, 0, 1]);
    assert.deepEqual(series.prev.other.slice(-4), [null, null, 0, 0]);
    assert.equal(report('0').series.prev, null);
  }
});

test('筛选后只比较有完整明细的当地日期，保留上期中途才有的记录', t => {
  for (const tz of ['Asia/Shanghai', 'UTC']) {
    const a = bare(t, { tz }), { engine, site, store, catalog } = a;
    // 明细从 2 月 1 日 UTC 零点起可用，上海当天缺少前 8 个小时。
    for (const day of [20260201, 20260202, 20260213]) {
      engine.view(site, { ...who, ts: T(a, day, 10), path: '/kept', env: env() });
    }
    engine.flush();
    const report = new Report(store, catalog, site, new URLSearchParams('r=30d&f=page~is~/kept'), T(a, 20260315, 12));
    const { kpi, series } = report.overview();
    assert.equal(kpi.pv.p, null);
    assert.equal(series.prev.pv[report.P.ix(20260201)], tz === 'UTC' ? 1 : null);
    assert.equal(series.prev.pv[report.P.ix(20260202)], 1);
    assert.equal(series.prev.pv.at(-1), 1);
  }
});

test('上期末日缺少同一时段的明细时，保留之前可用的完整日汇总', t => {
  const a = bare(t), { store, engine, catalog, site } = a;
  // 一月只剩小时汇总，二月明细从上海时间 1 日 8 点开始。
  store.run('INSERT INTO h_human(site,dh,pv) VALUES(?,?,?)', site.id, 2026013010, 6);
  store.run('INSERT INTO h_bot(site,dh,bot,hits) VALUES(?,?,?,?)', site.id, 2026013111, catalog.match(UA.gpt).id, 3);
  engine.view(site, { ...who, ts: T(a, 20260201, 10), path: '/', env: env() });
  engine.flush();
  const report = q => new Report(store, catalog, site, new URLSearchParams('r=30d' + q), T(a, 20260303, 12)).overview();
  const { kpi, series } = report('');
  assert.equal(kpi.pv.p, null);
  assert.deepEqual(series.prev.pv.slice(-4), [null, 6, 0, null]);
  assert.deepEqual(series.prev.ai.slice(-4), [null, null, 3, null]);
  assert.equal(report('&f=page~is~/').series.prev.pv, null);
});

test('没有采集历史时不显示涨跌，已采集但同期没有流量时显示零', t => {
  const { store, engine, catalog, site } = bare(t);
  const now = dayStart(20261115, site.tz) + 8 * H, before = now - 61 * 24 * H;
  const check = (human, bot) => {
    const report = r => new Report(store, catalog, site, new URLSearchParams({ r }), now);
    for (const range of ['today', '7d', '30d']) {
      const { kpi, series } = report(range).overview();
      for (const k of ['uv', 'pv', 'visits', 'aiRef']) assert.equal(kpi[k].p, human);
      for (const k of ['ai', 'aiPages']) assert.equal(kpi[k].p, bot);
      assert.equal(series.prev?.pv?.at(0) ?? null, human);
      assert.equal(series.prev?.ai?.at(0) ?? null, bot);
    }
    assert.deepEqual(report('7d').summary().prev.today, { uv: human, pv: human, ai: bot, aiRef: human });
  };
  check(null, null);
  engine.view(site, { ...who, ts: before, path: '/', env: env() }); engine.flush();
  check(0, null);
  engine.hit(site, { ts: before, ip: who.ip, ua: UA.gpt, bot: catalog.match(UA.gpt), path: '/', status: 200 });
  engine.flush();
  check(0, 0);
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
    try { const j = JSON.stringify(new Report(a.store, a.catalog, site, new URLSearchParams(`r=${r}&${f}${n === 'page' ? '&path=/contact' : n === 'bot' ? '&bot=55' : n === 'referralPages' ? '&platform=openai' : n === 'options' ? '&dim=source' : n === 'visit' ? '&id=1-1' : ''}`))[n]()); if (/NaN|Infinity/.test(j)) bad.push([n, r, f, 'NaN']); } catch (e) { if (!e.status) bad.push([n, r, f, e.message]); }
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
