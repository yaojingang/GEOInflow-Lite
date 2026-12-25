// 单管理员登录：scrypt 密码、HttpOnly 会话、失败延迟、只读令牌
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { parseUa } from './ua.mjs';
import { sha, token } from './util.mjs';
const scrypt = promisify(crypto.scrypt), P = { N: 16384, r: 8, p: 1 }, TTL = 30 * 864e5, hex = s => sha(s).toString('hex');
export const hashPw = async pw => { const s = crypto.randomBytes(16); return `${s.toString('hex')}:${(await scrypt(pw, s, 32, P)).toString('hex')}`; };
export const checkPw = async (pw, h) => { const [s, k] = String(h).split(':'), a = await scrypt(String(pw), Buffer.from(s, 'hex'), 32, P), b = Buffer.from(k, 'hex'); return a.length === b.length && crypto.timingSafeEqual(a, b); };

export class Auth {
  constructor(store) { this.s = store; this.fail = new Map(); this.code = null; this.seen = new Map(); }
  get ready() { return !!this.s.kv('password'); }
  /** 首次设置用的安装码：重启后保持不变，直到完成设置 */
  setupCode() { let c = this.s.kv('setupCode'); if (!c) this.s.setKv('setupCode', c = Array.from(crypto.randomBytes(8), b => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[b % 31]).join('').replace(/^(.{4})/, '$1-')); return c; }
  sameCode(c) { const a = Buffer.from(hex(String(c || '').trim().toUpperCase())), b = Buffer.from(hex(this.setupCode())); return crypto.timingSafeEqual(a, b); }
  async setPassword(pw) { if (String(pw || '').length < 8) throw Object.assign(new Error('密码至少 8 位'), { status: 400 }); this.s.setKv('password', await hashPw(String(pw))); }
  /** 同一来源连续失败后逐次加长等待，全局另有上限防止分布式尝试 */
  guard(ip) { const now = Date.now(); for (const k of [ip, '*']) { const f = this.fail.get(k); if (f && f.until > now) throw Object.assign(new Error(`尝试次数过多，请 ${Math.ceil((f.until - now) / 1000)} 秒后再试`), { status: 429 }); } }
  miss(ip) { const now = Date.now(); if (this.fail.size > 10000) this.fail.clear(); for (const [k, free] of [[ip, 4], ['*', 60]]) { const f = this.fail.get(k) || { n: 0, until: 0, at: now }; if (now - f.at > 9e5) f.n = 0; f.n++; f.at = now; if (f.n > free) f.until = now + Math.min(k === '*' ? 2e4 : 9e5, 2 ** Math.min(20, f.n - free) * 1000); this.fail.set(k, f); } }
  async login(pw, ip, ua) { this.guard(ip); if (!this.ready || !(await checkPw(pw, this.s.kv('password')))) { this.miss(ip); throw Object.assign(new Error('密码不正确'), { status: 400 }); } this.fail.delete(ip); return this.open(ua); }
  open(ua) { const t = token(32), u = parseUa(ua || ''), now = Date.now(); this.s.run('INSERT INTO session(hash,device,created,seen) VALUES(?,?,?,?)', hex(t), `${u.browser} · ${u.os}`, now, now); this.s.run('DELETE FROM session WHERE seen<?', now - TTL); return t; }
  session(t) { if (!t) return null; const h = hex(t), r = this.s.get('SELECT id,device,seen FROM session WHERE hash=?', h), now = Date.now(); if (!r || now - r.seen > TTL) return null; if (now - r.seen > 6e4) this.s.run('UPDATE session SET seen=? WHERE id=?', now, r.id); return r; }
  list(cur) { return this.s.all('SELECT id,device,seen FROM session ORDER BY seen DESC').map(x => ({ ...x, current: x.id === cur })); }
  close(id) { this.s.run('DELETE FROM session WHERE id=?', id); } closeOthers(id) { this.s.run('DELETE FROM session WHERE id<>?', id); }
  newToken() { const t = 'gi_' + token(30); this.s.setKv('token', { h: hex(t), at: Date.now() }); return t; }
  bearer(t) { const k = this.s.kv('token'); return !!k && crypto.timingSafeEqual(Buffer.from(k.h), Buffer.from(hex(t))); }
}
