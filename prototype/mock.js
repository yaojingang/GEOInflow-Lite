/* 原型数据层模拟后台接口，浏览时无需启动服务。 */
(() => {
  const GI = window.GI;
  let userId = 1;
  const users = [{ id: userId, username: '青禾运营', role: 'site_admin', sites: ['demo', 'blog'] }];
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, ri = (a, b) => Math.round(a + rnd() * (b - a));
  const site = { pid: 'demo', name: '青禾照明官网', domain: 'qinghe-light.example', timezone: 'Asia/Shanghai' }, site2 = { pid: 'blog', name: '灯光笔记', domain: 'notes.example', timezone: 'Asia/Shanghai' };
  const PAGES = [['/', '青禾照明 | 商业与家居照明'], ['/products/track-light', '磁吸轨道灯系列'], ['/guide/color-temperature', '色温怎么选：2700K 到 6500K 的区别'], ['/products/downlight', '防眩筒灯系列'], ['/guide/living-room', '客厅无主灯设计指南'], ['/cases/coffee-shop', '案例：社区咖啡馆照明改造'], ['/guide/cri', '显色指数 Ra 与 R9 是什么'], ['/contact', '联系我们'], ['/guide/dimming', '调光方式对比：0-10V、DALI 与可控硅'], ['/about', '关于青禾'], ['/products/linear', '线性灯系列'], ['/faq', '常见问题'], ['/guide/kitchen', '厨房照明的照度标准'], ['/news/2026-expo', '2026 光亚展参展信息'], ['/cases/gallery', '案例：小型美术馆轨道照明']];
  const BOTS = [[1, 'GPTBot', 'OpenAI', 'training', 1], [2, 'ClaudeBot', 'Anthropic', 'training', 1], [3, 'Bytespider', '字节跳动', 'mixed', 1], [4, 'OAI-SearchBot', 'OpenAI', 'search', 1], [5, 'ChatGPT-User', 'OpenAI', 'user', 1], [6, 'PerplexityBot', 'Perplexity', 'search', 1], [7, 'Amazonbot', 'Amazon', 'training', 1], [8, 'meta-externalagent', 'Meta', 'training', 1], [9, 'Kimi-User', '月之暗面', 'user', 1], [10, 'Claude-User', 'Anthropic', 'user', 1], [11, 'Google-Agent', 'Google', 'agent', 1], [12, 'Baiduspider', '百度', 'seo_search', 0], [13, 'Googlebot', 'Google', 'seo_search', 0], [14, 'bingbot', '微软', 'seo_search', 0]];
  const n = 7, labels = ['12/17', '12/18', '12/19', '12/20', '12/21', '12/22', '12/23'], full = ['12月17日 周四', '12月18日 周五', '12月19日 周六', '12月20日 周日', '12月21日 周一', '12月22日 周二', '12月23日 周三'];
  // 原型固定展示截至 12 月 23 日 12:30 的七个样本点。
  const trendDates = [...full.slice(0, -1), full.at(-1) + '（进行中）'];
  const dailyTitles = r => full.map((day, i) => {
    const before = r === '30d' ? `11月${17 + i}日` : `12月${10 + i}日`;
    return `${day} 对比 ${before}` + (i === n - 1 ? ' · 截至 12:30' : '');
  });
  const trendAxis = q => {
    const r = q.get('r') || '7d', compare = q.get('c') !== '0';
    if (r === 'today') {
      const hours = labels.map((_, i) => `${6 + i}:00`);
      return {
        labels: hours, full: hours.map((h, i) => `12月23日 ${h}–${7 + i}:00` + (i === n - 1 ? '（进行中）' : '')),
        hover: compare ? hours.map((h, i) => `12月23日 对比 12月22日 · ${h}` + (i === n - 1 ? ' 起，截至 12:30' : `–${7 + i}:00`)) : undefined
      };
    }
    if (r === '7d' || r === '30d') return { labels, full: trendDates, hover: compare ? dailyTitles(r) : undefined };
    return { labels, full };
  };
  const ser = (b, v) => labels.map((_, i) => Math.round(b * (1 + (i % 7 === 2 || i % 7 === 3 ? -0.24 : 0.05) + (rnd() - 0.5) * v))), sum = a => a.reduce((x, y) => x + y, 0);
  const uv = ser(486, .2), pv = uv.map(v => Math.round(v * 2.7)), visits = uv.map(v => Math.round(v * 1.18)), ai = ser(1240, .5), search = ser(420, .3), other = ser(180, .5), aiRef = ser(64, .4), prev = { uv: ser(440, .2), pv: ser(1190, .2), visits: ser(520, .2), ai: ser(920, .5), aiRef: ser(46, .4) };
  const kv = (v, p) => ({ v, p }), heat = (b, f) => Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, i) => Math.round(b * f(i, d) * (0.7 + rnd() * .6))));
  const day = (i, d) => (i < 7 ? .08 : i < 9 ? .4 : i < 12 ? 1 : i < 14 ? .7 : i < 18 ? .95 : i < 23 ? .8 : .3) * (d > 4 ? .65 : 1), flat = i => .6 + .4 * Math.sin(i / 3);
  const PLAT = [['openai', 'ChatGPT', 3120, 186], ['bytedance', '豆包', 1680, 124], ['moonshot', 'Kimi', 420, 58], ['deepseek', 'DeepSeek', 0, 47], ['anthropic', 'Claude', 2240, 12], ['perplexity', 'Perplexity', 640, 21], ['tencent', '腾讯元宝', 0, 26], ['amazon', 'Amazon', 460, 0], ['meta', 'Meta', 390, 0]];
  const chans = [['search', 1386], ['direct', 1240], ['ai', 474], ['referral', 402], ['social', 356], ['campaign', 158]];
  const row = (name, v, ch) => ({ name, channel: ch, uv: Math.round(v * .86), visits: v, pv: Math.round(v * 2.4), bounces: Math.round(v * (.35 + rnd() * .2)), eng: Math.round(v * (40 + rnd() * 60)), conv: Math.round(v * rnd() * .06) });
  const pages = PAGES.map(([path, title], i) => ({ path, title, pv: Math.round(2600 / (i + 1.4)), uv: Math.round(1700 / (i + 1.4)), entries: Math.round(1200 / (i + 1.2)), bounces: Math.round(460 / (i + 1.2)), exits: Math.round(700 / (i + 1)), eng: Math.round(2600 / (i + 1.4) * (25 + rnd() * 90)), scroll: 5600, scrollN: 100, ai: Math.round(path.startsWith('/guide') ? 900 / (i * .3 + 1) : 420 / (i * .5 + 1)), aiRef: ri(0, 60) }));
  const bots = BOTS.map(([id, name, vendor, purpose, isAi], i) => { const h = Math.round(2600 / (i * .55 + 1)), e4 = Math.round(h * rnd() * .06), e5 = Math.round(h * rnd() * .012), redir = Math.round(h * .09); return { id, name, vendor, purpose, ai: !!isAi, hits: h, prev: Math.round(h * (.6 + rnd() * .7)), pages: ri(20, 130), ok: h - e4 - e5 - redir, redir, e4, e5, bytes: h * 21000, verify: ['ok', 'weak', 'ok', 'ok', 'ok', 'ok', 'ok', 'none', 'ok', 'ok', 'ok', 'ok', 'ok', 'fake'][i], last: Date.now() - ri(1, 400) * 6e4, trend: ser(h / 7, .7) }; });
  const now = Date.now(), W = ['上海市', '浙江省 杭州市', '广东省 深圳市', '北京市', '四川省 成都市', '中国台湾省 台北市', '美国 洛杉矶'], ENV = [['Chrome', 'Windows'], ['Safari', 'iOS'], ['微信', 'Android'], ['Edge', 'Windows'], ['Chrome', 'macOS']];
  const landing = pages.slice(0, 6).map(({ path, title }) => ({ path, title }));
  const referralRows = id => {
    const visits = PLAT.find(p => p[0] === id)?.[3] || 0, weights = [0, 38, 60, 76, 88, 96, 100];
    return landing.map((p, i) => ({ ...p, visits: Math.round(visits * weights[i + 1] / 100) - Math.round(visits * weights[i] / 100) })).filter(r => r.visits);
  };
  const issues = [
    ['/products/old-series', '404', 36], ['/guide/color-temperature', 'slow', 24], ['/catalog', 'timeout', 13],
    ['/news/lighting-fair', '404', 9], ['/products/downlight', 'slow', 8], ['/guide/track', '404', 6],
    ['/cases/showroom', '404', 5], ['/contact-us', '404', 4], ['/downloads/2024.pdf', '404', 2]
  ].map(([path, kind, n]) => ({ path, kind, n }));
  const R = {
    live: () => ({ active: 14 }),
    issues: q => {
      const kind = q.get('kind'), path = q.get('path'), size = path ? 10 : 5, start = (Number(q.get('page') || 1) - 1) * size;
      const domain = q.get('site') === site2.pid ? site2.domain : site.domain;
      const list = issues.filter(r => !kind || r.kind === kind).map(r => ({ ...r, url: 'https://' + domain + r.path }));
      const data = path ? Array.from({ length: list.find(r => r.path === path)?.n || 0 }, (_, i) => ({
        ts: now - (i + 1) * 79500, who: ['浏览器', 'GPTBot', 'ClaudeBot'][i % 3],
        ref: i % 3 === 0 ? domain + '/products' : '', status: { '404': 404, slow: 200, timeout: 504 }[kind],
        ms: (kind === '404' ? 32 : kind === 'timeout' ? 30000 : 3240) + i * 7
      })) : list;
      return { rows: data.slice(start, start + size), total: data.length, pages: Math.ceil(data.length / size), snapshot: 1, asOf: now, slowMs: 3000, timeouts: [408, 504, 524], connected: true };
    },
    overview: q => ({ kpi: { uv: kv(sum(uv), sum(prev.uv)), pv: kv(sum(pv), sum(prev.pv)), visits: kv(sum(visits), sum(prev.visits)), bounce: kv(.412, .438), eng: kv(76, 71), ai: kv(sum(ai), sum(prev.ai)), aiRef: kv(sum(aiRef), sum(prev.aiRef)), aiPages: kv(118, 96), ratio: kv(sum(ai) / sum(aiRef), 20.1) }, uvNote: '按天去重后相加；开启访客标识后可跨天去重', series: { ...trendAxis(q), uv, pv, visits, ai, search, other, aiRef, prev }, platforms: PLAT.map(([id, name, crawl, ref]) => ({ id, name, crawl, ref })), pages: pages.map(p => ({ path: p.path, title: p.title, pv: p.pv, ai: p.ai })), channels: chans.map(([key, visits]) => ({ key, visits })), heat: { human: heat(90, day), ai: heat(60, flat) },
      insights: [{ tone: 'up', text: 'AI 抓取比上期增加 34%，主要来自 GPTBot 与 ClaudeBot', page: 'crawlers' }, { tone: 'warn', text: 'Amazonbot 有 5.8% 的请求返回 4xx，集中在 /products/old-series', page: 'crawled' }, { tone: 'up', text: '来自豆包的访问翻倍，多数落在「色温怎么选」', page: 'referrals' }, { tone: 'info', text: '站点地图中有 23 个页面从未被 AI 抓取', page: 'crawled' }, { tone: 'down', text: '社交媒体带来的访问比上期减少 18%', page: 'sources' }], setup: [], places: [['广东省', 612], ['浙江省', 420], ['上海市', 388], ['江苏省', 344], ['中国台湾省', 154], ['美国', 142]].map(([name, uv]) => ({ name, uv })) }),
    page: () => ({ title: PAGES[2][1], url: 'https://qinghe-light.example/guide/color-temperature', pv: 868, pvPrev: 720, eng: 118, ai: 562, aiPrev: 410, aiRef: 74, series: { labels, full, pv: ser(124, .3), ai: ser(80, .6) }, sources: [{ name: '百度', n: 210 }, { name: '豆包', n: 74 }, { name: '直接访问', n: 60 }], bots: bots.slice(0, 6).map(b => ({ name: b.name, n: Math.round(b.hits / 9) })) }),
    realtime: () => ({ active: 14, pv30: 96, ai30: 143, search30: 31, minutes: { human: Array.from({ length: 30 }, () => ri(0, 7)), ai: Array.from({ length: 30 }, () => ri(0, 11)) }, pages: PAGES.slice(0, 6).map(([p, t], i) => ({ name: p, title: t, n: 9 - i })), sources: [['百度', 8], ['直接访问', 7], ['豆包', 3], ['ChatGPT', 2], ['微信', 2]].map(([name, n]) => ({ name, n })), bots: bots.slice(0, 6).map((b, i) => ({ name: b.name, n: 40 - i * 6 })), feed: Array.from({ length: 24 }, (_, i) => { const a = rnd() > .5, b = bots[ri(0, 9)], p = PAGES[ri(0, 14)][0]; return a ? { ts: now - i * 41e3, kind: 'human', who: `${W[ri(0, 6)]} · ${ENV[ri(0, 4)][0]}`, path: p, note: ['百度', '直接访问', '豆包'][ri(0, 2)] } : { ts: now - i * 41e3, kind: 'ai', who: b.name, path: rnd() > .9 ? '/products/old-series' : p, status: rnd() > .9 ? 404 : 200, note: b.vendor }; }) }),
    sources: () => { const m = { search: [['百度', 742], ['必应', 288], ['Google', 196], ['搜狗', 92], ['360 搜索', 68]], ai: PLAT.filter(p => p[3]).map(p => [p[1], p[3]]), social: [['微信', 204], ['小红书', 96], ['知乎', 56]], referral: [['zhulighting.example', 212], ['jiaju-forum.example', 118], ['archdaily.example', 72]] }, o = {}; for (const k in m) o[k] = m[k].map(([a, v]) => row(a, v, k)).sort((a, b) => b.visits - a.visits); return { series: { labels, full, channels: Object.fromEntries(chans.map(([k, v]) => [k, ser(v / 7, .3)])) }, channels: chans.map(([key, visits]) => ({ key, visits })), ...o, utm: Object.fromEntries(Object.entries({ campaign: [['winter-sale', 98], ['expo-2026', 60]], source: [['newsletter', 66], ['wechat', 92]], medium: [['cpc', 98], ['email', 60]] }).map(([k, l]) => [k, l.map(([n, v]) => { const { channel, ...r } = row(n, v); return r; })])), all: [row('直接访问', 1240, 'direct'), ...o.search, ...o.ai, ...o.social, ...o.referral] }; },
    pages: () => ({ pages, entry: pages.map(p => ({ path: p.path, title: p.title, n: p.entries })), exit: pages.map(p => ({ path: p.path, title: p.title, n: p.exits })), dirs: [['/guide', 3210], ['/products', 2480], ['/', 1857], ['/cases', 720]].map(([name, pv]) => ({ name, pv })) }),
    audience: q => {
      if (q?.has('province')) {
        const name = q.get('province'), data = R.audience();
        const byProvince = { 广东省: ['深圳市', '广州市', '中山市'], 浙江省: ['杭州市'], 江苏省: ['苏州市'], 四川省: ['成都市'], 中国台湾省: ['台北市'] };
        const cities = data.cities.filter(r => r.name === name || byProvince[name]?.includes(r.name)).sort((a, b) => b.uv - a.uv);
        const total = data.regions.find(r => r.name === name)?.uv || 0;
        return { cities, unknown: Math.max(0, total - cities.reduce((sum, r) => sum + r.uv, 0)), clipped: false };
      }
      const r = (a, k = 1) => a.map(([name, v]) => ({ name, uv: Math.round(v * k) })); return { geo: { region: true }, countries: r([['中国', 2980], ['美国', 142], ['新加坡', 66], ['日本', 48], ['德国', 31]]), regions: r([['广东省', 612], ['浙江省', 420], ['上海市', 388], ['江苏省', 344], ['北京市', 301], ['四川省', 180], ['山东省', 142], ['福建省', 128], ['湖北省', 96], ['河南省', 88], ['湖南省', 74], ['安徽省', 66], ['陕西省', 52], ['重庆市', 49], ['辽宁省', 40], ['云南省', 22], ['黑龙江省', 18], ['新疆维吾尔自治区', 9], ['中国台湾省', 154], ['中国香港特别行政区', 26]]), cities: r([['上海市', 388], ['深圳市', 302], ['杭州市', 266], ['北京市', 301], ['广州市', 210], ['成都市', 160], ['苏州市', 122], ['中山市', 98], ['台北市', 72]]), abroad: r([['美国·洛杉矶', 38], ['美国·纽约', 31], ['新加坡', 66], ['日本·东京', 29], ['德国·法兰克福', 18], ['英国·伦敦', 12], ['加拿大·伦敦', 2]]), browsers: r([['Chrome', 1420], ['微信', 760], ['Safari', 540], ['Edge', 402], ['Firefox', 60]]), os: r([['Windows', 1380], ['iOS', 720], ['Android', 690], ['macOS', 380], ['Linux', 46]]), devices: r([['电脑', 1810], ['手机', 1370], ['平板', 90]]), screens: r([['1920×1080', 820], ['390×844', 510], ['1536×864', 380], ['2560×1440', 190], ['412×915', 160]]), langs: r([['简体中文', 2870], ['英语', 230], ['繁体中文', 78], ['日语', 40]]) }; },
    goals: q => ({ visits: sum(visits), goals: [{ id: 1, name: '提交咨询', type: 'event', match: 'inquiry', hits: 86, visits: 79, prev: 61 }, { id: 2, name: '查看联系方式', type: 'path', match: '/contact', hits: 290, visits: 248, prev: 251 }], series: { ...trendAxis(q), conv: ser(46, .4), prev: ser(40, .4) }, channels: chans.map(([key, visits]) => ({ key, visits, conv: Math.round(visits * (key === 'ai' ? .092 : .03 + rnd() * .04)) })), funnels: [{ id: 1, name: '从指南到咨询', steps: [{ name: '/guide/*', value: 1180 }, { name: '/products/*', value: 462 }, { name: '/contact', value: 148 }, { name: 'event:inquiry', value: 57 }] }], events: [['inquiry', '', 86, 79], ['outbound', '点击外链', 214, 180], ['download', '下载文件', 132, 121], ['play-video', '', 75, 70]].map(([name, label, hits, uv]) => ({ name, label, hits, uv })), props: [{ event: 'inquiry', prop: 'type', value: '工程采购', hits: 41 }, { event: 'inquiry', prop: 'type', value: '家装', hits: 33 }] }),
    retention: () => ({ enabled: true, fresh: 2410, back: 862, series: { labels, full, fresh: ser(340, .3), back: ser(120, .3) }, head: ['首周', '第 1 周', '第 2 周', '第 3 周', '第 4 周', '第 5 周'], cohorts: [6, 5, 4, 3, 2, 1].map((k, i) => { const size = ri(1900, 2600); return { label: ['11月16日', '11月23日', '11月30日', '12月7日', '12月14日', '12月21日'][i], size, cells: Array.from({ length: 6 }, (_, j) => j < k ? j ? Math.round(size * (.16 / j + rnd() * .03)) : size : null) }; }) }),
    visits: () => ({ days: 90, clipped: false, next: '1', rows: Array.from({ length: 30 }, (_, i) => { const e = ENV[ri(0, 4)], p = PAGES[ri(0, 9)], c = [['search', '百度'], ['direct', ''], ['ai', '豆包'], ['ai', 'ChatGPT'], ['social', '小红书']][ri(0, 4)]; return { id: String(i), ts: now - i * 13e4, place: W[i % 7], channel: c[0], source: c[1], entry: p[0], title: p[1], browser: e[0], os: e[1], pv: ri(1, 7), eng: ri(3, 240), conv: rnd() > .9 ? 1 : 0, fresh: rnd() > .6 }; }) }),
    visit: () => ({ visit: { place: '中国 浙江省 杭州市', source: '豆包', ref: 'https://www.doubao.com/', device: '电脑', os: 'Windows', browser: 'Chrome', screen: '1920×1080', lang: '简体中文', dur: 312, eng: 188 }, timeline: [{ ts: now - 312e3, type: 'view', path: PAGES[2][0], title: PAGES[2][1], eng: 96 }, { ts: now - 190e3, type: 'view', path: PAGES[1][0], title: PAGES[1][1], eng: 52 }, { ts: now - 90e3, type: 'view', path: PAGES[7][0], title: PAGES[7][1], eng: 40 }, { ts: now - 40e3, type: 'event', name: 'inquiry', props: 'type=工程采购' }] }),
    options: () => ({ values: PAGES.map(p => p[0]) }),
    crawlers: () => ({ connected: true, kpi: { hits: kv(sum(ai), sum(prev.ai)), bots: kv(11, 9), pages: kv(118, 96), err: kv(.031, .024), verified: kv(.71, .7), bytes: kv(186e6, 141e6) }, series: { labels, full, purposes: { training: ser(700, .5), search: ser(240, .5), user: ser(180, .6), agent: ser(24, .9), mixed: ser(130, .5) } }, purposes: { training: 4900, search: 1680, user: 1260, agent: 168, mixed: 910 }, bots, status: { ok: 7710, redir: 690, e4: 246, e5: 41 }, heat: heat(60, flat), unknown: [{ ua: 'Mozilla/5.0 (compatible; NewCrawler/1.0; +https://newcrawler.example/bot)', hits: 64 }, { ua: 'python-requests/2.32', hits: 41 }] }),
    bot: () => ({ info: { name: 'GPTBot', vendor: 'OpenAI', purpose: 'training', pattern: 'GPTBot', doc: 'https://platform.openai.com/docs/bots', evidence: 'official', robots: true, note: '用于收集可能用于训练基础模型的内容' }, series: { labels, full, hits: ser(370, .6) }, pages: pages.slice(0, 8).map(p => ({ path: p.path, title: p.title, n: p.ai })), status: [{ code: 200, n: 2310 }, { code: 304, n: 210 }, { code: 404, n: 66 }] }),
    crawled: () => ({ connected: true, kpi: { pages: kv(118, 96), coverage: .83, never: 23, errPages: 7 }, matrix: { cols: bots.slice(0, 7).map(b => b.name), rows: pages.slice(0, 10).map(p => ({ path: p.path, title: p.title, values: bots.slice(0, 7).map(b => Math.round(p.ai * b.hits / 9000 * (rnd() * 1.6))) })) }, dirs: [['/guide', 4210], ['/products', 2190], ['/cases', 980], ['/', 640], ['/news', 410], ['/about', 220], ['/faq', 180]].map(([name, value]) => ({ name, value })), pages: pages.map(p => ({ path: p.path, title: p.title, hits: p.ai, training: Math.round(p.ai * .55), search: Math.round(p.ai * .2), user: Math.round(p.ai * .18), bots: ri(3, 11), err: rnd() > .8 ? ri(1, 9) : 0, pv: p.pv, last: now - ri(1, 900) * 6e4 })), sitemap: { count: 141, at: now - 36e5 }, never: ['/products/retired-a', '/news/2023-award', '/cases/office', '/guide/bathroom'].map((path, i) => ({ path, pv: 40 - i * 9 })), errors: [{ path: '/products/old-series', status: 404, n: 118 }, { path: '/wp-login.php', status: 403, n: 22 }, { path: '/api/quote', status: 500, n: 9 }] }),
    referrals: q => { const act = PLAT.filter(p => p[3]); const pf = PLAT.map(([id, name, crawl, v]) => { const { channel, ...r } = row(name, v); return { id, ...r, crawl, trend: ser(v / 7, .7) }; }).sort((a, b) => b.visits - a.visits); return { kpi: { visits: kv(474, 342), share: kv(.118, .091), bounce: kv(.31, .36), eng: kv(128, 112), conv: kv(.092, .071) }, series: { ...trendAxis(q), visits: aiRef, prev: prev.aiRef }, compare: { ai: { bounce: .31, eng: 128, ppv: 3.4, conv: .092 }, rest: { bounce: .44, eng: 69, ppv: 2.6, conv: .038 } }, platforms: pf, landing, links: act.flatMap(([id]) => referralRows(id).map(r => ({ from: id, to: r.path, value: r.visits }))) }; },
    referralPages: q => { const rows = referralRows(q.get('platform')); return { visits: sum(rows.map(r => r.visits)), pages: +!!rows.length, rows }; },
    hits: () => ({ connected: true, next: '1', bots: bots.map(b => ({ id: b.id, name: b.name })), rows: Array.from({ length: 40 }, (_, i) => { const b = bots[ri(0, 13)]; return { ts: now - i * 52e3, bot: b.name, purpose: b.purpose, path: PAGES[ri(0, 14)][0], status: rnd() > .92 ? 404 : rnd() > .9 ? 304 : 200, bytes: ri(8000, 60000), ms: ri(12, 240), verify: b.verify, ip: `20.171.207.${ri(1, 250)}` }; }) })
  };
  const A = {
    me: () => ({ user: 'admin', role: 'admin', version: '1.2.0' }), sites: () => [site, site2], login: () => ({}), logout: () => ({}),
    'sites/summary': () => [
      { ...site, uv: sum(uv), pv: sum(pv), ai: sum(ai), aiRef: sum(aiRef), up: uv.slice(0, -1), down: ai.slice(0, -1),
        trend: { full: trendDates, hover: dailyTitles('7d'), uvPrev: prev.uv, aiPrev: prev.ai },
        today: { uv: uv.at(-1), pv: pv.at(-1), ai: ai.at(-1), aiRef: aiRef.at(-1) },
        prev: { uv: sum(prev.uv), pv: sum(prev.pv), ai: sum(prev.ai), aiRef: sum(prev.aiRef),
          today: { uv: uv.at(-2), pv: pv.at(-2), ai: ai.at(-2), aiRef: aiRef.at(-2) } } },
      { ...site2, uv: 812, pv: 1730, ai: 2210, aiRef: 38, up: ser(110, .4).slice(0, -1), down: ser(300, .6).slice(0, -1),
        trend: { full: trendDates, hover: dailyTitles('7d'), uvPrev: ser(100, .4), aiPrev: null },
        today: { uv: 96, pv: 212, ai: 308, aiRef: 5 },
        prev: { uv: 752, pv: 1826, ai: 2080, aiRef: 33, today: { uv: 118, pv: 256, ai: 265, aiRef: 0 } } }
    ],
    'sites/demo/install': () => ({ snippet: '<script defer src="https://stats.example.com/t.js?s=demo"></script>', scriptSize: 1610, tracker: { last: now - 4e4 }, logs: { last: now - 9e4 }, found: ['/www/wwwlogs/qinghe-light.example.log', '/var/log/nginx/access.log'], sources: [{ id: 1, name: '/www/wwwlogs/qinghe-light.example.log', format: 'combined', lines: 182044, bad: 3, last: now - 9e4 }], agent: "curl -fsSL 'https://stats.example.com/agent.sh' | sh -s -- \\\n  --key gi_demo_key --log /var/log/nginx/access.log", worker: 'export default {\n  async fetch(req, env, ctx) {\n    const res = await fetch(req);\n    // …\n    return res;\n  }\n}', php: "<?php\nrequire __DIR__ . '/geoinflow.php';" }),
    'sites/demo': () => ({ ...site, persist: true, humanFromLog: false, dnt: true, keepQuery: [], exclude: ['/admin/*'], share: null }),
    'sites/demo/goals': () => ({ goals: [], rebuilding: false }),
    system: () => ({ version: '1.2.0', node: '24.23.0', sqlite: '3.54.1', uptime: 864e3, memory: 88e6, dir: '/opt/geoinflow-lite/data', written: 1840221, pending: 12, cacheHit: .86, maintained: now - 5 * 36e5, storage: { rollup: 14e6, hot: 62e6, cold: 9e6 }, settings: { rawDays: 90, archiveMonths: 12, autoRanges: true }, archives: [{ name: 'raw-202608', size: 4.6e6 }, { name: 'raw-202607', size: 4.4e6 }], ranges: { count: 1482, at: now - 8 * 36e5 }, geo: { region: true, name: 'ip2region', v4: true, v6: true } }),
    bots: () => ({ collectedAt: '2026-12-23', list: bots.map(b => ({ id: b.id, name: b.name, vendor: b.vendor, purpose: b.purpose, robots: b.id % 3 ? true : null, verify: b.verify === 'none' ? '' : '官方 IP 段', evidence: b.id === 8 ? 'secondary' : 'official', doc: 'https://example.com/' })) }),
    users: () => users,
    account: () => ({ sessions: [{ id: 1, device: 'Chrome · macOS', seen: now, current: true }, { id: 2, device: 'Safari · iOS', seen: now - 2 * 864e5 }], hasToken: false }),
    audit: () => ({ at: now - 2 * 36e5, robotsFound: true, sitemapUrl: 'https://qinghe-light.example/sitemap.xml', items: [{ level: 'bad', title: 'robots.txt 拒绝了 PerplexityBot', detail: 'Perplexity 的搜索索引爬虫无法读取内容，页面很可能不会出现在它的回答来源中' }, { level: 'warn', title: '4.8% 的 AI 请求得到 4xx', detail: '主要是 /products/old-series，建议设置 301 跳转到新页面', page: 'crawled' }, { level: 'warn', title: '没有 llms.txt', detail: '这是社区提案，不是标准，主流厂商尚未承诺读取；内容较多的站点可以考虑添加' }, { level: 'ok', title: '站点地图可访问', detail: '包含 141 个页面' }, { level: 'ok', title: '首页正文不依赖脚本', detail: '关闭 JavaScript 后仍能读到 1,820 个字' }], robots: bots.map((b, i) => ({ name: b.name, vendor: b.vendor, purpose: b.purpose, allowed: b.name !== 'PerplexityBot', hits: b.hits, viol: i === 2 ? 14 : 0 })) })
  };
  prev.search = ser(380, .3);
  prev.other = ser(165, .5);
  // 离线原型用独立的本机记录模拟服务端偏好。
  const orderKey = 'gi-demo-site-order';
  let order;
  try { order = JSON.parse(localStorage.getItem(orderKey)); } catch { /* 无存储时用内存 */ }
  const ordered = rows => order?.[0] === site2.pid ? rows.reverse() : rows;
  GI.mock = async (m, path, data) => {
    const [p, q] = path.split('?'), k = p.replace(/^sites\/blog/, 'sites/demo');
    await new Promise(r => setTimeout(r, 60));
    if (k === 'account/site-order' && m === 'PUT') {
      if (!data.importOnly || !order) {
        order = data.sites;
        try { localStorage.setItem(orderKey, JSON.stringify(order)); } catch { /* 仅保留本次演示 */ }
      }
      return ordered(A.sites());
    }
    if (m === 'GET' && (k === 'sites' || k === 'sites/summary')) return ordered(A[k]());
    // 只演示用户和站点的关联，刷新后恢复样例，不保留密码。
    if (k === 'users' && m === 'POST') {
      if (['admin', ...users.map(u => u.username.toLowerCase())].includes(data.username.toLowerCase())) throw new Error('用户名已存在');
      users.push({ id: ++userId, username: data.username, role: data.role, sites: data.sites });
      return { id: userId };
    }
    if (k.startsWith('users/')) {
      const index = users.findIndex(u => 'users/' + u.id === k);
      if (index < 0) throw new Error('用户不存在');
      if (m === 'PUT') users[index].sites = data.sites;
      if (m === 'DELETE') users.splice(index, 1);
      return { ok: true };
    }
    if (m === 'GET') { const f = k.startsWith('r/') ? R[k.slice(2)] : A[k]; if (f) return structuredClone(f(new URLSearchParams(q))); throw new Error('原型未包含 ' + p); } return { pid: 'demo', message: '原型演示，未实际执行', ok: true, token: 'gi_demo_token', count: 141 }; };
})();
