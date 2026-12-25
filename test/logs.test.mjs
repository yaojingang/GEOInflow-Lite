import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { UA, assert, combined, serve, sleep, start, tmp, until } from './helper.mjs';

const run = promisify(execFile), now = Date.now(), L = (i, o = {}) => combined(now - 36e5 + i * 1000, { path: '/p' + (i % 7), ...o }) + '\n', many = (a, b, o) => Array.from({ length: b - a }, (_, i) => L(a + i, o)).join('');
const hits = async a => { a.engine.flush(); return (await a.c.ok('r/crawlers?site=site1&r=7d&_=' + Math.random())).kpi.hits.v; }, count = a => { a.engine.flush(); return a.store.get('SELECT sum(hits) n FROM h_bot').n || 0; };

test('本机日志：读入已有内容、持续追加、半行等待、改名轮转、清空重写', async t => {
  const a = await serve(t), f = path.join(tmp(t), 'access.log'); fs.writeFileSync(f, many(0, 50)); assert.match((await a.c.ok('sites/site1/logs', 'POST', { path: f })).message, /combined/); await until(() => count(a) === 50);
  const half = L(50); fs.appendFileSync(f, many(51, 60) + half.slice(0, 40)); await a.logs.tick(); assert.equal(count(a), 59); fs.appendFileSync(f, half.slice(40)); await a.logs.tick(); assert.equal(count(a), 60);
  fs.appendFileSync(f, many(60, 65)); fs.renameSync(f, f + '.1'); fs.writeFileSync(f, many(65, 70)); await a.logs.tick(); await a.logs.tick(); assert.equal(count(a), 70); // 轮转前未读完的 5 行也在
  fs.truncateSync(f, 0); await a.logs.tick(); fs.appendFileSync(f, many(70, 73)); await a.logs.tick(); assert.equal(count(a), 73);
  assert.equal((await a.c.api('sites/site1/logs', 'POST', { path: f })).status >= 400, true); assert.equal((await a.c.api('sites/site1/logs', 'POST', { path: '/no/such.log' })).status >= 400, true);
});

test('停机期间的日志在重启后补读，且不重复；停机时发生轮转也能接上', async t => {
  const dir = tmp(t), f = path.join(tmp(t), 'access.log'); fs.writeFileSync(f, many(0, 30)); let a = await serve(t, { dir }); await a.c.ok('sites/site1/logs', 'POST', { path: f }); await until(() => count(a) === 30); await a.close();
  fs.appendFileSync(f, many(30, 40)); a = await serve(t, { dir }); await until(() => count(a) >= 40); await a.logs.tick(); assert.equal(count(a), 40); await a.close();
  fs.appendFileSync(f, many(40, 45)); fs.renameSync(f, f + '.1'); fs.writeFileSync(f, many(45, 50)); a = await serve(t, { dir }); await until(() => count(a) >= 50); assert.equal(count(a), 50);
});

test('上传历史日志：支持 gzip，与已统计时段重叠的部分自动跳过', async t => {
  const a = await serve(t), up = async (n, b) => { const r = await a.c.raw('/api/sites/site1/import?name=' + n, { method: 'POST', body: b, headers: { 'X-GI': '1' } }); return { status: r.status, j: await r.json() }; };
  let r = await up('a.log.gz', zlib.gzipSync(many(0, 100))); assert.deepEqual([r.j.lines, r.j.bots, r.j.skipped], [100, 100, 0]); r = await up('b.log', Buffer.from(many(50, 150))); assert.equal(r.j.skipped, 50); assert.equal(await hits(a), 150);
  r = await up('bad.txt', Buffer.from('hello\nworld\n')); assert.equal(r.status >= 400, true); assert.match(r.j.error, /没有识别出/); assert.equal(await hits(a), 150);
});

test('其他域名的日志行不计入；经过反向代理时取真实 IP', async t => {
  const a = await serve(t); const j = o => JSON.stringify({ time_iso8601: new Date(now - 1000).toISOString(), request: 'GET /x HTTP/1.1', status: 200, http_user_agent: UA.gpt, remote_addr: '10.0.0.2', ...o }) + '\n', r = await a.c.raw('/api/sites/site1/import?name=x', { method: 'POST', body: j({ host: 'other.example' }) + j({ host: 'www.shop.example', http_x_forwarded_for: '203.0.113.9, 10.0.0.2' }), headers: { 'X-GI': '1' } }); assert.equal((await r.json()).otherHost, 1);
  assert.deepEqual((await a.c.ok('r/hits?site=site1&r=7d')).rows.map(x => x.ip), ['203.0.113.9']);
});

test('用日志统计人类访问：开启后计入，机器人与资源除外', async t => {
  const a = await serve(t, { opt: { humanFromLog: true } }), b = [L(1, { ua: UA.chrome, path: '/', ip: '203.0.113.5', ref: 'https://www.baidu.com/' }), L(2, { ua: UA.chrome, path: '/a.css', ip: '203.0.113.5' }), L(3, { ua: UA.chrome, path: '/b', ip: '203.0.113.5', ref: 'https://shop.example/' }), L(4)].join('');
  await a.c.raw('/api/sites/site1/import?name=h', { method: 'POST', body: b, headers: { 'X-GI': '1' } }); const o = await a.c.ok('r/overview?site=site1&r=7d'); assert.deepEqual([o.kpi.uv.v, o.kpi.pv.v, o.kpi.visits.v, o.kpi.ai.v], [1, 2, 1, 1]); assert.equal((await a.c.send({ s: 'site1', t: 'v', u: 'https://shop.example/' })).headers.get('x-gi'), 'log');
});

test('远程传送：重复发送与错位偏移不会重复计数，密钥错误被拒绝', async t => {
  const a = await serve(t), u = o => `/log?k=gi_key_site1&n=web1&i=7${o}`, buf = Buffer.from(many(0, 20)), P = (o, b) => a.c.raw(u('&o=' + o), { method: 'POST', body: b }).then(r => r.text()); assert.equal(await (await a.c.raw(u(''))).text(), '0'); assert.equal(await P(0, buf), String(buf.length)); assert.equal(await P(0, buf), String(buf.length)); assert.equal(await P(5, buf), String(buf.length)); assert.equal(count(a), 20);
  assert.equal((await a.c.raw('/log?k=nope&n=x&i=1')).status, 403); assert.equal((await a.c.raw('/b?k=nope', { method: 'POST', body: [] })).status, 403);
});

const noCurl = await promisify(execFile)('curl', ['--version']).then(() => false, () => '这台机器没有 curl');
test('传送脚本 agent.sh：真实执行一次，断开后续传，轮转后补齐', { skip: noCurl }, async t => {
  const a = await serve(t), d = tmp(t), f = path.join(d, 'access.log'), sh = path.join(d, 'agent.sh'); fs.writeFileSync(sh, await (await a.c.raw('/agent.sh')).text()); assert.ok(fs.readFileSync(sh, 'utf8').includes(a.c.at)); const args = ['--key', 'gi_key_site1', '--log', f, '--name', 'web1'];
  fs.writeFileSync(f, many(0, 3000)); await run('/bin/sh', [sh, '--once', ...args]); assert.equal(count(a), 3000); await run('/bin/sh', [sh, '--once', ...args]); assert.equal(count(a), 3000); fs.appendFileSync(f, many(3000, 3010)); await run('/bin/sh', [sh, '--once', ...args]); assert.equal(count(a), 3010);
  await assert.rejects(run('/bin/sh', [sh, '--key', 'bad', '--log', f])); await assert.rejects(run('/bin/sh', [sh, '--key', 'x; touch /tmp/x', '--log', f]));
  const p = spawn('/bin/sh', [sh, '--run', ...args], { stdio: 'ignore' }); t.after(() => p.kill()); await sleep(1200); fs.appendFileSync(f, many(3010, 3015)); fs.renameSync(f, f + '.1'); fs.writeFileSync(f, many(3015, 3020)); await until(() => count(a) === 3020, 15000);
});

test('Worker 代码：目录里的每个 AI 标识都会上报，普通访客不上报，页面响应原样返回', async t => {
  const a = await serve(t), code = (await a.c.ok('sites/site1/install')).worker.replaceAll('{{BASE}}', a.c.at), real = globalThis.fetch, sent = []; t.after(() => { globalThis.fetch = real; }); const mod = (await import('data:text/javascript,' + encodeURIComponent(code))).default; globalThis.fetch = (u, o) => { if (typeof u === 'string' && u.includes('/b?')) { const p = real(u, o); sent.push(p); return p; } return Promise.resolve(new Response('页面', { status: 200 })); };
  const go = async ua => { const w = [], r = await mod.fetch(new Request('https://shop.example/x?a=1', { headers: { 'user-agent': ua, 'cf-connecting-ip': '203.0.113.9' } }), {}, { waitUntil: p => w.push(p) }); assert.equal(await r.text(), '页面'); await Promise.all(w); return w.length; };
  const ai = a.engine.catalog.bots.filter(b => b.ai && b.ua); for (const b of ai) assert.equal(await go(`Mozilla/5.0 (compatible; ${b.ua}/1.0)`), 1, b.name); for (const ua of [UA.chrome, UA.iphone]) assert.equal(await go(ua), 0); for (const p of sent) assert.ok((await p).ok); globalThis.fetch = real; assert.equal(count(a), ai.length);
});

test('批量上报：Cloudflare Worker 与程序接入', async t => {
  const a = await serve(t), r = await a.c.raw('/b?k=gi_key_site1&n=worker', { method: 'POST', body: [{ ts: now, host: 'shop.example', ip: '203.0.113.9', method: 'GET', path: '/w', status: 200, ua: UA.gpt }, { path: '', status: 0 }, 'x'] }); assert.ok(r.ok); assert.equal(count(a), 1);
  await a.c.raw('/b?k=gi_key_site1', { method: 'POST', body: { ts: now, path: '/op', status: 200, ua: UA.chrome, sig: '"https://chatgpt.com"' } }); assert.equal(count(a), 2); // 带签名头的 AI 代理使用普通浏览器标识
});
