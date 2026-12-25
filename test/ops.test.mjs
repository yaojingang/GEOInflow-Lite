import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { Client, PW, UA, addSite, assert, bare, combined, serve, sleep, start, tables, tmp, until } from './helper.mjs';
import { lock } from '../src/app.mjs';
import { base, safeFetch } from '../src/audit.mjs';
import { ROOT } from '../src/config.mjs';
import { listRaw } from '../src/db.mjs';
import { dayKey, monthOf } from '../src/util.mjs';

test('进程被强制结束：重启后汇总与明细一致，日志不丢不重', async t => {
  const dir = tmp(t), f = path.join(tmp(t), 'a.log'), now = Date.now(); { const a = bare(t); a.auth.setPassword(PW); await sleep(150); a.engine.stop(); a.store.close(); fs.cpSync(a.dir, dir, { recursive: true }); } fs.writeFileSync(f, ''); const port = 20000 + Math.floor(Math.random() * 20000);
  const env = { ...process.env, GI_FLUSH_MS: '40', GI_OFFLINE: '1' }, boot = async () => { const p = spawn(process.execPath, [path.join(ROOT, 'geoinflow.mjs'), 'start', '--port', String(port), '--host', '127.0.0.1', '--data', dir], { env, stdio: 'ignore' }); await until(() => fetch(`http://127.0.0.1:${port}/healthz`).then(r => r.ok).catch(() => false)); return p; };
  let p = await boot(); t.after(() => p.kill('SIGKILL')); const c = new Client(port); await c.ok('login', 'POST', { password: PW }); await c.ok('sites/site1/logs', 'POST', { path: f }); let n = 0;
  for (let round = 0; round < 4; round++) { for (let i = 0; i < 12; i++) { fs.appendFileSync(f, Array.from({ length: 400 }, () => combined(now - 6e5 + n++ * 10, { path: '/p' + n % 50, st: n % 9 ? 200 : 404 }) + '\n').join('')); await sleep(25); } await sleep(200 + round * 37); const dead = new Promise(r => p.once('exit', r)); p.kill('SIGKILL'); await dead; p = await boot(); }
  const got = await until(async () => { const r = await c.ok('r/crawlers?site=site1&r=7d&_=' + Math.random()); return r.kpi.hits.v >= n && r.kpi.hits.v; }, 15000); assert.equal(got, n); const dead = new Promise(r => p.once('exit', r)); p.kill('SIGTERM'); await dead;
  const a = bare(t); a.store.close(); const { core } = await import('../src/app.mjs'), b = core({ dir, offline: true, flushMs: 1e6 }); t.after(() => b.store.close()); const list = ['h_bot', 'd_bpage', 'd_bstat', 'd_berr'], x = tables(b.store, list); b.engine.rebuild(b.engine.byPid.get('site1'), dayKey(now - 864e5, 'Asia/Shanghai'), dayKey(now, 'Asia/Shanghai')); const y = tables(b.store, list); for (const k of list) assert.deepEqual(y[k].map(String).sort(), x[k].map(String).sort(), k);
});

test('冷热分离：到期明细压缩归档，报表数字不变，可临时恢复', async t => {
  const a = await serve(t), old = Date.now() - 150 * 864e5, b = a.engine.catalog.match(UA.gpt); for (let i = 0; i < 500; i++) a.engine.hit(a.site, { ts: old + i * 1000, ip: '203.0.113.9', ua: UA.gpt, bot: b, path: '/p' + i % 9, status: 200, bytes: 1 }); a.engine.hit(a.site, { ts: Date.now(), ip: '203.0.113.9', ua: UA.gpt, bot: b, path: '/now', status: 200, bytes: 1 }); a.engine.flush();
  const m = monthOf(old), total = async () => (await a.c.ok('r/crawlers?site=site1&r=12m&_=' + Math.random())).kpi.hits.v; assert.ok(listRaw(a.dir).includes(m)); assert.equal(await total(), 501); await a.maintainer.rotate(Date.now()); assert.ok(!listRaw(a.dir).includes(m)); assert.equal(a.maintainer.archives()[0].name, 'raw-' + m); assert.equal(await total(), 501); // 汇总仍在
  await a.c.ok('system/restore', 'POST', { name: 'raw-' + m }); assert.ok(listRaw(a.dir).includes(m)); const n = a.store.get(`SELECT count(*) n FROM ${a.store.src('hit', old - 864e5, old + 864e5)}`).n; assert.equal(n, 500); await a.maintainer.rotate(Date.now()); assert.ok(listRaw(a.dir).includes(m)); await a.maintainer.rotate(Date.now() + 8 * 864e5); assert.ok(!listRaw(a.dir).includes(m)); assert.equal((await a.c.api('system/restore', 'POST', { name: '../../etc/passwd' })).status, 400);
  await a.maintainer.rotate(Date.now() + 500 * 864e5); assert.equal(a.maintainer.archives().some(x => x.name === 'raw-' + m), false); // 超过归档期删除
});

test('数据目录没有写权限时说明原因与处理方法', { skip: process.getuid?.() === 0 || process.platform === 'win32' }, t => {
  const d = path.join(tmp(t), 'ro'); fs.mkdirSync(d, { mode: 0o500 }); assert.throws(() => lock(d), /没有权限写入数据目录.*chown -R \d+/); assert.throws(() => lock(path.join(d, 'data')), /没有权限写入/);
});

test('同一数据目录不能被两个进程同时使用；被占用的一方退出后立即可用', async t => {
  const a = await serve(t), f = path.join(tmp(t), 'x.log'); fs.writeFileSync(f, combined(Date.now() - 6e4) + '\n'); const cfg = { dir: a.dir, port: 0, host: '127.0.0.1', publicUrl: '', offline: true, flushMs: 100 };
  const imp = () => new Promise(r => execFile(process.execPath, ['--no-warnings', path.join(ROOT, 'geoinflow.mjs'), 'import', f, '--site', 'site1', '--data', a.dir], (e, out, err) => r({ code: e?.code || 0, out: out + err })));
  await assert.rejects(start(cfg), /正在被另一个进程使用/); const x = await imp(); assert.equal(x.code, 1); assert.match(x.out, /正在被另一个进程使用/); await a.close(); const y = await imp(); assert.equal(y.code, 0, y.out); assert.match(y.out, /读取 1 行/);
});

test('查询线程异常退出后自动恢复', async t => { const a = await serve(t); await a.query.w.terminate(); await sleep(900); assert.equal((await a.c.api('r/overview?site=site1&r=30d')).status, 200); });

const web = (t, map) => new Promise(ok => { const s = http.createServer((q, r) => { const x = map[q.url.split('?')[0]]; if (!x) { r.writeHead(404); return r.end('404'); } if (x.to) { r.writeHead(302, { location: x.to }); return r.end(); } r.writeHead(x.st || 200, { 'content-type': x.type || 'text/html' }); r.end(x.body); }).listen(0, '127.0.0.1', () => ok(s.address().port)); t.after(() => s.close()); });
test('站点体检：读取真实站点的 robots.txt、站点地图与首页', async t => {
  const map = {}, port = await web(t, map), o = `http://localhost:${port}`; Object.assign(map, { '/': { body: '<title>首页</title><div id="root"></div><script>1</script>' }, '/robots.txt': { type: 'text/plain', body: `User-agent: PerplexityBot\nDisallow: /\n\nUser-agent: GPTBot\nDisallow: /private\n\nSitemap: ${o}/sm.xml` }, '/sm.xml': { body: `<sitemapindex><sitemap><loc>${o}/s1.xml</loc></sitemap></sitemapindex>` }, '/s1.xml': { body: `<urlset><url><loc>${o}/a</loc></url><url><loc>${o}/b</loc></url><url><loc>https://other.example/c</loc></url></urlset>` } });
  const a = await serve(t, { domain: 'localhost' }); a.store.run('UPDATE site SET domain=?', `localhost:${port}`); a.engine.loadSites(); a.engine.byPid.get('site1').domains.splice(0, 9, 'localhost'); const b = a.engine.catalog.match(UA.gpt); for (const p of ['/a', '/private/x']) a.engine.hit(a.engine.byPid.get('site1'), { ts: Date.now(), ip: '203.0.113.9', ua: UA.gpt, bot: b, path: p, status: 200, bytes: 1 });
  const r = await a.c.ok('audit?site=site1', 'POST', {}), T = r.items.map(i => i.level + ' ' + i.title).join('\n'); assert.match(T, /bad robots\.txt 拒绝了 PerplexityBot/); assert.match(T, /bad 首页正文依赖脚本/); assert.match(T, /ok 站点地图可访问/); assert.match(T, /info 没有 llms\.txt/); assert.equal(r.robots.find(x => x.name === 'PerplexityBot').allowed, false); for (const i of r.items) assert.doesNotMatch(i.detail || '', /。$/);
  const w = await a.c.ok('r/crawled?site=site1&r=7d'); assert.deepEqual(w.never.map(x => x.path ?? x), ['/b']);
});
test('网站打不开时，体检与站点地图给出具体原因', async t => { const a = await serve(t, { domain: 'localhost' }); a.store.run('UPDATE site SET domain=?', 'localhost:1'); a.engine.loadSites(); for (const p of ['audit?site=site1', 'sites/site1/sitemap']) { const r = await a.c.api(p, 'POST', {}); assert.equal(r.status, 422); assert.match(r.j.error, /域名|连接失败/); } });
test('体检只访问站点自己的域名，拒绝内网地址与跳转到外站', async t => {
  await assert.rejects(safeFetch('http://127.0.0.1/', ['127.0.0.1']), /内网/); await assert.rejects(safeFetch('http://localhost/', ['localhost']), /内网/); await assert.rejects(safeFetch('http://169.254.169.254/latest', ['169.254.169.254']), /内网/); await assert.rejects(safeFetch('file:///etc/passwd', ['']), /./);
  const map = {}, port = await web(t, map); map['/'] = { to: 'http://127.0.0.1:' + port + '/x' }; await assert.rejects(safeFetch(`http://localhost:${port}/`, ['localhost'], { allowPrivate: true }), /其他域名/); await assert.rejects(base({ domain: 'localhost:1', domains: ['localhost'] }, { allowPrivate: true }), /连接失败/);
});
