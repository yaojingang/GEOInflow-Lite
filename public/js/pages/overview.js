/* 总览与实时 */
(() => {
  const GI = window.GI, { h, F, C, icon, cell, sheet, legend, kpi, bars, table, pathCell, mini, seg, tag, empty } = GI;
  const P = GI.PURPOSE = { training: ['模型训练', 'var(--p-training)'], search: ['AI 搜索索引', 'var(--p-search)'], user: ['用户触发', 'var(--p-user)'], agent: ['AI 代理', 'var(--p-agent)'], mixed: ['用途未声明', 'var(--p-mixed)'] };
  GI.CHANNEL = { direct: ['直接访问', 'var(--human)'], ai: ['AI 助手', 'var(--ai)'], search: ['搜索引擎', 'var(--c-search)'], referral: ['外部链接', 'var(--c-ref)'], campaign: ['付费与活动', 'var(--c-camp)'], social: ['社交媒体', 'var(--c-social)'] };
  const HUMAN = 'var(--human)', AI = 'var(--ai)';
  let metric = 'uv', ctx = false;

  const METRICS = { uv: ['独立访客', 'int'], pv: ['浏览量', 'int'], visits: ['访问次数', 'int'] }, AIM = { ai: ['AI 抓取', 'int'], aiRef: ['AI 引荐访问', 'int'] };
  let aiMetric = 'ai';

  GI.pages.overview = {
    title: '数据总览', range: true, filters: true,
    load: () => GI.api.get('r/overview?' + GI.query()),
    render(d) {
      const k = d.kpi, S = d.series, box = h('div');
      const draw = () => GI.keepFocus(box, paint);
      const paint = () => {
        const chart = C.inflow({
          labels: S.labels, full: S.full, hover: S.hover,
          up: { name: METRICS[metric][0], color: HUMAN, data: S[metric], prev: S.prev?.[metric] },
          down: { name: AIM[aiMetric][0], color: AI, data: S[aiMetric], prev: S.prev?.[aiMetric] },
          context: ctx ? [{ name: '搜索引擎抓取', color: 'var(--search)', data: S.search, prev: S.prev?.search }, { name: '其他机器人', color: 'var(--other)', data: S.other, prev: S.prev?.other }] : []
        });
        const hk = (id, name, options) => kpi({ name, cur: k[id].v, prev: k[id].p, ...options });
        const ratio = period => k.ai[period] > 0 && k.aiRef[period] === 0 ? '只抓取' : undefined;
        box.replaceChildren(sheet(
          h('div', { class: 'kpi-groups' },
            h('div', { class: 'kpi-group' }, h('header', h('i', { style: { background: HUMAN } }), '人类访客'), h('div', { class: 'kpis', style: { '--n': 5 } },
              ...Object.keys(METRICS).map(m => hk(m, METRICS[m][0], { onclick: () => { metric = m; draw(); }, pressed: metric === m, help: m === 'uv' ? d.uvNote : null })),
              hk('bounce', '跳出率', { format: F.pct, invert: true, help: '只看了一页、也没有触发任何事件的访问占比' }), hk('eng', '平均阅读', { format: F.durK, help: '页面可见且处于前台的时间，按访问平均；切到后台不计时' }))),
            h('div', { class: 'kpi-group' }, h('header', h('i', { style: { background: AI } }), 'AI 流量'), h('div', { class: 'kpis', style: { '--n': 4 } },
              ...Object.keys(AIM).map(m => hk(m, AIM[m][0], { onclick: () => { aiMetric = m; draw(); }, pressed: aiMetric === m, help: m === 'ai' ? 'AI 爬虫对页面内容的请求次数，不含图片、样式等静态资源' : '从 ChatGPT、豆包、Kimi 等 AI 助手点击进站的访问' })),
              hk('aiPages', '被抓取页面'), hk('ratio', '抓取引荐比', { format: F.ratio, value: ratio('v'), prevValue: ratio('p'), neutral: true, help: 'AI 每抓取多少次页面，才带来 1 次真人访问；AI 原生应用通常不带来源，实际比值可能更低' })))),
          h('section', { class: 'cell' }, h('div', { class: 'cell-h' }, h('h2', '人类与 AI 流量'), h('div', { class: 'sp row wrap' }, legend([{ name: METRICS[metric][0], color: HUMAN }, { name: AIM[aiMetric][0], color: AI }, ...(ctx ? [{ name: '搜索引擎', color: 'var(--search)' }, { name: '其他机器人', color: 'var(--other)' }] : []), ...(S.prev ? [{ name: '上期', color: 'var(--ink-3)', dash: true }] : [])]), h('button', { class: 'btn small', 'aria-pressed': String(ctx), onclick: () => { ctx = !ctx; draw(); } }, ctx ? '隐藏其他机器人' : '叠加其他机器人'))), chart)));
      };
      draw();
      // 首屏之后的内容独立于指标切换
      const plat = d.platforms, more = sheet(
        attention(d.insights),
        cell(7, 'AI 平台：抓走多少，送回多少', { help: '同一家公司的多个爬虫合并计算', right: h('a', { class: 'btn small', href: GI.url('referrals') }, '查看引荐') }, plat.length ? [h('div', { class: 'row', style: { display: 'grid', 'grid-template-columns': 'minmax(0,1fr) 96px minmax(0,1fr)', gap: '10px', 'font-size': '12.5px', color: 'var(--ink-3)', 'margin-bottom': '8px' } }, h('span', { style: { 'text-align': 'right' } }, 'AI 抓取'), h('span'), h('span', '引荐访问')), C.pair(plat.slice(0, 9).map(p => ({ name: p.name, a: p.crawl, b: p.ref })))] : empty('还没有 AI 流量', '接入服务器日志后，爬虫访问会出现在这里', GI.state.share ? null : h('a', { class: 'btn', href: GI.url('install') }, '去接入'))),
        cell(7, '热门页面', { right: h('a', { class: 'btn small', href: GI.url('pages') }, '全部页面') }, table([
          { k: 'path', t: '页面', cls: 'path', cell: pathCell, nosort: true }, { k: 'pv', t: '浏览量', r: 1, f: F.n }, { k: 'ai', t: 'AI 抓取', r: 1, f: F.n }, { k: 'mix', t: '人类 / AI', nosort: true, cell: r => mini([{ v: r.pv, color: HUMAN }, { v: r.ai, color: AI }]) }], d.pages.slice(0, 8), { onrow: r => GI.pageDialog(r.path) })),
        cell(5, '访问渠道', { right: h('a', { class: 'btn small', href: GI.url('sources') }, '全部来源') }, C.donut(d.channels.map(c => ({ name: GI.CHANNEL[c.key][0], color: GI.CHANNEL[c.key][1], value: c.visits })), { center: F.n(k.visits.v), sub: '访问' }), h('div', { class: 'row between', style: { margin: '24px 0 10px' } }, h('b', { style: { 'font-size': '14.5px', 'font-weight': 650 } }, '访客地域'), h('a', { class: 'btn small', href: GI.url('audience') }, '全部地域')), bars(d.places.map(p => ({ label: p.name, value: p.uv })), { limit: 6 })),
        d.heat && cell(6, '人类活跃时段', { keep: false }, C.heat({ grid: d.heat.human, color: HUMAN, name: '浏览量' })),
        d.heat && cell(6, 'AI 抓取时段', {}, C.heat({ grid: d.heat.ai, color: AI, name: 'AI 抓取' })));
      return h('div', d.setup?.length ? h('div', { class: 'note', style: { 'margin-bottom': '16px' } }, d.setup.map(x => h('div', x.text, ' ', GI.state.share || !x.action ? null : h('a', { class: 'link', href: GI.url('install') }, x.action)))) : null, box, more);
    }
  };
  GI.insIcon = t => { const el = icon({ up: 'arrowUp', down: 'arrowDown', warn: 'warn', info: 'info' }[t] || 'info'); el.style.color = { up: 'var(--good)', down: 'var(--bad)', warn: 'var(--warn)', info: 'var(--ai)' }[t]; return el; };

  const issueNames = { '404': '404', timeout: '超时', slow: '缓慢' };
  function attention(insights) {
    const reminders = insights.length ? h('ul', { class: 'ins' }, insights.map(i => h('li', GI.insIcon(i.tone),
      i.page && GI.can(i.page) ? h('a', { href: GI.url(i.page, { extra: i.extra || {} }) }, i.text) : h('span', i.text))))
      : GI.state.filters.length ? empty('筛选时不生成提醒', '清除筛选后可查看趋势提醒') : empty('没有明显变化', '出现突增、错误或未被抓取的页面时，会列在这里');
    const sub = h('p', { class: 'cell-sub' }, '按所选时间与上一周期自动比较');
    if (GI.state.share) return cell(5, '值得注意', {}, sub, reminders);

    const query = GI.query(), body = h('div', { class: 'issue-list' }), help = h('span', { class: 'row' });
    const origin = 'https://' + GI.state.site.domain;
    const filter = h('select', { 'aria-label': '筛选异常类型', onchange: () => load(1, true) },
      h('option', { value: '' }, '全部'), Object.entries(issueNames).map(([k, t]) => h('option', { value: k }, t)));
    const head = h('div', { class: 'issue-head' }, filter, h('span', { class: 'row' }, '页面', help), h('span', { class: 'r' }, '访问次数'), h('span'));
    const scope = GI.state.filters.some(f => f.dim !== 'page') && h('p', { class: 'cell-sub' }, '异常记录仅按日期和页面筛选');
    const issues = h('div', { class: 'issues' }, scope, head, body);
    const change = k => {
      issues.hidden = k !== 'issues';
      sub.hidden = reminders.hidden = k === 'issues';
    };
    const tabs = seg([['issues', '页面异常'], ['trends', '趋势提醒' + (insights.length ? ' ' + insights.length : '')]], 'issues', change);
    const load = issuePager(body, query, () => ({ kind: filter.value }), d => {
      GI.fill(help, GI.q(`仅统计在线日志，已归档的明细需先恢复。404 单独统计，${d.timeouts.join('、')} 计为超时，其他请求耗时满 ${d.slowMs / 1000} 秒计为缓慢。`));
      if (!d.rows.length) return !d.connected ? empty('尚未接入服务器日志', '接入后可查看 404、超时和慢请求', h('a', { class: 'btn small', href: GI.url('install') }, '去接入'))
        : empty(filter.value ? '没有这类异常' : '在线明细中未发现页面异常', '慢请求统计需要日志记录请求耗时');
      return h('ul', d.rows.map(r => {
        const label = r.url ? r.url.startsWith(origin + '/') ? r.url.slice(origin.length) : r.url.replace(/^https:\/\//, '') : r.path;
        return h('li', h('button', { class: 'issue-row', 'aria-haspopup': 'dialog', 'aria-label': `${label}，${issueNames[r.kind]} ${F.int(r.n)} 次，查看明细`, onclick: () => issueDialog(r, query, d) },
          tag(issueNames[r.kind], r.kind === 'slow' ? 'warn' : 'bad'), h('span', { class: 'ell', title: label }, label), h('span', { class: 'r' }, F.int(r.n))), issueLink(r));
      }));
    });
    change('issues');
    load(1);
    return cell(5, '值得注意', { right: tabs }, issues, sub, reminders);
  }

  function issueLink(r) {
    return r.url && h('a', { class: 'link page-visit', href: r.url, target: '_blank', rel: 'noopener noreferrer',
      title: r.url, 'aria-label': `访问 ${r.url}（在新标签页中打开）` }, '访问', icon('refer', 13));
  }

  // 列表和弹窗使用同一批记录。翻页期间有新日志写入时，当前排名保持不变。
  function issuePager(box, query, params, render) {
    let request = 0, snapshot, asOf;
    return async function load(page, reset = false) {
      if (reset) { snapshot = asOf = undefined; box.replaceChildren(); }
      const id = ++request, q = new URLSearchParams(query);
      for (const [k, v] of Object.entries({ page, snapshot, asOf, ...params() })) if (v != null && v !== '') q.set(k, v);
      box.setAttribute('aria-busy', 'true');
      if (!box.childElementCount) GI.fill(box, empty('正在读取…'));
      try {
        const d = await GI.api.get('r/issues?' + q);
        if (id !== request) return;
        if (!d.rows.length && page > 1) return load(1, true);
        snapshot = d.snapshot; asOf = d.asOf;
        const pager = d.pages > 1 && h('div', { class: 'pager num' },
          h('span', { role: 'status' }, `共 ${F.int(d.total)} 条`),
          h('button', { class: 'btn small', disabled: page === 1, 'aria-label': '上一页', title: '上一页', onclick: () => load(page - 1) }, icon('left', 14)),
          h('span', `${page} / ${d.pages}`),
          h('button', { class: 'btn small', disabled: page === d.pages, 'aria-label': '下一页', title: '下一页', onclick: () => load(page + 1) }, icon('right', 14)));
        GI.keepFocus(box, () => GI.fill(box, render(d), pager));
      } catch (e) {
        if (id === request) GI.fill(box, empty('无法读取异常记录', e.message, h('button', { class: 'btn small', onclick: () => load(page) }, '重试')));
      } finally {
        if (id === request) box.removeAttribute('aria-busy');
      }
    };
  }

  function issueDialog(r, query, { snapshot, asOf }) {
    const box = h('div', { class: 'issue-detail' });
    GI.dialog(`${issueNames[r.kind]} · ${F.int(r.n)} 次访问`, h('div', h('div', { class: 'dialog-lead' },
      h('b', { class: 'issue-path' }, r.url || r.path), issueLink(r)), box));
    issuePager(box, query, () => ({ path: r.path, url: r.url, kind: r.kind, snapshot, asOf }), d => {
      if (!d.rows.length) return empty('未找到在线明细', '记录可能已归档，请刷新总览');
      const elapsed = ms => ms == null ? '未记录' : ms < 1000 ? ms + ' ms' : ms / 1000 + ' 秒';
      return [h('div', { class: 'issue-fields' }, h('span', '访问时间'), h('span', '访问者'), h('span', '来源页面'), h('span', { class: 'r' }, '状态码'), h('span', { class: 'r' }, '请求耗时')),
        h('ul', d.rows.map(x => h('li', { class: 'issue-fields num' },
          h('span', F.iso(x.ts), ' ', F.time(x.ts)), h('span', x.who), h('span', { class: 'muted' }, x.ref || '未记录'),
          h('span', { class: 'r' }, x.status), h('span', { class: 'r' }, elapsed(x.ms)))))];
    })(1);
  }

  /* 单页弹窗：同一页面的人类与 AI 全貌 */
  GI.pageDialog = async path => {
    const body = h('div', h('p', { class: 'muted' }, '正在读取…')), dr = GI.dialog(path, body);
    try {
      const d = await GI.api.get('r/page?' + GI.query({ path }));
      GI.fill(body, h('div', { class: 'dialog-lead' }, h('p', { class: 'row wrap' }, h('span', { class: 'muted' }, d.title || '未采集到标题'), h('a', { class: 'link row', style: { gap: '4px' }, href: d.url, target: '_blank', rel: 'noopener noreferrer' }, '打开页面', icon('refer', 13))), h('button', { class: 'btn', onclick: () => { dr.close(); GI.filter('page', path); } }, icon('filter', 15), '用这个页面筛选')),
        GI.pages[GI.cur]?.filters && GI.state.filters.length ? h('p', { class: 'note', style: { 'margin-bottom': '16px' } }, '这里是该页面的全部数据，不受当前筛选影响') : null,
        sheet(h('div', { class: 'cell', style: { padding: '8px' } }, h('div', { class: 'kpis', style: { '--n': 4 } }, kpi({ name: '浏览量', cur: d.pv, prev: d.pvPrev }), kpi({ name: '平均阅读', value: F.durK(d.eng) }), kpi({ name: 'AI 抓取', cur: d.ai, prev: d.aiPrev }), kpi({ name: 'AI 引荐', value: F.n(d.aiRef) }))),
          cell(12, '人类与 AI', {}, C.inflow({ labels: d.series.labels, full: d.series.full, height: 230, up: { name: '浏览量', color: HUMAN, data: d.series.pv }, down: { name: 'AI 抓取', color: AI, data: d.series.ai } })),
          cell(6, '从哪里来', { keep: true }, bars(d.sources.map(x => ({ label: x.name, value: x.n })), { limit: 6 })), cell(6, '谁来抓取', { keep: true }, bars(d.bots.map(x => ({ label: x.name, value: x.n })), { kind: 'ai', limit: 6, empty: '没有 AI 抓取记录' }))));
    } catch (e) { body.replaceChildren(empty('没有读取到页面数据', e.message)); }
  };

  /* —— 实时 —— */
  let feedKind = 'all';
  GI.pages.realtime = {
    title: '实时动态', poll: 5000, load: () => GI.api.get('r/realtime?site=' + GI.state.site.pid),
    render(d) {
      const feedBox = h('div'), K = { human: ['人类', HUMAN], ai: ['AI', AI], search: ['搜索引擎', 'var(--search)'], other: ['机器人', 'var(--other)'] };
      const drawFeed = () => { const rows = d.feed.filter(x => feedKind === 'all' || x.kind === feedKind).slice(0, 40); feedBox.replaceChildren(rows.length ? h('ul', { class: 'feed' }, rows.map(x => h('li', h('span', { class: 'faint num' }, F.time(x.ts)), h('span', { class: 'key' }, h('i', { style: { background: K[x.kind][1] } }), K[x.kind][0]), h('span', { class: 'ell', title: x.path }, h('b', { style: { 'font-weight': 500 } }, x.who), '　', h('span', { class: 'muted' }, x.path)), x.status && x.status >= 400 ? tag(x.status, x.status >= 500 ? 'bad' : 'warn') : h('span', { class: 'faint nowrap' }, x.note || '')))) : empty('最近 30 分钟没有这类访问')); };
      drawFeed();
      const list = (rows, kind, em) => bars(rows.map(r => ({ label: r.title || r.name, title: r.name, value: r.n })), { kind, sub: false, limit: 7, empty: em });
      return sheet(
        h('section', { class: 'cell c4 keep' }, h('div', { class: 'row', style: { gap: '9px', 'margin-bottom': '14px' } }, h('span', { class: 'pulse' }), h('span', { class: 'muted' }, '近 5 分钟在线')), h('div', { class: 'live-big' }, F.int(d.active)), h('dl', { class: 'kv', style: { 'margin-top': '20px' } }, h('dt', '30 分钟浏览'), h('dd', { class: 'num' }, F.int(d.pv30)), h('dt', '30 分钟 AI 抓取'), h('dd', { class: 'num' }, F.int(d.ai30)), h('dt', '搜索引擎抓取'), h('dd', { class: 'num' }, F.int(d.search30)))),
        cell(8, '最近 30 分钟', { right: legend([{ name: '人类浏览', color: HUMAN }, { name: 'AI 抓取', color: AI }]) }, C.minutes(d.minutes.human, d.minutes.ai)),
        cell(4, '正在看的页面', {}, list(d.pages, 'human', '暂时没有人在浏览')), cell(4, '访客从哪里来', {}, list(d.sources, 'human', '暂时没有新访问')), cell(4, '活跃的 AI 爬虫', {}, list(d.bots, 'ai', '最近 30 分钟没有 AI 抓取')),
        cell(12, '访问动态', { right: seg([['all', '全部'], ['human', '人类'], ['ai', 'AI'], ['search', '搜索引擎']], feedKind, v => { feedKind = v; drawFeed(); }) }, feedBox));
    }
  };
})();
