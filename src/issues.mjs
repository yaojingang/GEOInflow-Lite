// 页面异常与访客、抓取量分别统计。每个请求只计一次，状态码优先于耗时。
import { clip, inDomains, normPath } from './util.mjs';

export const SLOW_MS = 3000, TIMEOUTS = [408, 504, 524];
export function isIssue(status, ms) {
  return status === 404 || TIMEOUTS.includes(status) || Number.isFinite(ms) && ms >= SLOW_MS;
}

// 旧分区仅有已识别爬虫的请求，沿用当时保留的统计路径。
export const legacyIssues = db => `SELECT h.site,h.ts,h.id,h.bot,d.s AS path,h.st,h.ms,'' AS ref,'' AS target
  FROM ${db}.hit h JOIN main.dict d ON d.id=h.path
  WHERE h.st IN (404,${TIMEOUTS}) OR h.ms>=${SLOW_MS}`;

function source(site, ref) {
  if (!ref) return '';
  try {
    const u = new URL(ref);
    if (!/^https?:$/.test(u.protocol)) return '';
    if (inDomains(u.hostname, site.domains) && site.excl.some(re => re.test(normPath(u.pathname)))) return '';
    return clip(u.hostname + u.pathname, 400);
  } catch { /* 来源可能为空或格式无效 */ }
  return '';
}

// 链接保留原请求的编码、尾斜杠和首页文件名。仅允许站点域名和已配置的参数。
export function issueRecord(site, r, id) {
  const host = String(r.host || '').toLowerCase(), raw = String(r.path).split('#', 1)[0];
  const domain = /^[a-z0-9.-]{1,253}$/.test(host) && inDomains(host, site.domains) ? host : site.domains[0];
  const i = raw.indexOf('?'), params = new URLSearchParams(i < 0 ? '' : raw.slice(i + 1)), keep = new URLSearchParams();
  for (const k of site.opt.keepQuery) if (params.has(k)) keep.set(k, params.get(k));
  const path = normPath(raw, site.opt.keepQuery), pathname = (i < 0 ? raw : raw.slice(0, i)).replace(/[\x00-\x1f\x7f]/g, '');
  const target = domain && pathname.startsWith('/') ? clip(`https://${domain}${pathname}${keep.size ? '?' + keep : ''}`, 2048) : '';
  return { site: site.id, ts: r.ts, id, bot: r.bot?.id ?? null, path, st: r.status, ms: Number.isFinite(r.ms) && r.ms >= 0 ? r.ms : null, ref: source(site, r.ref), target };
}
