// 网页脚本上报接口
import { classify } from './channel.mjs';
import { cleanIp, isPrivate } from './ip.mjs';
import { APP_SOURCE, parseUa } from './ua.mjs';
import { Limiter, clip, inDomains } from './util.mjs';

const LANG = new Intl.DisplayNames(['zh-CN'], { type: 'language' }), langs = new Map();
export function langName(l) { l = clip(l, 20); if (!l) return ''; let n = langs.get(l); if (n) return n; const x = l.toLowerCase(); try { n = /^zh/.test(x) ? (/hant|tw|hk|mo/.test(x) ? '繁体中文' : '简体中文') : LANG.of(l.split('-')[0]); } catch { n = '其他'; } if (langs.size > 500) langs.clear(); langs.set(l, n); return n; }

/** 统计用的访客地址：仅当请求来自本机或内网代理时才信任转发头 */
export function clientIp(req) {
  const peer = cleanIp(req.socket.remoteAddress); if (!isPrivate(peer)) return peer; const h = req.headers;
  const cf = cleanIp(h['cf-connecting-ip']); if (cf) return cf; const x = String(h['x-forwarded-for'] || '').split(',').map(cleanIp).filter(Boolean);
  return x.find(i => !isPrivate(i)) || cleanIp(h['x-real-ip']) || x[0] || peer;
}
/** 限流与登录保护用的地址：取离服务最近的一跳，来访者无法伪造 */
export function edgeIp(req) { const peer = cleanIp(req.socket.remoteAddress); if (!isPrivate(peer)) return peer; const x = String(req.headers['x-forwarded-for'] || '').split(',').map(cleanIp).filter(Boolean); return cleanIp(req.headers['x-real-ip']) || x.at(-1) || peer; }

/** 这次浏览可能是从站外进入的；只有这时才需要重新判断来源 */
export const entering = (ref, origin, search) => !!(ref && !String(ref).startsWith(origin)) || /[?&](?:utm_source|ref|source)=/.test(search);
export class Collector {
  constructor(engine) { this.engine = engine; this.limit = new Limiter(5, 120); }
  /** 返回是否接受；被拒绝的原因留给「检查是否装好」使用 */
  accept(req, body, now = Date.now()) {
    let o; try { o = JSON.parse(body); } catch { return 'bad'; } const e = this.engine, site = e.byPid.get(String(o?.s || '')); if (!site) return 'site';
    const no = r => { e.rejects.set(site.id, { reason: r, at: now, host: this.host }); return r; }; let u; try { u = new URL(o.u); } catch { return no('bad'); } this.host = u.hostname;
    if (!/^https?:$/.test(u.protocol) || !inDomains(u.hostname.toLowerCase().replace(/^www\./, ''), site.domains)) return no('domain'); if (site.opt.humanFromLog) return no('log');
    const ip = clientIp(req), ua = clip(req.headers['user-agent'], 600), h = req.headers; if (!this.limit.ok(ip || 'x', now)) return 'rate';
    if (site.opt.dnt && (h.dnt === '1' || h['sec-gpc'] === '1')) return no('dnt');
    const sig = e.catalog.bySignature(h['signature-agent']); if (sig) { if (o.t === 'v') e.hit(site, { ts: now, ip, ua, bot: sig, path: u.pathname + u.search, status: 200 }); return 'agent'; } // AI 代理操作的浏览器不算人类
    if (e.catalog.match(ua)) return 'bot';
    const base = { ts: now, vid: site.opt.persist && /^[\w-]{8,64}$/.test(o.v || '') ? o.v : '', ip, ua, path: u.pathname + u.search }, env = () => { const p = parseUa(ua), w = /^(\d{2,5})x(\d{2,5})$/.exec(o.w || ''); return { ...classify({ ref: clip(o.r, 1000), query: u.searchParams, domains: site.domains, app: APP_SOURCE[p.browser] ? p.browser : '' }), ...e.geo.lookup(ip, h['cf-ipcountry'], o.z), ...p, screen: w ? `${w[1]}×${w[2]}` : '', lang: langName(o.l) }; };
    if (o.t === 'v') { e.view(site, { ...base, cid: clip(o.i, 40), title: clip(o.n, 300), env, enter: entering(o.r, u.origin, u.search) }); return 'ok'; }
    if (o.t === 'g') { e.engage(site, { ...base, cid: clip(o.i, 40), eng: +o.e, scroll: +o.c }); return 'ok'; }
    if (o.t === 'x') { e.event(site, { ...base, name: o.k, props: o.p, env }); return 'ok'; } return 'bad';
  }
}
