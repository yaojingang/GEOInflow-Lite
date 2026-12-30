/* GEOInflow Lite 外壳：路由、时间范围、筛选、登录与站点切换 */
(() => {
  const GI = window.GI, { h, s, icon, logo, F, pop, closePop, keepFocus, toast } = GI;
  let root;
  GI.pages = GI.pages || {};

  /* —— 接口 —— */
  const base = /^(https?|file):/.test(location.protocol) ? new URL('.', location.href.split('#')[0]).href : 'https://stats.example.com/'; // 原型可能在没有普通网址的预览窗口里打开
  /** 登录后回到原来要看的页面 */
  const remember = () => { if (/^#\/(s\/|sites)/.test(location.hash)) GI.state.back = location.hash; };
  const sessionChange = typeof BroadcastChannel === 'function' ? new BroadcastChannel('gi-session:' + base) : null;
  if (sessionChange) sessionChange.onmessage = () => { if (!S.share) location.reload(); };
  let accountVersion = 0;
  function clearUser() {
    accountVersion++;
    GI.state.me = GI.state.role = GI.state.site = null;
    GI.state.sites = [];
  }
  function leavePage(target) {
    // 先停止旧页面的渲染和轮询，再清空它依赖的账号与站点。
    seq++; clearTimeout(timer); clearInterval(liveTimer); side = null;
    closePop(); GI.closeLayers(); root?.replaceChildren();
    clearUser();
    if (location.hash === target) GI.route(); else location.hash = target;
  }
  GI.logout = async () => { await GI.api.post('logout'); leavePage('#/login'); };
  async function call(method, path, body, raw) {
    if (GI.mock) return GI.mock(method, path, body);
    const share = S.share, version = accountVersion, pid = S.site?.pid;
    const r = await fetch(base + 'api/' + path + (share ? (path.includes('?') ? '&' : '?') + 'share=' + encodeURIComponent(share) : ''), { method, credentials: 'same-origin', keepalive: path === 'account/site-order', headers: { 'X-GI': '1', ...(body && !raw ? { 'Content-Type': 'application/json' } : {}) }, body: raw ? body : body ? JSON.stringify(body) : undefined });
    const j = r.headers.get('content-type')?.includes('json') ? await r.json() : null;
    if (version !== accountVersion || S.share !== share) throw Object.assign(new Error('登录状态已改变'), { code: 401 });
    if (!share && r.status === 401) { remember(); leavePage('#/login'); }
    if (r.status === 403 && !share && pid === S.site?.pid && S.role === 'site_admin' && /^(r\/|sites\/|audit\?)/.test(path)) {
      leavePage('#/sites');
      toast(j?.error || '站点权限已变更', true);
    }
    if (r.ok && method === 'POST' && ['login', 'logout', 'setup'].includes(path)) sessionChange?.postMessage('changed');
    if (!r.ok) throw Object.assign(new Error(j?.error || `请求失败（${r.status}）`), { code: r.status });
    return j;
  }
  GI.api = { get: p => call('GET', p), post: (p, b) => call('POST', p, b || {}), put: (p, b) => call('PUT', p, b || {}), del: p => call('DELETE', p), upload: (p, f) => call('POST', p, f, true), base };

  /* —— 状态与路由：#/s/<站点>/<页面>?r=today&c=1&f=维度~操作~值 —— */
  const OVERVIEW_RANGE = GI.OVERVIEW_RANGE = 'today';
  const S = GI.state = { me: null, role: null, sites: [], site: null, share: null, r: OVERVIEW_RANGE, from: '', to: '', c: true, filters: [], q: {} };
  const RANGES = [['today', '今天'], ['yesterday', '昨天'], ['7d', '最近 7 天'], ['30d', '最近 30 天'], ['90d', '最近 90 天'], ['12m', '最近 12 个月']];
  const DIMS = GI.DIMS = { page: '页面', entry: '落地页', channel: '渠道', source: '来源', country: '国家/地区', region: '省份/州', city: '城市', browser: '浏览器', os: '系统', device: '设备', lang: '语言', campaign: '广告活动', aiplat: 'AI 平台' };
  GI.isAdmin = () => !S.share && S.role === 'admin';
  GI.can = page => !S.share || !['install', 'settings', 'visits', 'hits', 'audit'].includes(page);
  const isDay = d => /^\d{4}-\d\d-\d\d$/.test(d || '') && !isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
  function parse() {
    const [p, qs] = location.hash.replace(/^#\/?/, '').split('?'), seg = p.split('/').filter(Boolean), q = new URLSearchParams(qs || '');
    S.q = Object.fromEntries(q);
    const fallback = !seg[2] || seg[2] === 'overview' ? OVERVIEW_RANGE : '7d';
    const r = q.get('r'), from = q.get('from'), to = q.get('to');
    const custom = r === 'custom' && isDay(from) && isDay(to) && from <= to;
    S.r = custom || RANGES.some(([key]) => key === r) ? r : fallback;
    S.from = custom ? from : ''; S.to = custom ? to : '';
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
  let cur = 'overview', view, side, filterBar, titleEl, tools, menuBtn, seq = 0, timer, liveTimer;

  const loading = GI.loading = () => h('div', { class: 'sheet loading', role: 'status', 'aria-label': '正在加载' },
    h('div', { class: 'cell', 'aria-hidden': 'true' }, Array.from({ length: 6 }, () => h('i'))));
  const brand = () => h('span', 'GEOInflow ', h('small', 'Lite'));
  function main() {
    titleEl = h('h1'); tools = h('div', { class: 'row wrap' }); filterBar = h('div', { class: 'filters', hidden: true }); view = h('div', { class: 'view' }, loading());
    menuBtn = h('button', { class: 'icon-btn menu-btn', 'aria-label': '打开导航', 'aria-expanded': 'false', onclick: () => openNav(!side.classList.contains('open')) }, icon('menu'));
    return h('main', { class: 'main' }, h('header', { class: 'top' }, menuBtn, titleEl, tools), filterBar, view, GI.footer());
  }
  function waitForSite(page) {
    clearInterval(liveTimer); side = null;
    root.replaceChildren(h('div', { class: 'shell boot' },
      h('aside', { class: 'side', 'aria-hidden': 'true' }, h('div', { class: 'brand' }, logo(24), brand()), h('div', { class: 'site-placeholder' })),
      main()));
    // 沿用正式工具栏的换行高度，身份确认之前不显示控件和筛选值。
    if (GI.pages[page]?.title) chrome(GI.pages[page]);
  }

  // 旧版按用户名保存在浏览器。只提交仍然可见的站点，由服务端决定是否首次导入。
  async function importSiteOrder(username, sites) {
    const key = `gi-site-order:${base}:${username}`;
    let order;
    try { order = JSON.parse(localStorage.getItem(key)); } catch { return sites; }
    if (!Array.isArray(order) || !order.length || order.length > 200 || order.some(p => typeof p !== 'string')) return sites;
    const rank = new Map(order.map((pid, i) => [pid, i]));
    if (rank.size !== order.length || !sites.some(s => rank.has(s.pid))) return sites;
    const pids = sites.map(s => s.pid).sort((a, b) => (rank.get(a) ?? order.length) - (rank.get(b) ?? order.length));
    try {
      const saved = await GI.api.put('account/site-order', { username, sites: pids, importOnly: true });
      try { localStorage.removeItem(key); } catch { /* 服务端已有顺序 */ }
      return saved;
    } catch (e) {
      if (e.code === 401) throw e;
      toast('旧站点顺序未同步，刷新后会重试', true);
      return sites;
    }
  }
  // 连续按方向键时，上一笔写完再提交最新顺序。离开账号后取消尚未发出的写入。
  let orderWrite = Promise.resolve();
  GI.saveSiteOrder = (sites, list) => {
    const version = accountVersion, username = S.me;
    const current = () => version === accountVersion && username === S.me && !S.share;
    const save = orderWrite.then(async () => {
      if (!current() || orderWrite !== save) return;
      const saved = await GI.api.put('account/site-order', { username, sites });
      if (current()) S.sites = saved;
    }).catch(e => {
      if (!current() || orderWrite !== save || e.code === 401) return;
      toast(e.code === 409 ? e.message : '站点顺序未保存，请重试', true);
      if (list.isConnected) GI.route();
    });
    return orderWrite = save;
  };
  GI.loadSites = async (path = 'sites') => {
    await orderWrite;
    return GI.api.get(path);
  };

  async function siteMenu(btn) {
    try { await GI.refreshSites(); }
    catch (e) { if (btn.isConnected) toast('读取站点失败，请重试', true); return; }
    if (!btn.isConnected) return;
    if (!S.sites.some(s => s.pid === S.site.pid)) return leavePage('#/sites');
    const options = h('div', { class: 'site-options' }, S.sites.map(x =>
      h('a', { class: 'opt', href: url(cur === 'install' ? 'overview' : cur, { site: x.pid, filters: [] }), onclick: closePop },
        h('span', h('span', { class: 'ell', title: x.name }, x.name), h('span', { class: 'ell faint', title: x.domain }, x.domain)),
        x.pid === S.site.pid ? icon('check') : null)));
    pop(btn, h('div', options, h('hr'),
      h('a', { class: 'opt', href: '#/sites', onclick: closePop }, '全部站点'),
      GI.isAdmin() ? h('button', { class: 'opt', onclick: () => { closePop(); GI.addSite(); } }, icon('plus'), '添加站点') : null));
  }
  GI.footer = () => h('footer', { class: 'app-footer' },
    h('span', `© ${new Date().getFullYear()} GEOInflow Lite`),
    h('span', { class: 'row' },
      h('a', { href: 'https://x.com/yaojingang', target: '_blank', rel: 'noopener noreferrer', 'aria-label': '作者姚金刚（X）' }, '作者姚金刚'),
      h('span', { 'aria-hidden': 'true' }, '·'),
      h('a', { href: 'https://www.laoyao.cn', target: '_blank', rel: 'noopener noreferrer' }, '作者博客')));

  function shell() {
    let liveEl;
    side = h('aside', { class: 'side', 'aria-label': '导航' },
      h('a', { class: 'brand', href: S.share ? null : '#/sites' }, logo(24), brand()),
      h('button', { class: 'site-pick', 'aria-haspopup': 'true', disabled: !!S.share, onclick: e => siteMenu(e.currentTarget) }, h('div', h('b', { class: 'ell' }, S.site.name), h('span', { class: 'ell' }, S.site.domain)), S.share ? null : icon('down', 14)),
      h('nav', { class: 'nav' }, NAV.map(([t, c, items]) => {
        const list = items.filter(([k]) => GI.can(k));
        return list.length ? [t ? h('div', { class: 'nav-h' }, h('i', { style: { background: c } }), t) : null, list.map(([k, ic]) => h('a', { 'data-k': k, href: '#', onclick: () => openNav(false) }, icon(ic), GI.pages[k].title, k === 'realtime' ? (liveEl = h('span', { class: 'live-n num', title: '近 5 分钟在线' })) : null))] : null;
      })),
      h('div', { class: 'side-foot' }, h('button', { class: 'icon-btn', 'aria-label': '外观', title: '外观', onclick: e => pop(e.currentTarget, h('div', [['auto', '跟随系统'], ['light', '浅色'], ['dark', '深色']].map(([k, n]) => h('button', { class: 'opt', onclick: () => { theme.set(k); closePop(); } }, n, theme.get() === k ? icon('check') : null)))) }, icon('sun')),
        S.share ? h('span', { class: 'faint', style: { 'font-size': '12.5px' } }, '只读分享') : h('button', { class: 'icon-btn', 'aria-label': '退出登录', title: '退出登录', onclick: GI.logout }, icon('out'))));
    root.replaceChildren(h('div', { class: 'shell' }, side, main()));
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
  function navigation() {
    for (const a of side.querySelectorAll('[data-k]')) { a.href = url(a.dataset.k); a.dataset.k === cur ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); }
    openNav(false);
  }
  function chrome(p) {
    titleEl.textContent = p.title; document.title = side ? `${p.title} · ${S.site.name}` : 'GEOInflow Lite';
    keepFocus(tools, () => tools.replaceChildren(...[p.filters ? h('button', { class: 'btn', 'aria-haspopup': 'true', onclick: e => filterMenu(e.currentTarget) }, icon('filter', 15), '筛选') : null, p.range && p.cmp !== false ? h('button', { class: 'btn cmp-btn', 'aria-pressed': String(S.c), title: '与上一周期对比', onclick: () => GI.go(cur, { c: S.c ? '0' : '1' }) }, icon(S.c ? 'check' : 'repeat', 15), '对比上期') : null, p.range ? rangePicker() : null].filter(Boolean)));
    const chips = p.filters ? S.filters : [], idle = p.range && !p.filters && S.filters.length; filterBar.hidden = !chips.length && !idle;
    if (idle) filterBar.replaceChildren(h('span', { class: 'hint' }, '这一页不支持筛选，显示的是全部数据；筛选条件会保留，切换到其他页面后继续生效'), h('button', { class: 'btn small', onclick: () => GI.go(cur, { filters: [] }) }, '清除筛选'));
    else filterBar.replaceChildren(...chips.map(f => h('span', { class: 'chip' }, h('span', DIMS[f.dim], ' ', OPN[f.op] || '是', ' ', h('b', f.value || '（空）')), h('button', { 'aria-label': '移除筛选', onclick: () => GI.go(cur, { filters: S.filters.filter(x => x !== f) }) }, icon('x', 12)))), chips.length > 1 ? h('button', { class: 'btn small', onclick: () => GI.go(cur, { filters: [] }) }, '清除全部') : '');
  }

  function busy(on) {
    tools.inert = filterBar.inert = on;
    view.inert = on && !!view.dataset.page;
    if (on) view.setAttribute('aria-busy', 'true');
    else view.removeAttribute('aria-busy');
  }
  // 切页期间旧节点仍在文档内，局部请求和轮询也要停止更新它们。
  GI.isActive = el => el.isConnected && view.contains(el) && !view.inert;
  async function show(page, quiet) {
    const p = GI.pages[page]; if (!p) return GI.go('overview');
    const my = ++seq, previous = view.dataset.page, focus = document.activeElement;
    cur = GI.cur = page; clearTimeout(timer);
    // 导航立即响应。保留上一次提交的整页，避免旧报表配上新标题或新日期。
    if (!quiet) { navigation(); if (!previous) chrome(p); busy(true); }
    let d, node;
    try {
      d = p.load ? await p.load() : null; if (my !== seq) return;
      node = await p.render(d);
    } catch (e) {
      if (my !== seq || e.code === 401) return;
      if (quiet) { console.warn(e); return; }
      node = GI.sheet(h('div', { class: 'cell' }, GI.empty('这一页没有加载出来', e.message, h('button', { class: 'btn', onclick: () => show(page) }, '重试'))));
    } finally {
      if (my === seq) {
        if (!quiet) busy(false);
        if (p.poll) timer = setTimeout(function tick() { if (document.hidden) timer = setTimeout(tick, 2000); else show(page, true); }, p.poll);
      }
    }
    if (my !== seq) return;
    const y = scrollY;
    if (!quiet && previous) {
      if (previous === page && document.activeElement === document.body) focus?.focus({ preventScroll: true });
      chrome(p);
    }
    const cb = d?.noPrev && tools.querySelector('.cmp-btn');
    if (cb) {
      cb.replaceChildren(icon('info', 15), { all: '上期数据不完整', H: '访客上期不完整', B: 'AI 上期不完整' }[d.noPrev]);
      cb.title = page === 'overview' && d.series?.prev ? '历史不足的指标不比较全期汇总，趋势图仍可查看有记录的同期数据' : '上一周期里有一部分早于开始统计的日期，对比会夸大涨幅，所以没有显示';
    }
    view.dataset.page = page;
    keepFocus(view, () => view.replaceChildren(node));
    if (previous !== page) scrollTo(0, 0);
    else if (quiet) scrollTo(0, y);
  }
  GI.reload = quiet => side && root.contains(side) && show(cur, quiet);

  async function route() {
    root ??= document.getElementById('app');
    const my = ++seq, seg = parse(); clearTimeout(timer); closePop(); GI.closeLayers();
    try {
      if (seg[0] === 'share') {
        if (S.share !== seg[1] || !S.site) {
          waitForSite(seg[2] || 'overview'); S.share = seg[1]; S.site = null;
          const i = await GI.api.get('share'); if (my !== seq) return;
          S.sites = [i.site]; S.site = i.site;
        }
        if (!seg[2] || !GI.pages[seg[2]] || !GI.can(seg[2])) return location.replace(url('overview'));
        if (!side || !root.contains(side)) shell(); return show(seg[2]);
      }
      if (S.share) { S.share = side = null; clearUser(); } // 离开分享页后重新读取登录状态与站点列表
      if (!S.me) {
        if (seg[0] === 's' && root) waitForSite(seg[2] || 'overview');
        const m = await GI.api.get('me'); if (my !== seq) return;
        if (m.setup) return GI.gate.setup(root, m);
        if (!m.user) { remember(); return GI.gate.login(root, m); }
        let sites = await GI.loadSites(); if (my !== seq) return;
        sites = await importSiteOrder(m.user, sites); if (my !== seq) return;
        S.me = m.user; S.role = m.role; S.version = m.version; S.sites = sites;
      }
      if (seg[0] === 'login') return S.me ? (location.hash = '#/sites') : GI.gate.login(root, {});
      if (seg[0] === 's') {
        const site = S.sites.find(x => x.pid === seg[1]); if (!site) { location.hash = '#/sites'; return; }
        const swap = !S.site || S.site.pid !== site.pid || !side || !root.contains(side); S.site = site; if (swap) shell(); return show(seg[1] && seg[2] || 'overview');
      }
      clearInterval(liveTimer); side = null;
      if (S.sites.length === 1 && seg[0] !== 'sites') { S.site = S.sites[0]; location.replace(url('overview')); return; }
      document.title = '全部站点 · GEOInflow Lite'; GI.sitesPage(root);
    } catch (e) { if (my !== seq || e.code === 401) return; if (S.share) { S.site = null; document.title = 'GEOInflow Lite'; } root.replaceChildren(h('div', { class: 'main' }, GI.empty(S.share ? '这个分享链接已失效' : '暂时连不上统计服务', e.message, h('button', { class: 'btn', onclick: route }, '重试')), GI.footer())); }
  }
  GI.refreshSites = async () => { S.sites = await GI.loadSites(); if (S.site) S.site = S.sites.find(x => x.pid === S.site.pid) || S.site; if (S.site && side) { const p = side.querySelector('.site-pick'); p.querySelector('b').textContent = S.site.name; p.querySelector('span').textContent = S.site.domain; document.title = `${titleEl.textContent} · ${S.site.name}`; } };
  addEventListener('unhandledrejection', e => { const m = e.reason?.message; if (m && e.reason.code !== 401 && e.reason.code !== undefined) { e.preventDefault(); toast(m, true); } });
  GI.start = () => {
    // 部分浏览器在 CSS 返回 404 时仍会创建样式表，检查主题变量是否生效。
    const boot = document.querySelector('#boot h1');
    if (boot && !getComputedStyle(document.documentElement).getPropertyValue('--font')) {
      boot.textContent = '统计后台样式加载失败';
      return;
    }
    // 前进、后退时也由 show 在提交新页面后处理滚动，避免浏览器先滚动旧页。
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    addEventListener('hashchange', route); route();
  };
  GI.route = route;
})();
