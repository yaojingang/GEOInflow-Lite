/* GEOInflow Lite 外壳：路由、时间范围、筛选、登录与站点切换 */
(() => {
  const GI = window.GI, { h, s, icon, logo, F, pop, closePop, keepFocus, toast } = GI;
  const root = document.getElementById('app');
  GI.pages = GI.pages || {};

  /* —— 接口 —— */
  const base = /^(https?|file):/.test(location.protocol) ? new URL('.', location.href.split('#')[0]).href : 'https://stats.example.com/'; // 原型可能在没有普通网址的预览窗口里打开
  /** 登录后回到原来要看的页面 */
  const remember = () => { if (/^#\/(s\/|sites)/.test(location.hash)) GI.state.back = location.hash; };
  async function call(method, path, body, raw) {
    if (GI.mock) return GI.mock(method, path, body);
    const share = GI.state.share;
    const r = await fetch(base + 'api/' + path + (share ? (path.includes('?') ? '&' : '?') + 'share=' + encodeURIComponent(share) : ''), { method, credentials: 'same-origin', headers: { 'X-GI': '1', ...(body && !raw ? { 'Content-Type': 'application/json' } : {}) }, body: raw ? body : body ? JSON.stringify(body) : undefined });
    if (r.status === 401) { GI.state.me = null; if (!share) { remember(); location.hash = '#/login'; } throw Object.assign(new Error('请先登录'), { code: 401 }); }
    const j = r.headers.get('content-type')?.includes('json') ? await r.json() : null;
    if (!r.ok) throw Object.assign(new Error(j?.error || `请求失败（${r.status}）`), { code: r.status });
    return j;
  }
  GI.api = { get: p => call('GET', p), post: (p, b) => call('POST', p, b || {}), put: (p, b) => call('PUT', p, b || {}), del: p => call('DELETE', p), upload: (p, f) => call('POST', p, f, true), base };

  /* —— 状态与路由：#/s/<站点>/<页面>?r=7d&c=1&f=维度~操作~值 —— */
  const S = GI.state = { me: null, sites: [], site: null, share: null, r: '7d', from: '', to: '', c: true, filters: [], q: {} };
  const RANGES = [['today', '今天'], ['yesterday', '昨天'], ['7d', '最近 7 天'], ['30d', '最近 30 天'], ['90d', '最近 90 天'], ['12m', '最近 12 个月']];
  const DIMS = GI.DIMS = { page: '页面', entry: '落地页', channel: '渠道', source: '来源', country: '国家/地区', region: '省份/州', city: '城市', browser: '浏览器', os: '系统', device: '设备', lang: '语言', campaign: '广告活动', aiplat: 'AI 平台' };
  GI.can = page => !S.share || !['install', 'settings', 'visits', 'hits', 'audit'].includes(page);
  const isDay = d => /^\d{4}-\d\d-\d\d$/.test(d || '') && !isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
  function parse() {
    const [p, qs] = location.hash.replace(/^#\/?/, '').split('?'), seg = p.split('/').filter(Boolean), q = new URLSearchParams(qs || '');
    S.q = Object.fromEntries(q);
    if (q.has('r')) S.r = q.get('r'); if (q.get('from') || q.get('to')) { const ok = isDay(q.get('from')) && isDay(q.get('to')) && q.get('from') <= q.get('to'); S.from = ok ? q.get('from') : ''; S.to = ok ? q.get('to') : ''; } if (S.r === 'custom' ? !S.from : !RANGES.some(x => x[0] === S.r)) S.r = '7d';
    if (q.has('c')) S.c = q.get('c') === '1';
    S.filters = q.getAll('f').map(x => { const [dim, op, ...v] = x.split('~'); const value = v.join('~'); return { dim, op, value: dim === 'region' && op !== 'has' ? GI.C.province(value) : value }; }).filter(f => DIMS[f.dim]);
    return seg;
  }
  function url(page, over = {}) {
    const o = { r: S.r, from: S.from, to: S.to, c: S.c ? '1' : '0', filters: S.filters, extra: {}, site: S.site?.pid, ...over }, q = new URLSearchParams();
    q.set('r', o.r); if (o.r === 'custom') { q.set('from', o.from); q.set('to', o.to); } q.set('c', o.c);
    for (const f of o.filters) q.append('f', `${f.dim}~${f.op}~${f.value}`); for (const [k, v] of Object.entries(o.extra)) if (v != null && v !== '') q.set(k, v);
    return `#/${S.share ? 'share/' + S.share : 's/' + o.site}/${page}?${q}`;
  }
  /* 只有支持筛选的页面才把筛选条件发给接口，否则数字会在没有提示的情况下变化 */
  const query = (extra = {}) => { const q = new URLSearchParams({ site: S.site.pid, r: S.r, c: S.c ? '1' : '0' }); if (S.r === 'custom') { q.set('from', S.from); q.set('to', S.to); } if (GI.pages[cur]?.filters) for (const f of S.filters) q.append('f', `${f.dim}~${f.op}~${f.value}`); for (const [k, v] of Object.entries(extra)) if (v != null && v !== '') q.set(k, v); return q.toString(); };
  GI.url = url; GI.query = query;
  GI.go = (page, over) => { location.hash = url(page, over); };
  GI.filter = (dim, value) => { const page = GI.pages[cur]?.filters ? cur : 'overview'; if (page === cur && S.filters.some(f => f.dim === dim && f.op === 'is' && f.value === value)) return; GI.go(page, { filters: [...S.filters.filter(f => f.dim !== dim), { dim, op: 'is', value }] }); };

  /* —— 主题 —— */
  const theme = { get: () => localStorage.getItem('gi-theme') || 'auto', apply() { const t = theme.get(), dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches); document.documentElement.dataset.theme = dark ? 'dark' : 'light'; }, set(t) { localStorage.setItem('gi-theme', t); theme.apply(); } };
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', theme.apply); theme.apply();

  const NAV = [ // 菜单文案就是各页面的 title，统一为四个字
    [null, null, [['overview', 'home'], ['realtime', 'pulse']]],
    ['人类访客', 'var(--human)', [['sources', 'source'], ['pages', 'page'], ['audience', 'geo'], ['goals', 'target'], ['retention', 'repeat'], ['visits', 'list']]],
    ['AI 流量', 'var(--ai)', [['crawlers', 'bot'], ['crawled', 'grid'], ['referrals', 'refer'], ['hits', 'list'], ['audit', 'shield']]],
    ['系统管理', 'var(--other)', [['install', 'plug'], ['settings', 'gear']]]
  ];
  let cur = 'overview', view, side, filterBar, titleEl, tools, menuBtn, seq = 0, timer, liveTimer, liveEl;

  function siteMenu(btn) {
    pop(btn, h('div', S.sites.map(x => h('a', { class: 'opt', href: url(cur === 'install' ? 'overview' : cur, { site: x.pid, filters: [] }), onclick: closePop }, h('span', h('span', { style: { display: 'block' } }, x.name), h('span', { class: 'faint', style: { 'font-size': '12px' } }, x.domain)), x.pid === S.site.pid ? icon('check') : null)), h('hr'), h('a', { class: 'opt', href: '#/sites', onclick: closePop }, '全部站点'), h('button', { class: 'opt', onclick: () => { closePop(); GI.addSite(); } }, icon('plus'), '添加站点')));
  }
  GI.footer = () => h('footer', { class: 'app-footer' },
    h('span', `© ${new Date().getFullYear()} GEOInflow Lite`),
    h('span', { class: 'row' },
      h('a', { href: 'https://x.com/yaojingang', target: '_blank', rel: 'noopener noreferrer', 'aria-label': '作者姚金刚（X）' }, '作者姚金刚'),
      h('span', { 'aria-hidden': 'true' }, '·'),
      h('a', { href: 'https://www.laoyao.cn', target: '_blank', rel: 'noopener noreferrer' }, '作者博客')));

  function shell() {
    side = h('aside', { class: 'side', 'aria-label': '导航' },
      h('a', { class: 'brand', href: S.share ? null : '#/sites' }, logo(24), h('span', 'GEOInflow ', h('small', 'Lite'))),
      h('button', { class: 'site-pick', 'aria-haspopup': 'true', disabled: !!S.share, onclick: e => siteMenu(e.currentTarget) }, h('div', h('b', { class: 'ell' }, S.site.name), h('span', { class: 'ell' }, S.site.domain)), S.share ? null : icon('down', 14)),
      h('nav', { class: 'nav' }, NAV.map(([t, c, items]) => {
        const list = items.filter(([k]) => GI.can(k));
        return list.length ? [t ? h('div', { class: 'nav-h' }, h('i', { style: { background: c } }), t) : null, list.map(([k, ic]) => h('a', { 'data-k': k, href: '#', onclick: () => openNav(false) }, icon(ic), GI.pages[k].title, k === 'realtime' ? (liveEl = h('span', { class: 'live-n num', title: '近 5 分钟在线' })) : null))] : null;
      })),
      h('div', { class: 'side-foot' }, h('button', { class: 'icon-btn', 'aria-label': '外观', title: '外观', onclick: e => pop(e.currentTarget, h('div', [['auto', '跟随系统'], ['light', '浅色'], ['dark', '深色']].map(([k, n]) => h('button', { class: 'opt', onclick: () => { theme.set(k); closePop(); } }, n, theme.get() === k ? icon('check') : null)))) }, icon('sun')),
        S.share ? h('span', { class: 'faint', style: { 'font-size': '12.5px' } }, '只读分享') : h('button', { class: 'icon-btn', 'aria-label': '退出登录', title: '退出登录', onclick: async () => { await GI.api.post('logout'); S.me = null; location.hash = '#/login'; } }, icon('out'))));
    titleEl = h('h1'); tools = h('div', { class: 'row wrap' }); filterBar = h('div', { class: 'filters', hidden: true }); view = h('div', { class: 'view' });
    root.replaceChildren(h('div', { class: 'shell' }, side, h('main', { class: 'main' }, h('header', { class: 'top' }, menuBtn = h('button', { class: 'icon-btn menu-btn', 'aria-label': '打开导航', 'aria-expanded': 'false', onclick: () => openNav(!side.classList.contains('open')) }, icon('menu')), titleEl, tools), filterBar, view, GI.footer())));
    clearInterval(liveTimer); const live = () => { if (!document.hidden && S.site && root.contains(liveEl)) GI.api.get('r/live?site=' + S.site.pid).then(d => { liveEl.textContent = d.active || ''; }).catch(() => {}); }; live(); liveTimer = setInterval(live, 20000);
  }
  function openNav(on) { if (side.classList.contains('open') === on) return; side.classList.toggle('open', on); menuBtn.setAttribute('aria-expanded', String(on)); if (on) (side.querySelector('[aria-current]') || side).focus(); else if (side.contains(document.activeElement)) menuBtn.focus(); }
  document.addEventListener('pointerdown', e => { if (side?.classList.contains('open') && !side.contains(e.target) && !e.target.closest('.menu-btn,.pop')) openNav(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !e.defaultPrevented && side?.classList.contains('open')) openNav(false); });

  /* —— 时间与筛选 —— */
  function rangePicker() {
    const label = S.r === 'custom' ? `${S.from} 至 ${S.to}` : RANGES.find(x => x[0] === S.r)?.[1] || S.r;
    const ago = n => F.iso(Date.now() - n * 864e5), today = ago(0), span = { today: 0, '7d': 6, '30d': 29, '90d': 89, '12m': 364 }[S.r] ?? 6;
    return h('button', { class: 'btn', 'aria-haspopup': 'true', onclick: e => {
      const f = h('input', { class: 'input', type: 'date', max: today, value: S.from || ago(span), 'aria-label': '开始日期' }), t = h('input', { class: 'input', type: 'date', max: today, value: S.to || today, 'aria-label': '结束日期' });
      pop(e.currentTarget, h('div', RANGES.map(([k, n]) => h('button', { class: 'opt', onclick: () => { closePop(); GI.go(cur, { r: k }); } }, n, S.r === k ? icon('check') : null)), h('hr'), h('div', { style: { padding: '4px 8px 6px', display: 'grid', gap: '8px' } }, h('span', { class: 'label' }, '自定义'), f, t, h('button', { class: 'btn primary small', onclick: () => { if (!f.value || !t.value) return toast('请选择开始日期和结束日期', true); if (f.value > t.value) return toast('开始日期不能晚于结束日期', true); if (Date.parse(t.value) - Date.parse(f.value) > 1100 * 864e5) return toast('一次最多查看 3 年的数据', true); closePop(); GI.go(cur, { r: 'custom', from: f.value, to: t.value }); } }, '应用'))), { align: 'right' });
    } }, icon('cal', 15), label, icon('down', 13));
  }
  function filterMenu(btn) {
    const dim = h('select', { class: 'input', 'aria-label': '维度' }, Object.entries(DIMS).map(([k, n]) => h('option', { value: k }, n))), op = h('select', { class: 'input', 'aria-label': '条件' }, [['is', '是'], ['not', '不是'], ['has', '包含']].map(([k, n]) => h('option', { value: k }, n)));
    const val = h('input', { class: 'input', placeholder: '输入或选择', list: 'fopts', 'aria-label': '值' }), dl = h('datalist', { id: 'fopts' });
    const fill = () => GI.api.get('r/options?' + query({ dim: dim.value })).then(d => dl.replaceChildren(...d.values.map(v => h('option', { value: v })))).catch(() => {});
    dim.addEventListener('change', () => { val.value = ''; fill(); }); fill();
    const add = () => { const v = val.value.trim(); if (!v) return val.focus(); closePop(); GI.go(cur, { filters: [...S.filters, { dim: dim.value, op: op.value, value: v }] }); };
    pop(btn, h('form', { style: { padding: '8px', display: 'grid', gap: '8px', width: '250px' }, onsubmit: e => { e.preventDefault(); add(); } }, h('span', { class: 'label' }, '添加筛选'), dim, op, val, dl, h('button', { class: 'btn primary small' }, '添加')), { align: 'right' });
  }
  const OPN = { is: '是', not: '不是', has: '包含' };
  function chrome(p) {
    for (const a of side.querySelectorAll('[data-k]')) { a.href = url(a.dataset.k); a.dataset.k === cur ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); }
    openNav(false); titleEl.textContent = p.title; document.title = `${p.title} · ${S.site.name}`;
    keepFocus(tools, () => tools.replaceChildren(...[p.filters ? h('button', { class: 'btn', 'aria-haspopup': 'true', onclick: e => filterMenu(e.currentTarget) }, icon('filter', 15), '筛选') : null, p.range && p.cmp !== false ? h('button', { class: 'btn cmp-btn', 'aria-pressed': String(S.c), title: '与上一周期对比', onclick: () => GI.go(cur, { c: S.c ? '0' : '1' }) }, icon(S.c ? 'check' : 'repeat', 15), '对比上期') : null, p.range ? rangePicker() : null].filter(Boolean)));
    const chips = p.filters ? S.filters : [], idle = p.range && !p.filters && S.filters.length; filterBar.hidden = !chips.length && !idle;
    if (idle) filterBar.replaceChildren(h('span', { class: 'hint' }, '这一页不支持筛选，显示的是全部数据；筛选条件会保留，切换到其他页面后继续生效'), h('button', { class: 'btn small', onclick: () => GI.go(cur, { filters: [] }) }, '清除筛选'));
    else filterBar.replaceChildren(...chips.map(f => h('span', { class: 'chip' }, h('span', DIMS[f.dim], ' ', OPN[f.op] || '是', ' ', h('b', f.value || '（空）')), h('button', { 'aria-label': '移除筛选', onclick: () => GI.go(cur, { filters: S.filters.filter(x => x !== f) }) }, icon('x', 12)))), chips.length > 1 ? h('button', { class: 'btn small', onclick: () => GI.go(cur, { filters: [] }) }, '清除全部') : '');
  }

  async function show(page, quiet) {
    const p = GI.pages[page]; if (!p) return GI.go('overview');
    const changed = cur !== page; cur = page; GI.cur = page; const my = ++seq; clearTimeout(timer); if (!quiet) chrome(p);
    if (changed && !quiet) { view.replaceChildren(); scrollTo(0, 0); } if (!quiet) view.classList.add('stale');
    try {
      const d = p.load ? await p.load() : null; if (my !== seq) return;
      const node = await p.render(d); if (my !== seq) return; const cb = d?.noPrev && tools.querySelector('.cmp-btn'); if (cb) { cb.replaceChildren(icon('info', 15), { all: '上期数据不完整', H: '访客上期不完整', B: 'AI 上期不完整' }[d.noPrev]); cb.title = '上一周期里有一部分早于开始统计的日期，对比会夸大涨幅，所以没有显示'; }
      const y = scrollY; keepFocus(view, () => view.replaceChildren(node)); if (quiet) scrollTo(0, y);
    } catch (e) { if (my !== seq || e.code === 401) return; if (quiet) { console.warn(e); } else view.replaceChildren(GI.sheet(h('div', { class: 'cell' }, GI.empty('这一页没有加载出来', e.message, h('button', { class: 'btn', onclick: () => show(page) }, '重试'))))); }
    finally { if (my === seq) { view.classList.remove('stale'); if (p.poll) timer = setTimeout(function tick() { if (document.hidden) timer = setTimeout(tick, 2000); else show(page, true); }, p.poll); } }
  }
  GI.reload = quiet => show(cur, quiet);

  async function route() {
    const seg = parse(); closePop(); GI.closeLayers();
    try {
      if (seg[0] === 'share') {
        if (S.share !== seg[1] || !S.site) { S.share = seg[1]; const i = await GI.api.get('share'); S.sites = [i.site]; S.site = i.site; side = null; }
        if (!seg[2] || !GI.pages[seg[2]] || !GI.can(seg[2])) return location.replace(url('overview'));
        if (!side || !root.contains(side)) { root.replaceChildren(); shell(); } return show(seg[2]);
      }
      if (S.share) { S.share = S.site = S.me = side = null; S.sites = []; } // 离开分享页后重新读取登录状态与站点列表
      if (!S.share && !S.me) { const m = await GI.api.get('me'); if (m.setup) return GI.gate.setup(root, m); if (!m.user) { remember(); return GI.gate.login(root, m); } S.me = m.user; S.version = m.version; S.sites = await GI.api.get('sites'); }
      if (seg[0] === 'login') return S.me ? (location.hash = '#/sites') : GI.gate.login(root, {});
      if (seg[0] === 's') {
        const site = S.sites.find(x => x.pid === seg[1]); if (!site) { location.hash = '#/sites'; return; }
        const swap = !S.site || S.site.pid !== site.pid || !side || !root.contains(side); S.site = site; if (swap) shell(); return show(seg[1] && seg[2] || 'overview');
      }
      clearTimeout(timer); clearInterval(liveTimer); seq++; side = null;
      if (S.sites.length === 1 && seg[0] !== 'sites') { S.site = S.sites[0]; location.replace(url('overview')); return; }
      document.title = '全部站点 · GEOInflow Lite'; GI.sitesPage(root);
    } catch (e) { if (e.code === 401) return; if (S.share) { S.site = null; document.title = 'GEOInflow Lite'; } root.replaceChildren(h('div', { class: 'main' }, GI.empty(S.share ? '这个分享链接已失效' : '暂时连不上统计服务', e.message, h('button', { class: 'btn', onclick: route }, '重试')), GI.footer())); }
  }
  GI.refreshSites = async () => { S.sites = await GI.api.get('sites'); if (S.site) S.site = S.sites.find(x => x.pid === S.site.pid) || S.site; if (S.site && side) { const p = side.querySelector('.site-pick'); p.querySelector('b').textContent = S.site.name; p.querySelector('span').textContent = S.site.domain; document.title = `${titleEl.textContent} · ${S.site.name}`; } };
  addEventListener('unhandledrejection', e => { const m = e.reason?.message; if (m && e.reason.code !== 401 && e.reason.code !== undefined) { e.preventDefault(); toast(m, true); } });
  GI.start = () => {
    // 部分浏览器在 CSS 返回 404 时仍会创建样式表，检查主题变量是否生效。
    const boot = document.querySelector('#boot h1');
    if (boot && !getComputedStyle(document.documentElement).getPropertyValue('--font')) {
      boot.textContent = '统计后台样式加载失败';
      return;
    }
    addEventListener('hashchange', route);
    route();
  };
  GI.route = route;
})();
