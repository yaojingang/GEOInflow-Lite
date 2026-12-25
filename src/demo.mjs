// 演示数据：模拟的访问与抓取经由真实的识别、归类、核验与写入流程产生
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { classify } from './channel.mjs';
import { langName } from './collect.mjs';
import { log } from './config.mjs';
import { feed } from './logs.mjs';
import { province } from './places.mjs';
import { parseUa } from './ua.mjs';
import { addDays, dayKey, dayNum, dayStart } from './util.mjs';

const A = {
  name: '青禾照明官网', domain: 'qinghe-light.example', opt: { persist: true, exclude: ['/admin/*'] }, visits: 760, bots: 2300,
  pages: [['/', '青禾照明 | 商业与家居照明', 9, 1.4], ['/products/track-light', '磁吸轨道灯系列', 6, 1], ['/guide/color-temperature', '色温怎么选：2700K 到 6500K 的区别', 8, 5], ['/products/downlight', '防眩筒灯系列', 5, 1], ['/guide/living-room', '客厅无主灯设计指南', 6, 4], ['/cases/coffee-shop', '案例：社区咖啡馆照明改造', 3, 1.2], ['/guide/cri', '显色指数 Ra 与 R9 是什么', 4, 4.4], ['/contact', '联系我们', 1.2, .3], ['/guide/dimming', '调光方式对比：0-10V、DALI 与可控硅', 3, 3.4], ['/about', '关于青禾', 1.6, .6], ['/products/linear', '线性灯系列', 3, .9], ['/faq', '常见问题', 1.5, 1.8], ['/guide/kitchen', '厨房照明的照度标准', 2.6, 2.6], ['/news/2026-expo', '2026 光亚展参展信息', 1.4, .5], ['/cases/gallery', '案例：小型美术馆轨道照明', 1.4, .8], ['/guide/ugr', '眩光值 UGR 怎么看', 1.6, 2.4], ['/products/pendant', '餐厅吊灯系列', 1.7, .7], ['/guide/bedroom', '卧室灯光布置：主灯、床头灯与夜灯', 2, 2], ['/cases/hotel-lobby', '案例：精品酒店大堂', 1, .6], ['/products/outdoor', '户外与庭院灯具', 1.2, .6], ['/guide/lumen-watt', '流明与瓦数：亮度到底看哪个', 2.2, 2.8], ['/downloads', '资料下载', .8, .4], ['/news/new-factory', '中山新工厂投产', .5, .3], ['/guide/smart-home', '灯具接入智能家居的四种方式', 1.8, 2]],
  goals: [['提交咨询', 'event', 'inquiry'], ['查看联系方式', 'path', '/contact']], funnels: [['从指南到咨询', ['/guide/*', '/products/*', '/contact', 'event:inquiry']]], never: ['/products/retired-a', '/products/retired-b', '/news/2023-award', '/cases/office-2022', '/guide/bathroom-safety', '/news/2022-annual'], refs: ['https://www.zhulighting.example/thread/8821', 'https://jiaju-forum.example/t/1903', 'https://www.archdaily.example/projects/gallery']
};
const B = {
  name: '灯光笔记', domain: 'notes.example', opt: {}, visits: 170, bots: 620, pages: [['/', '灯光笔记', 6, 1.5], ['/post/first-lamp', '我的第一盏台灯', 3, 1], ['/post/warm-light', '为什么晚上要用暖光', 5, 3], ['/post/photo-light', '静物摄影的单灯布光', 4, 3], ['/post/led-flicker', '用手机检查 LED 频闪', 4, 4], ['/archive', '归档', 1, .6], ['/about', '关于我', 1, .4], ['/post/desk-setup', '书桌照明的三次改造', 3, 2]], goals: [], funnels: [], never: [], refs: ['https://www.v2ex.example/t/98122']
};
const PV = Object.fromEntries(Object.entries({ 广东: 19, 浙江: 13, 上海: 12, 江苏: 11, 北京: 10, 四川: 6, 山东: 5, 福建: 5, 湖北: 4, 河南: 4, 湖南: 3, 安徽: 3, 陕西: 2, 重庆: 2, 辽宁: 2, 河北: 2, 天津: 1.4, 云南: 1, 广西: 1, 江西: 1.2, 黑龙江: .8, 吉林: .6, 山西: .8, 贵州: .6, 香港: .8, 台湾: .5, 新疆: .3, 内蒙古: .4, 海南: .4, 甘肃: .3 }).map(([k, v]) => [province(k), v])), FC = { 美国: 5, 新加坡: 2, 日本: 1.6, 德国: 1, 英国: .8, 澳大利亚: .7 };
const W = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ', M = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/', I = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ', D = 'Mozilla/5.0 (Linux; Android 15; V2309A) AppleWebKit/537.36 (KHTML, like Gecko) ';
const UAS = [[W + 'Chrome/143.0.0.0 Safari/537.36', 30, '1920x1080'], [W + 'Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0', 11, '1536x864'], [M + '537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36', 8, '1512x982'], [M + '605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15', 4, '1440x900'], [I + 'Version/18.5 Mobile/15E148 Safari/604.1', 9, '390x844'], [I + 'Mobile/15E148 MicroMessenger/8.0.60', 9, '393x852'], [D + 'Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36 MicroMessenger/8.0.60', 8, '412x915'], [D + 'Chrome/138.0.0.0 Mobile Safari/537.36', 6, '412x915'], ['Mozilla/5.0 (Phone; OpenHarmony 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36 ArkWeb/6.0 Mobile HuaweiBrowser/5.0', 5, '1260x2720'], [W + 'Chrome/132.0.0.0 Safari/537.36 QQBrowser/19.0', 3, '1920x1080'], ['Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0', 2, '2560x1440'], ['Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1', 2, '820x1180']];
// [来源地址, 权重, 期末 / 期初 的增长倍数, 附加参数]
const SRC = [['', 27, 1], ['https://www.baidu.com/link?url=x', 21, .92], ['https://cn.bing.com/', 8, 1.05], ['https://www.google.com/', 6, 1], ['https://www.sogou.com/', 2.6, .9], ['https://www.so.com/s', 2, .9], ['https://www.doubao.com/', 1.5, 3.2], ['https://chatgpt.com/', 1.4, 2.4, 'utm_source=chatgpt.com'], ['https://www.kimi.com/', .6, 2], ['https://chat.deepseek.com/', .8, 1.8], ['https://yuanbao.tencent.com/', .45, 2.2], ['https://www.perplexity.ai/', .35, 1.6], ['https://claude.ai/', .2, 2], ['REF', 7, 1], ['https://www.xiaohongshu.com/explore', 3, 1.3], ['https://www.zhihu.com/question/1', 2.4, .9], ['', 2, 1, 'utm_source=newsletter&utm_medium=email&utm_campaign=winter-guide'], ['https://www.baidu.com/baidu.php', 2.2, 1.1, 'utm_source=baidu&utm_medium=cpc&utm_campaign=winter-sale']];
// [爬虫, 权重, 增长, 失败率, UA 模板]
const BOTS = [['GPTBot', 25, 1.7, .03], ['ClaudeBot', 17, 1.5, .02], ['Bytespider', 11, 1.2, .05], ['OAI-SearchBot', 8, 2.2, .02], ['ChatGPT-User', 7, 2.8, .02], ['Amazonbot', 5, 1, .07], ['PerplexityBot', 4, 1.4, .02], ['meta-externalagent', 6, 1.6, .04], ['CCBot', 2, 1, .03], ['Kimi-User', 1.6, 2.4, .02], ['Claude-User', 1.4, 2.6, .01], ['Claude-SearchBot', 2.2, 2, .02], ['Perplexity-User', 1.2, 1.6, .02], ['DeepSeekBot', 1, 1.6, .03], ['GoogleOther', 1.4, 1, .02], ['Google-Agent', .5, 3, .02], ['MistralAI-User', .3, 2, .02], ['Googlebot', 11, 1, .02], ['bingbot', 9, 1.1, .02], ['Baiduspider', 13, .9, .02], ['YisouSpider', 2, 1, .04], ['360Spider', 1.6, 1, .03], ['Sogou web spider', 1.5, 1, .03], ['Applebot', 1.6, 1, .02], ['AhrefsBot', 3, 1, .04], ['SemrushBot', 2.4, 1, .04]];

let seed = 20261223; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, ri = (a, b) => Math.floor(a + rnd() * (b - a + 1)), exp = m => -Math.log(1 - rnd()) * m;
function picker(list, w = x => x[1]) { const c = []; let s = 0; for (const x of list) c.push(s += w(x)); return () => { const r = rnd() * s; let l = 0, h = c.length - 1; while (l < h) { const m = l + h >> 1; c[m] < r ? l = m + 1 : h = m; } return list[l]; }; }
const toIp = n => [n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255].join('.'), num = ip => ip.split('.').reduce((a, x) => a * 256 + +x, 0);
const ipIn = c => { const [ip, k = 32] = c.split('/'); return toIp((num(ip) + ri(0, Math.min(65535, 2 ** (32 - k) - 1))) >>> 0); };
const human = picker(Array.from({ length: 24 }, (_, h) => [h, h < 6 ? .25 : h < 8 ? .8 : h < 12 ? 2.4 : h < 14 ? 1.8 : h < 18 ? 2.5 : h < 23 ? 2.2 : 1]));

class Sim {
  constructor(app) {
    this.app = app; const { geo, catalog, verifier, store } = app, pool = {}; for (let i = 0; i < 90000; i++) { const ip = toIp(ri(16777216, 3758096383)), g = geo.lookup(ip), k = g.region in PV && g.country === '中国' ? g.region : g.country in FC ? g.country : ''; if (k && (pool[k] ||= []).length < 400) pool[k].push(ip); }
    const places = Object.entries({ ...PV, ...FC }).filter(([k]) => pool[k]); this.place = picker(places); this.pool = pool; this.ua = picker(UAS); this.bots = [];
    for (const [name, w, g, e] of BOTS) { const b = catalog.bots.find(x => x.name === name); if (!b) continue; let ips = (b.ranges || []).flatMap(k => verifier.files[k]?.cidrs || []).filter(c => net.isIPv4(c.split('/')[0])).slice(0, 12).map(ipIn); if (b.cidrs) ips = b.cidrs.filter(c => /\./.test(c)).slice(0, 8).map(ipIn); if (!ips.length) ips = Array.from({ length: 6 }, () => (pool['北京市'] || ['203.0.113.9'])[ri(0, 5)]); if (b.rdns && !b.ranges) for (const ip of ips) store.run('INSERT OR REPLACE INTO ip_cache(ip,host,at) VALUES(?,?,?)', ip, `crawl-${ip.replaceAll('.', '-')}${b.rdns[0]}`, Date.now() + 300 * 864e5); this.bots.push({ b, w, g, e, ips, ua: `Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ${b.ua.replace(/\/$/, '')}/1.0)` }); }
    this.known = new Map();
  }
  env(site, def, s, ua, ip, scr) { const ref = s[0] === 'REF' ? def.refs[ri(0, def.refs.length - 1)] : s[0], u = parseUa(ua); return () => ({ ...classify({ ref, query: s[3] || '', domains: site.domains, app: u.browser }), ...this.app.geo.lookup(ip), ...u, screen: scr.replace('x', '×'), lang: langName(this.app.geo.lookup(ip).country === '中国' ? 'zh-CN' : 'en-US') }); }
  /** 一次访问展开成浏览、阅读与事件 */
  visit(site, def, ts, t, out) {
    const src = picker(SRC, s => s[1] * (1 + (s[2] - 1) * t))(), ai = /doubao|chatgpt|kimi|deepseek|yuanbao|perplexity|claude/.test(src[0]); let known = this.known.get(site.id); if (!known) this.known.set(site.id, known = []); let who;
    if (known.length > 200 && rnd() < .24) who = known[known.length - 1 - Math.floor(Math.min(known.length - 1, exp(known.length * .12 + 300)))]; else { const [ua, , scr] = this.ua(), [pl] = this.place(), l = this.pool[pl]; who = { vid: 'demo' + (seed + known.length * 7919).toString(36) + known.length.toString(36), ua, scr, ip: l[ri(0, l.length - 1)] }; known.push(who); if (known.length > 40000) known.splice(0, 10000); }
    const env = this.env(site, def, src, who.ua, who.ip, who.scr), base = { vid: who.vid, ip: who.ip, ua: who.ua }, page = picker(def.pages, p => p[2] * (ai && p[0].startsWith('/guide') ? 4 : 1)), n = rnd() < (ai ? .3 : .44) ? 1 : 1 + Math.ceil(exp(ai ? 2.6 : 2)); let p = page(), at = ts;
    for (let i = 0; i < Math.min(n, 14); i++) {
      const cid = `${ts.toString(36)}${i}${who.vid}`, eng = Math.round(Math.min(900, 3 + exp((n === 1 ? 22 : 34) * (ai ? 1.5 : 1) * (p[0].startsWith('/guide') ? 1.5 : 1)))), a = at; out.push([a, () => this.app.engine.view(site, { ...base, ts: a, path: p0, title: t0, cid, env })]); const p0 = p[0], t0 = p[1], end = a + eng * 1000 + ri(500, 2500); out.push([end, () => this.app.engine.engage(site, { ...base, ts: end, cid, eng, scroll: Math.min(100, 25 + eng) })]);
      const ev = (name, props) => { const e = a + Math.min(eng * 700, 4e4); out.push([e, () => this.app.engine.event(site, { ...base, ts: e, path: p0, name, props, env })]); };
      if (p0 === '/contact' && rnd() < (ai ? .5 : .3)) ev('inquiry', { type: ['工程采购', '家装', '经销合作'][ri(0, 2)] }); else if (p0 === '/downloads' && rnd() < .7) ev('download', { file: ['/files/2026-catalog.pdf', '/files/track-light.pdf', '/files/ies-pack.zip'][ri(0, 2)] }); else if (rnd() < .04) ev('outbound', { url: ['mall.example/qinghe', 'map.example/zhongshan'][ri(0, 1)] }); else if (p0.startsWith('/cases') && rnd() < .3) ev('play-video', { name: t0 });
      at = end + ri(200, 3000); let q = page(), k = 0; while (q === p && k++ < 4) q = page(); if (def === A && p0.startsWith('/products') && rnd() < (ai ? .24 : .12)) q = def.pages.find(x => x[0] === '/contact'); p = q;
    }
  }
  bot(site, def, ts, t) {
    const x = this.pick(t), r = rnd(), f = p => { let ip = x.ips[ri(0, x.ips.length - 1)]; if (x.b.name === 'GPTBot' && rnd() < .014) ip = this.pool['四川省']?.[3] || ip; let path = p, st = 200; const z = rnd(); if (z < x.e) { [path, st] = rnd() < .62 ? ['/products/old-series', 404] : rnd() < .6 ? ['/api/quote', 500] : ['/wp-login.php', 403]; } else if (z < x.e + .06) st = 304; else if (z < x.e + .1) { path = '/product/track'; st = 301; } feed(this.app.engine, site, { host: def.domain, ip, xff: '', ts, method: 'GET', path, status: st, bytes: st === 200 ? ri(14000, 62000) : ri(0, 900), ua: x.ua, ref: '', ms: ri(18, 240) }); };
    if (r < .03) return f('/robots.txt'); if (r < .04) return f('/sitemap.xml'); if (r < .042) return f('/llms.txt'); if (r < .12) return f('/assets/main.css'); f(this.bpage.get(def)()[0]);
  }
  setTrend(t) { this.pick = picker(this.bots, x => x.w * (1 + (x.g - 1) * t)); this.bpage ||= new Map([A, B].map(d => [d, picker(d.pages, p => p[3])])); }
  odd(site, def, ts) { const l = ['Mozilla/5.0 (compatible; NewCrawler/1.0; +https://newcrawler.example/bot)', 'python-requests/2.32', 'Go-http-client/2.0', 'Mozilla/5.0 (compatible; SiteCheckBot/2.1)']; feed(this.app.engine, site, { host: def.domain, ip: '198.51.100.7', xff: '', ts, method: 'GET', path: def.pages[ri(0, 5)][0], status: 200, bytes: 9000, ua: l[ri(0, 3)], ref: '', ms: 40 }); }
}

export async function seedDemo(app, { days = 100, now = Date.now(), scale = 1 } = {}) {
  const { store, engine } = app, sites = []; app.auth && !app.auth.ready && await app.auth.setPassword('geoinflow-demo'); store.setKv('demo', true);
  for (const d of [A, B]) {
    const pid = d === A ? 'demo' : 'blog'; store.run('INSERT INTO site(pid,name,domain,timezone,key,opt,created) VALUES(?,?,?,?,?,?,?)', pid, d.name, d.domain, 'Asia/Shanghai', 'gi_demo_key_' + pid, JSON.stringify(d.opt), now - days * 864e5); const id = store.get('SELECT id FROM site WHERE pid=?', pid).id;
    for (const g of d.goals) store.run('INSERT INTO goal(site,name,type,match) VALUES(?,?,?,?)', id, ...g); for (const [n, s] of d.funnels) store.run('INSERT INTO funnel(site,name,steps) VALUES(?,?,?)', id, n, JSON.stringify(s));
    if (d === A) { store.run('INSERT INTO robots(site,at,body) VALUES(?,?,?)', id, now - days * 864e5, `User-agent: *\nDisallow: /admin/\nDisallow: /api/\n\nUser-agent: PerplexityBot\nDisallow: /\n\nSitemap: https://${d.domain}/sitemap.xml\n`); for (const p of [...d.pages.map(x => x[0]), ...d.never]) store.run('INSERT INTO sitemap(site,path) VALUES(?,?)', id, store.id(p)); store.setKv('sitemap:' + id, { at: now - 36e5 }); }
    store.run("INSERT INTO source(site,kind,name,format,lines,bad,last) VALUES(?,'agent',?,'combined',?,3,?)", id, `demo:/www/wwwlogs/${d.domain}.log`, days * d.bots, now); sites.push([id, d]);
  }
  engine.loadSites(); const sim = new Sim(app); let n = 0, t0 = Date.now();
  for (let i = days; i >= 0; i--) {
    const out = [], t = 1 - i / days; sim.setTrend(t);
    for (const [id, d] of sites) {
      const s = engine.sites.get(id), day = addDays(dayKey(now, s.tz), -i), a = dayStart(day, s.tz), wd = (dayNum(day) + 3) % 7, k = (wd > 4 ? .72 : 1.06) * (.88 + rnd() * .24), V = Math.round(scale * d.visits * (.75 + .4 * t) * k), H = Math.round(scale * d.bots * (.55 + .6 * t) * (.8 + rnd() * .45));
      for (let j = 0; j < V; j++) { const ts = a + human()[0] * 36e5 + ri(0, 3599999); if (ts < now - 1000) sim.visit(s, d, ts, t, out); }
      for (let j = 0; j < H; j++) { const ts = a + ri(0, 86399999); if (ts < now) out.push([ts, () => sim.bot(s, d, ts, t)]); } for (let j = 0; j < H / 60; j++) { const ts = a + ri(0, 86399999); if (ts < now) out.push([ts, () => sim.odd(s, d, ts)]); }
    }
    out.sort((x, y) => x[0] - y[0]); let c = 0; for (const [ts, f] of out) { if (ts > now) break; f(); n++; if (++c % 4000 === 0) { engine.flush(); engine.expire(ts); } } engine.flush(); engine.expire(out.at(-1)?.[0] || 0);
  }
  const id = sites[0][0], stat = { at: now - 2 * 36e5, origin: 'https://' + A.domain, body: store.get('SELECT body FROM robots WHERE site=?', id).body, sitemapUrl: `https://${A.domain}/sitemap.xml`, items: [{ level: 'bad', title: 'robots.txt 拒绝了 PerplexityBot', detail: 'AI 搜索索引类爬虫无法读取内容，页面很可能不会出现在它的回答来源中' }, { level: 'warn', title: 'AI 请求中有失败', detail: '最多的是 /products/old-series，已迁移的页面建议设置 301 跳转', page: 'crawled' }, { level: 'info', title: '没有 llms.txt', detail: '这是社区提案，不是标准，主流厂商尚未承诺读取；内容较多的站点可以考虑添加' }, { level: 'ok', title: '站点地图可访问', detail: `包含 ${A.pages.length + A.never.length} 个页面` }, { level: 'ok', title: '首页正文不依赖脚本', detail: '关闭 JavaScript 后仍能读到 1,820 个字' }] }; store.run('INSERT INTO audit(site,at,body) VALUES(?,?,?)', id, stat.at, JSON.stringify(stat));
  for (const [i] of sites) engine.lastSeen.set('t' + i, now); return { sim, sites, events: n, ms: Date.now() - t0 };
}
/** 让演示后台持续有新的访问 */
export function liveDemo(app, sim, sites) {
  const pend = []; sim.setTrend(1); return setInterval(() => { const now = Date.now(); for (const [id, d] of sites) { const s = app.engine.sites.get(id); if (!s) continue; if (rnd() < d.visits / 26000) sim.visit(s, d, now, 1, pend); if (rnd() < d.bots / 43000) sim.bot(s, d, now, 1); } pend.sort((a, b) => a[0] - b[0]); while (pend.length && pend[0][0] <= now) pend.shift()[1](); }, 1000);
}
export async function demo(cfg, args) {
  const { core, lock, start } = await import('./app.mjs'), has = fs.existsSync(path.join(cfg.dir, 'core.db')); cfg.offline = true;
  if (!has) { const un = lock(cfg.dir), a = core(cfg); log('正在生成演示数据，大约需要半分钟'); const r = await seedDemo(a, { days: Number(args.days) || 100 }); a.engine.stop(); a.store.close(); un(); log(`已写入 ${r.events.toLocaleString('en-US')} 条模拟记录，用时 ${(r.ms / 1000).toFixed(1)} 秒`); }
  if (args['no-serve']) return; const app = await start(cfg); if (!app.store.kv('demo')) { log('这个目录不是演示数据，已按普通方式启动'); } else { const sim = new Sim(app), sites = [['demo', A], ['blog', B]].map(([p, d]) => [app.engine.byPid.get(p)?.id, d]).filter(x => x[0]); const t = liveDemo(app, sim, sites); log('演示账户密码：geoinflow-demo（数据均为模拟）'); app.demoTimer = t; }
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, async () => { clearInterval(app.demoTimer); await app.close(); process.exit(0); });
}
