// 站点体检：读取站点自身的 robots.txt、站点地图、llms.txt 与首页
import dns from 'node:dns/promises';
import net from 'node:net';
import zlib from 'node:zlib';
import { isPrivate } from './ip.mjs';
import { allowed, parseRobots, parseSitemap, rulesFor } from './robots.mjs';
import { inDomains, normPath } from './util.mjs';

/** 只允许访问站点自己的域名；逐跳检查跳转，拒绝内网地址 */
const bad = m => Object.assign(new Error(m), { status: 422 });
/** 由脚本渲染的空壳页面：空的挂载容器或模块脚本 */
const SHELL = /<(div|main)[^>]+id=["']?(root|app|__next|__nuxt|q-app|main)["']?[^>]*>\s*<\/\1>|<script[^>]+type=["']?module/i;
export async function safeFetch(url, domains, { allowPrivate = false, max = 3e6, ua = 'GEOInflowLite/1.0 (site audit)' } = {}) {
  let u = new URL(url);
  for (let i = 0; i < 6; i++) {
    if (!/^https?:$/.test(u.protocol) || !inDomains(u.hostname.toLowerCase().replace(/^www\./, ''), domains)) throw bad('跳转到了其他域名 ' + u.hostname);
    if (!allowPrivate) { const a = net.isIP(u.hostname) ? [{ address: u.hostname }] : await dns.lookup(u.hostname, { all: true }).catch(() => { throw bad('域名没有解析'); }); if (a.some(x => isPrivate(x.address))) throw bad('域名解析到了内网地址'); }
    let r; try { r = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(12000), headers: { 'user-agent': ua, accept: '*/*' } }); } catch (e) { throw bad(e.name === 'TimeoutError' ? '网站响应超时' : '网站连接失败'); }
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { u = new URL(r.headers.get('location'), u); await r.body?.cancel(); continue; }
    const c = []; let n = 0; for await (const x of r.body || []) { c.push(x); if ((n += x.length) > max) break; }
    let b = Buffer.concat(c); if (b[0] === 0x1f && b[1] === 0x8b) try { b = zlib.gunzipSync(b, { maxOutputLength: 5e7 }); } catch { /* 按原文处理 */ } return { status: r.status, type: r.headers.get('content-type') || '', text: b.toString('utf8'), url: u.href };
  }
  throw bad('跳转次数过多');
}
export async function base(site, opt) { let err; for (const p of opt.allowPrivate ? ['http', 'https'] : ['https', 'http']) for (const h of [site.domain.split(/[,，\s]+/)[0].replace(/^https?:\/\//, '')]) try { const r = await safeFetch(`${p}://${h}/`, site.domains, opt); return { origin: new URL(r.url).origin, home: r }; } catch (e) { err ||= e; } throw err; }

export async function readRobots(site, origin, opt) { const r = await safeFetch(origin + '/robots.txt', site.domains, opt); const html = /html/i.test(r.type) || /^\s*</.test(r.text); return r.status === 200 && !html ? r.text : r.status >= 500 ? null : ''; }
export async function readSitemap(site, origin, robots, opt) {
  const queue = [...new Set([...(robots?.sitemaps || []), ...(robots?.sitemaps?.length ? [] : [origin + '/sitemap.xml', origin + '/sitemap_index.xml'])])], paths = new Set(), done = new Set(); let url = '', err;
  while (queue.length && done.size < 60 && paths.size < 50000) {
    const x = queue.shift(); if (done.has(x)) continue; done.add(x);
    try { const r = await safeFetch(x, site.domains, { ...opt, max: 2e7 }); if (r.status !== 200) continue; const m = parseSitemap(r.text); if (!m.locs.length) continue; url ||= x; if (m.index) queue.push(...m.locs); else for (const l of m.locs) try { const u = new URL(l); if (inDomains(u.hostname.toLowerCase().replace(/^www\./, ''), site.domains)) paths.add(normPath(u.pathname + u.search, site.opt.keepQuery)); } catch { /* 忽略坏地址 */ } } catch (e) { err ||= e; }
  }
  return { url, paths: [...paths].slice(0, 50000), err };
}
const textLen = h => h.replace(/<(script|style|noscript|template|svg)[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&\w+;/g, ' ').replace(/\s+/g, '').length;

/** stats 来自报表层：近 30 天抓取、违规与失败 */
export async function audit(site, catalog, stats, opt) {
  const items = [], add = (level, title, detail, page) => items.push({ level, title, detail, ...(page ? { page } : {}) }), { origin, home } = await base(site, opt); let body = null, robots = null;
  try { body = await readRobots(site, origin, opt); } catch { body = null; } if (body) robots = parseRobots(body);
  const R = robots || parseRobots(''), bots = catalog.bots.filter(b => b.ai && b.evidence !== 'unconfirmed' && b.ua), blocked = bots.filter(b => !allowed(R, b.name, '/'));
  if (body === null) add('warn', 'robots.txt 读取失败', '服务器返回 5xx 或连接失败时，部分爬虫会当作全站禁止抓取'); else if (!body) add('info', '没有 robots.txt', '默认允许所有爬虫访问；需要区别对待不同爬虫时再添加');
  const label = { search: '页面很可能不会出现在它的回答来源中', user: '用户让它打开你的页面时会被拒绝', training: '内容不会用于训练，但通常不影响它的搜索', agent: '代理无法代替用户浏览你的网站', mixed: '厂商没有说明具体影响' };
  for (const p of ['search', 'user']) { const l = blocked.filter(b => b.purpose === p); if (l.length) add('bad', `robots.txt 拒绝了 ${l.slice(0, 4).map(b => b.name).join('、')}${l.length > 4 ? ` 等 ${l.length} 个` : ''}`, `${p === 'search' ? 'AI 搜索索引' : '用户触发'}类爬虫无法读取内容，${label[p]}`); }
  const tr = blocked.filter(b => b.purpose === 'training'); if (tr.length) add('info', `robots.txt 拒绝了 ${tr.length} 个训练爬虫`, `${tr.slice(0, 4).map(b => b.name).join('、')}${tr.length > 4 ? ' 等' : ''}；${label.training}`); if (body && !blocked.length) add('ok', 'robots.txt 允许 AI 爬虫访问首页', '没有发现针对 AI 爬虫的拒绝规则');
  const sm = await readSitemap(site, origin, R, opt); if (sm.paths.length) add('ok', '站点地图可访问', `包含 ${sm.paths.length.toLocaleString('en-US')} 个页面${R.sitemaps.length ? '' : '；建议在 robots.txt 中写明地址'}`); else add('warn', '没有读取到站点地图', '站点地图能帮助爬虫发现全部页面，也用于计算抓取覆盖率');
  const n = home.status === 200 ? textLen(home.text) : 0; if (home.status !== 200) add('bad', `首页返回 ${home.status}`, '爬虫读不到首页内容，请先排查服务器或防火墙'); else if (n < 200 && SHELL.test(home.text)) add('bad', '首页正文依赖脚本', `关闭 JavaScript 后只剩 ${n} 个字；多数 AI 爬虫不执行脚本，建议改为服务端输出`); else if (n < 200) add('warn', '首页可读文字很少', `不执行脚本时只能读到 ${n} 个字，AI 能引用的内容有限；如果正文由脚本生成，建议改为服务端输出`); else add('ok', '首页正文不依赖脚本', `关闭 JavaScript 后仍能读到 ${n.toLocaleString('en-US')} 个字`);
  if (home.status === 200) { if (/<meta[^>]+name=["']robots["'][^>]+noindex/i.test(home.text)) add('bad', '首页设置了 noindex', '搜索引擎和遵守该标记的 AI 搜索不会收录这个页面'); if (!/<title[^>]*>\s*\S/i.test(home.text) || !/<meta[^>]+name=["']description["']/i.test(home.text)) add('warn', '首页缺少标题或描述', '标题与描述是 AI 判断页面主题的重要线索'); if (/application\/ld\+json/i.test(home.text)) add('ok', '首页包含结构化数据', '已使用 JSON-LD 描述页面内容'); }
  let llms = false; try { const r = await safeFetch(origin + '/llms.txt', site.domains, opt); llms = r.status === 200 && !/html/i.test(r.type) && !/^\s*</.test(r.text); } catch { /* 视为没有 */ } const lr = stats.files.filter(f => /llms/.test(f.path) && catalog.get(f.bot).ai);
  if (llms) add('ok', 'llms.txt 可访问', lr.length ? `已被 ${[...new Set(lr.map(f => catalog.get(f.bot).name))].slice(0, 4).join('、')} 读取过` : '目前还没有 AI 爬虫读取过它'); else add('info', '没有 llms.txt', '这是社区提案，不是标准，主流厂商尚未承诺读取；内容较多的站点可以考虑添加');
  if (!stats.connected) add('warn', '还没有接入服务器日志', '接入后才能检查爬虫实际得到的响应与违规抓取', 'install'); else if (stats.hits) { const e = stats.err / stats.hits; if (e >= 0.03) add(e >= 0.15 ? 'bad' : 'warn', `${(e * 100).toFixed(1)}% 的 AI 请求失败`, `${stats.errPath ? '最多的是 ' + stats.errPath + '，' : ''}已迁移的页面建议设置 301 跳转`, 'crawled'); else add('ok', 'AI 请求响应正常', `近 30 天 ${stats.hits.toLocaleString('en-US')} 次请求中失败 ${(e * 100).toFixed(1)}%`); }
  const v = Object.entries(stats.viol).filter(([b]) => catalog.get(+b).ai); if (v.length) add('warn', `${v.length} 个 AI 爬虫访问了 robots.txt 禁止的地址`, v.slice(0, 3).map(([b, k]) => `${catalog.get(+b).name} ${k} 次`).join('，') + '；robots.txt 只是声明，需要强制拦截时请使用防火墙', 'hits');
  const order = { bad: 0, warn: 1, info: 2, ok: 3 }; items.sort((a, b) => order[a.level] - order[b.level]); return { at: Date.now(), origin, body, sitemapUrl: sm.url, sitemap: sm.paths, items };
}
export function robotsTable(site, catalog, stats, body) { const R = parseRobots(body || ''); return catalog.bots.filter(b => (b.ai || b.control || b.purpose === 'seo_search') && b.evidence !== 'unconfirmed' && b.evidence !== 'common').map(b => { const ok = allowed(R, b.name, '/'), r = rulesFor(R, b.name); return { name: b.name, vendor: b.vendor, purpose: b.purpose, control: !!b.control, allowed: ok, partial: ok && r.rules.some(x => !x.allow), hits: stats.by[b.id] || 0, viol: stats.viol[b.id] || 0 }; }); }
