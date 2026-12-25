// 主线程侧的报表入口：线程管理 + 结果缓存（过期后直接重算；只有算得慢的报表才先返回旧结果，后台刷新）
import { Worker } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import zlib from 'node:zlib';
import { warn } from './config.mjs';
import { LRU } from './util.mjs';

const SLOW = 400; // 毫秒
export class Query {
  constructor(engine, dir) { this.engine = engine; this.dir = dir; this.wait = new Map(); this.n = 0; this.cache = new LRU(400); this.hit = 0; this.miss = 0; this.flying = new Map(); this.slow = 0; this.spawn(); }
  spawn() {
    const w = this.w = new Worker(new URL('./worker.mjs', import.meta.url), { workerData: { dir: this.dir }, resourceLimits: { maxOldGenerationSizeMb: 192, maxYoungGenerationSizeMb: 16 } }); w.unref();
    w.on('message', m => { const p = this.wait.get(m.id); if (!p) return; this.wait.delete(m.id); if (m.ms > 1000) this.slow++; m.error ? p.no(Object.assign(new Error(m.error), { status: m.status })) : p.ok(m.body); });
    w.on('error', e => warn('查询线程异常，正在重启：' + e.message));
    w.on('exit', () => { if (this.w !== w || this.closed) return; for (const p of this.wait.values()) p.no(Object.assign(new Error('报表计算中断，请重试'), { status: 503 })); this.wait.clear(); setTimeout(() => this.spawn(), 300); });
  }
  ask(msg) { if (this.wait.size > 120) return Promise.reject(Object.assign(new Error('查询过多，请稍后再试'), { status: 503 })); return new Promise((ok, no) => { const id = ++this.n; this.wait.set(id, { ok, no }); this.w.postMessage({ ...msg, id }); }); }
  /** 返回 { body, etag, gz() } */
  async report(name, site, q) {
    const p = new URLSearchParams(q); p.delete('site'); p.delete('share'); p.delete('_'); p.sort(); const past = p.get('r') === 'yesterday' || p.get('r') === 'custom', key = [name, site.pid, this.engine.vers.get(site.id) || 0, p].join('|'), c = this.cache.get(key), now = Date.now(), ttl = name === 'visit' ? 5e3 : past ? 3e4 : 4e3;
    if (c && now - c.at < ttl) { this.hit++; return c; } if (c && c.ms > SLOW && now - c.at < 6e4) { this.hit++; this.load(key, name, site, p).catch(() => {}); return c; } this.miss++; return this.load(key, name, site, p);
  }
  load(key, name, site, p) {
    let f = this.flying.get(key); if (f) return f; this.engine.flush(); const t = Date.now();
    f = this.ask({ type: 'report', name, pid: site.pid, q: p.toString(), now: Date.now() }).then(body => { const r = { body, at: Date.now(), ms: Date.now() - t, etag: `"${createHash('sha1').update(body).digest('base64url')}"`, z: null, gz() { return this.z ||= zlib.gzipSync(this.body, { level: 4 }); } }; this.cache.set(key, r); return r; }).finally(() => this.flying.delete(key)); this.flying.set(key, f); return f;
  }
  close() { this.closed = true; return this.w.terminate(); }
}
