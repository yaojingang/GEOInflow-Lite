// 爬虫目录：User-Agent → 爬虫；目录随程序发布，自定义规则存数据库
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.mjs';
import { LRU } from './util.mjs';

export const AI_PURPOSES = ['training', 'search', 'user', 'agent', 'mixed'];
const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/crawlers.json'), 'utf8'));
export const COLLECTED_AT = DATA.collectedAt;
export const UNKNOWN = { id: 0, name: '未识别的机器人', vendor: '', purpose: 'other', ai: false, evidence: 'none' };
// 自称机器人但不在目录中的请求
const GENERIC = /bot\b|bot[/_-]|crawl|spider|scrap|slurp|fetch(er)?\b|curl\/|wget|python|aiohttp|httpx|java\/|okhttp|go-http|node-fetch|axios|undici|libwww|perl|ruby|php\/|guzzle|headless|phantomjs|puppeteer|playwright|selenium|lighthouse|scanner|nmap|masscan|zgrab|monitor|probe|check(er)?\b|http-?client|validator|\+https?:\/\//i;

const WIDE = 'bot|crawl|spider|slurp|-user\\b|claude|gpt|perplexity|agent|fetch|python|curl', esc = s => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
export class Catalog {
  /** 给 Worker 与 PHP 接入代码用的初筛规则：常见关键词，加上关键词覆盖不到的全部标识；是否计入仍由服务端判断 */
  get filter() { const r = new RegExp(WIDE, 'i'); return [WIDE, ...new Set(this.bots.filter(b => b.ua && !r.test(b.ua)).map(b => esc(b.ua).replaceAll("'", '.')))].join('|'); }
  constructor(custom = []) { this.setCustom(custom); }
  setCustom(rows) {
    const built = DATA.bots.map(b => ({ ...b, ai: AI_PURPOSES.includes(b.purpose) && !b.control }));
    const own = rows.map(r => ({ id: 10000 + r.id, name: r.name, vendor: '自定义', vid: 'custom', ua: r.pattern, purpose: r.purpose, ai: AI_PURPOSES.includes(r.purpose), robots: null, evidence: 'custom', doc: '' }));
    this.bots = [...own, ...built]; this.map = new Map(this.bots.map(b => [b.id, b])); this.map.set(0, UNKNOWN);
    const cmp = (a, b) => b.ua.length - a.ua.length, low = b => ({ b, p: b.ua.toLowerCase() });
    this.rules = [...own.sort(cmp).map(low), ...built.filter(b => b.ua).sort(cmp).map(low)]; // 自定义优先，其次最长匹配
    const esc = s => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    this.any = new RegExp(this.rules.map(r => esc(r.p)).join('|'), 'i');
    this.cache = new LRU(8000); this.sigs = new Map(built.filter(b => b.sig).map(b => [b.sig, b]));
    this.aiIds = this.bots.filter(b => b.ai).map(b => b.id); this.seIds = this.bots.filter(b => b.purpose === 'seo_search').map(b => b.id);
  }
  get(id) { return this.map.get(id) || { ...UNKNOWN, id, name: `已删除的规则 ${id}` }; }
  /** 返回爬虫对象；普通浏览器返回 null */
  match(ua) {
    if (!ua || ua === '-') return UNKNOWN;
    let r = this.cache.get(ua); if (r !== undefined) return r;
    r = null;
    if (this.any.test(ua)) { const l = ua.toLowerCase(); r = this.rules.find(x => l.includes(x.p))?.b || null; }
    if (!r && (GENERIC.test(ua.replace(/cubot/gi, '')) || !/mozilla|opera|safari|webkit/i.test(ua))) r = UNKNOWN;
    return this.cache.set(ua, r);
  }
  bySignature(h) { if (!h) return null; const m = /([a-z0-9.-]+\.[a-z]{2,})/i.exec(h); return m ? this.sigs.get(m[1].toLowerCase()) || null : null; }
}
