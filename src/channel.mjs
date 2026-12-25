// 访问来源归类：活动参数 → 来源域名 → 应用内浏览器 → 直接访问
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.mjs';
import { APP_SOURCE } from './ua.mjs';
import { clip, inDomains } from './util.mjs';

const R = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/referrers.json'), 'utf8'));
export const PLATFORMS = R.platforms;
export const CH = { direct: 1, ai: 2, search: 3, referral: 4, campaign: 5, social: 6 };
export const CH_KEY = ['', 'direct', 'ai', 'search', 'referral', 'campaign', 'social'];
export const CH_NAME = { direct: '直接访问', ai: 'AI 助手', search: '搜索引擎', referral: '外部链接', campaign: '付费与活动', social: '社交媒体' };
const PAID = /^(cpc|ppc|cpm|cpa|cpv|paid.*|display|banner|ads?|retargeting|sem|feed.*)$/i, CLICK = ['gclid', 'gbraid', 'wbraid', 'msclkid', 'bd_vid', 'fbclid_ad', 'ttclid', 'qhclickid', 'clickid'];

/** 逐级去掉子域名查找，最具体的优先：chat.baidu.com 是 AI，www.baidu.com 是搜索 */
export function classifyHost(host) {
  if (/^(www\.)?google\.[a-z.]{2,6}$/.test(host)) return ['search', 'Google'];
  if (/(^|\.)yahoo\.[a-z.]{2,6}$/.test(host) && host.includes('search')) return ['search', 'Yahoo'];
  for (let h = host; h.includes('.'); h = h.slice(h.indexOf('.') + 1)) {
    if (R.ai[h]) return ['ai', R.platforms[R.ai[h]], R.ai[h]];
    if (R.search[h]) return ['search', R.search[h]];
    if (R.social[h]) return ['social', R.social[h]];
  }
  return ['referral', host];
}
const appHost = r => { const m = /^android-app:\/\/([\w.]+)/.exec(r); return m ? m[1] : ''; };
const APP_PKG = { 'com.google.android.googlequicksearchbox': ['search', 'Google'], 'com.google.android.gm': ['referral', 'Gmail'], 'com.openai.chatgpt': ['ai', 'ChatGPT', 'openai'], 'com.zhihu.android': ['social', '知乎'] };

export function classify({ ref, query, domains, app }) {
  const q = query instanceof URLSearchParams ? query : new URLSearchParams(query || ''), g = k => clip(q.get(k) || '', 120).trim();
  const us = g('utm_source') || g('ref') || g('source'), med = g('utm_medium'), camp = g('utm_campaign');
  let host = '', refUrl = ''; if (ref) { try { const u = new URL(ref); host = u.hostname.toLowerCase().replace(/^www\./, ''); if (/^https?:$/.test(u.protocol)) refUrl = clip(host + (u.pathname === '/' ? '' : u.pathname), 300); } catch { /* 非法来源 */ } }
  if (host && inDomains(host, domains)) { host = ''; refUrl = ''; }
  const byHost = APP_PKG[appHost(ref || '')] || (host ? classifyHost(host) : null), utmSrc = g('utm_source');
  const out = (ch, src, plat = '') => ({ ch: CH[ch], src: clip(src, 120), plat, ref: refUrl, usrc: utmSrc, umed: med, ucmp: camp });
  const k = us.toLowerCase().replace(/^www\./, ''), aiUtm = R.utm[k] || R.ai[k];
  if (aiUtm && (utmSrc || !byHost)) return out('ai', R.platforms[aiUtm], aiUtm);
  if (byHost?.[0] === 'ai') return out(...byHost);
  if (PAID.test(med) || camp || CLICK.some(c => q.has(c))) return out('campaign', utmSrc || byHost?.[1] || '广告点击');
  if (byHost) return out(...byHost);
  if (utmSrc) { const c = utmSrc.includes('.') ? classifyHost(k) : null; return c ? out(...c) : out('campaign', utmSrc); }
  if (app && APP_SOURCE[app]) return out('social', APP_SOURCE[app]);
  return out('direct', '');
}
