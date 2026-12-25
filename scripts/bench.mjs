// 性能测试：npm run bench -- [--scale 3] [--heap 0] [--seconds 6]
// 服务在独立进程中运行，这里只负责发请求和计时；数据写在临时目录，结束后删除
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { ROOT, parseArgs } from '../src/config.mjs';

process.removeAllListeners('warning');
const args = parseArgs(process.argv.slice(2)), scale = Number(args.scale || 3), heap = Number(args.heap || 0), secs = Number(args.seconds || 6), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gi-bench-')), port = 21000 + process.pid % 9000, PW = 'bench-only-pw', at = { host: '127.0.0.1', port };
const flags = ['--no-warnings', ...(heap ? [`--max-old-space-size=${heap}`] : [])], pct = (a, p) => a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : 0, r1 = x => Math.round(x * 10) / 10, MB = b => r1(b / 1048576), out = {};
const node = (code, env = {}) => execFileSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', code], { cwd: ROOT, env: { ...process.env, ...env, D: dir }, encoding: 'utf8', maxBuffer: 1e8 });
const size = d => fs.readdirSync(d, { withFileTypes: true }).reduce((n, f) => n + (f.isDirectory() ? size(path.join(d, f.name)) : fs.statSync(path.join(d, f.name)).size), 0);
const agent = new http.Agent({ keepAlive: true, maxSockets: 256 }); let cookie = '';
const req = (p, { method = 'GET', body, headers = {} } = {}) => new Promise((ok, no) => { const t = performance.now(), q = http.request({ ...at, agent, path: p, method, headers: { 'X-GI': '1', cookie, 'accept-encoding': 'gzip', ...headers, ...(typeof body === 'string' ? { 'content-length': Buffer.byteLength(body) } : {}) } }, r => { let n = 0; const c = []; r.on('data', x => { n += x.length; c.push(x); }); r.on('end', () => ok({ st: r.statusCode, ms: performance.now() - t, n, h: r.headers, text: () => Buffer.concat(c).toString() })); }); q.on('error', no); body?.pipe ? body.pipe(q) : q.end(body); });
let srv; const ps = () => {
  if (process.platform === 'linux') { // 精简版系统没有 ps 命令，直接读 /proc；CPU 时间的单位固定为 1/100 秒
    const s = fs.readFileSync(`/proc/${srv.pid}/stat`, 'utf8').split(') ')[1].split(' '), m = /VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${srv.pid}/status`, 'utf8'));
    return { rss: +m[1] * 1024, cpu: (+s[11] + +s[12]) / 100 };
  }
  const [rss, cpu] = execFileSync('ps', ['-o', 'rss=,time=', '-p', String(srv.pid)], { encoding: 'utf8' }).trim().split(/\s+/), t = cpu.split(':').map(Number); return { rss: +rss * 1024, cpu: t.reduce((a, b) => a * 60 + b, 0) }; };
let peak = 0; const watch = setInterval(() => { if (srv) try { peak = Math.max(peak, ps().rss); } catch { /* 已退出 */ } }, 200);
try {
  const seed = JSON.parse(node(`import { core } from './src/app.mjs'; import { seedDemo } from './src/demo.mjs'; const a = core({ dir: process.env.D, offline: true, flushMs: 1e6 }); await a.auth.setPassword('${PW}'); const r = await seedDemo(a, { days: 100, scale: ${scale} }); a.engine.stop(); const n = t => a.store.get('SELECT count(*) n FROM ' + t).n; console.log(JSON.stringify({ events: r.events, ms: r.ms })); a.store.close();`));
  out.records = seed.events; out.seedPerSec = Math.round(seed.events / seed.ms * 1000); out.disk = MB(size(dir));
  let t = performance.now(); srv = spawn(process.execPath, [...flags, 'geoinflow.mjs', 'start', '--data', dir, '--port', String(port), '--host', '127.0.0.1', '--offline'], { cwd: ROOT, stdio: 'ignore' }); for (;;) { try { if ((await req('/healthz')).st === 200) break; } catch { await new Promise(r => setTimeout(r, 15)); } } out.boot = Math.round(performance.now() - t);
  cookie = (await req('/api/login', { method: 'POST', body: JSON.stringify({ password: PW }) })).h['set-cookie'][0].split(';')[0]; await new Promise(r => setTimeout(r, 800)); out.idle = MB(ps().rss);

  const names = ['overview', 'sources', 'pages', 'audience', 'goals', 'retention', 'visits', 'crawlers', 'crawled', 'referrals', 'hits'], sets = { '7 天': 'r=7d', '30 天': 'r=30d', '12 个月': 'r=12m', '30 天 + 筛选': 'r=30d&f=channel~is~ai' }; out.reports = {};
  for (const [k, q] of Object.entries(sets)) { const cold = [], warm = []; let worst = ''; for (const n of names) { const a = await req(`/api/r/${n}?site=demo&${q}`), b = await req(`/api/r/${n}?site=demo&${q}`); if (a.st !== 200) throw new Error(n + ' ' + a.st + a.text()); if (a.ms >= Math.max(0, ...cold)) worst = n; cold.push(a.ms); warm.push(b.ms); } out.reports[k] = { p50: r1(pct(cold, .5)), max: r1(Math.max(...cold)), worst, cached: r1(pct(warm, .5)) }; }
  out.afterReports = MB(ps().rss);

  // 日常流量：每秒 100 次上报，持续 5 秒，相当于一天 860 万次
  { const s0 = ps(), l = []; for (let i = 0; i < 50; i++) { await Promise.all([Promise.all(Array.from({ length: 10 }, async (_, j) => l.push((await req('/e', { method: 'POST', headers: { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Version/18.5 Mobile/15E148 Safari/604.1', 'x-forwarded-for': `101.6.${i}.${j}` }, body: JSON.stringify({ s: 'demo', t: 'v', i: `d${i}_${j}`, u: 'https://qinghe-light.example/contact', r: '', n: '联系' }) })).ms))), new Promise(r => setTimeout(r, 100))]); } const s1 = ps(); out.steady = { p50: r1(pct(l, .5)), p99: r1(pct(l, .99)), cpu: r1((s1.cpu - s0.cpu) / 5 * 100), rss: MB(s1.rss) }; }

  // 压力采集：每个虚拟访客先发浏览、再发阅读时长；同时每 200 毫秒打开一次总览
  const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36', lat = [], ui = []; let seq = 0, bad = 0, go = true; const c0 = ps(), t0 = performance.now(), end = t0 + secs * 1000;
  const load = Array.from({ length: 64 }, async () => { while (performance.now() < end) { const i = ++seq, ip = `${20 + i % 60}.${i >> 8 & 255}.${i & 255}.${i % 250}`, h = { 'user-agent': UA, 'x-forwarded-for': ip }; for (const o of [{ t: 'v', i: 'c' + i, r: i % 3 ? 'https://www.baidu.com/' : 'https://chatgpt.com/', n: '页面', w: '1920x1080', l: 'zh-CN' }, { t: 'g', i: 'c' + i, e: 4, c: 60 }]) { const r = await req('/e', { method: 'POST', body: JSON.stringify({ s: 'demo', u: 'https://qinghe-light.example/guide/cri', ...o }), headers: h }); lat.push(r.ms); if (r.h['x-gi'] !== 'ok') bad++; } } });
  const look = (async () => { while (go) { ui.push((await req('/api/r/overview?site=demo&r=today')).ms); await new Promise(r => setTimeout(r, 200)); } })(); await Promise.all(load); go = false; await look; const took = (performance.now() - t0) / 1000, c1 = ps();
  out.ingest = { perSec: Math.round(lat.length / took), p50: r1(pct(lat, .5)), p99: r1(pct(lat, .99)), rejected: bad, cpu: r1((c1.cpu - c0.cpu) / took * 100), overviewP95: r1(pct(ui, .95)) };

  const f = path.join(dir, 'x.log'), N = 200000, B = ['GPTBot/1.4', 'ClaudeBot/1.0', 'bingbot/2.0'], w = fs.openSync(f, 'w'), base = Date.now() - 300 * 864e5; for (let i = 0, s = ''; i < N; i++) { const d = new Date(base + i * 400).toUTCString().split(' '); s += `66.249.${i % 200}.${i % 250} - - [${d[1]}/${d[2]}/${d[3]}:${d[4]} +0000] "GET /p/${i % 900} HTTP/1.1" ${i % 20 ? 200 : 404} 18${i % 900} "-" "${i % 5 < 3 ? `Mozilla/5.0 (compatible; ${B[i % 3]}; +https://example.com/bot)` : UA}"\n`; if (i % 5000 === 4999) { fs.writeSync(w, s); s = ''; } } fs.closeSync(w);
  t = performance.now(); const im = await req('/api/sites/demo/import?name=bench.log', { method: 'POST', body: fs.createReadStream(f) }); if (im.st !== 200) throw new Error(im.text()); out.import = { lines: N, mb: MB(fs.statSync(f).size), perSec: Math.round(N / (performance.now() - t) * 1000) }; fs.rmSync(f);
  await new Promise(r => setTimeout(r, 1500)); out.after = MB(ps().rss); out.peak = MB(peak); out.page = { js: 0, css: 0 }; const html = (await req('/', { headers: { 'accept-encoding': 'identity' } })).text(); for (const m of html.matchAll(/(?:src|href)="\.?\/?([^"]+\.(js|css)[^"]*)"/g)) out.page[m[2]] += r1((await req('/' + m[1])).n / 1024);
  out.env = { node: process.versions.node, cpu: os.cpus()[0].model, cores: os.cpus().length, heap: heap || '默认' }; console.log(JSON.stringify(out, null, 1));
} finally { clearInterval(watch); if (srv) { const x = new Promise(r => srv.once('exit', r)); srv.kill('SIGTERM'); await x; } agent.destroy(); fs.rmSync(dir, { recursive: true, force: true }); }
