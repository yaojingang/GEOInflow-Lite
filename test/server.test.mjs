import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { Client, PW, UA, addSite, assert, bare, mockApi, serve, start, tmp, until } from './helper.mjs';
import { seedDemo } from '../src/demo.mjs';
import { classify } from '../src/channel.mjs';
import { dayKey, dayStart } from '../src/util.mjs';

const view = (o = {}) => ({ s: 'site1', t: 'v', i: 'p1', u: 'https://shop.example/a?utm_source=chatgpt.com', r: '', n: '页面 A', w: '1920x1080', l: 'zh-CN', z: 'Asia/Shanghai', ...o });

test('首次设置：需要安装码，完成后不能重复设置', async t => {
  const a = await serve(t, { ready: false }), c = new Client(a.port), b = { password: PW, name: '新站', domain: 'https://New.example/path', timezone: 'Asia/Shanghai' };
  assert.deepEqual(await c.ok('me'), { setup: true, needCode: true }); assert.equal((await c.api('setup', 'POST', { ...b, code: 'AAAA-AAAA' })).status, 400); const code = fs.readFileSync(path.join(a.dir, 'setup-code.txt'), 'utf8').trim();
  assert.equal((await c.api('setup', 'POST', { ...b, code, password: 'short' })).status, 400); const { pid } = await c.ok('setup', 'POST', { ...b, code }); assert.equal((await c.ok('sites'))[0].domain, 'new.example'); assert.match((await c.ok(`sites/${pid}/install`)).snippet, /t\.js\?s=/);
  assert.equal(fs.existsSync(path.join(a.dir, 'setup-code.txt')), false); assert.equal((await new Client(a.port).api('setup', 'POST', { ...b, code })).status, 409);
});

test('登录保护：未登录 401、跨站写入 403、连续输错后限速、改密码会让其他登录失效', async t => {
  const a = await serve(t), n = new Client(a.port); for (const p of ['sites', 'system', 'bots', 'account', 'backup', 'r/overview?site=site1', 'sites/site1/install']) assert.equal((await n.api(p)).status, 401, p);
  assert.equal((await a.c.raw('/api/sites', { method: 'POST', body: {} })).status, 403); assert.equal((await a.c.api('sites', 'POST', {}, { 'sec-fetch-site': 'cross-site' })).status, 403);
  const other = new Client(a.port); await other.ok('login', 'POST', { password: PW }); assert.equal((await a.c.api('password', 'POST', { old: 'nope', next: 'changed-local' })).status, 400); await a.c.ok('password', 'POST', { old: PW, next: 'changed-local' }); assert.equal((await other.api('sites')).status, 401); assert.equal((await a.c.api('sites')).status, 200);
  let s; for (let i = 0; i < 7; i++) s = (await n.api('login', 'POST', { password: 'x' + i })).status; assert.equal(s, 429); assert.equal((await n.api('login', 'POST', { password: 'changed-local' })).status, 429);
});

test('Cookie 与安全响应头；同一主机的两个实例互不影响登录', async t => {
  const a = await serve(t), b = await serve(t), r = await new Client(a.port).raw('/api/login', { method: 'POST', body: { password: PW }, headers: { 'X-GI': '1', 'x-forwarded-proto': 'https' } }), k = r.headers.getSetCookie()[0]; for (const x of ['HttpOnly', 'SameSite=Lax', 'Secure']) assert.ok(k.includes(x), x);
  const sub = await new Client(a.port).raw('/api/login', { method: 'POST', body: { password: PW }, headers: { 'X-GI': '1', 'x-forwarded-prefix': '/stats' } }); assert.match(sub.headers.getSetCookie()[0], /Path=\/stats\/;/); // 子路径部署时不把登录信息带给主站
  assert.notEqual(a.c.cookie.split('=')[0], b.c.cookie.split('=')[0]); const h = (await a.c.raw('/')).headers; assert.match(h.get('content-security-policy'), /default-src|script-src/); assert.equal(h.get('x-frame-options'), 'DENY');
  for (const p of ['/../package.json', '/..%2fpackage.json', '/src/server.mjs', '/data/core.db', '/js/../../package.json']) assert.equal((await a.c.raw(p)).status, 404, p);
});

test('分享链接：只能读这一个站点的报表，不含明细，关闭后立即失效', async t => {
  const a = await serve(t); await a.c.ok('sites/site1', 'PUT', { share: true }); const { share } = await a.c.ok('sites/site1'), n = new Client(a.port), q = p => n.api(p + (p.includes('?') ? '&' : '?') + 'share=' + share);
  assert.equal((await q('share')).j.site.pid, 'site1'); assert.equal((await q('r/overview?site=site1')).status, 200); for (const p of ['r/visits?site=site1', 'r/hits?site=site1', 'r/visit?site=site1&id=1', 'sites', 'system', 'backup', 'sites/site1/install']) assert.equal((await q(p)).status, 403, p);
  assert.equal((await n.api('sites/site1?share=' + share, 'DELETE')).status, 403); await a.c.ok('sites/site1', 'PUT', { share: false }); assert.equal((await q('share')).status, 404);
});

test('只读令牌：能读报表，不能修改；撤销后失效', async t => {
  const a = await serve(t), { token } = await a.c.ok('token', 'POST'), n = new Client(a.port), H = { authorization: 'Bearer ' + token }; assert.equal((await n.api('r/overview?site=site1', 'GET', undefined, H)).status, 200); assert.equal((await n.api('sites', 'GET', undefined, H)).status, 200);
  assert.equal((await n.api('system', 'GET', undefined, H)).status, 403); assert.equal((await n.api('sites', 'POST', {}, H)).status, 403); await a.c.ok('token', 'DELETE'); assert.equal((await n.api('sites', 'GET', undefined, H)).status, 401);
  assert.ok(!JSON.stringify(a.store.all('SELECT * FROM kv')).includes(token));
});

test('网页上报：写入报表，拒绝爬虫、其他域名、请勿跟踪与超大请求', async t => {
  const a = await serve(t), x = async (o, h) => (await a.c.send(o, h)).headers.get('x-gi'); assert.equal(await x(view()), 'ok'); assert.equal(await x({ s: 'site1', t: 'g', i: 'p1', u: 'https://shop.example/a', e: 0, c: 60 }), 'ok'); assert.equal(await x({ s: 'site1', t: 'x', u: 'https://shop.example/a', k: 'signup', p: { plan: 'pro' } }), 'ok');
  assert.equal(await x(view({ u: 'https://evil.example/' })), 'domain'); assert.equal(await x(view(), { 'user-agent': UA.gpt }), 'bot'); assert.equal(await x(view(), { dnt: '1' }), 'dnt'); assert.equal(await x(view({ s: 'nope' })), 'site'); assert.equal(await x('{'), 'bad'); assert.equal((await a.c.send('x'.repeat(20000))).status, 413);
  const o = await until(async () => { const r = await a.c.ok('r/overview?site=site1&r=today'); return r.kpi.pv.v && r; }); assert.deepEqual([o.kpi.uv.v, o.kpi.pv.v, o.kpi.aiRef.v], [1, 1, 1]); const v = (await a.c.ok('r/visits?site=site1&r=today')).rows[0]; assert.equal(v.source, 'ChatGPT'); assert.equal(v.title, '页面 A');
  const p = await a.c.raw('/e', { method: 'OPTIONS' }); assert.equal(p.status, 204); assert.equal(p.headers.get('access-control-allow-origin'), '*');
  let s = 0; for (let i = 0; i < 160; i++) s = (await a.c.send(view({ i: 'z' + i }))).status; assert.equal(s, 429); // 单个访客的上报上限
});

test('AI 引荐按平台和落地页汇总，后续浏览、其他日期和站点各自隔离', async t => {
  const a = await serve(t, { opt: { keepQuery: ['id'] } });
  addSite(a, { pid: 'site2', domain: 'other.example' });
  const site = a.engine.byPid.get('site1'), noon = dayStart(dayKey(Date.now(), site.tz), site.tz) - 12 * 36e5;
  const visit = (n, path, title, ref = 'https://chat.deepseek.com/', ts = noon, s = site) =>
    a.engine.view(s, { ts, ip: '203.0.113.' + n, ua: UA.chrome, path, title, env: () => classify({ ref, domains: s.domains }) });
  visit(1, '/guide?id=5&utm_source=deepseek', '指南');
  visit(1, '/next', '第二页', '', noon + 1000);
  visit(2, '/guide?id=5', '指南');
  visit(3, '/guide?id=5', '指南', 'https://chatgpt.com/');
  visit(4, '/earlier', '前天', undefined, noon - 864e5);
  visit(5, '/guide?id=5', '另一站标题', undefined, noon, a.engine.byPid.get('site2'));
  for (let i = 0; i < 10; i++) visit(i + 10, '/p' + i, '');
  a.engine.flush();
  const q = 'site=site1&r=yesterday', get = (platform, page = 1) => a.c.ok(`r/referralPages?${q}&platform=${platform}&page=${page}`);
  const report = await a.c.ok('r/referrals?' + q), deep = report.platforms.find(r => r.id === 'deepseek');
  assert.deepEqual([deep.visits, deep.pv], [12, 13]);
  assert.ok(report.landing.some(p => p.path === '其他页面'));
  const first = await get('deepseek'), last = await get('deepseek', 2), rows = [...first.rows, ...last.rows];
  assert.deepEqual([first.pages, first.rows.length, last.rows.length], [2, 10, 1]);
  assert.deepEqual([first.visits, last.visits], [deep.visits, deep.visits]);
  assert.deepEqual(first.rows[0], { path: '/guide?id=5', title: '指南', visits: 2 });
  assert.equal(rows.reduce((n, r) => n + r.visits, 0), deep.visits);
  assert.deepEqual(rows.slice(1).map(r => r.path).sort(), Array.from({ length: 10 }, (_, i) => '/p' + i));
  assert.deepEqual((await get('openai')).rows, [{ path: '/guide?id=5', title: '指南', visits: 1 }]);
  assert.deepEqual((await get('anthropic')).rows, []);
  assert.equal((await a.c.api('r/referralPages?' + q + '&platform=openai&page=-1')).status, 400);
  assert.equal((await a.c.api('r/referralPages?' + q + '&platform=openai&page=2')).status, 400);
  await a.c.ok('sites/site1', 'PUT', { share: true });
  const { share } = await a.c.ok('sites/site1');
  const shared = await new Client(a.port).ok(`r/referralPages?share=${share}&site=site2&r=yesterday&platform=deepseek`);
  assert.deepEqual(shared, first);
});

test('报表缓存：未变化返回 304，新数据写入后更新', async t => {
  const a = await serve(t), g = e => a.c.raw('/api/r/overview?site=site1&r=today', { headers: e ? { 'if-none-match': e } : {} }), r = await g(), e = r.headers.get('etag'); assert.equal((await g(e)).status, 304); await a.c.send(view()); await until(async () => (await g(e)).status === 200);
});

test('目标与漏斗：校验输入；保存后按已有数据重算', async t => {
  const a = await serve(t); await a.c.send(view()); await a.c.send({ s: 'site1', t: 'x', u: 'https://shop.example/a', k: 'signup' }); for (const b of [{ name: '', type: 'event', match: 'x' }, { name: 'a', type: 'x', match: 'x' }, { name: 'a', type: 'path', match: 'x' }]) assert.equal((await a.c.api('sites/site1/goals', 'POST', b)).status, 400); assert.equal((await a.c.api('sites/site1/funnels', 'POST', { name: 'f', steps: ['/a'] })).status, 400);
  await a.c.ok('sites/site1/goals', 'POST', { name: '注册', type: 'event', match: 'signup' }); await a.c.ok('sites/site1/funnels', 'POST', { name: '路径', steps: ['/a', 'event:signup', '/never'] });
  const g = await until(async () => { const r = await a.c.ok('r/goals?site=site1&r=today'); return r.goals[0]?.visits && r; }); assert.deepEqual([g.goals[0].hits, g.goals[0].visits], [1, 1]); assert.deepEqual(g.funnels[0].steps.map(s => s.n ?? s.visits ?? s.value), [1, 1, 0]); await a.c.ok('sites/site1/goals/' + g.goals[0].id, 'DELETE'); assert.equal((await a.c.ok('r/goals?site=site1&r=today')).goals.length, 0);
});

test('自定义爬虫：立即生效，拒绝会匹配普通浏览器的规则', async t => {
  const a = await serve(t); assert.equal((await a.c.api('bots', 'POST', { name: '坏', pattern: 'Mozilla', purpose: 'other' })).status, 400); await a.c.ok('bots', 'POST', { name: '新爬虫', pattern: 'BrandNewAI', purpose: 'training' }); assert.equal((await a.c.send(view(), { 'user-agent': 'Mozilla/5.0 (compatible; BrandNewAI/1.0)' })).headers.get('x-gi'), 'bot'); const b = (await a.c.ok('bots')).list.find(b => b.name === '新爬虫'); await a.c.ok('bots/' + b.id, 'DELETE');
});

test('静态资源压缩并带长缓存；备份可以打开；WordPress 插件包有效', async t => {
  const a = await serve(t), html = await (await a.c.raw('/')).text(), js = /src="([^"]+\.js[^"]*)"/.exec(html)[1], r = await a.c.raw('/' + js.replace(/^\.?\//, ''), { headers: { 'accept-encoding': 'br' } }); assert.equal(r.headers.get('content-encoding'), 'br'); assert.match(r.headers.get('cache-control'), /immutable/);
  const tj = await a.c.raw('/t.js?s=site1'); assert.match(await tj.text(), /sendBeacon/); const f = path.join(tmp(t), 'b.db'); fs.writeFileSync(f, Buffer.from(await (await a.c.raw('/api/backup')).arrayBuffer())); const { DatabaseSync } = await import('node:sqlite'), db = new DatabaseSync(f); assert.equal(db.prepare('SELECT count(*) n FROM site').get().n, 1); db.close();
  const z = Buffer.from(await (await a.c.raw('/api/sites/site1/wordpress?base=https://s.example')).arrayBuffer()), n = z.readUInt16LE(26), len = z.readUInt32LE(18), php = zlib.inflateRawSync(z.subarray(30 + n, 30 + n + len)).toString(); assert.equal(z.subarray(30, 30 + n).toString(), 'geoinflow-lite/geoinflow-lite.php'); assert.match(php, /Plugin Name/); assert.ok(php.includes('https://s.example') && php.includes('site1') && !php.includes('__KEY__')); assert.equal(zlib.crc32(Buffer.from(php)), z.readUInt32LE(14));
});

test('删除站点会清空它的全部数据', async t => { const a = await serve(t); await a.c.send(view()); await until(async () => (await a.c.ok('r/overview?site=site1&r=today')).kpi.pv.v); await a.c.ok('sites/site1', 'DELETE'); for (const x of ['h_human', 'd_page', 'd_dim', 'site', 'goal']) assert.equal(a.store.get(`SELECT count(*) n FROM ${x}`).n, 0, x); assert.equal((await a.c.api('r/overview?site=site1')).status, 404); });

/** 对比字段与类型：原型里出现的字段，真实接口都要有 */
function diff(m, r, at, out) {
  if (m == null || r == null) { if (r === undefined) out.push(at + ' 缺少'); return; } if (Array.isArray(m)) { if (!Array.isArray(r)) return out.push(at + ' 应为数组'); if (m[0] == null || !r.length) return; if (typeof m[0] !== 'object') { if (typeof r.find(x => x != null) !== typeof m[0] && r.some(x => x != null)) out.push(at + '[] 类型不同'); return; } return Array.isArray(m[0]) ? diff(m[0], r[0], at + '[]', out) : diff(Object.assign({}, ...m), Object.assign({}, ...r), at + '[]', out); }
  if (typeof m !== typeof r) return out.push(`${at} 类型不同：${typeof m} / ${typeof r}`); if (typeof m === 'object') for (const k of Object.keys(m)) diff(m[k], r[k], at + '.' + k, out);
}
test('前后端契约：原型用到的字段，真实接口全部提供', async t => {
  const dir = tmp(t); { const a = bare(t); a.store.run('DELETE FROM site'); a.engine.loadSites(); await seedDemo(a, { days: 12 }); a.engine.stop(); a.store.close(); fs.cpSync(a.dir, dir, { recursive: true }); }
  const a = await start({ dir, port: 0, host: '127.0.0.1', password: '', publicUrl: 'https://stats.example.com', allowPrivate: true, offline: true, flushMs: 60 }); t.after(() => a.close()); await a.auth.setPassword(PW); const c = new Client(a.port), mock = mockApi(); await c.ok('login', 'POST', { password: PW }); const out = [];
  let vid; for (const r of (await c.ok('r/visits?site=demo&r=7d')).rows) if ((await c.ok('r/visit?site=demo&id=' + (vid = r.id))).timeline.some(x => x.props)) break;
  const bot = (await c.ok('r/crawlers?site=demo&r=7d')).bots[0].id;
  for (const p of ['me', 'sites', 'sites/summary', 'sites/demo', 'sites/demo/install', 'system', 'bots', 'account', 'audit?site=demo', 'r/issues?site=demo&r=7d&kind=404&path=/products/old-series', ...['live', 'overview', 'issues', 'realtime', 'sources', 'pages', 'audience', 'goals', 'retention', 'visits', 'crawlers', 'crawled', 'referrals', 'hits'].map(n => `r/${n}?site=demo&r=7d`), 'r/referralPages?site=demo&r=7d&platform=openai', 'r/page?site=demo&r=7d&path=/contact', `r/bot?site=demo&r=7d&bot=${bot}`, `r/visit?site=demo&id=${vid}`, 'r/options?site=demo&r=7d&dim=page']) diff(await mock(p), await c.ok(p), p.split('?')[0], out);
  assert.deepEqual(out, []);
});
