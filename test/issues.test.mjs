import test from 'node:test';
import { addSite, assert, Client, combined, serve, UA } from './helper.mjs';
import { dayKey, dayStart, monthOf } from '../src/util.mjs';

const endpoint = 'r/issues?site=site1&r=7d';
const send = async (a, rows, site = 'site1') => {
  const r = await a.c.raw('/b?k=gi_key_' + site, { method: 'POST', body: rows });
  assert.equal(r.status, 200);
};

test('页面异常独立统计真实日志，按类型去重，保留来源路径并去掉敏感字段', async t => {
  const a = await serve(t, { opt: { keepQuery: ['id'], exclude: ['/private/*'] } });
  const ts = Date.now() - 60000;
  const lines = [
    combined(ts, { path: '/gone?id=1&token=secret', st: 404, ua: UA.chrome, ref: 'https://shop.example/links?session=secret' }) + ' 4.200',
    combined(ts + 1000, { path: '/gone?id=1', st: 404 }),
    combined(ts + 2000, { path: '/gone?id=1', st: 408, ua: 'curl/8' }),
    combined(ts + 3000, { path: '/gone?id=1', st: 504 }) + ' 7.000',
    combined(ts + 4000, { path: '/gone?id=1', st: 524, ua: UA.chrome }),
    combined(ts, { path: '/slow', ua: UA.chrome }) + ' 3.000',
    JSON.stringify({ ts, request_uri: '/slow', status: 200, request_time: 10.5, ua: UA.gpt }),
    combined(ts, { path: '/fast' }) + ' 2.999', combined(ts, { path: '/unknown' }),
    ...['/private/foo', '/style.css', '/robots.txt'].map(path => combined(ts, { path, ua: UA.chrome, st: 404 })),
    JSON.stringify({ ts, request_uri: '/foreign', host: 'another.example', status: 404, ua: UA.chrome }),
    JSON.stringify({ ts, request_uri: '/opt-out', http_dnt: 1, status: 404, ua: UA.chrome })
  ];
  const response = await a.c.raw('/api/sites/site1/import?name=access', { method: 'POST', body: lines.join('\n') + '\n', headers: { 'X-GI': '1' } });
  assert.equal(response.status, 200);
  const list = await a.c.ok(endpoint);
  assert.deepEqual(list.rows.map(r => [r.kind, r.path, r.n]), [['timeout', '/gone?id=1', 3], ['404', '/gone?id=1', 2], ['slow', '/slow', 2]]);
  const detail = await a.c.ok(endpoint + '&kind=404&path=' + encodeURIComponent('/gone?id=1'));
  assert.deepEqual(detail.rows.map(r => [r.who, r.status, r.ms, r.ref]), [['GPTBot', 404, null, ''], ['浏览器', 404, 4200, 'shop.example/links']]);
  assert.doesNotMatch(JSON.stringify([list, detail]), /secret|66\.249|Mozilla/);
  assert.deepEqual((await a.c.ok(endpoint + '&kind=slow&path=/slow')).rows.map(r => r.ms).sort((x, y) => x - y), [3000, 10500]);
  assert.deepEqual((await a.c.ok(endpoint + '&kind=timeout&path=%2Fgone%3Fid%3D1')).rows.map(r => r.status), [524, 504, 408]);
  assert.equal((await a.c.ok('r/overview?site=site1&r=7d')).kpi.pv.v, 0);
  assert.equal((await a.c.ok('r/hits?site=site1&r=7d')).rows.length, 5);
});

test('异常页和逐次请求都可翻页，保留时间、路径条件和站点边界', async t => {
  const a = await serve(t, { opt: { humanFromLog: true } });
  addSite(a, { pid: 'site2', domain: 'other.example' });
  const ts = dayStart(dayKey(Date.now(), a.site.tz), a.site.tz) - 1000;
  const row = (path, ms) => ({ ts, path, ua: UA.chrome, status: 404, ms });
  await send(a, [row('/other', 1)], 'site2');
  await send(a, [...Array.from({ length: 207 }, (_, i) => row('/doc/' + i, i)),
    ...Array.from({ length: 11 }, (_, i) => row('/top', i)),
    { ...row('/old', 0), ts: ts - 864e5 }, { ...row('/slow', 5000), status: 200 }]);
  const q = 'r/issues?site=site1&r=yesterday', list = await a.c.ok(q);
  assert.deepEqual([list.total, list.pages, list.rows.length, list.rows[0].path, list.rows[0].n], [209, 42, 5, '/top', 11]);
  const last = await a.c.ok(q + '&page=42');
  assert.equal(last.rows.length, 4);
  assert.equal((await a.c.ok(q + '&f=page~has~/doc/&kind=404')).total, 207);
  assert.equal((await a.c.ok(q + '&f=page~not~/top')).total, 208);
  assert.equal((await a.c.ok(q + '&f=page~is~/top')).total, 1);
  const d = q + '&kind=404&path=/top', first = await a.c.ok(d);
  await send(a, [row('/top', 100)]);
  const second = await a.c.ok(d + '&page=2&snapshot=' + first.snapshot);
  assert.deepEqual([...first.rows, ...second.rows].map(x => x.ms), [10,9,8,7,6,5,4,3,2,1,0]);
  for (const bad of ['page=-1', 'page=0.1', 'kind=wrong', 'path=/top', 'snapshot=-2']) assert.equal((await a.c.api(q + '&' + bad)).status, 400);
  assert.equal((await a.c.ok('r/overview?site=site1&r=yesterday')).kpi.pv.v, 1);
  await a.c.ok('sites/site1', 'PUT', { share: true });
  const { share } = await a.c.ok('sites/site1');
  assert.equal((await new Client(a.port).api(d + '&share=' + share)).status, 403);
  a.engine.clear(a.site);
  assert.equal((await a.c.ok(q)).total, 0);
  assert.equal((await a.c.ok(q.replace('site1', 'site2'))).total, 1);
});

test('旧版分区可查已保留的爬虫异常，写入新记录和重启后不重复', async t => {
  const a = await serve(t), ts = Date.now() - 10000, m = monthOf(ts);
  await send(a, [{ ts, path: '/missing', ua: UA.gpt, status: 404 }, { ts, path: '/slow', ua: UA.gpt, status: 200, ms: 4000 }]);
  a.engine.flush();
  a.store.db.exec(`DROP TABLE r${m}.issue`);
  a.store.detach(m);
  assert.equal((await a.c.ok(endpoint)).total, 2);
  await send(a, [{ ts, path: '/missing', ua: UA.chrome, status: 404 }]);
  await a.close();
  const b = await serve(t, { dir: a.dir });
  assert.deepEqual((await b.c.ok(endpoint)).rows.map(r => [r.path, r.n]), [['/missing', 2], ['/slow', 1]]);
});

test('异常页区分子域和原始文件名，隐藏已排除的站内来源，快照仅跟随本站记录', async t => {
  const a = await serve(t, { opt: { exclude: ['/private/*'], keepQuery: ['id'] } });
  addSite(a, { pid: 'site2', domain: 'other.example' });
  const ts = Date.now() - 10000, base = { ts, ua: UA.chrome, status: 404, path: '/docs/' };
  await send(a, [
    { ...base, ref: 'https://shop.example/private/secret' }, { ...base, path: '/docs/index.html' },
    { ...base, host: 'news.shop.example', path: '/docs' },
    { ...base, path: '/foo%23bar?id=a%26b&token=secret', ref: 'https://name:password@external.example/contact?q=secret' }
  ]);
  const list = await a.c.ok(endpoint);
  const detail = url => a.c.ok(endpoint + '&kind=404&path=/docs&url=' + encodeURIComponent(url));
  const first = await detail('https://shop.example/docs/');
  assert.equal(first.rows[0].ref, '');
  assert.deepEqual(list.rows.map(r => r.url).sort(), ['https://news.shop.example/docs', 'https://shop.example/docs/', 'https://shop.example/docs/index.html', 'https://shop.example/foo%23bar?id=a%26b']);
  assert.equal(first.rows.length, 1);
  assert.equal((await detail('https://news.shop.example/docs')).rows.length, 1);
  assert.doesNotMatch(JSON.stringify(list), /secret|password/);
  await send(a, [base], 'site2');
  assert.equal((await a.c.ok(endpoint + '&c=0')).snapshot, list.snapshot);
});

test('日志里的毫秒字段和带引号的请求耗时都能识别慢请求', async t => {
  const a = await serve(t), ts = Date.now() - 1000;
  const body = [combined(ts, { path: '/quoted' }) + ' rt="3.004"',
    JSON.stringify({ ts, status: 200, ms: 3201, path: '/ms', ua: UA.chrome }),
    JSON.stringify({ ts, status: 200, duration_ms: 2999, path: '/fast', ua: UA.chrome })].join('\n') + '\n';
  const r = await a.c.raw('/log?k=gi_key_site1&n=timed&i=77&o=0', { method: 'POST', body });
  assert.equal(r.status, 200);
  const list = await a.c.ok(endpoint + '&kind=slow');
  assert.deepEqual(list.rows.map(r => r.path).sort(), ['/ms', '/quoted']);
});

test('跨过站点午夜仍能展开原来的今天，九个在线月份都能查询', async t => {
  const a = await serve(t), midnight = dayStart(dayKey(Date.now(), a.site.tz), a.site.tz);
  const yesterday = midnight - 60000, date = new Date(yesterday);
  await send(a, Array.from({ length: 9 }, (_, i) => ({
    ts: i ? Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - i, 14) : yesterday,
    path: '/p' + i, status: 404, ua: UA.chrome
  })));
  const today = 'r/issues?site=site1&r=today&asOf=' + (midnight - 1);
  const list = await a.c.ok(today);
  assert.equal(list.total, 1);
  const detail = await a.c.ok(today + '&kind=404&path=/p0&snapshot=' + list.snapshot);
  assert.equal(detail.rows[0].ts, yesterday);
  const q = 'r/issues?site=site1&r=12m';
  assert.equal((await a.c.ok(q)).total, 9);
  assert.deepEqual((await a.c.ok(q + '&page=2')).rows.map(x => x.path), ['/p5', '/p6', '/p7', '/p8']);
  assert.equal((await a.c.ok('r/overview?site=site1&r=7d&f=page~is~/p0')).kpi.pv.v, 0);
  assert.equal((await a.c.ok(q + '&kind=404&path=/p8')).rows.length, 1);
  assert.equal((await a.c.ok('r/overview?site=site1&r=7d&f=page~is~/p1')).kpi.pv.v, 0);
});
