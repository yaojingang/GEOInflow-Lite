/* 人类访客：来源、页面、地域设备、转化、留存、明细 */
(() => {
  const GI = window.GI, { h, F, C, icon, cell, sheet, legend, kpi, bars, table, pageUrl, pageCol, pageVisitCol, seg, tag, empty, csvBtn, pathCols, toast } = GI;
  const HUMAN = 'var(--human)', AI = 'var(--ai)';
  const filt = (dim, r) => GI.state.share && 0 ? null : () => GI.filter(dim, r.name);
  /* 多标签排行：一个单元格内切换不同维度 */
  function tabs(span, items, opts = {}) {
    let k = opts.initial ?? items[0].k; const body = h('div', { style: { flex: 1, display: 'flex', 'flex-direction': 'column' } });
    const draw = () => { const it = items.find(x => x.k === k); body.replaceChildren(it.render ? it.render() : bars(it.rows.map(r => ({ label: r.name || '未知', value: r.visits ?? r.uv, onclick: it.dim ? filt(it.dim, r) : null })), { head: it.head || [it.t, '访问'], limit: opts.limit || 9, empty: it.empty })); };
    draw();
    return h('section', { class: `cell c${span}` }, h('div', { class: 'cell-h' }, opts.title ? h('h2', opts.title) : null, h('div', { class: opts.title ? 'sp' : '' }, seg(items.map(i => [i.k, i.t]), k, v => { k = v; draw(); }))), body);
  }
  const visitCols = first => [first, { k: 'uv', t: '访客', r: 1, f: F.n }, { k: 'visits', t: '访问', r: 1, f: F.n }, { k: 'pv', t: '浏览量', r: 1, f: F.n }, { k: 'bounce', t: '跳出率', r: 1, get: r => r.visits ? r.bounces / r.visits : null, f: F.pct }, { k: 'eng', t: '平均阅读', r: 1, get: r => r.visits ? r.eng / r.visits : null, f: F.dur }, { k: 'conv', t: '转化率', r: 1, get: r => r.visits ? r.conv / r.visits : null, f: F.pct }];

  GI.pages.sources = {
    title: '来源渠道', range: true, cmp: false, filters: true, load: () => GI.api.get('r/sources?' + GI.query()),
    render(d) {
      const CH = GI.CHANNEL, order = Object.keys(CH), cols = visitCols({ k: 'name', t: '来源', cell: r => h('span', { class: 'key', style: { gap: '9px' } }, h('i', { style: { background: CH[r.channel]?.[1] } }), r.name) });
      return h('div', sheet(
        cell(8, '各渠道访问趋势', { right: legend(order.map(k => ({ name: CH[k][0], color: CH[k][1] }))) }, C.stack({ labels: d.series.labels, full: d.series.full, series: order.map(k => ({ name: CH[k][0], color: CH[k][1], data: d.series.channels[k] || d.series.labels.map(() => 0) })), height: 270 })),
        cell(4, '渠道对比', {}, bars(d.channels.map(c => ({ label: CH[c.key][0], color: CH[c.key][1], value: c.visits, bar: 'var(--sunken)', onclick: () => GI.filter('channel', CH[c.key][0]) })), { head: ['渠道', '访问'] }))),
      sheet(tabs(4, [{ k: 'search', t: '搜索引擎', rows: d.search, dim: 'source' }, { k: 'social', t: '社交媒体', rows: d.social, dim: 'source' }], {}), tabs(4, [{ k: 'ai', t: 'AI 助手', rows: d.ai, dim: 'source', empty: '还没有来自 AI 助手的访问' }, { k: 'ref', t: '外部链接', rows: d.referral, dim: 'source' }]),
        tabs(4, [{ k: 'campaign', t: '活动', rows: d.utm.campaign, dim: 'campaign', empty: ['还没有推广数据', '给链接加上 utm_campaign 参数即可统计'] }, { k: 'source', t: '来源标记', rows: d.utm.source, empty: '没有带 utm_source 的访问' }, { k: 'medium', t: '媒介', rows: d.utm.medium, empty: '没有带 utm_medium 的访问' }])),
      sheet(cell(12, '来源明细', { right: csvBtn('来源明细', cols, d.all) }, table(cols, d.all, { sort: 'visits', size: 15, onrow: r => GI.filter('source', r.name) }))));
    }
  };

  GI.pages.pages = {
    title: '页面内容', range: true, cmp: false, filters: true, load: () => GI.api.get('r/pages?' + GI.query()),
    render(d) {
      const q = GI.state.q.q || '', box = h('div');
      const cols = [pageCol, { k: 'pv', t: '浏览量', r: 1, f: F.n }, { k: 'uv', t: '访客', r: 1, f: F.n }, { k: 'entries', t: '作为落地页', r: 1, f: F.n }, { k: 'bounce', t: '落地跳出率', r: 1, get: r => r.entries ? r.bounces / r.entries : null, f: F.pct }, { k: 'eng', t: '平均阅读', r: 1, get: r => r.pv ? r.eng / r.pv : null, f: F.dur }, { k: 'scroll', t: '阅读深度', r: 1, get: r => r.scrollN ? r.scroll / r.scrollN / 100 : null, x: r => r.scrollN ? Math.round(r.scroll / r.scrollN) + '%' : '', f: v => F.pct(v, 0) }, { k: 'ai', t: 'AI 抓取', r: 1, f: F.n }, { k: 'aiRef', t: 'AI 引荐', r: 1, f: F.n }];
      const tableCols = [...cols, pageVisitCol];
      let shown = d.pages; const draw = v => { shown = v ? d.pages.filter(p => (pageUrl(p) + ' ' + (p.title || '')).toLowerCase().includes(v.toLowerCase())) : d.pages; box.replaceChildren(table(tableCols, shown, { sort: 'pv', onrow: r => GI.pageDialog(r.path), em: v && d.pages.length ? '没有匹配的页面' : undefined })); };
      draw(q);
      return h('div', sheet(
        cell(7, '人类与 AI 的内容偏好', { sub: '每个点是一个页面，虚线为各自的中位数，蓝色偏向 AI、橙色偏向人类；点击可查看页面详情' }, d.pages.filter(p => p.pv || p.ai).length > 2 ? C.quadrant({ points: d.pages.slice(0, 160).map(p => ({ x: p.pv, y: p.ai, name: p.title || p.path, path: p.path })), xName: '人类浏览量', yName: 'AI 抓取次数', onpoint: p => GI.pageDialog(p.path) }) : empty('页面还不够多', '至少有 3 个页面产生访问后开始绘制')),
        tabs(5, [{ k: 'entry', t: '落地页', render: () => bars(d.entry.map(r => ({ label: r.title || r.path, title: r.path, value: r.n, onclick: () => GI.filter('entry', r.path) })), { limit: 9 }) }, { k: 'exit', t: '离开页', render: () => bars(d.exit.map(r => ({ label: r.title || r.path, title: r.path, value: r.n })), { limit: 9 }) }, { k: 'dir', t: '目录', render: () => bars(d.dirs.map(r => ({ label: r.name, value: r.pv })), { limit: 9 }) }])),
      sheet(cell(12, '全部页面', { right: [h('div', { class: 'search-in' }, icon('search', 15), h('input', { class: 'input', type: 'search', placeholder: '搜索标题或网址', 'aria-label': '搜索页面', value: q, oninput: e => draw(e.target.value.trim()) })), csvBtn('页面内容', [...pathCols(cols[0]), ...cols.slice(1)], () => shown)] }, box)));
    }
  };

  async function geography(d, ranks) {
    const domestic = d.countries.find(r => r.name === '中国')?.uv || 0;
    const rest = domestic - d.regions.reduce((a, r) => a + r.uv, 0);
    const cnNote = !d.geo.region ? '当前仅识别到国家/地区，可在系统设置中查看 IP 库状态'
      : rest > 0 ? `${F.int(rest)} 位国内访客未识别到省份` : !domestic ? '所选时间内没有来自中国的访客' : '';
    const atlas = GI.atlas;
    const missed = atlas && d.countries.reduce((sum, r) => sum + (atlas.world[r.name] || atlas.points[r.name] ? 0 : r.uv), 0);
    const prev = document.getElementById('geo-panel'), sameSite = prev?.dataset.site === GI.state.site.pid;
    const panel = h('div', { id: 'geo-panel', 'data-site': GI.state.site.pid, role: 'tabpanel', class: 'geo-panel' });
    const title = h('h2', '访客分布');
    const back = h('button', { class: 'btn small geo-back', hidden: true, onclick: e => {
      const name = panel.dataset.province;
      select(0);
      if (!e.detail) panel.querySelector(`.geo-tile[data-place="${name}"]`)?.focus({ preventScroll: true });
    } }, icon('left', 14), '返回全国');
    const buttons = ['国内省市', '世界地图'].map((name, i) => h('button', {
      id: 'geo-tab-' + i, role: 'tab', 'aria-controls': panel.id, onclick: () => select(i),
      onkeydown: e => {
        const next = { ArrowLeft: 1 - i, ArrowRight: 1 - i, Home: 0, End: 1 }[e.key];
        if (next == null) return;
        e.preventDefault(); select(next); buttons[next].focus();
      }
    }, name));
    const controls = h('div', { class: 'seg geo-tabs', role: 'tablist', 'aria-label': '地域范围' }, buttons);
    const left = h('section', { class: 'cell c6' }, h('div', { class: 'cell-h' }, back, title, h('div', { class: 'sp' }, controls)), panel);
    const columns = sheet(left);
    columns.classList.add('geo-sheet');
    let request = 0;
    function draw(map, ranking) {
      panel.replaceChildren(map);
      if (columns.lastChild === left) columns.append(ranking);
      else columns.lastChild.replaceWith(ranking);
    }
    function heading(i, province = '') {
      panel.removeAttribute('aria-busy');
      title.textContent = province || '访客分布';
      back.hidden = !province;
      panel.dataset.province = province;
      buttons.forEach((b, j) => { b.tabIndex = i === j ? 0 : -1; b.setAttribute('aria-selected', String(i === j)); });
      panel.setAttribute('aria-labelledby', buttons[i].id);
    }
    function select(i, province = '', keyboard = false) {
      const id = ++request;
      GI.tip.hide();
      if (province) return showCities(province, id, keyboard);
      heading(i);
      const national = () => C.placeGrid(d.regions, cnNote, (name, key) => select(0, name, key));
      draw(i ? C.worldMap(d.countries, missed ? `${F.int(missed)} 位访客未能定位到地图` : '') : national(),
        tabs(6, ranks, { title: '访客地域', limit: 11, initial: i ? '国家/地区' : ranks[0].k }));
    }

    async function showCities(province, id, keyboard) {
      // 更改日期后在离屏构建的新报表中恢复省份。直接点省份时保留原地图和排行。
      const mounted = panel.isConnected;
      const current = () => id === request && (!mounted || GI.isActive(panel));
      panel.setAttribute('aria-busy', 'true');
      try {
        const data = await GI.api.get('r/audience?' + GI.query({ province }));
        if (!current()) return;
        const notes = [];
        if (data.clipped) notes.push('仅统计仍保留明细的日期');
        if (data.unknown) notes.push(`${F.int(data.unknown)} 位访客未识别到城市`);
        const map = C.placeGrid(data.cities, notes.join(' · '));
        const count = data.clipped ? null : d.regions.find(r => r.name === province)?.uv || 0;
        const list = bars(data.cities.map(r => ({ label: r.name, value: r.uv, sub: count ? F.pct(r.uv / count) : null, onclick: () => GI.filter('city', r.name) })),
          { head: ['城市', '访客'], limit: 11, fmt: F.int, empty: '所选时间内暂无城市数据' });
        draw(map, cell(6, '城市访客排行', { right: count == null ? null : h('span', { class: 'muted num' }, F.int(count) + ' 位访客') }, list));
      } catch (e) {
        if (!current() || e.code === 401) return;
        const retry = h('button', { class: 'btn small', onclick: () => select(0, province) }, '重试');
        draw(empty('城市数据加载失败', e.message, retry), cell(6, '城市访客排行', {}, empty('暂时无法读取城市数据')));
      }
      heading(0, province);
      if (keyboard) back.focus({ preventScroll: true });
    }
    await select(sameSite && prev.getAttribute('aria-labelledby') === 'geo-tab-1' ? 1 : 0, sameSite ? prev.dataset.province : '');
    return columns;
  }

  GI.pages.audience = {
    title: '地域设备', range: true, cmp: false, filters: true,
    async load() {
      // 地图只在地域页加载，单文件原型已内嵌。底图不可用时排行仍可使用。
      const [d] = await Promise.all([GI.api.get('r/audience?' + GI.query()), GI.atlas || import('./atlas.js').catch(() => null)]);
      return d;
    },
    async render(d) {
      const R = (rows, dim) => ({ rows, dim, head: ['', '访客'] }), one = (t, rows, dim) => ({ k: t, t, ...R(rows.map(r => ({ ...r, visits: r.uv })), dim) });
      const countries = one('国家/地区', d.countries, 'country');
      return h('div', await geography(d, d.geo.region ? [one('国内省份', d.regions, 'region'), one('国内城市', d.cities, 'city'), countries, one('国外城市', d.abroad, 'city')] : [countries]),
      sheet(cell(4, '设备类型', {}, C.donut(d.devices.map((r, i) => ({ name: r.name, value: r.uv, color: ['var(--human)', 'var(--search)', 'var(--other)'][i] || 'var(--line-strong)' })), { size: 148 })),
        tabs(4, [one('浏览器', d.browsers, 'browser'), one('系统', d.os, 'os')], { title: '软件' }), tabs(4, [one('屏幕', d.screens), one('语言', d.langs, 'lang')], { title: '环境' })));
    }
  };

  /* —— 事件转化 —— */
  function goalForm(g, done) {
    const name = h('input', { class: 'input', value: g?.name || '', placeholder: '例如：提交咨询', required: true, id: 'g-name' }), type = h('select', { class: 'input', id: 'g-type' }, [['event', '触发了自定义事件'], ['path', '访问了某个页面']].map(([k, n]) => h('option', { value: k, selected: g?.type === k }, n))), match = h('input', { class: 'input mono', value: g?.match || '', required: true, id: 'g-match' }), hint = h('span', { class: 'hint' });
    const sync = () => { const e = type.value === 'event'; match.placeholder = e ? 'signup' : '/thanks'; hint.textContent = e ? '填写事件名，和代码里 gi(\'signup\') 的名称一致' : '填写路径，可用 * 匹配任意内容，例如 /order/*'; }; type.addEventListener('change', sync); sync();
    const m = GI.modal(g ? '编辑目标' : '新建目标', h('form', { onsubmit: async e => { e.preventDefault(); try { const b = { name: name.value.trim(), type: type.value, match: match.value.trim() }; g ? await GI.api.put(`sites/${GI.state.site.pid}/goals/${g.id}`, b) : await GI.api.post(`sites/${GI.state.site.pid}/goals`, b); m.close(); toast('目标已保存'); done(); } catch (x) { toast(x.message, true); } } },
      h('div', { class: 'field' }, h('label', { for: 'g-name' }, '名称'), name), h('div', { class: 'field' }, h('label', { for: 'g-type' }, '完成条件'), type), h('div', { class: 'field' }, h('label', { for: 'g-match' }, '匹配内容'), match, hint), h('footer', h('button', { class: 'btn', type: 'button', onclick: () => m.close() }, '取消'), h('button', { class: 'btn primary' }, '保存'))));
  }
  function funnelForm(done) {
    const name = h('input', { class: 'input', placeholder: '例如：注册流程', required: true, id: 'f-name' }), list = h('div', { style: { display: 'grid', gap: '8px' } });
    const add = (v = '') => { if (list.children.length < 6) list.append(h('div', { class: 'row' }, h('input', { class: 'input mono', value: v, placeholder: '/pricing 或 event:signup', 'aria-label': `第 ${list.children.length + 1} 步`, required: true }), h('button', { class: 'icon-btn', type: 'button', 'aria-label': '移除这一步', onclick: e => { if (list.children.length > 2) e.currentTarget.parentNode.remove(); } }, icon('x', 14)))); }; add(); add();
    const m = GI.modal('新建漏斗', h('form', { onsubmit: async e => { e.preventDefault(); try { await GI.api.post(`sites/${GI.state.site.pid}/funnels`, { name: name.value.trim(), steps: [...list.querySelectorAll('input')].map(i => i.value.trim()) }); m.close(); toast('漏斗已保存'); done(); } catch (x) { toast(x.message, true); } } },
      h('div', { class: 'field' }, h('label', { for: 'f-name' }, '名称'), name), h('div', { class: 'field' }, h('span', { class: 'label' }, '步骤，按先后顺序'), list, h('span', { class: 'hint' }, '页面直接写路径，可用 * 通配；事件写成 event:名称')), h('button', { class: 'btn small', type: 'button', onclick: () => add() }, icon('plus', 13), '加一步'), h('footer', h('button', { class: 'btn', type: 'button', onclick: () => m.close() }, '取消'), h('button', { class: 'btn primary' }, '保存'))));
  }
  GI.pages.goals = {
    title: '事件转化', range: true, load: async () => { const x = GI.state.share ? null : await GI.api.get(`sites/${GI.state.site.pid}/goals`); return { ...await GI.api.get('r/goals?' + GI.query()), busy: !!x?.rebuilding }; }, // 先问是否在补算，再取报表，避免补算刚结束时留下旧数字
    render(d) {
      this.poll = d.busy ? 1500 : 0; // 新目标用历史明细补算期间自动刷新
      const ro = GI.state.share, del = async (kind, x) => { if (await GI.confirm(`删除「${x.name}」？`, '历史访问数据会保留，只移除这个统计项', { ok: '删除', danger: true })) { await GI.api.del(`sites/${GI.state.site.pid}/${kind}/${x.id}`); GI.reload(); } };
      return h('div', sheet(
        cell(8, '转化趋势', { right: d.goals.length ? legend([{ name: '完成目标的访问', color: HUMAN }]) : null }, d.goals.length ? C.lines({ labels: d.series.labels, full: d.series.full, hover: d.series.hover, series: [{ name: '转化访问', color: HUMAN, data: d.series.conv, prev: d.series.prev }], height: 230 }) : empty('先定义什么算一次转化', '比如提交表单、点击联系电话，或到达感谢页', ro ? null : h('button', { class: 'btn primary', onclick: () => goalForm(null, GI.reload) }, '新建目标'))),
        cell(4, '各渠道转化率', { help: '完成任一目标的访问 ÷ 该渠道访问' }, !d.goals.length ? empty('还没有可计算的转化', '新建目标后，这里会比较各渠道的转化率') : bars(d.channels.filter(c => c.visits).map(c => ({ label: GI.CHANNEL[c.key][0], color: GI.CHANNEL[c.key][1], value: c.conv / c.visits, bar: 'var(--sunken)', sub: F.n(c.conv) + ' 次' })).sort((a, b) => b.value - a.value), { fmt: F.pct, head: ['渠道', '转化率'] }))),
      sheet(cell(12, '目标', { sub: d.busy ? '正在用历史明细补算目标数据，完成后自动更新' : null, right: ro ? null : h('button', { class: 'btn small', onclick: () => goalForm(null, GI.reload) }, icon('plus', 13), '新建目标') }, table([{ k: 'name', t: '目标', cell: r => h('b', { style: { 'font-weight': 500 } }, r.name) }, { k: 'match', t: '条件', nosort: true, cell: r => h('span', { class: 'muted' }, r.type === 'event' ? '事件 ' : '页面 ', h('code', r.match)) }, { k: 'hits', t: '完成次数', r: 1, f: F.int }, { k: 'visits', t: '完成的访问', r: 1, f: F.int }, { k: 'rate', t: '转化率', r: 1, get: r => d.visits ? r.visits / d.visits : null, f: F.pct }, { k: 'd', t: '环比', r: 1, nosort: true, cell: r => GI.delta(r.visits, r.prev) || '–' }, ...(ro ? [] : [{ k: 'op', t: '', nosort: true, r: 1, cell: r => h('span', { class: 'row', style: { 'justify-content': 'flex-end' } }, h('button', { class: 'btn small', onclick: () => goalForm(r, GI.reload) }, '编辑'), h('button', { class: 'btn small danger', onclick: () => del('goals', r) }, '删除')) }])], d.goals, { sort: 'visits', em: '还没有目标' }))),
      sheet(cell(6, '漏斗', { sub: '按同一次访问内的先后顺序计算，使用近期明细数据', right: ro ? null : h('button', { class: 'btn small', onclick: () => funnelForm(GI.reload) }, icon('plus', 13), '新建漏斗') }, d.funnels.length ? d.funnels.map((f, i) => h('div', { style: i ? { 'margin-top': '26px' } : {} }, h('div', { class: 'row between', style: { 'margin-bottom': '10px' } }, h('b', f.name), ro ? null : h('button', { class: 'btn small danger', onclick: () => del('funnels', f) }, '删除')), C.funnel(f.steps))) : empty('还没有漏斗', '用 2 到 6 个步骤看访客在哪一步离开')),
        cell(6, '自定义事件', { sub: '外链点击与文件下载自动采集，其他事件由代码上报' }, bars(d.events.map(e => ({ label: e.label || e.name, title: e.name, value: e.hits, sub: F.n(e.uv) + ' 人' })), { head: ['事件', '次数'], limit: 10, empty: '还没有收到事件' }), d.props.length ? h('div', { style: { 'margin-top': '22px' } }, h('div', { class: 'label', style: { 'margin-bottom': '8px' } }, '事件属性'), bars(d.props.map(p => ({ label: `${d.events.find(e => e.name === p.event)?.label || p.event} · ${p.prop} = ${p.value}`, value: p.hits })), { limit: 6, sub: false })) : null)));
    }
  };

  GI.pages.retention = {
    title: '访客留存', range: true, cmp: false, load: () => GI.api.get('r/retention?' + GI.query()),
    render(d) {
      if (!d.enabled) return sheet(h('div', { class: 'cell', style: { 'min-height': '360px' } }, empty('这个站点使用无痕统计', '无痕模式每天更换访客标识，因此无法判断同一个人是否再次到访；开启「访客标识」后，从当天起开始计算留存', GI.state.share ? null : h('a', { class: 'btn', href: GI.url('settings', { extra: { t: 'site' } }) }, '去设置'))));
      return h('div', sheet(
        cell(8, '新访客与回访', { right: legend([{ name: '新访客', color: HUMAN }, { name: '回访', color: 'var(--search)' }]) }, C.stack({ labels: d.series.labels, full: d.series.full, series: [{ name: '新访客', color: HUMAN, data: d.series.fresh }, { name: '回访', color: 'var(--search)', data: d.series.back }], height: 250 })),
        cell(4, '回访情况', { help: '按天统计：当天来过、但不是第一次来的访客算回访，与左侧图表的口径一致' }, C.donut([{ name: '新访客', value: d.fresh, color: HUMAN }, { name: '回访', value: d.back, color: 'var(--search)' }], { size: 150, center: F.pct(d.back / ((d.fresh + d.back) || 1), 0), sub: '回访占比' }))),
      sheet(cell(12, '留存分组', { sub: '每一行是同一周首次到访的访客，向右看他们在之后各周回来的比例；浅色格子是还没结束的本周' }, C.cohort(d.cohorts, d.head))));
    }
  };

  GI.pages.visits = {
    title: '访问明细', range: true, cmp: false, filters: true, load: () => GI.api.get('r/visits?' + GI.query()),
    render(d) {
      const rows = [...d.rows], box = h('div'), cols = [{ k: 'ts', t: '时间', nosort: 1, cell: r => h('span', { class: 'num nowrap' }, F.dt(r.ts)) }, { k: 'place', t: '地域', nosort: 1, cell: r => h('span', { class: 'nowrap' }, r.place) }, { k: 'source', t: '来源', nosort: 1, cell: r => h('span', { class: 'key nowrap' }, h('i', { style: { background: GI.CHANNEL[r.channel]?.[1] } }), r.source || '直接访问') }, { k: 'entry', t: '落地页', cls: 'path', nosort: 1, cell: r => h('b', { title: r.entry }, r.title || r.entry) }, { k: 'env', t: '环境', nosort: 1, cell: r => h('span', { class: 'muted nowrap' }, `${r.browser} · ${r.os}`) }, { k: 'pv', t: '浏览', r: 1, nosort: 1 }, { k: 'eng', t: '阅读', r: 1, nosort: 1, f: F.dur }, { k: 'conv', t: '', nosort: 1, cell: r => h('span', { class: 'row', style: { gap: '4px' } }, r.conv ? tag('已转化', 'good') : null, r.fresh ? tag('新') : null) }];
      const detail = async r => { const b = h('div', h('p', { class: 'muted' }, '正在读取…')); GI.dialog(`${F.dt(r.ts)} 的访问`, b); try { const x = await GI.api.get(`r/visit?site=${GI.state.site.pid}&id=${r.id}`), v = x.visit, ev = x.timeline.filter(t => t.type === 'event').length; GI.fill(b, sheet(cell(5, '访问信息', { right: h('span', { class: 'row', style: { gap: '4px' } }, r.conv ? tag('已转化', 'good') : null, r.fresh ? tag('新') : null) }, h('dl', { class: 'kv' }, [['来源', v.source || '直接访问'], ['引荐地址', v.ref || '无'], ['地域', v.place], ['设备', `${v.device} · ${v.os} · ${v.browser}`], ['屏幕与语言', [v.screen, v.lang].filter(Boolean).join(' · ') || '未知'], ['停留', `${F.dur(v.dur)}，其中前台阅读 ${F.dur(v.eng)}`]].map(([k, t]) => [h('dt', k), h('dd', t)]))), cell(7, '浏览路径', { sub: `${x.timeline.length - ev} 次浏览${ev ? `，${ev} 个事件` : ''}` }, h('ul', { class: 'timeline' }, x.timeline.map(t => h('li', h('span', { class: 'faint num' }, F.time(t.ts)), h('i', { style: { background: t.type === 'event' ? 'var(--ai)' : HUMAN } }), h('div', h('div', { style: { 'overflow-wrap': 'anywhere' } }, t.type === 'event' ? `触发事件 ${t.name}` : t.title || t.path), t.type === 'event' ? (t.props ? h('div', { class: 'faint', style: { 'font-size': '12.5px' } }, t.props) : null) : t.title ? h('div', { class: 'faint', style: { 'font-size': '12.5px', 'overflow-wrap': 'anywhere' } }, t.path) : null), h('span', { class: 'faint nowrap' }, t.eng ? F.dur(t.eng) : ''))))))); } catch (e) { b.replaceChildren(empty('没有读取到这次访问', e.message)); } };
      let next = d.next; const draw = () => { box.replaceChildren(table(cols, rows, { size: 1e4, onrow: detail, em: '所选时间内没有访问' })); if (next) box.append(h('div', { style: { 'padding-top': '36px', 'text-align': 'center' } }, h('button', { class: 'btn', onclick: async e => { e.currentTarget.disabled = true; const m = await GI.api.get('r/visits?' + GI.query({ before: next })); if (!GI.isActive(box)) return; rows.push(...m.rows); next = m.next; draw(); } }, '加载更多'))); }; draw();
      return h('div', d.clipped ? h('div', { class: 'note', style: { 'margin-bottom': '16px' } }, `明细保留最近 ${d.days} 天，更早的数据只保留汇总`) : null, sheet(cell(12, '每次访问', { sub: '不记录 IP 与姓名，点击一行查看浏览路径' }, box)));
    }
  };
})();
