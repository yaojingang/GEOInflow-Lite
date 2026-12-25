// 时间、哈希、去重集合等基础工具
import crypto from 'node:crypto';

/* —— 时间：日键 yyyymmdd，小时键 yyyymmddhh，均为站点当地时间 —— */
const fmts = new Map(), offs = new Map();
export function validTz(tz) { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } }
// 时区偏移只会在整刻钟变化，按刻钟缓存即可避免逐条调用 Intl
export function tzOffset(ts, tz) {
  const slot = Math.floor(ts / 9e5), key = tz + slot;
  let o = offs.get(key); if (o !== undefined) return o;
  let f = fmts.get(tz);
  if (!f) fmts.set(tz, f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }));
  const p = {}; for (const x of f.formatToParts(slot * 9e5)) p[x.type] = +x.value;
  o = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - slot * 9e5;
  if (offs.size > 5000) offs.clear(); offs.set(key, o); return o;
}
const D = new Date(0);
export function hourKey(ts, tz) { D.setTime(ts + tzOffset(ts, tz)); return (D.getUTCFullYear() * 10000 + (D.getUTCMonth() + 1) * 100 + D.getUTCDate()) * 100 + D.getUTCHours(); }
export const dayKey = (ts, tz) => Math.floor(hourKey(ts, tz) / 100);
export const dayNum = d => Math.floor(Date.UTC(Math.floor(d / 10000), Math.floor(d / 100) % 100 - 1, d % 100) / 864e5);
export const numDay = n => { const x = new Date(n * 864e5); return x.getUTCFullYear() * 10000 + (x.getUTCMonth() + 1) * 100 + x.getUTCDate(); };
export const addDays = (d, n) => numDay(dayNum(d) + n);
export const weekStart = d => { const n = dayNum(d); return numDay(n - (n + 3) % 7); };
export const weekday = d => (dayNum(d) + 3) % 7; // 0 = 周一
export function dayStart(d, tz) { const base = dayNum(d) * 864e5; let t = base - tzOffset(base, tz); t = base - tzOffset(t, tz); return t; }
export const isoDay = d => `${Math.floor(d / 10000)}-${String(Math.floor(d / 100) % 100).padStart(2, '0')}-${String(d % 100).padStart(2, '0')}`;
export const fromIso = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') ? +s.replaceAll('-', '') : 0;
export const monthOf = ts => { D.setTime(ts); return D.getUTCFullYear() * 100 + D.getUTCMonth() + 1; };
export const monthStart = m => Date.UTC(Math.floor(m / 100), m % 100 - 1, 1);
export const nextMonth = m => m % 100 === 12 ? m + 89 : m + 1;

/* —— 哈希 —— */
export const sha = (...a) => { const h = crypto.createHash('sha256'); for (const x of a) h.update(x); return h.digest(); };
// 53 位访客编号：恰好放进 JS 安全整数与 SQLite INTEGER
export const visitorHash = (salt, ...parts) => { const b = crypto.createHmac('sha256', salt).update(parts.join('\u0001')).digest(); return (b.readUInt32BE(0) & 0x1fffff) * 4294967296 + b.readUInt32BE(4); };
export const token = (n = 24) => crypto.randomBytes(n).toString('base64url');

const mix = h => { h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return (h ^ h >>> 16) >>> 0; };
/** 开放寻址集合：回答「今天这个访客是否第一次出现在某个页面 / 维度」，每条约 12 字节 */
export class SeenSet {
  constructor(cap = 1024) { this.t = new Float64Array(cap); this.n = 0; }
  add(kind, key, u) {
    const lo = u >>> 0, hi = Math.floor(u / 4294967296) >>> 0;
    const a = mix(lo ^ Math.imul(key + 1, 0x9e3779b1) ^ Math.imul(kind + 7, 0x7feb352d)), b = mix(hi ^ Math.imul(key + 11, 0x5bd1e995) ^ Math.imul(kind + 3, 0x27d4eb2f) ^ a);
    return this.put((b & 0x1fffff) * 4294967296 + a + 1, a);
  }
  put(v, h) {
    const t = this.t, m = t.length - 1; let i = (h ^ h >>> 15) & m;
    while (t[i] !== 0) { if (t[i] === v) return false; i = i + 1 & m; }
    t[i] = v; if (++this.n > t.length * 0.66) this.grow(); return true;
  }
  grow() { const old = this.t; this.t = new Float64Array(old.length * 2); this.n = 0; for (const v of old) if (v) this.put(v, (v - 1) % 4294967296 >>> 0); }
}

/** HyperLogLog：4096 个寄存器，跨天去重误差约 ±1.6% */
export const HLL_M = 4096;
export function hllAdd(reg, u) {
  const a = mix(u >>> 0 ^ 0x3c6ef372), b = mix(Math.floor(u / 4294967296) ^ a ^ 0x1b873593), i = a & HLL_M - 1, r = Math.clz32(b) + 1;
  if (r > reg[i]) { reg[i] = r; return true; } return false;
}
export function hllCount(reg) {
  let s = 0, z = 0; for (let i = 0; i < HLL_M; i++) { s += 2 ** -reg[i]; if (!reg[i]) z++; }
  const e = 0.7213 / (1 + 1.079 / HLL_M) * HLL_M * HLL_M / s;
  return Math.round(e <= 2.5 * HLL_M && z ? HLL_M * Math.log(HLL_M / z) : e);
}

export class LRU {
  constructor(max) { this.max = max; this.m = new Map(); }
  get(k) { const v = this.m.get(k); if (v !== undefined) { this.m.delete(k); this.m.set(k, v); } return v; }
  set(k, v) { if (this.m.has(k)) this.m.delete(k); else if (this.m.size >= this.max) this.m.delete(this.m.keys().next().value); this.m.set(k, v); return v; }
  clear() { this.m.clear(); }
}
/** 令牌桶限流 */
export class Limiter {
  constructor(rate, burst) { this.rate = rate; this.burst = burst; this.m = new Map(); }
  ok(key, now = Date.now(), cost = 1) {
    let b = this.m.get(key);
    if (!b) { if (this.m.size > 50000) this.sweep(now); this.m.set(key, b = { n: this.burst, t: now }); }
    b.n = Math.min(this.burst, b.n + (now - b.t) / 1000 * this.rate); b.t = now;
    if (b.n < cost) return false; b.n -= cost; return true;
  }
  sweep(now) { for (const [k, b] of this.m) if (now - b.t > 6e4) this.m.delete(k); if (this.m.size > 50000) this.m.clear(); }
}

export const glob = p => new RegExp('^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
export const clip = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n) : s; };
/** 归一化路径：去查询参数（白名单除外）、去尾斜杠、解码、限长 */
export function normPath(raw, keep) {
  let p = String(raw || '/'), q = ''; const h = p.indexOf('#'); if (h >= 0) p = p.slice(0, h);
  const i = p.indexOf('?'); if (i >= 0) { q = p.slice(i + 1); p = p.slice(0, i); }
  try { p = decodeURIComponent(p); } catch { /* 保留原文 */ }
  p = p.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\/{2,}/g, '/'); if (p[0] !== '/') p = '/' + p;
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  p = p.replace(/\/index\.(html?|php)$/i, '') || '/';
  if (q && keep?.length) { const s = new URLSearchParams(q), o = keep.filter(k => s.has(k)).map(k => `${k}=${s.get(k)}`); if (o.length) p += '?' + o.join('&'); }
  return clip(p, 400);
}
export const hostOf = u => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
export const inDomains = (host, list) => list.some(d => host === d || host.endsWith('.' + d));
