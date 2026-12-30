/* AI 流量：爬虫、抓取页面、引荐、日志、体检 */
(() => {
  const GI = window.GI, { h, F, C, icon, cell, sheet, legend, kpi, bars, table, pageCol, pageVisitCol, mini, seg, tag, empty, csvBtn, pathCols, toast } = GI;
  const AI = 'var(--ai)', HUMAN = 'var(--human)', PU = GI.PURPOSE;
  const purposeName = p => PU[p]?.[0] || { seo_search: '搜索引擎', seo: 'SEO 与监测', other: '其他' }[p] || p, purposeTag = p => tag(purposeName(p), '', PU[p]?.[1] || 'var(--other)');
  const VERIFY = { ok: ['已核验', 'good', '来源 IP 或反向 DNS 与厂商公布的信息一致'], fake: ['疑似伪造', 'bad', '来源 IP 不在厂商公布的完整范围内'], weak: ['未匹配', 'warn', '来源 IP 不在已公布范围内，但厂商说明范围并不完整'], none: ['无法核验', '', '厂商没有公布核验方法，仅依据 User-Agent 声明'], wait: ['待核验', '', '日志中没有可用的来源 IP，或正在核验'] };
  const vTag = v => { const x = VERIFY[v] || VERIFY.none; return h('span', { title: x[2] }, tag(x[0], x[1])); };
  const statusParts = r => [{ name: '成功', v: r.ok, color: 'var(--good)' }, { name: '跳转与未修改', v: r.redir, color: 'var(--other)' }, { name: '4xx', v: r.e4, color: 'var(--warn)' }, { name: '5xx', v: r.e5, color: 'var(--bad)' }];
  let group = 'all';
  const noLogs = d => d.connected === false ? sheet(h('div', { class: 'cell', style: { 'min-height': '340px' } }, empty('还没有接入服务器日志', 'AI 爬虫不执行网页脚本，只有服务器日志里才能看到它们；接入时会先读入日志中已有的内容，之后持续更新', GI.state.share ? null : h('a', { class: 'btn primary', href: GI.url('install', { extra: { t: 'log' } }) }, '接入日志')))) : null;

  GI.pages.crawlers = {
    title: '爬虫分析', range: true, load: () => GI.api.get('r/crawlers?' + GI.query()),
    render(d) {
      const nl = noLogs(d); if (nl) return nl; const k = d.kpi, keys = Object.keys(PU).filter(p => d.series.purposes[p]?.some(v => v)), box = h('div');
      const cols = [{ k: 'name', t: '爬虫', cell: r => h('div', h('b', { style: { 'font-weight': 500 } }, r.name), h('div', { class: 'faint', style: { 'font-size': '12.5px' } }, r.vendor)) }, { k: 'purpose', t: '用途', x: r => purposeName(r.purpose), cell: r => purposeTag(r.purpose) }, { k: 'hits', t: '抓取', r: 1, f: F.n }, { k: 'd', t: '环比', r: 1, nosort: 1, cell: r => GI.delta(r.hits, r.prev, { neutral: true }) || '–' }, { k: 'trend', t: '趋势', nosort: 1, cell: r => h('div', { style: { width: '96px' } }, C.spark(r.trend, AI, 28)) }, { k: 'pages', t: '页面数', r: 1, f: F.n }, { k: 'st', t: '响应', nosort: 1, cell: r => GI.tipOn(h('div', { tabindex: 0 }, mini(statusParts(r))), r.name, statusParts(r).filter(x => x.v).map(x => ({ color: x.color, name: x.name, value: F.int(x.v) }))) }, { k: 'verify', t: '身份', x: r => (VERIFY[r.verify] || VERIFY.none)[0], cell: r => vTag(r.verify) }, { k: 'last', t: '最近抓取', r: 1, x: r => F.stamp(r.last), cell: r => h('span', { class: 'nowrap muted' }, F.ago(r.last)) }];
      const pick = () => d.bots.filter(b => group === 'all' ? b.ai : group === 'seo' ? !b.ai : b.ai && b.purpose === group), draw = () => { box.replaceChildren(table(cols, pick(), { sort: 'hits', onrow: r => botDialog(r), em: '所选时间内没有这类爬虫' })); }; draw();
      return h('div', sheet(
        h('div', { class: 'cell', style: { padding: '10px 8px' } }, h('div', { class: 'kpis', style: { '--n': 6 } },
          kpi({ name: 'AI 抓取', cur: k.hits.v, prev: k.hits.p }), kpi({ name: '活跃爬虫', cur: k.bots.v, prev: k.bots.p }), kpi({ name: '被抓取页面', cur: k.pages.v, prev: k.pages.p }), kpi({ name: '抓取失败率', format: F.pct, cur: k.err.v, prev: k.err.p, invert: true, help: '返回 4xx 或 5xx 的请求占比' }), kpi({ name: '已核验', cur: k.verified.v, prev: k.verified.p, format: v => F.pct(v, 0), help: '来源 IP 或反向 DNS 与厂商公布信息一致的请求占比' }), kpi({ name: '消耗流量', format: F.bytes, cur: k.bytes.v, prev: k.bytes.p, neutral: true }))),
        cell(8, '按用途看抓取趋势', { right: legend(keys.map(p => ({ name: PU[p][0], color: PU[p][1] }))) }, keys.length ? C.stack({ labels: d.series.labels, full: d.series.full, series: keys.map(p => ({ name: PU[p][0], color: PU[p][1], data: d.series.purposes[p] })), height: 318 }) : empty('所选时间内没有 AI 抓取')),
        cell(4, '用途构成', { help: '依据厂商官方文档归类' }, C.donut(Object.keys(PU).map(p => ({ name: PU[p][0], color: PU[p][1], value: d.purposes[p] || 0 })).filter(x => x.value), { size: 150 }))),
      sheet(cell(12, '爬虫明细', { right: [seg([['all', '全部 AI'], ['training', '训练'], ['search', '搜索索引'], ['user', '用户触发'], ['agent', '代理'], ['seo', '非 AI']], group, v => { group = v; draw(); }), csvBtn('AI爬虫', [cols[0], { k: 'vendor', t: '厂商' }, ...cols.slice(1).filter(c => !['d', 'trend', 'st'].includes(c.k))], pick)] }, box)),
      sheet(cell(d.heat ? 5 : 12, '响应状态', { sub: '爬虫收到的内容决定了它能学到什么' }, C.donut([{ name: '成功 2xx', value: d.status.ok, color: 'var(--good)' }, { name: '跳转与未修改 3xx', value: d.status.redir, color: 'var(--other)' }, { name: '拒绝或缺失 4xx', value: d.status.e4, color: 'var(--warn)' }, { name: '服务器错误 5xx', value: d.status.e5, color: 'var(--bad)' }], { size: 150 })),
        d.heat && cell(7, '抓取时段', {}, C.heat({ grid: d.heat, color: AI, name: 'AI 抓取' }))),
      d.unknown.length ? sheet(cell(12, '未识别的机器人', { sub: '自称爬虫但不在内置目录中，可能是新的 AI 爬虫；确认后可在系统设置中加入自定义规则' }, table([{ k: 'ua', t: 'User-Agent', cls: 'path', cell: r => h('code', { style: { 'overflow-wrap': 'anywhere' } }, r.ua) }, { k: 'hits', t: '请求', r: 1, f: F.n }], d.unknown, { sort: 'hits', size: 8 }))) : null);
    }
  };
  async function botDialog(r) {
    const b = h('div', h('p', { class: 'muted' }, '正在读取…')); GI.dialog(r.name, b);
    try {
      const d = await GI.api.get('r/bot?' + GI.query({ bot: r.id })), i = d.info;
      GI.fill(b, h('div', { class: 'dialog-lead' }, h('div', { class: 'row wrap' }, purposeTag(i.purpose), vTag(r.verify), i.robots === false ? tag('可能不遵守 robots', 'warn') : i.robots ? tag('声明遵守 robots', 'good') : null), GI.can('hits') && r.id ? h('a', { class: 'btn', href: GI.url('hits', { extra: { bot: r.id } }) }, '查看这只爬虫的请求') : null),
        sheet(cell(4, '识别信息', {}, h('dl', { class: 'kv' }, h('dt', '厂商'), h('dd', i.vendor || '未知'), h('dt', '识别依据'), h('dd', h('code', i.pattern)), h('dt', '资料来源'), h('dd', i.doc ? h('a', { class: 'link', href: i.doc, target: '_blank', rel: 'noopener noreferrer' }, i.evidence === 'official' ? '厂商官方文档' : '第三方目录') : '暂无公开文档')), i.note ? h('p', { class: 'muted', style: { 'margin-top': '14px' } }, i.note) : null),
          cell(8, '抓取趋势', {}, C.lines({ labels: d.series.labels, full: d.series.full, series: [{ name: '抓取', color: AI, data: d.series.hits }], height: 200 })),
          cell(4, '状态码', {}, bars(d.status.map(x => ({ label: String(x.code), value: x.n })), { kind: 'gray', limit: 8 })),
          cell(8, '抓得最多的页面', {}, bars(d.pages.map(p => ({ label: p.title || p.path, title: p.path, value: p.n })), { kind: 'ai', limit: 8 }))));
    } catch (e) { b.replaceChildren(empty('没有读取到爬虫详情', e.message)); }
  }

  GI.pages.crawled = {
    title: '抓取页面', range: true, load: () => GI.api.get('r/crawled?' + GI.query()),
    render(d) {
      const nl = noLogs(d); if (nl) return nl; const k = d.kpi;
      const cols = [pageCol, { k: 'hits', t: '抓取', r: 1, f: F.n }, { k: 'training', t: '训练', r: 1, f: F.n }, { k: 'search', t: '搜索索引', r: 1, f: F.n }, { k: 'user', t: '用户触发', r: 1, f: F.n }, { k: 'rest', t: '其他用途', r: 1, get: r => r.hits - r.training - r.search - r.user, f: F.n }, { k: 'bots', t: '爬虫数', r: 1 }, { k: 'err', t: '失败', r: 1, cell: r => r.err ? h('span', { style: { color: 'var(--bad)' } }, F.n(r.err)) : '0' }, { k: 'pv', t: '人类浏览', r: 1, f: F.n }, { k: 'last', t: '最近抓取', r: 1, x: r => F.stamp(r.last), cell: r => h('span', { class: 'muted nowrap' }, F.ago(r.last)) }];
      const readMap = async e => { const b = e.currentTarget; b.disabled = true; try { const r = await GI.api.post(`sites/${GI.state.site.pid}/sitemap`); toast(`已导入 ${r.count} 个页面`); GI.reload(); } catch (x) { toast(x.message, true); b.disabled = false; } };
      return h('div', sheet(
        h('div', { class: 'cell', style: { padding: '10px 8px' } }, h('div', { class: 'kpis', style: { '--n': 4 } }, kpi({ name: '被抓取页面', cur: k.pages.v, prev: k.pages.p }), kpi({ name: '站点地图覆盖率', value: k.coverage == null ? '未导入' : F.pct(k.coverage, 0), help: '站点地图中，所选时间内至少被 AI 抓取过一次的页面占比' }), kpi({ name: '从未抓取', value: k.never == null ? '–' : F.n(k.never) }), kpi({ name: '抓取失败页面', value: F.n(k.errPages) }))),
        cell(8, '谁在抓哪些页面', {}, d.matrix.rows.length ? C.matrix({ cols: d.matrix.cols, rows: d.matrix.rows, onrow: r => GI.pageDialog(r.path) }) : empty('所选时间内没有 AI 抓取')),
        cell(4, '目录分布', { sub: '面积代表抓取次数' }, C.treemap({ items: d.dirs, height: 330 }))),
      sheet(cell(12, '页面明细', { right: csvBtn('AI抓取页面', [...pathCols(cols[0]), ...cols.slice(1)], d.pages) }, table([...cols, pageVisitCol], d.pages, { sort: 'hits', size: 15, onrow: r => GI.pageDialog(r.path) }))),
      sheet(cell(6, 'AI 还没读过的页面', { sub: d.sitemap ? `来自站点地图的 ${F.int(d.sitemap.count)} 个页面，${F.ago(d.sitemap.at)}更新` : '导入站点地图后，可以看到哪些页面从未被抓取', right: d.sitemap && !GI.state.share ? h('button', { class: 'btn small', onclick: readMap }, '更新站点地图') : null }, d.never.length ? table([{ ...pageCol, s: r => r.path }, { k: 'pv', t: '人类浏览', r: 1, f: F.n }, pageVisitCol], d.never, { sort: 'pv', size: 10 }) : empty(d.sitemap ? '全部页面都被抓取过' : '还没有站点地图', null, d.sitemap || GI.state.share ? null : h('button', { class: 'btn', onclick: readMap }, '读取站点地图'))),
        cell(6, '抓取失败的地址', { sub: 'AI 爬虫请求后得到 4xx 或 5xx' }, d.errors.length ? table([{ k: 'path', t: '地址', cls: 'path', cell: r => h('b', { title: r.path }, r.path) }, { k: 'status', t: '状态', cell: r => tag(r.status, r.status >= 500 ? 'bad' : 'warn') }, { k: 'n', t: '次数', r: 1, f: F.n }], d.errors, { sort: 'n', size: 10 }) : empty('没有失败的抓取'))));
    }
  };

  GI.pages.referrals = {
    title: '引荐访问', range: true, load: () => GI.api.get('r/referrals?' + GI.query()),
    render(d) {
      const k = d.kpi, act = d.platforms.filter(p => p.visits);
      const cols = [{ k: 'name', t: 'AI 平台', cell: r => h('b', { style: { 'font-weight': 500 } }, r.name) }, {
        k: 'visits', t: '引荐访问', r: 1, f: F.n, expand: r => r.visits > 0 && {
          label: `${r.name} 的 ${F.int(r.visits)} 次引荐访问，查看落地页`, render: () => referralPages(r)
        }
      }, { k: 'pv', t: '浏览量', r: 1, f: F.n }, { k: 'bounce', t: '跳出率', r: 1, get: r => r.visits ? r.bounces / r.visits : null, f: F.pct }, { k: 'eng', t: '平均阅读', r: 1, get: r => r.visits ? r.eng / r.visits : null, f: F.dur }, { k: 'conv', t: '转化率', r: 1, get: r => r.visits ? r.conv / r.visits : null, f: F.pct }, { k: 'crawl', t: 'AI 抓取', r: 1, f: F.n }, { k: 'ratio', t: '抓取引荐比', r: 1, get: r => r.visits && r.crawl ? r.crawl / r.visits : null, cell: r => r.visits && r.crawl ? F.ratio(r.crawl / r.visits) : r.crawl ? h('span', { class: 'faint' }, '只抓取，无回访') : '–' }];
      return h('div', sheet(
        h('div', { class: 'cell', style: { padding: '10px 8px' } }, h('div', { class: 'kpis', style: { '--n': 5 } }, kpi({ name: 'AI 引荐访问', cur: k.visits.v, prev: k.visits.p }), kpi({ name: '占全部访问', format: F.pct, cur: k.share.v, prev: k.share.p }), kpi({ name: '跳出率', format: F.pct, cur: k.bounce.v, prev: k.bounce.p, invert: true }), kpi({ name: '平均阅读', format: F.durK, cur: k.eng.v, prev: k.eng.p }), kpi({ name: '转化率', format: F.pct, cur: k.conv.v, prev: k.conv.p }))),
        cell(7, 'AI 引荐访问', {  }, C.lines({ labels: d.series.labels, full: d.series.full, hover: d.series.hover, series: [{ name: 'AI 引荐访问', color: HUMAN, data: d.series.visits, prev: d.series.prev }], height: 322 })),
        cell(5, '与其他渠道相比', { sub: '同一时间内，AI 带来的访客质量如何' }, d.compare.ai.ppv == null ? empty('还没有 AI 引荐访问') : quality(d.compare))),
      act.length ? sheet(cell(12, '从哪个 AI 来，落在哪一页', {}, C.sankey({ left: act.slice(0, 7).map(p => ({ id: p.id, name: p.name })), right: d.landing.map(p => ({ id: p.path, name: p.title || p.path })), links: d.links, height: 360 }))) : null,
      act.length >= 3 ? sheet(...act.slice(0, act.length >= 6 ? 6 : 3).map(p => cell(4, p.name, { keep: true, right: h('span', { class: 'num', style: { 'font-weight': 600 } }, F.n(p.visits)) }, C.spark(p.trend, HUMAN, 64)))) : null,
      sheet(cell(12, '平台明细', { sub: '部分 AI 应用不会带上来源信息，这些访问会记为直接访问，因此实际引荐可能更多', right: csvBtn('AI引荐', cols, d.platforms) }, table(cols, d.platforms, { sort: 'visits', em: '所选时间内没有 AI 引荐或抓取' }))));
    }
  };
  function referralPages(platform) {
    const panel = h('section', { class: 'referral-pages', 'aria-label': platform.name + ' 引荐落地页' });
    const status = h('div', { class: 'referral-status muted', role: 'status' }, '正在读取落地页…');
    let visits = platform.visits, firstTotal;
    panel.append(status);
    function item(r) {
      const url = r.path.startsWith('/') && GI.pageUrl(r).replaceAll('#', '%23');
      const page = url ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', class: 'referral-link' },
        h('b', r.title || url, icon('refer', 13)), r.title && h('span', url)) : h('span', r.path);
      return h('li', page, h('span', { class: 'num' }, F.int(r.visits)));
    }
    async function load(page) {
      if (panel.hasAttribute('aria-busy')) return;
      panel.setAttribute('aria-busy', 'true');
      try {
        // 总数变化后按新的缓存键读取，翻页时保留用户选择的页码。
        const d = await GI.api.get('r/referralPages?' + GI.query({ platform: platform.id, page, visits }));
        if (!GI.isActive(panel)) return;
        visits = d.visits;
        if (page === 1) firstTotal = visits;
        if (!d.rows.length) { status.textContent = '所选时间内没有落地页记录'; panel.replaceChildren(status); return; }
        const head = h('div', { class: 'referral-head' }, '落地页', h('span', d.visits === platform.visits ? '引荐访问' : `最新引荐访问 ${F.int(d.visits)}`));
        const update = visits !== firstTotal && h('div', { class: 'referral-status muted', role: 'status' },
          '引荐次数已更新，排名可能有变化', h('button', { class: 'link nowrap', onclick: () => load(1) }, '回到第一页'));
        const pager = d.pages > 1 && h('div', { class: 'pager' }, `第 ${page} / ${d.pages} 页`,
          h('button', { class: 'btn small', disabled: page === 1, onclick: () => load(page - 1) }, '上一页'),
          h('button', { class: 'btn small', disabled: page === d.pages, onclick: () => load(page + 1) }, '下一页'));
        GI.keepFocus(panel, () => GI.fill(panel, update, head, h('ul', d.rows.map(item)), pager));
      } catch (e) {
        if (!GI.isActive(panel)) return;
        const pastEnd = page > 1 && e.code === 400;
        GI.fill(status, pastEnd ? '落地页数量已变化' : '加载落地页失败',
          h('button', { class: 'btn small', onclick: () => load(pastEnd ? 1 : page) }, pastEnd ? '回到第一页' : '重试'));
        panel.append(status);
      } finally {
        panel.removeAttribute('aria-busy');
      }
    }
    load(1);
    return panel;
  }
  function quality(c) {
    const rows = [['跳出率', 'bounce', F.pct], ['平均阅读', 'eng', F.dur], ['每次浏览页数', 'ppv', v => v == null ? '–' : v.toFixed(1)], ['转化率', 'conv', F.pct]];
    return h('div', { style: { display: 'grid', gap: '14px' } }, rows.map(([n, k, f]) => { const a = c.ai[k], b = c.rest[k], m = Math.max(a || 0, b || 0) || 1, line = (v, col, t) => h('div', { style: { display: 'grid', 'grid-template-columns': '64px minmax(0,1fr) 82px', gap: '10px', 'align-items': 'center', 'font-size': '13px' } }, h('span', { class: 'muted' }, t), h('div', { style: { height: '10px', 'border-radius': '0 4px 4px 0', background: col, width: (v || 0) / m * 100 + '%', 'min-width': '2px' } }), h('span', { class: 'r nowrap' }, f(v))); return h('div', h('div', { style: { 'font-size': '13px', 'font-weight': 600, 'margin-bottom': '3px' } }, n), line(a, 'var(--ai)', 'AI 引荐'), line(b, 'var(--other)', '其他渠道')); }));
  }

  GI.pages.hits = {
    title: '抓取日志', range: true, cmp: false, load: () => GI.api.get('r/hits?' + GI.query({ bot: GI.state.q.bot, st: GI.state.q.st, q: GI.state.q.q })),
    render(d) {
      const nl = noLogs(d); if (nl) return nl; const Q = GI.state.q, rows = [...d.rows], box = h('div'); let next = d.next;
      const set = o => GI.go('hits', { extra: { bot: Q.bot, st: Q.st, q: Q.q, ...o } });
      const cols = [{ k: 'ts', t: '时间', nosort: 1, cell: r => h('span', { class: 'num nowrap' }, F.dt(r.ts)) }, { k: 'bot', t: '爬虫', nosort: 1, cell: r => h('span', { class: 'key nowrap' }, h('i', { style: { background: PU[r.purpose]?.[1] || 'var(--other)' } }), r.bot) }, { k: 'path', t: '地址', cls: 'path', nosort: 1, cell: r => h('b', { title: r.path }, r.path) }, { k: 'status', t: '状态', nosort: 1, cell: r => tag(r.status, r.status >= 500 ? 'bad' : r.status >= 400 ? 'warn' : r.status < 300 ? 'good' : '') }, { k: 'bytes', t: '大小', r: 1, nosort: 1, f: F.bytes }, { k: 'ms', t: '耗时', r: 1, nosort: 1, f: v => v == null ? '–' : F.int(v) + ' ms' }, { k: 'verify', t: '身份', nosort: 1, cell: r => vTag(r.verify) }, { k: 'ip', t: '来源 IP', nosort: 1, cell: r => h('code', r.ip || '–') }];
      const draw = () => { box.replaceChildren(table(cols, rows, { size: 1e4, em: '没有符合条件的请求' })); if (next) box.append(h('div', { style: { 'padding-top': '36px', 'text-align': 'center' } }, h('button', { class: 'btn', onclick: async e => { e.currentTarget.disabled = true; const m = await GI.api.get('r/hits?' + GI.query({ bot: Q.bot, st: Q.st, q: Q.q, before: next })); if (!GI.isActive(box)) return; rows.push(...m.rows); next = m.next; draw(); } }, '加载更多'))); }; draw();
      return sheet(cell(12, '爬虫请求', { right: [h('select', { class: 'input', style: { width: '170px', height: '34px' }, 'aria-label': '爬虫', onchange: e => set({ bot: e.target.value }) }, h('option', { value: '' }, '全部爬虫'), d.bots.map(b => h('option', { value: b.id, selected: String(b.id) === Q.bot }, b.name))), h('select', { class: 'input', style: { width: '120px', height: '34px' }, 'aria-label': '状态', onchange: e => set({ st: e.target.value }) }, [['', '全部状态'], ['2', '2xx'], ['3', '3xx'], ['4', '4xx'], ['5', '5xx']].map(([v, t]) => h('option', { value: v, selected: v === (Q.st || '') }, t))), h('form', { class: 'search-in', onsubmit: e => { e.preventDefault(); set({ q: e.target.q.value.trim() }); } }, icon('search', 15), h('input', { class: 'input', name: 'q', type: 'search', placeholder: '路径包含', value: Q.q || '', 'aria-label': '路径包含' }))] }, box));
    }
  };

  GI.pages.audit = {
    title: '站点体检', load: () => GI.api.get('audit?site=' + GI.state.site.pid),
    render(d) {
      const run = h('button', { class: 'btn primary', onclick: async () => { run.disabled = true; run.textContent = '正在检查…'; try { await GI.api.post('audit?site=' + GI.state.site.pid); GI.reload(); } catch (e) { toast('没有检查成功：' + e.message, true); run.disabled = false; run.textContent = '重新检查'; } } }, d.at ? '重新检查' : '开始检查');
      if (!d.at) return sheet(h('div', { class: 'cell', style: { 'min-height': '340px' } }, empty('检查 AI 能否顺利读到你的网站', '会读取站点的 robots.txt、站点地图、llms.txt 与首页，并结合抓取记录给出问题清单', run)));
      const ic = { ok: ['check', 'var(--good)'], warn: ['warn', 'var(--warn)'], bad: ['x', 'var(--bad)'], info: ['info', 'var(--ink-3)'] }, cnt = l => d.items.filter(i => i.level === l).length, was = new Set(d.robots.filter(r => r.allowed === false).map(r => r.name)), deny = new Set(was), out = h('div');
      const gen = () => out.replaceChildren(GI.code(robotsText(d.robotsText, d.robots.map(r => r.name), was, deny, d.sitemapUrl))); gen();
      return h('div', sheet(
        cell(7, '检查结果', { right: [h('span', { class: 'faint', style: { 'font-size': '12.5px' } }, F.ago(d.at) + '检查'), run], sub: `${cnt('ok')} 项正常，${cnt('warn')} 项建议改进，${cnt('bad')} 项需要处理` }, h('div', d.items.map(i => { const c = icon(ic[i.level][0], 17); c.style.color = ic[i.level][1]; return h('div', { class: 'check' }, c, h('div', h('b', i.title), h('p', i.detail)), i.page ? h('a', { class: 'btn small', href: GI.url(i.page) }, '查看') : h('span')); }))),
        cell(5, '生成 robots.txt', { sub: '在下方列表中选择要拒绝的爬虫，再用结果替换网站根目录的 robots.txt；原有规则会保留，是否遵守取决于爬虫自身' }, out)),
      sheet(cell(12, '当前 robots.txt 对各爬虫的规则', { sub: d.robotsFound ? '按 RFC 9309 的分组规则判断首页是否允许访问' : '没有找到 robots.txt，默认全部允许' }, table([{ k: 'name', t: '爬虫', cell: r => h('div', h('b', { style: { 'font-weight': 500 } }, r.name), h('span', { class: 'faint' }, '　' + r.vendor)) }, { k: 'purpose', t: '用途', cell: r => r.control ? tag('仅控制用途') : purposeTag(r.purpose) }, { k: 'allowed', t: '当前规则', cell: r => r.allowed === false ? tag('拒绝', 'bad') : r.partial ? tag('部分拒绝', 'warn') : tag('允许', 'good') }, { k: 'hits', t: '30 天抓取', r: 1, f: F.n }, { k: 'viol', t: '违规抓取', r: 1, help: '抓取当时的 robots.txt 不允许，但仍然发出的请求', cell: r => r.viol ? h('span', { style: { color: 'var(--bad)' } }, F.n(r.viol)) : '0' }, { k: 'deny', t: '拒绝', nosort: 1, r: 1, cell: r => h('span', { style: { display: 'inline-block' } }, GI.toggle(deny.has(r.name), `拒绝 ${r.name}`, v => { v ? deny.add(r.name) : deny.delete(r.name); gen(); })) }], d.robots, { sort: 'hits', size: 40 }))));
    }
  };
  /** 在现有 robots.txt 上修改：只动选择有变化的爬虫，其余规则原样保留 */
  function robotsText(body, names, was, deny, sitemap) {
    if (!body) body = 'User-agent: *\nAllow: /\n' + (sitemap ? `\nSitemap: ${sitemap}\n` : '');
    const add = names.filter(n => deny.has(n) && !was.has(n)), free = names.filter(n => !deny.has(n) && was.has(n)); if (!add.length && !free.length) return body;
    const low = new Set([...add, ...free].map(n => n.toLowerCase())), out = []; let star = false, inStar = false, prev = '';
    for (const l of body.split(/\r?\n/)) { const m = /^\s*(user-agent|allow|disallow)\s*:\s*([^#]*)/i.exec(l); if (!m) continue; const k = m[1].toLowerCase(), v = m[2].trim(); if (k === 'user-agent') { inStar = (prev === k && inStar) || v === '*'; } else if (k === 'disallow' && inStar && v === '/') star = true; prev = k; } let head = [], hit = false, inRules = true, drop = false;
    const close = () => { if (hit && !head.some(l => /^\s*user-agent/i.test(l))) drop = true; else out.push(...head); head = []; };
    for (const l of body.replace(/\r/g, '').split('\n')) {
      const m = /^\s*user-agent\s*:\s*([^#]*)/i.exec(l), rule = /^\s*(allow|disallow|crawl-delay)\s*:/i.test(l);
      if (m) { if (inRules) { head = []; hit = false; drop = false; inRules = false; } if (low.has(m[1].trim().toLowerCase())) hit = true; else head.push(l); continue; }
      if (rule) { if (!inRules) { close(); inRules = true; } if (!drop) out.push(l); continue; }
      if (!inRules) head.push(l); else { if (!/^\s*$/.test(l) || out.at(-1)?.trim()) out.push(l); if (/^\s*sitemap/i.test(l)) drop = false; }
    }
    if (!inRules) close(); const g = (l, r) => l.length ? l.map(n => `User-agent: ${n}`).join('\n') + `\n${r}\n\n` : '';
    return g(add, 'Disallow: /') + (star ? g(free, 'Allow: /') : '') + out.join('\n').replace(/^\n+/, '').replace(/\n{3,}/g, '\n\n');
  }
  GI.robotsText = robotsText;
  GI.purposeTag = purposeTag;
})();
