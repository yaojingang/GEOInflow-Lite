// 测试公用：临时数据目录、真实 HTTP 服务、带 Cookie 的客户端
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../src/config.mjs';

const emit = process.emitWarning; process.emitWarning = (w, ...a) => { if (!/SQLite is an experimental/.test(String(w?.message || w))) emit.call(process, w, ...a); };
const { core, start } = await import('../src/app.mjs');
console.log = () => {}; // 服务日志不混入测试报告

export const UA = {
  chrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  gpt: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.4; +https://openai.com/gptbot)',
  claude: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)'
};
export const PW = 'local-test-only', sleep = ms => new Promise(r => setTimeout(r, ms));
export const tmp = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gi-test-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
export async function until(f, ms = 8000) { const end = Date.now() + ms; for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) assert.fail('等待超时：' + f); await sleep(40); } }

/** 只有存储与引擎，不开端口 */
export function bare(t, { domain = 'shop.example', opt = {}, tz = 'Asia/Shanghai' } = {}) {
  const dir = tmp(t), a = core({ dir, offline: true, flushMs: 1e6 }); addSite(a, { domain, opt, tz });
  t.after(() => { try { a.store.close(); } catch { /* 已关闭 */ } }); return Object.assign(a, { dir, site: a.engine.byPid.get('site1') });
}
export function addSite(a, { pid = 'site1', domain, opt = {}, tz = 'Asia/Shanghai' }) { a.store.run('INSERT INTO site(pid,name,domain,timezone,key,opt,created) VALUES(?,?,?,?,?,?,?)', pid, '测试站', domain, tz, 'gi_key_' + pid, JSON.stringify(opt), Date.now()); a.engine.loadSites(); }

export class Client {
  constructor(port) { this.at = `http://127.0.0.1:${port}`; this.cookie = ''; }
  async raw(p, { method = 'GET', body, headers = {} } = {}) {
    const r = await fetch(this.at + p, { method, redirect: 'manual', headers: { ...(this.cookie ? { cookie: this.cookie } : {}), ...headers }, body: body === undefined ? undefined : typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) this.cookie = /Max-Age=0/.test(c) ? '' : c.split(';')[0]; return r;
  }
  async api(p, method = 'GET', body, headers = {}) { const r = await this.raw('/api/' + p, { method, body, headers: { 'X-GI': '1', ...headers } }); const j = await r.json().catch(() => null); return { status: r.status, j }; }
  async ok(p, method, body) { const r = await this.api(p, method, body); assert.equal(r.status, 200, `${method || 'GET'} ${p} → ${r.status} ${JSON.stringify(r.j)}`); return r.j; }
  /** 像网页脚本一样上报 */
  send(o, headers = {}) { return this.raw('/e', { method: 'POST', body: o, headers: { 'user-agent': UA.chrome, 'content-type': 'text/plain', ...headers } }); }
}
/** 完整服务；ready 时已设置密码并登录 */
export async function serve(t, { ready = true, domain = 'shop.example', opt = {}, dir, ...cfg } = {}) {
  dir ||= tmp(t); const a = await start({ dir, port: 0, host: '127.0.0.1', password: '', publicUrl: '', allowPrivate: true, offline: true, flushMs: 60, ...cfg }); t.after(() => a.close());
  const c = new Client(a.port); if (ready) { if (!a.auth.ready) await a.auth.setPassword(PW); if (!a.engine.byPid.size) addSite(a, { domain, opt }); await c.ok('login', 'POST', { password: PW }); }
  return Object.assign(a, { dir, c, site: a.engine.byPid.get('site1') });
}
export const tables = (s, list) => Object.fromEntries(list.map(t => [t, s.all(`SELECT * FROM ${t}`).map(r => Object.values(r))]));

/** 载入原型的模拟接口，作为前后端契约 */
export function mockApi() {
  const w = { GI: {} }; w.window = w; const ctx = vm.createContext({ window: w, structuredClone, setTimeout: f => f(), URLSearchParams, Date, Math, Promise });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'prototype/mock.js'), 'utf8'), ctx); return p => w.GI.mock('GET', p);
}
export const combined = (ts, { ip = '66.249.66.1', path: p = '/', st = 200, ua = UA.gpt, ref = '-', bytes = 1234 } = {}) => {
  const d = new Date(ts), z = n => String(n).padStart(2, '0'); return `${ip} - - [${z(d.getUTCDate())}/${'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[d.getUTCMonth()]}/${d.getUTCFullYear()}:${z(d.getUTCHours())}:${z(d.getUTCMinutes())}:${z(d.getUTCSeconds())} +0000] "GET ${p} HTTP/1.1" ${st} ${bytes} "${ref}" "${ua}"`;
};
export { assert, core, start };
