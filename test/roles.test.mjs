// 按角色测试时发现的问题：每条修复对应一项回归测试
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { tracker } from '../src/assets.mjs';
import { classify } from '../src/channel.mjs';
import { ROOT, loadConfig, parseArgs } from '../src/config.mjs';
import { assert, serve, sleep, tmp, UA, until } from './helper.mjs';

const env = ref => () => ({ ...classify({ ref, query: '', domains: ['shop.example'], app: '' }), country: '中国', region: '浙江省', city: '杭州市', browser: 'Chrome', os: 'Windows', device: '电脑', screen: '', lang: '简体中文' });
const seed = (a, n = 6) => { const now = Date.now(); for (let d = 4; d >= 0; d--) for (let i = 0; i < n; i++) a.engine.view(a.site, { ts: now - d * 864e5 - 6e5, ip: `203.0.113.${i + 1}`, ua: UA.chrome, path: i % 2 ? '/contact' : '/', env: env(i % 3 ? '' : 'https://chatgpt.com/'), vid: i < 3 ? 'keep-visitor-' + i : `new-visitor-${d}-${i}` }); a.engine.flush(); };
const cli = (dir, ...x) => { const r = spawnSync(process.execPath, ['geoinflow.mjs', ...x], { cwd: ROOT, encoding: 'utf8', timeout: 15000, env: { ...process.env, GI_OFFLINE: '1', GI_DATA: dir } }); return { code: r.status, out: r.stdout + r.stderr }; };

test('筛选只作用于支持筛选的报表，其余报表的数字不受影响', async t => {
  const a = await serve(t, { opt: { persist: true } }); a.store.run("INSERT INTO goal(site,name,type,match) VALUES(?,'联系','path','/contact')", a.site.id); a.engine.loadSites(); a.site = a.engine.byPid.get('site1'); seed(a);
  const f = '&f=' + encodeURIComponent('channel~is~AI 助手'), get = (n, x = '') => a.c.ok(`r/${n}?site=site1&r=30d&c=0${x}`); for (const n of ['goals', 'retention', 'referrals', 'crawlers', 'crawled']) assert.deepEqual(await get(n, f), await get(n), n);
  const all = await get('overview'), ai = await get('overview', f); assert.ok(ai.kpi.visits.v > 0 && ai.kpi.visits.v < all.kpi.visits.v);
});

test('留存：占比与趋势图同一口径', async t => {
  const a = await serve(t, { opt: { persist: true } }); seed(a); const r = await a.c.ok('r/retention?site=site1&r=30d&c=0'), sum = l => l.reduce((x, y) => x + y, 0); assert.equal(r.fresh, sum(r.series.fresh)); assert.equal(r.back, sum(r.series.back)); assert.ok(r.back > 0);
});

test('缓存过期后的第一次请求就能拿到新数据', async t => {
  const a = await serve(t), q = 'r/overview?site=site1&r=today&c=0', view = i => a.engine.view(a.site, { ts: Date.now(), ip: '203.0.113.' + i, ua: UA.chrome, path: '/', env: env('') });
  view(1); assert.equal((await a.c.ok(q)).kpi.pv.v, 1); view(2); await sleep(4200); assert.equal((await a.c.ok(q)).kpi.pv.v, 2);
});

test('设置：无效内容给出具体原因，不再悄悄丢弃', async t => {
  const a = await serve(t), put = b => a.c.api('sites/site1', 'PUT', b), no = async (b, re) => { const r = await put(b); assert.equal(r.status, 400); assert.match(r.j.error, re); };
  await no({ exclude: ['/admin/*', 'private'] }, /「private」需要以 \/ 开头/); await no({ keepQuery: ['id', 'a b'] }, /「a b」不是有效的参数名/); await a.c.ok('sites/site1', 'PUT', { exclude: ['/admin/*', ' ', '/admin/*'], keepQuery: ['id'] }); const s = await a.c.ok('sites/site1'); assert.deepEqual([s.exclude, s.keepQuery], [['/admin/*'], ['id']]);
  const bot = { name: 'MyBot', pattern: 'MyTestBot', purpose: 'other' }; await a.c.ok('bots', 'POST', bot); const d = await a.c.api('bots', 'POST', { ...bot, pattern: 'mytestbot' }); assert.equal(d.status, 400); assert.match(d.j.error, /已经有一条/);
});

test('目标：能查询补算是否完成；修改不存在的目标会报错', async t => {
  const a = await serve(t); seed(a); await a.c.ok('sites/site1/goals', 'POST', { name: '联系', type: 'path', match: '/contact' }); const g = await until(async () => { const r = await a.c.ok('sites/site1/goals'); return !r.rebuilding && r; });
  assert.deepEqual(g.goals.map(x => x.name), ['联系']); assert.equal((await a.c.ok('r/goals?site=site1&r=30d&c=0')).goals[0].visits, 15); assert.equal((await a.c.api('sites/site1/goals/999', 'PUT', { name: 'x', type: 'path', match: '/x' })).status, 404);
});

test('体检：区分脚本渲染的空壳页面与文字很少的静态页面', async t => {
  let body = ''; const s = http.createServer((q, r) => { r.writeHead(q.url === '/' ? 200 : 404, { 'content-type': 'text/html' }); r.end(q.url === '/' ? body : ''); }); await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => s.close());
  const a = await serve(t, { domain: 'localhost' }); a.store.run('UPDATE site SET domain=?', `localhost:${s.address().port}`); a.engine.loadSites(); a.engine.byPid.get('site1').domains.splice(0, 9, 'localhost'); const run = async b => { body = b; return (await a.c.ok('audit?site=site1', 'POST', {})).items.map(i => i.level + ' ' + i.title).join('\n'); };
  assert.match(await run('<title>短页</title><h1>示例</h1><p>这是一段写在 HTML 里的文字</p>'), /warn 首页可读文字很少/); assert.match(await run('<title>应用</title><div id="app"></div><script type="module" src="/a.js"></script>'), /bad 首页正文依赖脚本/);
});

test('命令行：--help 与 --version 不启动服务；开关选项不会吞掉后面的命令', t => {
  const dir = path.join(tmp(t), 'none'); for (const x of [['--help'], ['-h'], ['help'], ['--offline', 'help']]) { const r = cli(dir, ...x); assert.equal(r.code, 0); assert.match(r.out, /用法：/); } assert.match(cli(dir, '--version').out, /^\d+\.\d+\.\d+\n$/); assert.equal(cli(dir, 'foo').code, 1);
  assert.deepEqual(parseArgs(['--offline', 'start', '--port', '9000']), { _: ['start'], offline: true, port: '9000' }); for (const p of ['abc', '99999', '-1']) assert.throws(() => loadConfig({ port: p }, {}), /端口不正确/); assert.throws(() => loadConfig({ data: true }, {}), /--data 后面需要填写内容/); assert.equal(fs.existsSync(dir), false);
});

test('命令行：数据目录写错时报错，不新建空目录；数据库损坏时说明怎么办', t => {
  const dir = path.join(tmp(t), 'typo'); for (const x of [['reset-password'], ['import', 'package.json', '--site', 'x']]) { const r = cli(dir, ...x); assert.equal(r.code, 1); assert.match(r.out, /没有统计数据/); } assert.equal(fs.existsSync(dir), false); assert.match(cli(dir, 'import', '/nope.log', '--site', 'x').out, /找不到日志文件/);
  fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'core.db'), Buffer.alloc(9000, 7)); const r = cli(dir, 'start', '--port', '0'); assert.equal(r.code, 1); assert.match(r.out, /数据库文件已损坏/);
});

/** 用最小的浏览器环境执行真实下发的网页脚本 */
function browser(href, opt = { persist: false, dnt: true }) {
  const sent = [], jobs = [], on = {}, L = { get href() { return href; }, get hash() { return new URL(href).hash; }, get search() { return new URL(href).search; }, get pathname() { return new URL(href).pathname; }, host: new URL(href).host }, go = u => { if (u) href = new URL(u, href).href; };
  const store = new Map(), ls = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) }, el = { src: 'https://stats.example/t.js?s=site1' }, add = (k, f) => (on[k] ||= []).push(f);
  const w = { localStorage: ls, addEventListener: add, scrollY: 0, innerHeight: 800 }, d = { currentScript: el, referrer: '', title: '标题', visibilityState: 'visible', addEventListener: add, documentElement: { scrollHeight: 1600 } };
  const history = { pushState: (s, x, u) => go(u), replaceState: (s, x, u) => go(u) }; vm.runInNewContext(tracker(opt).body.toString(), { window: w, document: d, navigator: { language: 'zh-CN' }, location: L, history, screen: { width: 1, height: 1 }, setTimeout: f => jobs.push(f), setInterval: () => {}, fetch: (u, o) => { sent.push(JSON.parse(o.body)); return Promise.resolve(); }, Intl, Date, Math, JSON });
  const run = () => { while (jobs.length) jobs.shift()(); }; run(); return { sent, history, run, views: () => sent.filter(x => x.t === 'v').map(x => new URL(sent.find(y => y.i === x.i).u).pathname) };
}
test('网页脚本：单页应用换页计一次浏览，只改网址参数不重复计', () => {
  const b = browser('https://shop.example/app'); b.history.replaceState({}, '', '/app?tab=1'); b.run(); b.history.replaceState({}, '', '/app?tab=2'); b.run(); assert.deepEqual(b.views(), ['/app']);
  b.history.pushState({}, '', '/app/list?p=1'); b.run(); b.history.replaceState({}, '', '/app/list?p=2'); b.run(); b.history.replaceState({}, '', '/app/other'); b.run(); assert.deepEqual(b.views(), ['/app', '/app/list', '/app/other']);
  b.history.pushState({}, '', '/app/other?id=2'); b.run(); assert.equal(b.views().length, 4); b.history.pushState({}, '', '/app/other?id=2'); b.run(); assert.equal(b.views().length, 4);
});

test('演示服务默认只监听本机，显式配置的地址仍然生效', () => {
  const host = (argv, env = {}) => loadConfig(parseArgs(argv), env).host;
  assert.equal(host(['demo']), '127.0.0.1');
  assert.equal(host(['--offline', 'demo']), '127.0.0.1');
  assert.equal(host(['demo'], { GI_HOST: '::1' }), '::1');
  assert.equal(host(['demo', '--host', '127.0.0.1'], { GI_HOST: '::1' }), '127.0.0.1');
  assert.equal(host(['start']), '0.0.0.0');
  assert.equal(host([]), '0.0.0.0');
});
