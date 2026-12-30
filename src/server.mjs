// HTTP 服务：上报接口、管理接口与后台页面
import fs from 'node:fs';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { bundle, tracker } from './assets.mjs';
import { audit, base, robotsTable, safeFetch, readRobots, readSitemap } from './audit.mjs';
import { AI_PURPOSES, COLLECTED_AT } from './catalog.mjs';
import { Collector, clientIp, edgeIp } from './collect.mjs';
import { ROOT, VERSION, warn } from './config.mjs';
import { ROLLUPS } from './db.mjs';
import { cleanIp } from './ip.mjs';
import { discover, documentFields, feed } from './logs.mjs';
import { parseRobots } from './robots.mjs';
import { REPORTS } from './report.mjs';
import { DEFAULT_OPT, splitDomains } from './site.mjs';
import { LRU, Limiter, clip, normPath, token, validTz } from './util.mjs';

const err = (status, m) => Object.assign(new Error(m), { status }), bad = m => err(400, m);
const SHARED = new Set(['overview', 'page', 'sources', 'pages', 'audience', 'goals', 'retention', 'options', 'crawlers', 'bot', 'crawled', 'referrals', 'referralPages']);
const SITE_ACTIONS = new Set(['titles', 'install', 'verify', 'sitemap', 'goals', 'funnels']);
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

export function readBody(req, max, inflate) {
  return new Promise((ok, no) => {
    let n = 0; const c = [], z = inflate && req.headers['content-encoding'] === 'gzip' ? req.pipe(zlib.createGunzip()) : req; if (+req.headers['content-length'] > max) { req.resume(); return no(err(413, '内容过大')); }
    z.on('data', b => { n += b.length; if (n > max) { no(err(413, '内容过大')); req.destroy(); } else c.push(b); }); z.on('end', () => ok(Buffer.concat(c))); z.on('error', () => no(bad('内容无法读取'))); req.on('error', no);
  });
}
const cookie = (req, k) => { for (const p of (req.headers.cookie || '').split(';')) { const i = p.indexOf('='); if (p.slice(0, i).trim() === k) return p.slice(i + 1).trim(); } return ''; };

export class Server {
  constructor(d) { Object.assign(this, d); this.ck = 'gi_' + crypto.createHash('sha256').update('cookie' + d.engine.secret).digest('hex').slice(0, 8); // Cookie 不区分端口：同一主机上的多个实例各用各的名字
    const files = d.cfg.files ?? bundle(); Object.defineProperty(this, 'files', { get: () => process.env.GI_DEV ? bundle() : files }); this.collector = new Collector(d.engine); this.apiLimit = new Limiter(20, 120); this.keyLimit = new Limiter(100, 2000); this.started = Date.now(); this.http = http.createServer({ requestTimeout: 6e5, headersTimeout: 2e4, keepAliveTimeout: 65e3 }, (q, s) => this.handle(q, s)); this.http.maxHeadersCount = 100; }
  listen() { return new Promise((ok, no) => { this.http.once('error', no); this.http.listen(this.cfg.port, this.cfg.host, () => ok(this.http.address())); }); }
  close() { return new Promise(r => { this.http.close(() => r()); this.http.closeIdleConnections(); setTimeout(() => this.http.closeAllConnections(), 1500).unref(); }); }

  send(req, res, status, body, type = 'application/json; charset=utf-8', head = {}) { const b = Buffer.isBuffer(body) ? body : Buffer.from(body); const h = { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', ...head }; if (b.length > 1400 && /\bgzip\b/.test(req.headers['accept-encoding'] || '') && !h['Content-Encoding']) { const z = zlib.gzipSync(b, { level: 4 }); res.writeHead(status, { ...h, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding', 'Content-Length': z.length }); return res.end(req.method === 'HEAD' ? undefined : z); } res.writeHead(status, { ...h, 'Content-Length': b.length }); res.end(req.method === 'HEAD' ? undefined : b); }
  json(req, res, o, status = 200) { this.send(req, res, status, JSON.stringify(o ?? {})); }
  asset(req, res, f, head = {}) {
    const e = req.headers['accept-encoding'] || '', [b, enc] = /\bbr\b/.test(e) ? [f.br, 'br'] : /\bgzip\b/.test(e) ? [f.gz, 'gzip'] : [f.body, ''], h = { 'Content-Type': f.type, ETag: f.etag, Vary: 'Accept-Encoding', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': f.immutable ? 'public, max-age=31536000, immutable' : 'no-cache', ...head }; if (req.headers['if-none-match'] === f.etag) { res.writeHead(304, h); return res.end(); }
    if (enc) h['Content-Encoding'] = enc; res.writeHead(200, { ...h, 'Content-Length': b.length }); res.end(req.method === 'HEAD' ? undefined : b);
  }

  async handle(req, res) {
    try {
      const u = new URL(req.url, 'http://x'), p = u.pathname.replace(/^\/+/, ''), M = req.method;
      if (p === 'e') return await this.collect(req, res);
      if (p === 't.js') { const s = this.engine.byPid.get(u.searchParams.get('s') || ''); return this.asset(req, res, tracker(s?.opt || DEFAULT_OPT), { 'Cache-Control': 'public, max-age=3600', 'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin' }); }
      if (p === 'log' || p === 'b') return await this.receive(req, res, p, u.searchParams);
      if (p.startsWith('api/')) return await this.api(req, res, p.slice(4), u.searchParams);
      if (M !== 'GET' && M !== 'HEAD') return this.send(req, res, 405, '不支持的请求方式', 'text/plain; charset=utf-8');
      if (p === 'healthz') { this.store.get('SELECT 1'); return this.send(req, res, 200, 'ok', 'text/plain'); } if (p === 'robots.txt') return this.send(req, res, 200, 'User-agent: *\nDisallow: /\n', 'text/plain');
      if (p === 'agent.sh') return this.send(req, res, 200, fs.readFileSync(path.join(ROOT, 'integrations/agent.sh'), 'utf8').replace('__BASE__', this.publicBase(req)), 'text/x-shellscript; charset=utf-8');
      const f = this.files.get(p === 'index.html' || p === 'favicon.ico' ? (p === 'favicon.ico' ? 'icon.svg' : '') : p); if (!f) return this.send(req, res, 404, '页面不存在', 'text/plain; charset=utf-8');
      return this.asset(req, res, f, p === '' || p === 'index.html' ? { 'Content-Security-Policy': CSP, 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY' } : {});
    } catch (e) { const st = e.status || 500; if (st >= 500 && st !== 503) warn(`${req.method} ${String(req.url).split('?')[0]}：${e.stack || e.message}`); if (!res.headersSent) this.json(req, res, { error: st >= 500 && !e.status ? '服务内部出错，请查看运行日志' : e.message }, st); else res.destroy(); }
  }
  /** 对外地址：优先使用配置，其次由请求推断；路径前缀由反向代理的 X-Forwarded-Prefix 提供 */
  publicBase(req) { if (this.cfg.publicUrl) return this.cfg.publicUrl; const h = req.headers, host = /^[\w.:[\]-]+$/.test(h['x-forwarded-host'] || '') ? h['x-forwarded-host'] : /^[\w.:[\]-]+$/.test(h.host || '') ? h.host : 'localhost'; return `${this.secure(req) ? 'https' : 'http'}://${host}${this.prefix(req)}`; }
  prefix(req) { if (this.cfg.publicUrl) return new URL(this.cfg.publicUrl).pathname.replace(/\/+$/, ''); const p = req.headers['x-forwarded-prefix'] || ''; return /^\/[\w/-]*$/.test(p) ? p.replace(/\/+$/, '') : ''; }
  secure(req) { return this.cfg.publicUrl.startsWith('https:') || req.headers['x-forwarded-proto'] === 'https' || req.headers['x-forwarded-ssl'] === 'on'; }

  async collect(req, res) {
    const h = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', 'Cross-Origin-Resource-Policy': 'cross-origin' }; if (req.method === 'OPTIONS') { res.writeHead(204, h); return res.end(); } if (req.method !== 'POST') { res.writeHead(405, h); return res.end(); }
    const r = this.collector.accept(req, (await readBody(req, 16384)).toString('utf8')); res.writeHead(r === 'rate' ? 429 : 204, { ...h, 'X-GI': r }); res.end();
  }
  /** 日志接收：log = 远程脚本续传，b = Worker / 程序批量上报 */
  async receive(req, res, kind, q) {
    const site = this.engine.byKey.get(q.get('k') || ''); if (!site) throw err(403, '接收密钥不正确'); if (!this.keyLimit.ok(site.id)) throw err(429, '发送过于频繁'); const name = clip(q.get('n') || '远程日志', 200);
    if (kind === 'log') { const ino = clip(q.get('i') || '0', 40); if (req.method === 'GET') { const f = this.logs.remote(site, name); if (f.ino !== ino || q.get('reset') === '1') { f.ino = ino; f.off = 0; this.logs.commit(f); } return this.send(req, res, 200, String(f.off || 0), 'text/plain'); } const b = await readBody(req, 8e6, true); return this.send(req, res, 200, String(this.logs.push(site, name, ino, +q.get('o') || 0, b)), 'text/plain'); }
    if (req.method !== 'POST') throw err(405, '请使用 POST'); let a; try { a = JSON.parse((await readBody(req, 1e6, true)).toString('utf8')); } catch (e) { throw e.status ? e : bad('不是有效的 JSON'); } if (!Array.isArray(a)) a = [a]; const f = this.logs.remote(site, name), now = Date.now();
    for (const x of a.slice(0, 1000)) { if (!x || typeof x !== 'object') continue; f.lines++; const ts = Math.min(+x.ts || now, now), st = x.status | 0; if (!x.path || st < 100 || st > 599) { f.bad++; continue; } const sig = this.engine.catalog.bySignature(x.sig), r = { ...documentFields(x), host: String(x.host || '').replace(/:\d+$/, '').toLowerCase(), ip: cleanIp(x.ip), xff: String(x.xff || ''), ts, method: String(x.method || 'GET'), path: String(x.path), status: st, bytes: +x.bytes || 0, ua: clip(x.ua, 600), ref: clip(x.ref, 1000), ms: x.ms == null ? null : x.ms | 0 }; if (sig) this.engine.hit(site, { ...r, bot: sig }); else feed(this.engine, site, r); if (!f.since || ts < f.since) f.since = ts; if (!f.until || ts > f.until) f.until = ts; }
    f.format = 'json'; f.last = now; this.engine.lastSeen.set('l' + site.id, now); this.logs.commit(f); this.json(req, res, { ok: true });
  }

  /* —— 管理接口 —— */
  async api(req, res, p, q) {
    const M = req.method, E = this.engine, S = this.store, W = M !== 'GET' && M !== 'HEAD', out = o => this.json(req, res, o), ip = edgeIp(req);
    if (W && (req.headers['x-gi'] !== '1' || req.headers['sec-fetch-site'] === 'cross-site')) throw err(403, '请求来源不正确');
    const body = async () => { try { const b = await readBody(req, 65536); const o = b.length ? JSON.parse(b.toString('utf8')) : {}; if (!o || typeof o !== 'object') throw 0; return o; } catch (e) { throw e?.status ? e : bad('请求内容不正确'); } };
    const share = q.get('share'); let sess = null, shared = null, tok = false;
    if (share) { shared = [...E.sites.values()].find(s => s.share && s.share === share); if (!shared) throw err(404, '分享链接不存在或已关闭'); if (W) throw err(403, '只读分享不能修改数据'); if (!this.apiLimit.ok(ip)) throw err(429, '访问过于频繁'); }
    else { sess = this.auth.session(cookie(req, this.ck)); const b = /^Bearer (.+)$/.exec(req.headers.authorization || ''); if (!sess && b) { this.auth.guard(ip); if (!this.auth.bearer(b[1])) { this.auth.miss(ip); throw err(401, '令牌无效'); } if (W) throw err(403, '只读令牌不能修改数据'); if (!this.apiLimit.ok('tok')) throw err(429, '访问过于频繁'); tok = true; } }
    const login = t => { res.setHeader('Set-Cookie', `${this.ck}=${t}; Path=${this.prefix(req)}/; HttpOnly; SameSite=Lax; Max-Age=2592000${this.secure(req) ? '; Secure' : ''}`); }, pub = s => ({ pid: s.pid, name: s.name, domain: s.domains[0] || s.domain, timezone: s.tz });

    if (shared) { if (p === 'share') return out({ site: pub(shared) }); if (p.startsWith('r/')) return this.report(req, res, p.slice(2), shared, q, true); throw err(403, '分享链接不包含这项内容'); }
    if (p === 'me') return out(!this.auth.ready ? { setup: true, needCode: true } : sess ? { user: sess.username, role: sess.role, version: VERSION } : { user: null });
    if (p === 'setup' && M === 'POST') { if (this.auth.ready) throw err(409, '已经完成设置，请直接登录'); this.auth.guard(ip); const b = await body(); if (!this.auth.sameCode(b.code)) { this.auth.miss(ip); throw bad('安装码不正确，请查看启动服务时的终端输出，或数据目录里的 setup-code.txt'); } const v = this.siteInput(b); await this.auth.setPassword(b.password); S.setKv('setupCode', null); fs.rmSync(path.join(S.dir, 'setup-code.txt'), { force: true }); login(this.auth.open(req.headers['user-agent'])); return out({ pid: this.addSite(v) }); }
    if (p === 'login' && M === 'POST') { const b = await body(); login(await this.auth.login(b.password, ip, req.headers['user-agent'], b.username)); return out({}); }
    if (!sess && !tok) throw err(401, '请先登录'); if (tok && !(p.startsWith('r/') || p === 'sites' || p === 'sites/summary')) throw err(403, '只读令牌只能读取报表');
    if (p === 'logout' && M === 'POST') { this.auth.close(sess); res.setHeader('Set-Cookie', `${this.ck}=; Path=${this.prefix(req)}/; HttpOnly; SameSite=Lax; Max-Age=0`); return out({}); }
    const admin = sess?.role === 'admin';
    const forbidden = () => err(403, '此操作需要系统管理员权限');
    if (p === 'account') {
      const sessions = this.auth.list(sess);
      if (!admin) return out({ sessions });
      const t = S.kv('token');
      return out({ sessions, hasToken: !!t, tokenAt: t?.at || null });
    }
    if (p === 'password' && M === 'POST') { await this.auth.changePassword(sess, await body(), ip); return out({ ok: true }); }
    const sm = /^sessions\/(\d+)$/.exec(p);
    if (sm && M === 'DELETE') { this.auth.close(sess, +sm[1]); return out({ ok: true }); }

    // 只有系统管理员和全局只读令牌能访问全部站点。单站请求与列表共用授权范围。
    const allowed = admin || tok ? null : this.auth.sites(sess.userId);
    const visible = (scope = allowed) => [...E.sites.values()].filter(s => !scope || scope.has(s.pid));
    const ordered = sites => tok ? sites : this.auth.orderedSites(sess.userId, sites);
    const siteFor = pid => {
      if (allowed && !allowed.has(pid)) throw err(403, '没有此站点的访问权限');
      const site = E.byPid.get(pid);
      if (!site) throw err(404, '站点不存在');
      return site;
    };
    // 收取请求体、计算报表或抓取网站时，账号与站点都可能发生变化。
    const recheck = (...sites) => {
      if (!tok && !this.auth.session(cookie(req, this.ck))) throw err(401, '请重新登录');
      const current = allowed && this.auth.sites(sess.userId);
      for (const site of sites) {
        if (current && !current.has(site.pid)) throw err(403, '没有此站点的访问权限');
        if (E.byPid.get(site.pid)?.id !== site.id) throw err(404, '站点不存在');
      }
    };
    if (p.startsWith('r/')) return this.report(req, res, p.slice(2), siteFor(q.get('site')), q, false, recheck);
    if (p === 'account/site-order' && M === 'PUT') {
      const data = await body();
      recheck();
      const sites = visible(admin ? null : this.auth.sites(sess.userId));
      this.auth.saveSiteOrder(sess, data, sites);
      return out(ordered(sites).map(pub));
    }
    if (p === 'sites' && !W) return out(ordered(visible()).map(pub));
    if (p === 'sites/summary' && !W) {
      const sites = visible(), result = [];
      // 单次汇总也可能有 200 个站点，分批提交给报表线程，给其他请求留出队列空间。
      for (let i = 0; i < sites.length; i += 16) {
        const batch = sites.slice(i, i + 16);
        result.push(...await Promise.all(batch.map(async s => ({ ...pub(s), ...JSON.parse((await this.query.report('summary', s, 'r=7d&c=1')).body) }))));
      }
      recheck(...sites);
      return out(ordered(result));
    }
    if (p === 'audit') return out(await this.audit(siteFor(q.get('site')), M === 'POST', recheck));
    const m = /^sites\/([\w-]+)(?:\/(\w+)(?:\/(\d+))?)?$/.exec(p);
    if (m) {
      const s = siteFor(m[1]), act = m[2];
      if (!admin && (act ? !SITE_ACTIONS.has(act) : W && M !== 'PUT')) throw forbidden();
      const readSiteBody = async () => {
        const data = await body();
        recheck(s);
        if (!admin && !act && (data.share !== undefined || data.domain !== undefined)) throw forbidden();
        return data;
      };
      return this.siteApi(req, res, s, act, +m[3], q, { M, W, body: readSiteBody, out, admin, recheck });
    }

    if (!admin) throw forbidden();
    if (p === 'users' && !W) return out(this.auth.users());
    if (p === 'users' && M === 'POST') return out(await this.auth.saveUser(await body(), null, recheck));
    const user = /^users\/(\d+)$/.exec(p);
    if (user && M === 'PUT') return out(await this.auth.saveUser(await body(), +user[1], recheck));
    if (user && M === 'DELETE') { this.auth.deleteUser(+user[1]); return out({ ok: true }); }
    if (p === 'sites' && M === 'POST') return out({ pid: this.addSite(this.siteInput(await body())) });
    if (p === 'system') { if (M === 'PUT') { const b = await body(), n = { ...S.kv('settings', {}) }; if ([30, 60, 90, 180].includes(b.rawDays)) n.rawDays = b.rawDays; if ([0, 6, 12, 36].includes(b.archiveMonths)) n.archiveMonths = b.archiveMonths; if (typeof b.autoRanges === 'boolean') n.autoRanges = b.autoRanges; S.setKv('settings', n); return out({ ok: true }); } return out(this.system()); }
    if (p === 'system/refresh-ranges' && M === 'POST') { if (this.cfg.offline) throw bad('当前以离线方式运行'); const r = await this.verifier.refresh(); if (!r.ok) throw err(502, '全部更新失败，请检查服务器能否访问外网'); return out({ message: `已更新 ${r.ok} 份 IP 段${r.fail ? `，${r.fail} 份暂时无法访问，继续使用旧版本` : ''}` }); }
    if (p === 'system/restore' && M === 'POST') return out({ message: await this.maintainer.restore((await body()).name) });
    if (p === 'backup' && !W) { const f = await this.maintainer.backup(), st = fs.statSync(f), rm = () => fs.rmSync(f, { force: true }); res.writeHead(200, { 'Content-Type': 'application/vnd.sqlite3', 'Content-Length': st.size, 'Content-Disposition': `attachment; filename="geoinflow-core-${new Date().toISOString().slice(0, 10)}.db"`, 'Cache-Control': 'no-store' }); const r = fs.createReadStream(f); res.on('close', rm); return r.pipe(res); }
    if (p === 'bots' && !W) return out({ collectedAt: COLLECTED_AT, list: E.catalog.bots.map(b => ({ id: b.id, name: b.name, vendor: b.vendor, purpose: b.purpose, control: !!b.control, robots: b.robots ?? null, verify: [b.ranges || b.cidrs ? '官方 IP 段' : '', b.rdns ? '反向 DNS' : '', b.sig ? '请求签名头' : ''].filter(Boolean).join('、'), evidence: b.evidence, doc: b.doc, note: b.note || '' })) });
    if (p === 'bots' && M === 'POST') { const b = await body(), name = clip(b.name, 60).trim(), pat = clip(b.pattern, 120).trim(); if (!name || pat.length < 3) throw bad('请填写名称，匹配文字至少 3 个字符'); if (/^(mozilla|chrome|safari|applewebkit|gecko|windows|android|iphone|mobile|version)\W*$/i.test(pat)) throw bad('这段文字会匹配到普通浏览器，请换成爬虫独有的名称'); if (![...AI_PURPOSES, 'seo_search', 'other'].includes(b.purpose)) throw bad('用途不正确'); if (S.get('SELECT 1 FROM bot WHERE lower(pattern)=lower(?)', pat)) throw bad('已经有一条包含这段文字的规则'); S.run('INSERT INTO bot(name,pattern,purpose) VALUES(?,?,?)', name, pat, b.purpose); await this.reloadBots(); return out({ ok: true }); }
    const bm = /^bots\/(\d+)$/.exec(p); if (bm && M === 'DELETE') { S.run('DELETE FROM bot WHERE id=?', +bm[1] - 10000); await this.reloadBots(); return out({ ok: true }); }
    if (p === 'token' && M === 'POST') return out({ token: this.auth.newToken() }); if (p === 'token' && M === 'DELETE') { S.setKv('token', null); return out({ ok: true }); }
    throw err(404, '接口不存在');
  }
  async reloadBots() { this.engine.catalog.setCustom(this.store.all('SELECT * FROM bot')); await this.query.ask({ type: 'reload' }); for (const id of this.engine.sites.keys()) this.engine.bump(id); }

  async report(req, res, name, site, q, shared, recheck) {
    if (name === 'live') return this.json(req, res, { active: this.engine.liveCount(site.id) }); if (name === 'realtime') { const r = this.engine.realtime(site.id); if (shared) r.feed = r.feed.filter(x => x.kind !== 'human'); return this.json(req, res, r); }
    if (shared ? !SHARED.has(name) : !REPORTS.includes(name)) throw err(shared ? 403 : 404, shared ? '分享链接不包含这项内容' : '没有这个报表'); const x = new URLSearchParams(q); if (name === 'audience' && this.geo.region) x.set('_geo', '1');
    const r = await this.query.report(name, site, x);
    recheck?.(site);
    const h = { 'Content-Type': 'application/json; charset=utf-8', ETag: r.etag, 'Cache-Control': 'private, no-cache', Vary: 'Accept-Encoding', 'X-Content-Type-Options': 'nosniff' }; if (req.headers['if-none-match'] === r.etag) { res.writeHead(304, h); return res.end(); }
    if (r.body.length > 1400 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) { const z = r.gz(); res.writeHead(200, { ...h, 'Content-Encoding': 'gzip', 'Content-Length': z.length }); return res.end(z); } const b = Buffer.from(r.body); res.writeHead(200, { ...h, 'Content-Length': b.length }); res.end(b);
  }

  /* —— 站点 —— */
  siteInput(b, cur) {
    const o = {}; if (!cur || b.name !== undefined) { o.name = clip(b.name, 60).trim(); if (!o.name) throw bad('请填写网站名称'); }
    if (!cur || b.domain !== undefined) { const d = splitDomains(b.domain); if (!d.length || d.some(x => !/^(localhost|[a-z0-9\u4e00-\u9fff]([a-z0-9\u4e00-\u9fff-]*[a-z0-9\u4e00-\u9fff])?(\.[a-z0-9\u4e00-\u9fff-]+)+|\d+(\.\d+){3})$/i.test(x))) throw bad('网站域名不正确，例如 example.com'); o.domain = d.map(x => { try { return new URL('http://' + x).hostname; } catch { return x; } }).join(', '); }
    if (!cur || b.timezone !== undefined) { o.timezone = String(b.timezone || 'Asia/Shanghai'); if (!validTz(o.timezone)) throw bad('统计时区不正确，例如 Asia/Shanghai'); } return o;
  }
  addSite(v) {
    if (this.engine.sites.size >= 200) throw bad('站点数量已达上限');
    const pid = token(9).replace(/[-_]/g, 'x').slice(0, 10).toLowerCase();
    // 月度归档中的明细按数字编号分站，不能把已删除的编号分给新站。
    const id = Math.max(this.store.kv('maxDeletedSiteId', 0), ...this.engine.sites.keys()) + 1;
    const prior = this.maintainer.archives().map(a => a.name);
    this.store.tx(() => {
      if (prior.length) this.store.setKv('priorArchives:' + pid, prior);
      this.store.run('INSERT INTO site(id,pid,name,domain,timezone,key,created) VALUES(?,?,?,?,?,?,?)', id, pid, v.name, v.domain, v.timezone, 'gi_' + token(18), Date.now());
    });
    this.engine.loadSites();
    return pid;
  }
  async siteApi(req, res, s, act, id, q, { M, W, body, out, admin, recheck }) {
    const S = this.store, E = this.engine;
    if (!act) {
      if (!W) return out({ pid: s.pid, name: s.name, domain: s.domain, timezone: s.tz, ...s.opt, share: admin ? s.share : undefined });
      if (M === 'PUT') {
        const b = await body();
        s = E.byPid.get(s.pid);
        const v = this.siteInput(b, s), o = { ...s.opt };
        if (b.documentsFromLog === true && b.humanFromLog === true) throw bad('混合统计与全站日志统计只能选择一种');
        for (const k of ['persist', 'humanFromLog', 'documentsFromLog', 'dnt', 'cdn']) if (typeof b[k] === 'boolean') o[k] = b[k];
        if (b.documentsFromLog === true) o.humanFromLog = false;
        if (b.humanFromLog === true) o.documentsFromLog = false;
        if (Array.isArray(b.keepQuery)) { const l = [...new Set(b.keepQuery.map(x => clip(x, 40).trim()).filter(Boolean))], x = l.find(x => !/^[\w.[\]-]+$/.test(x)); if (x) throw bad(`「${x}」不是有效的参数名，只能包含字母、数字和 . _ - [ ]`); if (l.length > 20) throw bad('保留的网址参数最多 20 个'); o.keepQuery = l; } if (Array.isArray(b.exclude)) { const l = [...new Set(b.exclude.map(x => clip(x, 200).trim()).filter(Boolean))], x = l.find(x => !x.startsWith('/')); if (x) throw bad(`「${x}」需要以 / 开头`); if (l.length > 50) throw bad('不统计的路径最多 50 条'); o.exclude = l; } E.flush(); if (typeof b.share === 'boolean') S.run('UPDATE site SET share=? WHERE id=?', b.share ? s.share || token(18) : null, s.id); S.run('UPDATE site SET name=?,domain=?,timezone=?,opt=? WHERE id=?', v.name ?? s.name, v.domain ?? s.domain, v.timezone ?? s.tz, JSON.stringify(o), s.id); if (v.timezone && v.timezone !== s.tz) for (const k of [...E.seen.keys()]) if (Math.floor(k / 1e8) === s.id) E.seen.delete(k); E.loadSites(); E.bump(s.id); return out({ ok: true }); }
      if (M === 'DELETE') { for (const r of this.logs.rows(s.id)) this.logs.remove(s.id, r.id); E.clear(s); S.tx(() => { for (const t of ['goal', 'funnel', 'source', 'robots', 'audit', 'sitemap', ...ROLLUPS]) S.run(`DELETE FROM ${t} WHERE site=?`, s.id); this.auth.detachSite(s.pid); S.setKv('titles:' + s.pid, null); S.setKv('priorArchives:' + s.pid, null); S.setKv('maxDeletedSiteId', Math.max(s.id, S.kv('maxDeletedSiteId', 0))); S.run('DELETE FROM site WHERE id=?', s.id); }); this.logs.forget(s.id); E.loadSites(); return out({ ok: true }); }
    }
    if (act === 'titles') {
      const key = 'titles:' + s.pid;
      if (!W) return out({ titles: S.kv(key, {}) });
      if (M !== 'POST') throw err(405, '仅支持读取和更新标题');
      const { titles } = await body();
      if (!titles || typeof titles !== 'object' || Array.isArray(titles)) throw bad('请提供路径到标题的映射');
      const next = S.kv(key, {});
      for (const [path, title] of Object.entries(titles)) {
        if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\') || normPath(path, s.opt.keepQuery) !== path) throw bad('请使用报表中的站内路径和已保留的参数');
        if (title === null) { delete next[path]; continue; }
        if (typeof title !== 'string' || !title.trim() || title.length > 200) throw bad('标题长度须为 1 到 200 个字符');
        next[path] = title.trim().replace(/\s+/g, ' ');
      }
      const count = Object.keys(next).length;
      if (count > 5000) throw bad('每个站点最多配置 5000 个标题');
      S.setKv(key, count ? next : null);
      E.bump(s.id);
      return out({ ok: true, count });
    }
    if (act === 'install' && !W) {
      const base = this.cfg.publicUrl || '{{BASE}}';
      const info = {
        snippet: `<script defer src="${base}/t.js?s=${s.pid}"></script>`, scriptSize: tracker(s.opt).gz.length,
        tracker: { last: E.lastSeen.get('t' + s.id) || null }, logs: { last: E.lastSeen.get('l' + s.id) || null }, site: s.pid
      };
      if (!admin) return out(info);
      const t = f => fs.readFileSync(path.join(ROOT, 'integrations', f), 'utf8').replaceAll('__BASE__', base).replaceAll('__KEY__', s.key).replaceAll('__BOTS__', () => E.catalog.filter);
      return out({ ...info, found: discover(s.domains), sources: this.logs.rows(s.id).filter(r => r.kind !== 'ended').map(r => ({ id: r.id, kind: r.kind, name: r.name, format: r.format, lines: r.lines, bad: r.bad, last: r.last, error: r.error })), agent: `curl -fsSL '${base}/agent.sh' | sh -s -- \\\n  --key ${s.key} --log /var/log/nginx/access.log`, worker: t('cloudflare-worker.js'), php: t('geoinflow.php'), key: s.key });
    }
    if (act === 'wordpress' && !W) { const b = this.cfg.publicUrl || (/^https?:\/\/[\w.:[\]/-]+$/.test(q.get('base') || '') ? q.get('base').replace(/\/+$/, '') : this.publicBase(req)), src = fs.readFileSync(path.join(ROOT, 'integrations/wordpress/geoinflow-lite.php'), 'utf8').replaceAll('__URL__', b).replaceAll('__SITE__', s.pid).replaceAll('__KEY__', s.key).replaceAll('__BOTS__', () => E.catalog.filter); return this.send(req, res, 200, zip('geoinflow-lite/geoinflow-lite.php', src), 'application/zip', { 'Content-Disposition': 'attachment; filename="geoinflow-lite.zip"', 'Content-Encoding': 'identity' }); }
    if (act === 'verify' && M === 'POST') { const result = await this.verifySite(s); recheck(s); return out(result); } if (act === 'clear' && M === 'POST') { E.clear(s); return out({ ok: true }); }
    if (act === 'logs' && M === 'POST') return out({ message: this.logs.add(s.id, (await body()).path || '') }); if (act === 'logs' && M === 'DELETE') { this.logs.remove(s.id, id); return out({ ok: true }); }
    if (act === 'import' && M === 'POST') { const r = await this.logs.import(s, q.get('name'), req); return out(r); }
    if (act === 'sitemap' && M === 'POST') { const o = { allowPrivate: this.cfg.allowPrivate }, { origin } = await base(s, o), rb = await readRobots(s, origin, o).catch(() => ''), sm = await readSitemap(s, origin, parseRobots(rb || ''), o); recheck(s); if (!sm.paths.length) throw err(422, '没有读取到站点地图' + (sm.err ? '：' + sm.err.message : '，请确认 /sitemap.xml 可以访问')); this.maintainer.saveSitemap(s, sm.paths); return out({ count: sm.paths.length }); }
    if (act === 'goals' && !W) return out({ goals: s.goals.map(g => ({ id: g.id, name: g.name })), rebuilding: E.jobs.has(s.id) });
    if (act === 'goals' && W) { if (id && !S.get('SELECT 1 FROM goal WHERE id=? AND site=?', id, s.id)) throw err(404, '这个目标已经不存在，请刷新页面'); if (M === 'DELETE') { S.run('DELETE FROM goal WHERE id=? AND site=?', id, s.id); S.run('DELETE FROM d_goal WHERE goal=? AND site=?', id, s.id); } else { const b = await body(), n = clip(b.name, 60).trim(), k = clip(b.match, 200).trim(); if (!n || !k) throw bad('请填写名称与匹配内容'); if (!['event', 'path'].includes(b.type)) throw bad('完成条件不正确'); if (b.type === 'path' && !/^[/*]/.test(k)) throw bad('路径需要以 / 开头'); if (M === 'PUT') S.run('UPDATE goal SET name=?,type=?,match=? WHERE id=? AND site=?', n, b.type, k, id, s.id); else { if (s.goals.length >= 50) throw bad('目标数量已达上限'); S.run('INSERT INTO goal(site,name,type,match) VALUES(?,?,?,?)', s.id, n, b.type, k); } } E.loadSites(); E.rebuildHot(E.sites.get(s.id)).catch(e => warn('重算目标失败：' + e.message)); return out({ ok: true }); }
    if (act === 'funnels' && W) { if (M === 'DELETE') S.run('DELETE FROM funnel WHERE id=? AND site=?', id, s.id); else { const b = await body(), n = clip(b.name, 60).trim(), st = (Array.isArray(b.steps) ? b.steps : []).map(x => clip(x, 200).trim()).filter(Boolean); if (!n) throw bad('请填写名称'); if (st.length < 2 || st.length > 6) throw bad('漏斗需要 2 到 6 个步骤'); if (st.some(x => !/^(\/|\*|event:.)/.test(x))) throw bad('步骤需要是以 / 开头的路径，或 event:事件名'); S.run('INSERT INTO funnel(site,name,steps) VALUES(?,?,?)', s.id, n, JSON.stringify(st)); } E.bump(s.id); return out({ ok: true }); }
    throw err(404, '接口不存在');
  }
  async verifySite(s) {
    const last = this.engine.lastSeen.get('t' + s.id), rj = this.engine.rejects.get(s.id), now = Date.now(); if (last && now - last < 6e5) return { ok: true, message: '脚本工作正常，刚刚收到了访问数据' };
    if (s.opt.humanFromLog) return { ok: false, message: '当前用日志统计人类访问，网页脚本的数据不会计入' }; if (rj && now - rj.at < 36e5) { const m = { domain: `收到了来自 ${rj.host} 的数据，但与设置的网站域名不符`, dnt: '收到了请求，但浏览器开启了「请勿跟踪」，因此没有统计' }[rj.reason]; if (m) return { ok: false, message: m }; }
    try { const { home } = await base(s, { allowPrivate: this.cfg.allowPrivate }); if (home.text.includes('t.js?s=' + s.pid)) return { ok: true, message: '首页已包含统计代码，打开一次网站就能看到数据' }; return { ok: false, message: /t\.js\?s=/.test(home.text) ? '首页的统计代码属于另一个站点，请重新复制' : '首页没有找到统计代码；如果由脚本动态插入，请打开一次网站后再检查' }; } catch (e) { return { ok: false, message: '无法打开网站首页：' + e.message }; }
  }
  async audit(s, run, recheck) {
    const stats = JSON.parse((await this.query.report('auditStats', s, 'r=30d&c=0')).body);
    recheck(s);
    if (run) {
      const r = await audit(s, this.engine.catalog, stats, { allowPrivate: this.cfg.allowPrivate });
      recheck(s);
      this.maintainer.saveRobots(s, r.body); this.maintainer.saveSitemap(s, r.sitemap); const { sitemap, ...keep } = r; this.store.run('INSERT INTO audit(site,at,body) VALUES(?,?,?) ON CONFLICT(site) DO UPDATE SET at=excluded.at,body=excluded.body', s.id, r.at, JSON.stringify(keep)); }
    const a = this.store.get('SELECT body FROM audit WHERE site=?', s.id); if (!a) return { at: null, items: [], robots: [] }; const r = JSON.parse(a.body); return { at: r.at, robotsFound: !!r.body, sitemapUrl: r.sitemapUrl, items: r.items, robotsText: r.body || '', robots: robotsTable(s, this.engine.catalog, stats, r.body) };
  }
  system() { const q = this.query, S = this.store, E = this.engine; return { version: VERSION, node: process.versions.node, sqlite: process.versions.sqlite, uptime: Math.round((Date.now() - this.started) / 1000), memory: process.memoryUsage.rss(), dir: S.dir, written: E.written, pending: E.dirtyP.size + E.hits.length + E.evs.length + E.issues.length, cacheHit: q.hit + q.miss ? q.hit / (q.hit + q.miss) : null, maintained: S.kv('maintained'), storage: this.maintainer.storage(), settings: this.maintainer.settings, archives: this.maintainer.archives(), ranges: { count: this.verifier.count, at: this.verifier.at }, geo: { region: this.geo.region, name: 'ip2region', v4: !!this.geo.v4, v6: !!this.geo.v6 } }; }
}
/** 只含一个文件的 zip，供 WordPress 后台直接上传 */
export function zip(name, text) {
  const n = Buffer.from(name), d = Buffer.from(text), z = zlib.deflateRawSync(d), t = new Date(), c = zlib.crc32(d), h = Buffer.alloc(26); h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(8, 4); h.writeUInt16LE(t.getHours() << 11 | t.getMinutes() << 5 | t.getSeconds() >> 1, 6); h.writeUInt16LE(t.getFullYear() - 1980 << 9 | t.getMonth() + 1 << 5 | t.getDate(), 8); h.writeUInt32LE(c, 10); h.writeUInt32LE(z.length, 14); h.writeUInt32LE(d.length, 18); h.writeUInt16LE(n.length, 22);
  const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), h, n, z]), cen = Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), h, Buffer.alloc(14), n]), end = Buffer.alloc(22); end.write('PK\x05\x06', 0, 'latin1'); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(cen.length, 12); end.writeUInt32LE(local.length, 16); return Buffer.concat([local, cen, end]);
}
export { clientIp, safeFetch, LRU };
