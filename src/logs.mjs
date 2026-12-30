// 服务器日志：格式识别、持续跟踪、历史导入、远程续传
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pipeline, Readable } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { log, warn } from './config.mjs';
import { cleanIp, isPrivate } from './ip.mjs';
import { isAsset } from './engine.mjs';
import { classify } from './channel.mjs';
import { parseUa } from './ua.mjs';
import { addDays, clip, dayKey, inDomains, normPath } from './util.mjs';

/* —— 解析：combined / common / 带域名前缀 / JSON / W3C —— */
const MON = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
const CLF = /^(?:(\S+?)(?::\d+)? )?(\S+) \S+ (?:"[^"]*"|\S+) \[(\d{2})\/(\w{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2})\] "((?:[^"\\]|\\.)*)" (\d{3}) (\d+|-)(?: "((?:[^"\\]|\\.)*)" "((?:[^"\\]|\\.)*)")?(.*)$/;
const unesc = s => s.includes('\\') ? s.replace(/\\x([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\(["\\])/g, '$1') : s;
let dKey = '', dVal = 0; // 同一秒内的日志共用时间换算结果
function clfTime(m) { const k = m[3] + m[4] + m[5] + m[6] + m[7] + m[8] + m[9] + m[10] + m[11]; if (k !== dKey) { dKey = k; dVal = Date.UTC(+m[5], MON[m[4]], +m[3], +m[6], +m[7], +m[8]) - (m[9] === '-' ? -1 : 1) * (+m[10] * 60 + +m[11]) * 6e4; } return dVal; }
function request(s) { const a = s.indexOf(' '), b = s.lastIndexOf(' '); if (a < 0) return null; const method = s.slice(0, a), rest = b > a && /^HTTP\//i.test(s.slice(b + 1)) ? s.slice(a + 1, b) : s.slice(a + 1); return /^[A-Z]{3,10}$/.test(method) ? { method, path: rest.replace(/^https?:\/\/[^/]+/i, '') || '/' } : null; }
const pick = (o, ks) => { for (const k of ks) { let v = o; for (const p of k.split('>')) v = v?.[p] ?? (v && typeof v === 'object' ? v[Object.keys(v).find(x => x.toLowerCase() === p.toLowerCase())] : undefined); if (Array.isArray(v)) v = v[0]; if (v != null && v !== '') return v; } return undefined; };
function anyTime(v) { if (v == null) return NaN; if (typeof v === 'number' || /^\d+(\.\d+)?$/.test(v)) { const n = +v; return n > 1e17 ? n / 1e6 : n > 1e14 ? n / 1e3 : n > 1e11 ? n : n * 1000; } const m = /^(\d{2})\/(\w{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2})$/.exec(v); return m ? Date.UTC(+m[3], MON[m[2]], +m[1], +m[4], +m[5], +m[6]) - (m[7] === '-' ? -1 : 1) * (+m[8] * 60 + +m[9]) * 6e4 : Date.parse(v); }

// 只使用响应类型。请求头、文件扩展名和查询参数都不能证明返回了文档。
const DOC_TAIL = /(?:^| )gi_type="([^"]*)" gi_range="([^"]*)" gi_dnt="([^"]*)" gi_gpc="([^"]*)" gi_purpose="([^"]*)"(?: gi_attachment="([01])")? *$/;
const DOC_TYPES = new Set(['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']);
const ATTACHMENT_TYPES = new Set([
  'application/zip', 'application/vnd.ms-powerpoint', 'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
]);
export function documentFields(o) {
  return {
    contentType: pick(o, ['sent_http_content_type', 'response>headers>Content-Type', 'resp_headers>Content-Type', 'contentType']),
    range: pick(o, ['sent_http_content_range', 'response>headers>Content-Range', 'resp_headers>Content-Range', 'contentRange']),
    dnt: pick(o, ['http_dnt', 'request>headers>DNT', 'dnt']),
    gpc: pick(o, ['http_sec_gpc', 'request>headers>Sec-GPC', 'gpc']),
    purpose: pick(o, ['http_sec_purpose', 'request>headers>Sec-Purpose', 'purpose']),
    attachment: o.gi_attachment
  };
}
function isDocumentView(r, opt) {
  // 缺省沿用文档统计。站点可标明 0 排除阅读器子请求，1 允许额外的原始附件类型。
  const marked = r.attachment === '1' || r.attachment === 1;
  if ((r.attachment !== undefined && !marked) || typeof r.contentType !== 'string') return false;
  const type = r.contentType.split(';', 1)[0].trim().toLowerCase();
  if (!DOC_TYPES.has(type) && !(marked && ATTACHMENT_TYPES.has(type))) return false;
  if (r.status !== 200 && !(r.status === 206 && /^bytes 0-\d+\/(?:\d+|\*)$/i.test(r.range))) return false;
  if (opt.dnt && (String(r.dnt) === '1' || String(r.gpc) === '1')) return false;
  if (/prefetch|prerender/i.test(r.purpose) || !r.ua) return false;
  return /Mozilla\//i.test(r.ua) || parseUa(r.ua).browser !== '其他';
}

export class Parser {
  constructor(format = '') { this.format = format; this.fields = null; }
  /** 返回统一结构；非访问日志行返回 null，注释行返回 undefined */
  line(l) {
    if (!l) return undefined; const c = l.charCodeAt(0);
    if (c === 123) return this.json(l);
    if (c === 35) { if (l.startsWith('#Fields:')) { this.fields = l.slice(8).trim().split(/\s+/); this.format = 'w3c'; } return undefined; }
    if (this.fields) return this.w3c(l);
    const m = CLF.exec(l); if (!m) return null; const r = request(unesc(m[12])); if (!r) return null;
    if (this.format !== 'combined') this.format = m[16] === undefined ? 'common' : m[1] ? 'vhost' : 'combined';
    const extra = m[17] || '', docs = DOC_TAIL.exec(extra), tail = docs ? extra.slice(0, docs.index) : extra;
    const xff = /"((?:\d{1,3}\.){3}\d{1,3}[^"]*|[0-9a-f:]{6,}[^"]*)"/i.exec(tail)?.[1] || '', rt = /(?:^|\s|=)"?(\d+\.\d{3})"?(?=\s|$)/.exec(tail)?.[1];
    const fields = docs && { contentType: docs[1], range: docs[2], dnt: docs[3], gpc: docs[4], purpose: docs[5], attachment: docs[6] };
    return { ...fields, host: m[1] && !cleanIp(m[1]) && m[1].includes('.') ? m[1] : '', ip: m[2], ts: clfTime(m), method: r.method, path: r.path, status: +m[13], bytes: m[14] === '-' ? 0 : +m[14], ref: m[15] && m[15] !== '-' ? unesc(m[15]) : '', ua: m[16] && m[16] !== '-' ? unesc(m[16]) : '', xff, ms: rt ? Math.round(rt * 1000) : null };
  }
  json(l) {
    let o; try { o = JSON.parse(l); } catch { return null; } if (o.msg && o.logger && !o.request) return undefined; this.format = 'json'; const rq = typeof o.request === 'string' ? request(o.request) : null;
    const ts = anyTime(pick(o, ['msec', 'time_iso8601', 'ts', 'time_local', 'timestamp', '@timestamp', 'time', 'start_time', 'date'])), url = String(rq?.path || pick(o, ['request>uri', 'request_uri', 'uri', 'path', 'url', 'RequestPath']) || ''), st = +pick(o, ['status', 'status_code', 'statusCode', 'DownstreamStatus', 'response>status']);
    if (!ts || !url || !st) return null; const ms = pick(o, ['ms', 'duration_ms', 'request_time_ms', 'response_time_ms']);
    const dur = ms ?? pick(o, ['request_time', 'duration', 'responseTime', 'latency']);
    const elapsed = dur != null && Number.isFinite(+dur) && +dur >= 0 ? Math.round(+dur * (ms != null ? 1 : +dur > 1e6 ? 1e-6 : 1000)) : null;
    return { ...documentFields(o), host: String(pick(o, ['host', 'request>host', 'http_host', 'server_name', 'RequestHost']) || '').replace(/:\d+$/, '').toLowerCase(), ip: String(pick(o, ['remote_addr', 'request>client_ip', 'request>remote_ip', 'client_ip', 'clientip', 'remote_ip', 'ip', 'ClientHost']) || ''), ts, method: rq?.method || String(pick(o, ['request_method', 'request>method', 'method', 'RequestMethod']) || 'GET'), path: url.replace(/^https?:\/\/[^/]+/i, '') || '/', status: st, bytes: +pick(o, ['body_bytes_sent', 'bytes_sent', 'size', 'bytes', 'DownstreamContentSize']) || 0, ref: String(pick(o, ['http_referer', 'referer', 'referrer', 'request>headers>Referer', 'request_Referer']) || '').replace(/^-$/, ''), ua: String(pick(o, ['http_user_agent', 'user_agent', 'userAgent', 'ua', 'agent', 'request>headers>User-Agent', 'request_User-Agent']) || ''), xff: String(pick(o, ['http_x_forwarded_for', 'x_forwarded_for', 'request>headers>X-Forwarded-For']) || '').replace(/^-$/, ''), ms: elapsed };
  }
  w3c(l) {
    const v = l.split(' '), f = this.fields; if (v.length < f.length) return null; const g = k => { const x = v[f.indexOf(k)]; return x === undefined || x === '-' ? '' : x; }, dec = s => s.replace(/\+/g, ' ');
    const ts = Date.parse(`${g('date')}T${g('time')}Z`), st = +g('sc-status'); if (!ts || !st) return null; const q = g('cs-uri-query');
    return { host: g('cs-host').replace(/:\d+$/, '').toLowerCase(), ip: g('c-ip'), ts, method: g('cs-method') || 'GET', path: g('cs-uri-stem') + (q ? '?' + q : ''), status: st, bytes: +g('sc-bytes') || 0, ref: g('cs(Referer)'), ua: dec(g('cs(User-Agent)')), xff: g('X-Forwarded-For'), ms: g('time-taken') ? Math.round(+g('time-taken') * (g('time-taken').includes('.') ? 1000 : 1)) : null };
  }
}

/** 一条日志 → 爬虫请求，或（开启后）人类访问 */
export function feed(engine, site, r) {
  if (r.host && site.domains.length && r.host.includes('.') && !cleanIp(r.host) && !inDomains(r.host.replace(/^www\./, ''), site.domains)) return 'host';
  if (r.ts > Date.now() + 864e5 || r.ts < 9466848e5) return 'time';
  const xs = r.xff ? r.xff.split(',').map(cleanIp).filter(Boolean) : []; let ip = cleanIp(r.ip); if (xs.length && (site.opt.cdn || !ip || isPrivate(ip))) ip = xs.find(x => !isPrivate(x)) || ip;
  const bot = engine.catalog.match(r.ua);
  if (bot) { if (r.method === 'OPTIONS') return 'skip'; engine.hit(site, { ...r, ip, bot }); return 'bot'; }
  engine.issue(site, r);
  if (r.method !== 'GET') return 'human';
  const documentView = !site.opt.humanFromLog;
  if (documentView) {
    if (!site.opt.documentsFromLog || !ip || !isDocumentView(r, site.opt)) return 'human';
  } else if (!(r.status === 200 || r.status === 304) || isAsset(r.path) || /^\/(?:api|\.|wp-json|wp-admin|wp-login|xmlrpc)/i.test(r.path) || /\.(?:xml|txt|php)$/i.test(normPath(r.path))) return 'human';
  const q = r.path.includes('?') ? r.path.slice(r.path.indexOf('?') + 1) : '';
  const counted = engine.view(site, { documentView, ts: r.ts, ip, ua: r.ua, path: r.path, enter: !!r.ref && r.ref !== '-' || /[?&](?:utm_source|ref|source)=/.test(r.path), env: () => { const u = parseUa(r.ua); return { ...classify({ ref: r.ref, query: q, domains: site.domains, app: u.browser }), ...engine.geo.lookup(ip), ...u, screen: '', lang: '' }; } }); return counted ? 'view' : 'human';
}

/** 按内容（而非扩展名）判断是否需要解压 */
async function* chunks(stream) {
  const it = stream[Symbol.asyncIterator](); let head = Buffer.alloc(0);
  while (head.length < 2) { const n = await it.next(); if (n.done) break; head = Buffer.concat([head, n.value]); }
  const all = async function* () { yield head; for (;;) { const n = await it.next(); if (n.done) return; yield n.value; } };
  if (head[0] !== 0x1f || head[1] !== 0x8b) return yield* all();
  const z = zlib.createGunzip(); pipeline(Readable.from(all()), z, () => {}); yield* z;
}

/* —— 日志来源 —— */
const CHUNK = 1 << 20;
/** 需要直接告诉使用者的问题 */
const bad = m => Object.assign(new Error(m), { status: 400 });
export class Logs {
  constructor(engine) { this.engine = engine; this.store = engine.store; this.files = new Map(); this.timer = null; this.busy = false; }
  rows(site) { return this.store.all('SELECT * FROM source WHERE site=? ORDER BY id', site); }
  /** 上传的历史日志跳过已由其他来源统计过的时段，避免重复 */
  spans(site, self) { return this.store.all('SELECT kind,since,until FROM source WHERE site=? AND id<>? AND since IS NOT NULL', site, self).filter(x => self.live ? x.kind === 'upload' : true); }
  take(src, lines, spans) {
    const site = this.engine.sites.get(src.site); if (!site) return; const p = src.parser || (src.parser = new Parser(src.format || ''));
    for (const l of lines) {
      const r = p.line(l); if (r === undefined) continue; src.lines++; if (!r || !(r.ts > 0)) { src.bad++; continue; }
      if (spans?.some(([a, b]) => r.ts >= a && r.ts <= b)) { src.skipped = (src.skipped || 0) + 1; continue; }
      const k = feed(this.engine, site, r); src.count = src.count || {}; src.count[k] = (src.count[k] || 0) + 1; if (k === 'time') { src.bad++; continue; }
      if (!src.since || r.ts < src.since) src.since = r.ts; if (!src.until || r.ts > src.until) src.until = r.ts;
    }
    src.format = p.format; src.last = Date.now(); this.engine.lastSeen.set('l' + src.site, src.last);
  }
  save(src) { this.store.run('UPDATE source SET format=?,ino=?,off=?,lines=?,bad=?,since=?,until=?,last=?,error=? WHERE id=?', src.format || null, src.ino ?? null, src.off || 0, src.lines, src.bad, src.since ?? null, src.until ?? null, src.last ?? null, src.error || null, src.id); }
  commit(src) { const c = { ...src }; this.engine.after.push(() => this.save(c)); this.engine.pend++; }

  /* —— 本机文件：保持句柄打开，改名轮转后先读完旧文件再切换 —— */
  add(siteId, file) {
    if (!String(file).trim()) throw bad('请填写日志文件的路径'); file = path.resolve(String(file).trim()); let st; try { st = fs.statSync(file); } catch (e) { throw bad(e.code === 'EACCES' ? '没有读取权限，请让运行统计服务的用户可以读取这个文件' : '找不到这个文件，请检查路径'); }
    if (!st.isFile()) throw bad('请填写日志文件的路径，而不是目录'); try { fs.accessSync(file, fs.constants.R_OK); } catch { throw bad('没有读取权限，请让运行统计服务的用户可以读取这个文件'); }
    const fd = fs.openSync(file, 'r'), b = Buffer.alloc(Math.min(65536, st.size)); fs.readSync(fd, b, 0, b.length, Math.max(0, st.size - b.length)); fs.closeSync(fd); const p = new Parser(), ls = b.toString('utf8').split('\n').slice(st.size > b.length ? 1 : 0).filter(Boolean);
    if (ls.length && !ls.slice(-50).some(l => p.line(l)) && !ls.slice(0, 5).some(l => l.startsWith('#Fields:'))) throw bad('没有识别出访问日志格式，支持 Nginx、Apache、Caddy、IIS 与 JSON 日志');
    if (this.store.get("SELECT 1 FROM source WHERE site=? AND kind='file' AND name=?", siteId, file)) throw bad('这个日志已经在读取了');
    const off = Math.max(0, st.size - 512 * 1048576); // 现有内容一并读入，最多回溯 512 MB
    this.store.run("INSERT INTO source(site,kind,name,format,ino,off) VALUES(?,'file',?,?,?,?)", siteId, file, p.format || null, String(st.ino), off); this.tick(); return ls.length ? `已识别为 ${p.format} 格式，正在读入现有日志` : '文件目前是空的，有新日志时会自动读取';
  }
  remove(siteId, id) { const f = this.files.get(id); if (f?.fd != null) { try { fs.closeSync(f.fd); } catch { /* 已关闭 */ } } this.files.delete(id); this.engine.flush(); this.store.run("UPDATE source SET kind='ended',name=name||' #'||id WHERE site=? AND id=? AND since IS NOT NULL", siteId, id); this.store.run("DELETE FROM source WHERE site=? AND id=? AND kind<>'ended'", siteId, id); }
  forget(site) { for (const [k, f] of this.files) if (f.site === site) this.files.delete(k); }
  start() { this.timer = setInterval(() => this.tick(), 2000); this.tick(); }
  stop() { clearInterval(this.timer); for (const f of this.files.values()) if (f.fd != null) try { fs.closeSync(f.fd); } catch { /* 已关闭 */ } this.files.clear(); }
  async tick() {
    if (this.busy) return; this.busy = true;
    try { for (const r of this.store.all("SELECT * FROM source WHERE kind='file'")) { let f = this.files.get(r.id); if (!f) { f = { ...r, live: true, rest: '', dec: new StringDecoder('utf8') }; f.spans = this.store.all("SELECT since,until FROM source WHERE site=? AND kind IN ('upload','ended') AND since IS NOT NULL", r.site).map(x => [x.since, x.until]); this.files.set(r.id, f); } await this.pull(f); } }
    catch (e) { warn('读取日志出错：' + e.message); } finally { this.busy = false; }
  }
  async pull(f) {
    try {
      const st = fs.statSync(f.name); f.error = null;
      if (f.fd == null) {
        if (f.ino && f.ino !== String(st.ino)) { // 停机期间发生过轮转：尝试在同目录找回旧文件
          const dir = path.dirname(f.name), base = path.basename(f.name), old = fs.readdirSync(dir).filter(n => n.startsWith(base) || n.startsWith(base.replace(/\.log$/, ''))).map(n => path.join(dir, n)).find(n => { try { return String(fs.statSync(n).ino) === f.ino; } catch { return false; } });
          if (old) { f.fd = fs.openSync(old, 'r'); await this.drain(f); fs.closeSync(f.fd); } f.fd = null; f.off = 0; f.rest = ''; f.dec = new StringDecoder('utf8'); }
        f.ino = String(st.ino); f.fd = fs.openSync(f.name, 'r');
      } else if (f.ino !== String(st.ino)) { await this.drain(f, true); fs.closeSync(f.fd); Object.assign(f, { fd: fs.openSync(f.name, 'r'), ino: String(st.ino), off: 0, rest: '', dec: new StringDecoder('utf8') }); if (f.format === 'w3c') f.parser = null; }
      await this.drain(f);
    } catch (e) { const m = e.code === 'ENOENT' ? '文件不存在，等待它重新出现' : e.code === 'EACCES' ? '没有读取权限' : e.message; if (f.error !== m) { f.error = m; this.save(f); } if (f.fd != null && e.code !== 'ENOENT') { try { fs.closeSync(f.fd); } catch { /* 已关闭 */ } f.fd = null; } }
  }
  async drain(f, last) {
    const size = fs.fstatSync(f.fd).size; if (size < f.off) { f.off = 0; f.rest = ''; f.dec = new StringDecoder('utf8'); } // copytruncate
    const b = Buffer.allocUnsafe(Math.min(CHUNK, Math.max(1, size - f.off)));
    let pos = f.off + Buffer.byteLength(f.rest);
    while (pos < size) {
      const n = fs.readSync(f.fd, b, 0, Math.min(b.length, size - pos), pos); if (!n) break; pos += n;
      const parts = (f.rest + f.dec.write(b.subarray(0, n))).split('\n'); f.rest = parts.pop(); if (f.rest.length > CHUNK) f.rest = '';
      this.take(f, parts.map(x => x.endsWith('\r') ? x.slice(0, -1) : x), f.spans); f.off = pos - Buffer.byteLength(f.rest); this.commit(f); if (pos < size) { this.engine.flush(); this.engine.expire(f.until || 0); await new Promise(r => setImmediate(r)); }
    }
    if (last && f.rest) { this.take(f, [f.rest], f.spans); f.rest = ''; }
  }

  /* —— 上传历史日志（.log / .gz） —— */
  async import(site, name, stream) {
    const eng = this.engine; if (this.importing) throw bad('正在导入另一个日志，请稍后再试'); this.importing = true;
    try {
      const spans = this.store.all('SELECT since,until,kind FROM source WHERE site=? AND since IS NOT NULL', site.id).map(x => [x.since, x.kind === 'upload' || x.kind === 'ended' ? x.until : Infinity]), src = { site: site.id, lines: 0, bad: 0, off: 0 }, dec = new StringDecoder('utf8'); let rest = '', first = true, from = 0;
      for await (const c of chunks(stream)) {
        const parts = (rest + dec.write(c)).split('\n'); rest = parts.pop();
        for (let i = 0; i < parts.length; i += 4000) { this.take(src, parts.slice(i, i + 4000), spans); if (src.since && (first || dayKey(src.since, site.tz) < from)) { from = dayKey(src.since, site.tz); this.store.setKv('importing', { site: site.id, from: addDays(from, -1) }); first = false; } eng.flush(); eng.expire(src.until || 0); await new Promise(r => setImmediate(r)); }
      }
      if (rest) this.take(src, [rest], spans); eng.flush(); eng.expire(Infinity); this.store.setKv('importing', null);
      const c = src.count || {}, bots = c.bot || 0; if (!src.lines) throw bad('文件是空的，或者不是文本日志'); if (src.bad === src.lines) throw bad('没有识别出访问日志格式，支持 Nginx、Apache、Caddy、IIS 与 JSON 日志');
      if (src.since) this.store.run("INSERT INTO source(site,kind,name,format,lines,bad,since,until,last) VALUES(?,'upload',?,?,?,?,?,?,?) ON CONFLICT(site,kind,name) DO UPDATE SET lines=lines+excluded.lines,bad=bad+excluded.bad,since=min(since,excluded.since),until=max(until,excluded.until),last=excluded.last", site.id, clip(name || '上传的日志', 120), src.format || null, src.lines, src.bad, src.since, src.until, Date.now());
      eng.bump(site.id); log(`导入日志 ${name}：${src.lines} 行，机器人 ${bots}，跳过 ${src.skipped || 0}`); return { lines: src.lines, bots, views: c.view || 0, bad: src.bad, skipped: src.skipped || 0, otherHost: c.host || 0 };
    } finally { this.importing = false; }
  }

  /* —— 远程脚本：按 (来源, inode, 偏移) 去重，网络重试不会重复计数 —— */
  remote(site, name) { name = clip(name, 200); let r = this.store.get("SELECT * FROM source WHERE site=? AND kind='agent' AND name=?", site.id, name); if (!r) { this.store.run("INSERT INTO source(site,kind,name) VALUES(?,'agent',?)", site.id, name); r = this.store.get("SELECT * FROM source WHERE site=? AND kind='agent' AND name=?", site.id, name); } const k = 'a' + r.id; let f = this.files.get(k); if (!f) this.files.set(k, f = { ...r, live: true, spans: this.store.all("SELECT since,until FROM source WHERE site=? AND kind IN ('upload','ended') AND since IS NOT NULL", site.id).map(x => [x.since, x.until]) }); return f; }
  push(site, name, ino, off, buf) {
    const f = this.remote(site, name); if (f.ino !== ino) { f.ino = ino; f.off = 0; }
    if (off !== f.off) return f.off; const end = buf.lastIndexOf(10); if (end < 0) return f.off;
    this.take(f, buf.subarray(0, end).toString('utf8').split('\n').map(x => x.endsWith('\r') ? x.slice(0, -1) : x), f.spans); f.off += end + 1; this.commit(f); return f.off;
  }
}

/** 常见位置的访问日志，供接入页一键选择 */
export function discover(domains) {
  const dirs = ['/www/wwwlogs', '/var/log/nginx', '/var/log/apache2', '/var/log/httpd', '/var/log/caddy', '/usr/local/nginx/logs', '/opt/homebrew/var/log/nginx', '/usr/local/var/log/nginx', '/logs'], out = [];
  for (const d of dirs) try { for (const f of fs.readdirSync(d)) { if (!/access|\.log$/i.test(f) || /error|\.gz$|\.\d+$/i.test(f)) continue; const p = path.join(d, f), st = fs.statSync(p); if (st.isFile()) { try { fs.accessSync(p, fs.constants.R_OK); } catch { continue; } out.push({ p, w: domains.some(x => f.includes(x)) ? 2 : /access/.test(f) ? 1 : 0, s: st.size }); } } } catch { /* 目录不存在 */ }
  return out.sort((a, b) => b.w - a.w || b.s - a.s).slice(0, 6).map(x => x.p);
}
