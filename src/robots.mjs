// robots.txt（RFC 9309）与站点地图解析
export function parseRobots(txt) {
  const groups = [], maps = []; let cur = null, open = false;
  for (const raw of String(txt || '').slice(0, 512 * 1024).split(/\r\n|\r|\n/)) {
    const l = raw.replace(/#.*/, '').trim(), i = l.indexOf(':'); if (i < 0) continue;
    const k = l.slice(0, i).trim().toLowerCase(), v = l.slice(i + 1).trim();
    if (k === 'user-agent') { if (!open) groups.push(cur = { agents: [], rules: [] }); cur.agents.push(v.toLowerCase()); open = true; }
    else if (k === 'allow' || k === 'disallow') { open = false; if (cur && v) cur.rules.push({ allow: k === 'allow', len: v.length, re: rule(v) }); }
    else { if (k === 'sitemap') maps.push(v); else if (cur) open = false; }
  }
  return { groups, sitemaps: maps, cache: new Map() };
}
function rule(p) { const end = p.endsWith('$'), s = end ? p.slice(0, -1) : p; let d = s; try { d = decodeURIComponent(s); } catch { /* 保留原文 */ } return new RegExp('^' + d.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + (end ? '$' : '')); }
/** 命中产品名最具体的分组，多个同名分组合并 */
export function rulesFor(r, tokenName) {
  const t = tokenName.toLowerCase(), hit = r.cache.get(t); if (hit) return hit;
  let best = -1, rules = [], named = false;
  for (const g of r.groups) for (const a of g.agents) { const n = a === '*' ? 0 : t.startsWith(a) ? a.length : -1; if (n < 0 || n < best) continue; if (n > best) { best = n; rules = []; named = n > 0; } rules.push(...g.rules); }
  const o = { rules, named }; r.cache.set(t, o); return o;
}
export function allowed(r, tokenName, path) {
  if (path === '/robots.txt') return true; let w = null;
  for (const x of rulesFor(r, tokenName).rules) if (x.re.test(path) && (!w || x.len > w.len || (x.len === w.len && x.allow))) w = x;
  return w ? w.allow : true;
}
export function parseSitemap(xml) {
  const locs = [...String(xml).matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi)].map(m => m[1].replace(/&amp;/g, '&').replace(/&#38;/g, '&'));
  return { index: /<sitemapindex/i.test(xml), locs };
}
