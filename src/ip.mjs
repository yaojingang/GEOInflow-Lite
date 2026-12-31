// IP 工具与爬虫身份核验：官方 IP 段 → 反向 + 正向 DNS
import dns from 'node:dns/promises';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { ROOT, log, warn } from './config.mjs';

export const VER = { none: 0, ok: 1, fake: 2, weak: 3, wait: 4 };
export const VER_KEY = ['none', 'ok', 'fake', 'weak', 'wait'];
const v4 = ip => { const p = ip.split('.'); return ((+p[0] << 24) | (+p[1] << 16) | (+p[2] << 8) | +p[3]) >>> 0; };
function v6(ip) {
  ip = ip.split('%')[0]; const m = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(ip); if (m) { const n = v4(m[2]); ip = m[1] + (n >>> 16).toString(16) + ':' + (n & 65535).toString(16); }
  const [a, b] = ip.split('::'), l = a ? a.split(':') : [], r = b ? b.split(':') : [], z = b === undefined ? [] : Array(Math.max(0, 8 - l.length - r.length)).fill('0');
  return [...l, ...z, ...r].reduce((n, x) => n << 16n | BigInt(parseInt(x || '0', 16)), 0n);
}
/** IP 地址的字节，高位在前 */
export const ipBytes = ip => { if (net.isIPv4(ip)) return Buffer.from(ip.split('.').map(Number)); return Buffer.from(v6(ip).toString(16).padStart(32, '0'), 'hex'); };
export function cleanIp(s) {
  if (!s) return ''; s = String(s).trim().replace(/^"|"$/g, '').replace(/^\[([^\]]*)\](?::\d+)?$/, '$1').replace(/%.*$/, ''); // 方括号、端口与网卡名都可能出现在代理头里
  if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(s)) s = s.split(':')[0]; if (/^::ffff:/i.test(s) && net.isIPv6(s)) { const n = Number(v6(s) & 0xffffffffn); s = [n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255].join('.'); } return net.isIP(s) ? s.toLowerCase() : '';
}
export function isPrivate(ip) {
  if (net.isIPv4(ip)) { const n = v4(ip); return n >>> 24 === 10 || n >>> 24 === 127 || n >>> 24 === 0 || n >>> 20 === 0xac1 || n >>> 16 === 0xc0a8 || n >>> 16 === 0xa9fe || n >>> 22 === 0x191 || n >>> 28 >= 14; }
// IPv4 映射/兼容形式的 IPv6（如 ::ffff:127.0.0.1、::ffff:7f00:1）按内嵌的 IPv4 判断，否则会绕过内网检查
  if (net.isIPv6(ip)) { const n = v6(ip); if (n >> 32n === 0n || n >> 32n === 0xffffn) { const a = Number(n & 0xffffffffn); return isPrivate([a >>> 24, a >>> 16 & 255, a >>> 8 & 255, a & 255].join('.')); } }
  return /^(fc|fd|fe[89ab])/i.test(ip);
}
/** CIDR 集合，v4 用整数二分，v6 用 BigInt 二分 */
export class Cidrs {
  constructor(list = []) {
    const a = [], b = [];
    for (const c of list) { const [ip, n] = c.split('/'); if (net.isIPv4(ip)) { const k = n === undefined ? 32 : +n; if (!(k >= 0 && k <= 32)) continue; const size = 2 ** (32 - k), s = Math.floor(v4(ip) / size) * size; a.push([s, s + size - 1]); } else if (net.isIPv6(ip)) { const k = BigInt(n === undefined ? 128 : +n), sh = 128n - k, s = v6(ip) >> sh << sh; b.push([s, s + (1n << sh) - 1n]); } }
    const merge = x => { x.sort((p, q) => p[0] < q[0] ? -1 : p[0] > q[0] ? 1 : 0); const o = []; for (const r of x) { const l = o.at(-1); if (l && r[0] <= l[1]) { if (r[1] > l[1]) l[1] = r[1]; } else o.push([...r]); } return o; };
    this.a = merge(a); this.b = merge(b); this.size = list.length;
  }
  has(ip) { const four = net.isIPv4(ip), t = four ? this.a : this.b; if (!t.length) return false; const n = four ? v4(ip) : v6(ip); let l = 0, h = t.length - 1; while (l <= h) { const m = l + h >> 1; if (n < t[m][0]) h = m - 1; else if (n > t[m][1]) l = m + 1; else return true; } return false; }
}
const CIDR_RE = /(?<![\w.:])(?:\d{1,3}(?:\.\d{1,3}){3}(?:\/\d{1,2})?|[0-9a-f]{1,4}:[0-9a-f:]*:[0-9a-f:]*(?:\/\d{1,3})?)(?![\w.:])/gi;
export const extractCidrs = t => [...new Set((t.replace(/"creationTime"\s*:\s*"[^"]*"/gi, '').match(CIDR_RE) || []).filter(x => net.isIP(x.split('/')[0])))];

export class Verifier {
  constructor(store, dir, { offline = false } = {}) { this.store = store; this.file = path.join(dir, 'ranges.json'); this.offline = offline; this.queue = new Map(); this.running = 0; this.onresolve = () => {}; this.hosts = new Map(); this.load(); }
  load() {
    const base = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/ranges.json'), 'utf8')); let own = null; try { own = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { /* 尚未更新过 */ }
    this.at = own?.at || base.at; this.files = {}; for (const [k, v] of Object.entries(base.files)) this.files[k] = { url: v.url, cidrs: own?.files?.[k]?.length ? own.files[k] : v.cidrs };
    this.sets = Object.fromEntries(Object.entries(this.files).map(([k, v]) => [k, new Cidrs(v.cidrs)])); this.own = new Map(); this.count = Object.values(this.files).reduce((a, f) => a + f.cidrs.length, 0);
  }
  /** 立即返回能确定的结论；需要 DNS 时返回 wait 并排队 */
  check(bot, ip) {
    if (!bot.ranges && !bot.cidrs && !bot.rdns) return VER.none;
    if (!ip || isPrivate(ip)) return VER.wait;
    if (bot.cidrs) { let s = this.own.get(bot.id); if (!s) this.own.set(bot.id, s = new Cidrs(bot.cidrs)); if (s.has(ip)) return VER.ok; }
    let loaded = !bot.ranges; for (const k of bot.ranges || []) { const s = this.sets[k]; if (s?.size) { loaded = true; if (s.has(ip)) return VER.ok; } }
    if (bot.rdns) {
      const h = this.host(ip); if (h === undefined) { this.enqueue(ip); return VER.wait; }
      if (h === null) return VER.wait; if (h && bot.rdns.some(d => h.endsWith(d))) return VER.ok;
    }
    return !loaded ? VER.wait : bot.complete ? VER.fake : VER.weak;
  }
  /** undefined 未查询；null 查询失败；'' 没有通过双向验证的主机名 */
  host(ip) {
    let c = this.hosts.get(ip);
    if (!c) { const r = this.store.get('SELECT host,at FROM ip_cache WHERE ip=?', ip); if (r) { if (this.hosts.size > 20000) this.hosts.clear(); this.hosts.set(ip, c = r); } }
    if (!c) return undefined; return Date.now() - c.at > (c.host === null ? 36e5 : 7 * 864e5) ? undefined : c.host;
  }
  enqueue(ip) { if (this.offline || this.queue.has(ip) || this.queue.size > 5000) return; this.queue.set(ip, 0); this.pump(); }
  pump() { for (const [ip, s] of this.queue) { if (this.running >= 8) break; if (s) continue; this.queue.set(ip, 1); this.running++; this.lookup(ip).then(host => { const v = { host, at: Date.now() }; this.hosts.set(ip, v); this.onresolve(ip, v); }).catch(e => warn('反向解析异常', e.message)).finally(() => { this.queue.delete(ip); this.running--; this.pump(); }); } }
  async lookup(ip) {
    const r = new dns.Resolver({ timeout: 2500, tries: 2 }); let names;
    try { names = await r.reverse(ip); } catch (e) { return ['ENOTFOUND', 'ENODATA', 'NXDOMAIN'].includes(e.code) ? '' : null; }
    for (const n of names.slice(0, 3)) { const h = n.toLowerCase().replace(/\.$/, ''); try { const a = net.isIPv4(ip) ? await r.resolve4(h) : await r.resolve6(h); if (a.some(x => net.isIPv4(ip) ? x === ip : v6(x) === v6(ip))) return h; } catch { /* 正向解析失败则不采信 */ } }
    return '';
  }
  async refresh() {
    const out = {}; let ok = 0, fail = 0;
    await Promise.all(Object.entries(this.files).map(async ([k, f]) => {
      try {
        const r = await fetch(f.url, { signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'GEOInflowLite/1.0', accept: 'application/json,text/plain,*/*' } }); if (!r.ok) throw new Error('HTTP ' + r.status);
        const c = extractCidrs((await r.text()).slice(0, 4e6)); if (!c.length || c.length < f.cidrs.length * 0.3) throw new Error('内容异常，保留旧版本'); out[k] = c; ok++;
      } catch (e) { out[k] = f.cidrs; fail++; warn(`IP 段 ${k} 未更新：${e.cause?.code || e.message}`); }
    }));
    if (ok) { const tmp = this.file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify({ at: Date.now(), files: out })); fs.renameSync(tmp, this.file); this.load(); }
    log(`官方 IP 段更新：成功 ${ok}，失败 ${fail}`); return { ok, fail, count: this.count };
  }
}
