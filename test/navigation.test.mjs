import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// 只记录外壳和报表节点，在请求未完成时检查用户正在看的那一页。
function dashboard() {
  const location = {}, document = { documentElement: { dataset: {} }, addEventListener() {} };
  function h(tag, props, ...children) {
    return {
      tag, props, children, dataset: { pid: props?.['data-pid'] }, classList: { contains: () => false, add() {}, remove() {} },
      className: props?.class, textContent: typeof props === 'string' ? props : '',
      setAttribute(k, v) { this[k] = v; }, removeAttribute(k) { delete this[k]; },
      get isConnected() { return root.contains(this); },
      replaceChildren(...next) { this.children = next; },
      insertBefore(node, target) {
        this.children = this.children.filter(child => child !== node);
        this.children.splice(target == null ? this.children.length : this.children.indexOf(target), 0, node);
      },
      contains(node) { return this === node || this.children.some(c => c?.contains?.(node)); },
      focus() {}, scrollIntoView() {}, querySelectorAll() { return []; },
      querySelector(selector) {
        for (const child of this.children.flat()) {
          if (!child?.tag) continue;
          if (child.tag === selector || child.className?.split(' ').includes(selector.slice(1))) return child;
          const match = child.querySelector(selector);
          if (match) return match;
        }
        return null;
      }
    };
  }
  const root = h('div');
  document.getElementById = () => root;
  const pages = Object.fromEntries(['overview','realtime','sources','pages','audience','goals','retention','visits',
    'crawlers','crawled','referrals','hits','audit','install','settings'].map(title => [title, {
    title, load: async () => title, render: value => h('article', value)
  }]));
  const GI = {
    h, pages, icon: h, logo: h, toast() {}, sheet: (...rows) => h('div', {}, ...rows), empty: h,
    keepFocus: (_, run) => run(), closePop() {}, closeLayers() {}, mock: async () => ({})
  };
  const env = {
    window: { GI }, document, location, addEventListener() {}, URLSearchParams,
    localStorage: { getItem() {} }, matchMedia: () => ({ addEventListener() {} }),
    clearTimeout, clearInterval, setInterval() {}, scrollY: 0, scrollTo(x, y) { env.scrollY = y; }
  };
  vm.runInNewContext(fs.readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8'), env);
  Object.assign(GI.state, { me: 'admin', sites: [{ pid: 'a' }, { pid: 'b' }] });
  const go = (page, site = 'a') => { location.hash = '#/s/' + site + '/' + page; return GI.route(); };
  const main = () => root.children[0].children[1];
  return { GI, env, go, pages, view: () => main().children.find(el => el.className === 'view'), title: () => main().children[0].children[1].textContent };
}

function metricsUI(GI, charts = false) {
  const node = tag => Object.assign(GI.h(tag, {}), {
    nodeType: 1, append(...kids) { this.children.push(...kids); },
    style: { setProperty() {} }, clientWidth: 650,
    getBoundingClientRect: () => ({ left: 0, width: 650, height: 100 }),
    setAttribute(k, v) { this.props[k] = v; if (k === 'class') this.className = v; },
    addEventListener(event, run) { this[event] = run; }
  });
  const document = { body: node('body'), createElement: node, createElementNS: (_, tag) => node(tag), createTextNode: String, addEventListener() {} };
  const window = { GI: { state: GI.state } };
  const env = { window, document, innerWidth: 900, innerHeight: 600, ResizeObserver: class { constructor(draw) { this.observe = draw; } } };
  vm.runInNewContext(fs.readFileSync(new URL('../public/js/ui.js', import.meta.url), 'utf8'), env);
  if (charts) {
    vm.runInNewContext(fs.readFileSync(new URL('../public/js/charts.js', import.meta.url), 'utf8'), env);
    window.GI.body = document.body;
  }
  return window.GI;
}

async function homeList() {
  const { GI, env } = dashboard(), root = env.document.getElementById();
  env.history = { replaceState(state) { this.state = state; } };
  const { F, metricChange } = metricsUI(GI);
  Object.assign(GI, { C: { sparkFlow: () => null }, F, metricChange });
  vm.runInNewContext(fs.readFileSync(new URL('../public/js/pages/system.js', import.meta.url), 'utf8'), env);
  const sites = Array.from({ length: 11 }, (_, i) => ({
    pid: 's' + i, name: '站点' + i, up: Array(6).fill(i), down: Array(6).fill(0), today: { uv: i, pv: 15, ai: 6, aiRef: 0 }, uv: 20 + i, pv: 40, ai: 30, aiRef: 2,
    prev: { uv: 60 - i, pv: 70, ai: 24, aiRef: 0, today: { uv: 11 - i, pv: 12, ai: null, aiRef: 3 } }
  }));
  const writes = [];
  GI.api.get = async () => sites;
  GI.saveSiteOrder = ids => writes.push([...ids]);
  await GI.sitesPage(root);
  const list = root.querySelector('.site-rows'), head = root.querySelector('.site-head');
  const metrics = el => el.querySelector('.site-metrics').children.flat();
  const ranks = () => list.children.map(row => +row.querySelector('.site-rank').textContent);
  const [, prev, next] = root.querySelector('.site-pager').children;
  return { GI, root, list, head, metrics, sites, writes, ranks, prev, next };
}

test('详情指标依次展示本期值、相同单位的同期值和涨跌，关闭对比后仅显示本期', () => {
  const { GI } = dashboard(), { kpi, F } = metricsUI(GI);
  Object.assign(GI.state, { c: true, r: 'today' });
  const text = el => typeof el === 'string' ? el : el.children.map(text).join('');
  const card = opts => kpi({ name: '指标', ...opts });
  const rows = el => el.children.filter(x => ['v', 'kpi-previous', 'delta'].includes(x.className?.split(' ')[0])).map(text);
  const count = card({ cur: 1200, prev: 1000 });
  assert.deepEqual(rows(count), ['1,200', '1,000', '20%']);
  assert.equal(count.querySelector('.kpi-previous').props.title, '昨日同期 1,000');
  GI.state.r = '7d';
  const bounce = card({ cur: .42, prev: .5, format: F.pct, invert: true });
  assert.deepEqual(rows(bounce), ['42%', '50%', '16%']);
  assert.equal(bounce.querySelector('.delta').className, 'delta good');
  assert.equal(bounce.querySelector('.kpi-previous').props.title, '上期同期 50%');
  assert.deepEqual(rows(card({ cur: 75, prev: 60, format: F.durK })), ['1分15秒', '1分00秒', '25%']);
  assert.deepEqual(rows(card({ cur: 4, prev: 5, format: F.ratio })), ['4 : 1', '5 : 1', '20%']);
  assert.deepEqual(rows(card({ cur: 12, prev: 0 })), ['12', '0', '新增']);
  assert.deepEqual(rows(card({ cur: 0, prev: 0 })), ['0', '0', '0%']);
  assert.deepEqual(rows(card({ cur: 12, prev: null })), ['12', '–']);
  assert.deepEqual(rows(card({ value: '未导入' })), ['未导入']);
  GI.state.c = false;
  assert.deepEqual(rows(card({ cur: 5, prev: 4 })), ['5']);
});

test('趋势图按悬停点比较同期，区分缺失、零值与未到来的小时', () => {
  const { C, state, body } = metricsUI(dashboard().GI, true);
  const text = el => typeof el === 'string' ? el : el.children.map(text).join('');
  const up = { name: '访客', data: [20, 0, null], prev: [10, 0, null] };
  const down = { name: 'AI 抓取', data: [3, 1, null], prev: [4, 0, null] };
  const labels = ['早', '中', '晚'];
  const hover = (chart, clientX) => {
    chart.querySelector('.hit').pointermove({ clientX });
    return body.querySelector('.tip');
  };
  const cells = tip => tip.querySelector('.tip-trend').children.slice(4).map(text);
  for (const r of ['today', '7d', '30d']) {
    Object.assign(state, { r, c: true });
    const titles = ['3月1日 对比 2月28日 · 8:00 起，截至 08:05', '中', '晚'];
    const chart = C.inflow({ labels, hover: titles, up, down });
    const tip = hover(chart, 44);
    assert.equal(text(tip.querySelector('h5')), titles[0]);
    assert.ok(text(tip).includes(r === 'today' ? '昨日同期' : '上期同期'));
    assert.deepEqual(cells(tip), ['访客', '20', '10', '100%', 'AI 抓取', '3', '4', '25%']);
    assert.equal(text(tip.querySelector('.good')), '100%');
    assert.equal(text(tip.querySelector('.bad')), '25%');
    assert.deepEqual(cells(hover(chart, 344)), ['访客', '0', '0', '0%', 'AI 抓取', '1', '0', '新增']);
    assert.equal(hover(chart, 644).querySelector('.delta'), null);
    const missing = C.inflow({ labels, up, down: { ...down, prev: null } });
    assert.deepEqual(cells(hover(missing, 44)).slice(-4), ['AI 抓取', '3', '–', '–']);
    assert.equal(tip.querySelector('.bad'), null);
    const line = hover(C.lines({ labels, hover: titles, series: [down] }), 44);
    assert.equal(text(line.querySelector('h5')), titles[0]);
    assert.deepEqual(cells(line), ['AI 抓取', '3', '4', '25%']);
    state.c = false;
    assert.equal(text(hover(C.inflow({ labels, hover: titles, up, down }), 44)), '早访客20AI 抓取3');
  }
});

test('首页迷你图逐日对比七天前同期，不受详情页的时间范围与对比开关影响', () => {
  const { C, state, body } = metricsUI(dashboard().GI, true);
  Object.assign(state, { r: 'today', c: false });
  const plain = C.sparkFlow([1, 2], [2, 1], 64);
  assert.equal(plain.querySelector('svg').props.height, 64);
  assert.equal(plain.querySelector('.hit'), null);
  const full = ['周一', '周二', '周三', '周四', '周五', '周六', '周日（进行中）'];
  const titles = full.map((_, i) => `3月${i + 8}日 对比 3月${i + 1}日` + (i === 6 ? ' · 截至 08:05' : ''));
  const chart = C.sparkFlow([3, 2, 1, 2, 3, 0, 6], [1, 3, 0, 0, 1, 0, 2], 44, {
    full, hover: titles, uvPrev: [null, 2, 2, 2, 3, 0, 4], aiPrev: [0, 2, 2, 2, 3, 0, 4]
  });
  const hit = chart.querySelector('.hit'), text = el => typeof el === 'string' ? el : el.children.map(text).join('');
  const hover = i => {
    hit.pointermove({ clientX: 2 + i * 646 / 6 });
    const tip = body.querySelector('.tip');
    assert.equal(text(tip.querySelector('h5')), titles[i]);
    return tip.querySelector('.tip-trend').children.map(text);
  };
  assert.deepEqual(hover(0).slice(4), ['独立访客', '3', '–', '–', 'AI 抓取', '1', '0', '新增']);
  assert.deepEqual(hover(5).slice(4), ['独立访客', '0', '0', '0%', 'AI 抓取', '0', '0', '0%']);
  assert.deepEqual(hover(6).slice(1), ['当天', '7 天前同期', '涨跌', '独立访客', '6', '4', '50%', 'AI 抓取', '2', '4', '50%']);
  assert.equal(text(body.querySelector('.good')), '50%');
  assert.equal(text(body.querySelector('.bad')), '50%');
  hit.pointerleave();
});

test('首页每页十个站点，排序 ID 连续，跨页移动后保存全部站点', async () => {
  const { GI, root, list, head, metrics, sites, writes, ranks, prev, next } = await homeList();
  assert.deepEqual(metrics(head).map(c => c.children[0]), ['访客', '浏览量', 'AI 抓取', 'AI 引荐']);
  const values = row => metrics(row).map(c => +c.querySelector('b').children[0]);
  assert.deepEqual(values(list.children[0]), [0, 15, 6, 0]);
  const before = metrics(list.children[0]).map(c => c.querySelector('.site-previous').children[0]);
  assert.deepEqual(before, ['11', '12', '–', '3']);
  assert.deepEqual(ranks(), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.ok(prev.disabled && !next.disabled);
  next.props.onclick();
  assert.deepEqual(ranks(), [11]);
  assert.ok(!prev.disabled && next.disabled);
  const row = list.children[0], grip = row.querySelector('.site-grip');
  grip.props.onkeydown({ key: 'ArrowUp', currentTarget: { parentElement: row, focus() {} }, preventDefault() {} });
  assert.equal(list.children[9], row);
  assert.equal(root.querySelector('.site-head'), head);
  assert.deepEqual(values(row), [10, 15, 6, 0]);
  assert.equal(ranks()[9], 10);
  assert.deepEqual(writes, [[...sites.slice(0, 9), sites[10], sites[9]].map(s => s.pid)]);
  next.props.onclick();
  assert.deepEqual(ranks(), [11]);
  assert.equal(list.children[0].dataset.pid, 's9');
  sites.pop();
  await GI.sitesPage(root);
  assert.equal(root.querySelector('.site-pager'), null);
  assert.equal(root.querySelector('.site-rows').children.length, 10);
});

test('首页仅比较今日与昨日同期，区分涨跌、持平、零基数和数据缺失', async () => {
  const { GI, root, sites, metrics } = await homeList();
  sites[0].today = { uv: 10, pv: 6, ai: 5, aiRef: 0 };
  sites[0].prev.today = { uv: 8, pv: 9, ai: null, aiRef: 3 };
  sites[1].today = { uv: 9, pv: 10001, ai: 0, aiRef: 2 };
  sites[1].prev.today = { uv: 9, pv: 10000, ai: 0, aiRef: 0 };
  await GI.sitesPage(root);
  const changes = root.querySelector('.site-rows').children.slice(0, 2).map(row => metrics(row).map(metric => {
    const d = metric.querySelector('.delta');
    return d ? [d.className, d.children[0]?.props?.['aria-label'], d.children.at(-1)] : null;
  }));
  assert.deepEqual(changes, [
    [['delta good', '上涨', '25%'], ['delta bad', '下降', '33.3%'], null, ['delta bad', '下降', '100%']],
    [['delta', undefined, '0%'], ['delta good', '上涨', '<0.1%'], ['delta', undefined, '0%'], ['delta good', '上涨', '新增']]
  ]);
});

test('首页指标按全部站点降序、升序、恢复 ID，同值保持手动顺序且不写入账号', async () => {
  const { list, head, metrics, writes, ranks, next } = await homeList();
  const today = metrics(head);
  assert.equal(today.filter(b => b.tag === 'button').length, 4);
  next.props.onclick();
  const row = list.children[0], grip = row.querySelector('.site-grip');
  const up = () => grip.props.onkeydown({ key: 'ArrowUp', currentTarget: { parentElement: row, focus() {} }, preventDefault() {} });
  up();
  assert.equal(writes.length, 1);
  today[0].props.onclick();
  assert.equal(today[0]['data-sort'], 'desc');
  assert.deepEqual(ranks(), [10, 11, 9, 8, 7, 6, 5, 4, 3, 2]);
  assert.equal(list.children[0], row);
  assert.equal(grip.disabled, true);
  up();
  next.props.onclick();
  assert.deepEqual(ranks(), [1]);
  today[0].props.onclick();
  assert.equal(today[0]['data-sort'], 'asc');
  assert.deepEqual(ranks(), [1, 2, 3, 4, 5, 6, 7, 8, 9, 11]);
  today[2].props.onclick();
  assert.equal(today[2]['data-sort'], 'desc');
  assert.equal(today[0]['data-sort'], 'none');
  today[1].props.onclick();
  assert.deepEqual(ranks(), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  today[3].props.onclick(); today[3].props.onclick(); today[3].props.onclick();
  assert.equal(today[3]['data-sort'], 'none');
  assert.equal(grip.disabled, false);
  assert.deepEqual(list.children.map(x => x.dataset.pid), writes[0].slice(0, 10));
  assert.equal(writes.length, 1);
  up();
  assert.equal(writes.length, 2);
  assert.equal(writes[1][8], row.dataset.pid);
});

test('登录时只迁移可见站点，采用服务端返回顺序，成功后移除本机旧记录', async () => {
  const { GI, env, go } = dashboard(), key = 'gi-site-order:https://stats.example.com/:admin';
  const saved = new Map([[key, JSON.stringify(['c', 'removed', 'a'])]]);
  env.localStorage = { getItem: k => saved.get(k), removeItem: k => saved.delete(k) };
  const sites = ['b', 'c', 'a'].map(pid => ({ pid }));
  GI.state.me = null;
  GI.api.get = async path => path === 'me' ? { user: 'admin', role: 'admin' } : sites;
  const writes = [];
  GI.api.put = async (path, data) => { writes.push([path, data.username, data.sites.join(''), data.importOnly]); return sites; };
  await go('overview');
  assert.deepEqual(writes, [['account/site-order', 'admin', 'cab', true]]);
  assert.equal(GI.state.sites, sites);
  assert.equal(saved.has(key), false);
});

test('连续排序按顺序写入，读取等待最后一次保存，退出账号后丢弃排队操作', async () => {
  const { GI } = dashboard(), first = Promise.withResolvers(), entered = Promise.withResolvers(), writes = [];
  GI.api.put = async (_, data) => {
    writes.push(data.sites.join(''));
    if (writes.length === 1) { entered.resolve(); await first.promise; }
    return data.sites.map(pid => ({ pid }));
  };
  GI.api.get = async () => GI.state.sites.map(s => s.pid).join('');
  GI.saveSiteOrder(['b', 'a']);
  await entered.promise;
  GI.saveSiteOrder(['a', 'b']);
  const result = GI.loadSites();
  assert.deepEqual(writes, ['ba']);
  first.resolve();
  assert.equal(await result, 'ab');
  const old = GI.saveSiteOrder(['b', 'a']);
  GI.state.me = 'editor';
  await old;
  assert.deepEqual(writes, ['ba', 'ab']);
});

test('切页保留标题、内容和滚动位置，只有最后一次请求能提交', async () => {
  const { GI, go, pages, view, title, env } = dashboard();
  await go('overview');
  const old = view().children[0], first = Promise.withResolvers(), last = Promise.withResolvers();
  assert.equal(old.textContent, 'overview');
  env.scrollY = 320;
  pages.sources.load = () => first.promise;
  pages.pages.load = () => last.promise;
  const slow = go('sources');
  assert.ok(view().children[0] === old, '等待接口时不能清空原报表');
  assert.equal(title(), 'overview');
  assert.equal(env.scrollY, 320);
  assert.equal(GI.isActive(old), false, '切页期间停止旧页的局部刷新');
  const latest = go('pages');
  first.resolve('过期结果'); await slow;
  assert.ok(view().children[0] === old);
  assert.equal(view().inert, true);
  last.resolve('新结果'); await latest;
  assert.equal(title(), 'pages');
  assert.equal(view().children[0].textContent, '新结果');
  assert.equal(GI.isActive(view().children[0]), true);
  assert.equal(GI.isActive(old), false);
  assert.equal(view().inert, false);
  assert.equal(env.scrollY, 0);
});

test('切换站点和首次加载用占位，慢请求出错后能重试，刷新保持位置', async () => {
  const { GI, go, pages, view, env } = dashboard();
  const req = Promise.withResolvers();
  pages.overview.load = () => req.promise;
  const pending = go('overview');
  assert.ok(view().children.length, '首次加载内容区应有占位');
  req.resolve('站点 A'); await pending;
  const old = view().children[0], next = Promise.withResolvers();
  pages.overview.load = () => next.promise;
  const swap = go('overview', 'b');
  assert.ok(view().children.length && view().children[0] !== old);
  next.reject(new Error('网络异常')); await swap;
  assert.equal(view().inert, false);
  assert.equal(view().children[0].tag, 'div');
  pages.overview.load = async () => '站点 B';
  await GI.reload();
  assert.equal(view().children[0].textContent, '站点 B');
  env.scrollY = 150;
  await go('overview?r=7d', 'b');
  assert.equal(env.scrollY, 150);
});

test('分享链接快速切换，晚返回的旧站点信息不能覆盖新请求', async () => {
  const { GI, env, view } = dashboard();
  const a = Promise.withResolvers(), b = Promise.withResolvers();
  GI.mock = async (_, path) => path === 'share' ? (GI.state.share === 'a' ? a : b).promise : {};
  const open = key => { env.location.hash = '#/share/' + key + '/overview'; return GI.route(); };
  const first = open('a'), last = open('b');
  b.resolve({ site: { pid: 'b' } }); await last;
  const report = view().children[0];
  a.resolve({ site: { pid: 'a' } }); await first;
  assert.equal(GI.state.site.pid, 'b');
  assert.ok(view().children[0] === report);
});

test('撤销当前站点后，终止旧页面渲染并返回站点列表', async () => {
  const { GI, env, go, pages } = dashboard();
  Object.assign(GI.state, { me: 'editor', role: 'site_admin' });
  await go('settings');
  GI.mock = null;
  env.fetch = async () => ({ ok: false, status: 403, headers: { get: () => 'application/json' }, json: async () => ({ error: '没有此站点的访问权限' }) });
  pages.overview.load = () => GI.api.get('r/overview?site=a');
  await go('overview');
  assert.equal(env.location.hash, '#/sites');
  assert.equal(GI.state.site, null);
  assert.equal(GI.state.sites.length, 0);
});

test('旧站点延迟返回的权限错误不会打断当前站点编辑', async () => {
  const { GI, env, go, view } = dashboard(), late = Promise.withResolvers();
  Object.assign(GI.state, { me: 'editor', role: 'site_admin' });
  await go('overview');
  GI.mock = null;
  env.fetch = () => late.promise;
  const pending = GI.api.get('r/overview?site=a');
  await go('settings', 'b');
  const form = view();
  late.resolve({ ok: false, status: 403, headers: { get: () => 'application/json' }, json: async () => ({ error: '权限已变更' }) });
  await assert.rejects(pending, { code: 403 });
  assert.equal(env.location.hash, '#/s/b/settings');
  assert.equal(GI.state.site.pid, 'b');
  assert.equal(view(), form);
});
