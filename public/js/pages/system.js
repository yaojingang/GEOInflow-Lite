/* 系统：登录、首次设置、站点、接入、设置 */
(() => {
  const GI = window.GI, { h, s, F, C, icon, logo, cell, sheet, tag, empty, code, toast, table, toggle } = GI, S = GI.state;
  const field = (id, label, input, hint) => { input.id = id; return h('div', { class: 'field' }, h('label', { for: id }, label), input, hint ? h('span', { class: 'hint' }, hint) : null); };
  const inp = p => h('input', { class: 'input', ...p });
  const submit = (btn, fn) => async e => { e.preventDefault(); btn.disabled = true; try { await fn(); } catch (x) { toast(x.message, true); } btn.disabled = false; };

  /* 登录页的画面就是产品本身：水线上是人，水线下是 AI */
  const art = () => h('div', { class: 'gate-art', 'aria-hidden': 'true' }, s('svg', { viewBox: '0 0 800 1000', preserveAspectRatio: 'xMidYMid slice' },
    s('rect', { width: 800, height: 1000, fill: '#d9541e' }), s('path', { d: 'M0 420C120 400 160 250 270 250S420 430 520 380 680 180 800 210V500H0Z', fill: '#c44714' }), s('path', { d: 'M0 470C90 450 150 360 240 370S390 480 480 450 640 330 800 350V500H0Z', fill: '#ad3b0d' }),
    s('rect', { y: 500, width: 800, height: 500, fill: '#2456d6' }), s('path', { d: 'M0 500H800V720C690 760 640 640 540 640S400 830 280 820 120 660 0 690Z', fill: '#1c46b4' }), s('path', { d: 'M0 500H800V610C700 640 620 560 520 565S380 690 270 680 110 580 0 590Z', fill: '#163a98' }), s('rect', { y: 497, width: 800, height: 6, fill: '#fff' })),
    h('p', { style: { bottom: 'calc(50% + 22px)' } }, '看见来访的人'), h('p', { style: { top: 'calc(50% + 22px)' } }, '也看见来读的 AI'));
  const gate = (root, form) => root.replaceChildren(h('div', { class: 'gate' }, art(), h('div', { class: 'gate-form' }, form, GI.footer())));
  GI.gate = {
    login(root) {
      document.title = '登录 · GEOInflow Lite';
      const name = inp({ name: 'username', value: 'admin', autocomplete: 'username', autocapitalize: 'off', spellcheck: 'false', required: true });
      const pw = inp({ type: 'password', autocomplete: 'current-password', required: true }), b = h('button', { class: 'btn primary' }, '登录');
      gate(root, h('form', { onsubmit: submit(b, async () => {
        await GI.api.post('login', { username: name.value.trim(), password: pw.value });
        const to = S.back || '#/'; S.me = S.back = null;
        if (location.hash === to) GI.route(); else location.hash = to;
      }) }, logo(36), h('h1', '登录'), h('p', { class: 'lead' }, 'GEOInflow Lite'), field('username', '用户名', name), field('pw', '密码', pw), b));
      pw.focus();
    },
    setup(root, m) {
      document.title = '首次设置 · GEOInflow Lite'; const q = new URLSearchParams(location.hash.split('?')[1] || location.search), cd = inp({ required: true, autocomplete: 'off', value: q.get('code') || '' }), pw = inp({ type: 'password', autocomplete: 'new-password', minlength: 8, required: true }), nm = inp({ placeholder: '我的网站', required: true }), dm = inp({ placeholder: 'example.com', required: true, autocapitalize: 'off' }), b = h('button', { class: 'btn primary' }, '开始使用');
      gate(root, h('form', { onsubmit: submit(b, async () => { const r = await GI.api.post('setup', { code: cd.value.trim(), password: pw.value, name: nm.value.trim(), domain: dm.value.trim(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }); S.me = null; location.hash = `#/s/${r.pid}/install`; }) }, logo(36), h('h1', '首次设置'), h('p', { class: 'lead' }, '设置密码并添加第一个网站'), m.needCode === false ? null : field('code', '安装码', cd, '启动服务时显示在终端里，用来确认你是服务器的主人'), field('pw', '管理员密码', pw, '至少 8 位'), field('nm', '网站名称', nm), field('dm', '网站域名', dm), b));
    }
  };

  /* —— 站点列表 —— */
  function siteSheet(sites) {
    const size = 10, pages = Math.ceil(sites.length / size);
    const columns = [['uv', '访客'], ['pv', '浏览量'], ['ai', 'AI 抓取'], ['aiRef', 'AI 引荐']].map(([key, label]) => {
      const column = { key, name: '今日' + label, previous: '昨日同期' + label };
      column.button = h('button', { type: 'button', class: 'site-sort', onclick: () => sortBy(column) },
        label, h('span', { class: 'site-sort-mark', 'aria-hidden': 'true' }));
      return column;
    });
    function numbers(x) {
      return h('div', { class: 'site-metrics r' }, columns.map(({ key, name, previous }) => {
        const value = x.today?.[key], before = x.prev?.today?.[key];
        return h('span', { class: 'site-metric' }, h('span', { class: 'sr' }, name),
          h('b', { title: name + ' ' + F.int(value) }, F.n(value)),
          h('span', { class: 'sr' }, previous),
          h('span', { class: 'site-previous faint', title: previous + ' ' + (before == null ? '数据不完整' : F.int(before)) }, F.n(before)),
          GI.metricChange(value, before));
      }));
    }
    const head = h('div', { class: 'site-head site-columns' },
      h('span', { title: '排序 ID' }, 'ID'), h('span', '站点'), h('span', { class: 'site-trend' }, '流量趋势'),
      h('div', { class: 'site-metrics' }, columns.map(column => column.button)));
    const list = h('div', { class: 'site-rows' }), status = h('span', { class: 'sr', role: 'status' });
    const gripHint = pages > 1 ? '拖动排序，拖到翻页按钮可跨页移动，也可按上下方向键移动' : '拖动排序，或按上下方向键移动';
    const rows = sites.map(x => h('div', { class: 'site-item', 'data-pid': x.pid },
      h('a', { class: 'site-row site-columns', href: `#/s/${x.pid}/overview?r=${GI.OVERVIEW_RANGE}&c=1` },
        h('span', { class: 'site-rank num faint', title: '排序 ID' }),
        h('div', { class: 'site-name' }, h('b', { class: 'ell' }, x.name), h('span', { class: 'ell faint', title: x.domain }, x.domain)),
        C.sparkFlow([...x.up, x.today.uv], [...x.down, x.today.ai], 44, x.trend),
        numbers(x),
        h('span', { class: 'opt faint' }, icon('right'))),
      sites.length > 1 ? h('button', {
        class: 'icon-btn site-grip', type: 'button', title: gripHint,
        'aria-label': `调整${x.name}的顺序`, 'aria-keyshortcuts': 'ArrowUp ArrowDown',
        onpointerdown: start, onkeydown: byKey
      }, icon('grip', 18)) : null));
    const count = h('span', { class: 'num', 'aria-live': 'polite' });
    const prev = h('button', { class: 'btn small', onclick: () => turn(-1) }, '上一页');
    const next = h('button', { class: 'btn small', onclick: () => turn(1) }, '下一页');
    const pager = pages > 1 ? h('nav', { class: 'pager site-pager', 'aria-label': '站点分页' }, count, prev, next) : null;
    const siteFor = new Map(rows.map((row, i) => [row, sites[i]]));
    let offset = 0, dragging = false, active = null, direction = 0, view = rows;

    function updateHeaders() {
      for (const { button, name } of columns) {
        const dir = active?.button === button ? direction : 0;
        button.setAttribute('data-sort', dir < 0 ? 'desc' : dir > 0 ? 'asc' : 'none');
        button.title = name + (dir < 0 ? '，当前降序，点击升序排列' : dir > 0 ? '，当前升序，点击恢复 ID 排序' : '，点击降序排列');
        button.setAttribute('aria-label', button.title);
      }
    }
    // rows 保持账号的手动顺序。指标排序只改变显示顺序，同值沿用原 ID 顺序。
    function sortBy(column) {
      if (dragging) return;
      direction = active !== column ? -1 : direction < 0 ? 1 : 0;
      active = direction ? column : null;
      view = active ? [...rows].sort((a, b) => {
        const x = siteFor.get(a).today?.[column.key], y = siteFor.get(b).today?.[column.key];
        return (x == null) - (y == null) || (x - y) * direction;
      }) : rows;
      updateHeaders();
      showPage(1);
      list.firstElementChild?.scrollIntoView({ block: 'nearest' });
      status.textContent = active ? '已按' + active.name + (direction < 0 ? '降序排列' : '升序排列') : '已恢复 ID 排序';
    }
    function numberRows() {
      for (const row of list.children) row.querySelector('.site-rank').textContent = rows.indexOf(row) + 1;
    }
    function showPage(page) {
      offset = (page - 1) * size;
      list.replaceChildren(...view.slice(offset, offset + size));
      numberRows();
      for (const row of list.children) {
        const grip = row.querySelector('.site-grip');
        if (!grip) continue;
        grip.disabled = !!active;
        grip.title = active ? '恢复 ID 排序后可拖动' : gripHint;
      }
      prev.disabled = page === 1;
      next.disabled = page === pages;
      count.textContent = `共 ${rows.length} 个站点，第 ${page} / ${pages} 页`;
      if (page !== (history.state?.sitePage ?? 1)) history.replaceState({ ...history.state, sitePage: page }, '');
    }
    function turn(delta) {
      if (dragging) return;
      showPage(offset / size + 1 + delta);
      scrollTo(0, 0);
    }
    function move(from, to) {
      const row = rows[from], target = rows[to];
      rows.splice(from, 1);
      rows.splice(to, 0, row);
      if (to < offset || to >= offset + size) return showPage(Math.floor(to / size) + 1);
      list.insertBefore(row, from < to ? target.nextSibling : target);
      numberRows();
    }
    function save(to) {
      GI.saveSiteOrder(Array.from(rows, row => row.dataset.pid), list);
      rows[to].scrollIntoView({ block: 'nearest' });
      status.textContent = `${rows[to].querySelector('b').textContent}已移至第 ${to + 1} 位，共 ${rows.length} 个站点`;
    }
    function byKey(e) {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      const grip = e.currentTarget, from = rows.indexOf(grip.parentElement), to = from + (e.key === 'ArrowUp' ? -1 : 1);
      if (active || dragging || !rows[to]) return;
      move(from, to);
      grip.focus({ preventScroll: true });
      save(to);
    }
    function start(e) {
      if (active || dragging || !e.isPrimary || e.button !== 0) return;
      e.preventDefault();
      const row = e.currentTarget.parentElement, from = rows.indexOf(row), startY = e.clientY + scrollY;
      const last = offset + list.children.length - 1;
      const step = last === offset ? row.offsetHeight : rows[offset + 1].getBoundingClientRect().top - rows[offset].getBoundingClientRect().top;
      const edge = list.closest('main').querySelector('.top').offsetHeight + head.offsetHeight;
      const events = new AbortController(), opts = { signal: events.signal };
      let x = e.clientX, y = e.clientY, to = from, frame, moved = false, drop;
      // 指针由列表捕获，移动行节点时仍能收到松开和取消事件。
      list.setPointerCapture(e.pointerId);
      dragging = true;
      function preview() {
        if (!list.isConnected) return finish(false);
        const dy = Math.max((offset - from) * step, Math.min((last - from) * step, y + scrollY - startY));
        const position = from + Math.round(dy / step);
        if (position !== to) { move(to, position); to = position; }
        row.style.transform = `translateY(${dy - (to - from) * step}px)`;
        if (pager) {
          const button = document.elementFromPoint(x, y)?.closest('.site-pager button:enabled');
          if (button !== drop) {
            drop?.classList.remove('drop');
            drop = button;
            drop?.classList.add('drop');
          }
        }
        // 边缘自动滚动和手动滚轮都由 scroll 事件更新落点。
        const overflow = Math.min(0, y - edge - 40) || Math.max(0, y - innerHeight + 40);
        cancelAnimationFrame(frame);
        if (overflow && !drop) frame = requestAnimationFrame(() => scrollBy(0, Math.max(-14, Math.min(14, overflow))));
      }
      function finish(commit) {
        events.abort();
        cancelAnimationFrame(frame);
        dragging = false;
        if (list.hasPointerCapture(e.pointerId)) list.releasePointerCapture(e.pointerId);
        row.classList.remove('dragging');
        row.style.transform = '';
        if (drop) {
          drop.classList.remove('drop');
          if (commit) {
            const position = drop === prev ? offset - 1 : last + 1;
            move(to, position);
            to = position;
          }
        }
        if (to !== from) {
          if (commit) save(to);
          else move(to, from);
        }
      }
      list.addEventListener('pointermove', p => {
        if (p.pointerId !== e.pointerId) return;
        if (!moved) {
          if (Math.abs(p.clientY - e.clientY) < 4) return;
          moved = true;
          row.classList.add('dragging');
          window.addEventListener('scroll', preview, opts);
        }
        x = p.clientX; y = p.clientY;
        preview();
      }, opts);
      list.addEventListener('pointerup', p => { if (p.pointerId === e.pointerId) finish(true); }, opts);
      const cancel = p => { if (p.pointerId === e.pointerId) finish(false); };
      list.addEventListener('pointercancel', cancel, opts);
      list.addEventListener('lostpointercapture', cancel, opts);
      window.addEventListener('hashchange', () => finish(false), opts);
      window.addEventListener('keydown', k => { if (k.key === 'Escape') finish(false); }, opts);
      window.addEventListener('blur', () => finish(false), opts);
    }
    updateHeaders();
    showPage(Math.min(pages, history.state?.sitePage || 1));
    return h('div', { class: 'site-list' }, sheet(head, list), pager, status);
  }

  GI.sitesPage = async root => {
    const list = h('div', GI.loading()), admin = GI.isAdmin();
    root.replaceChildren(h('main', { class: 'main', style: { 'max-width': '1180px' } },
      h('header', { class: 'top' },
        h('div', { class: 'brand', style: { padding: 0, 'margin-right': 'auto' } }, logo(26), h('span', 'GEOInflow ', h('small', 'Lite'))),
        admin ? h('button', { class: 'btn primary', onclick: () => GI.addSite() }, icon('plus', 14), '添加站点') : null,
        h('button', { class: 'icon-btn', 'aria-label': '退出登录', title: '退出登录', onclick: GI.logout }, icon('out'))),
      h('h1', { style: { 'font-size': '19px', 'font-weight': 650, margin: '8px 0 16px' } }, '全部站点'), list, GI.footer()));
    try {
      const d = await GI.loadSites('sites/summary');
      if (!list.isConnected) return;
      S.sites = d.map(({ pid, name, domain, timezone }) => ({ pid, name, domain, timezone }));
      if (!d.length) return list.replaceChildren(sheet(h('div', { class: 'cell' }, admin
        ? empty('还没有站点', '添加网站后，几分钟内就能看到第一批访问', h('button', { class: 'btn primary', onclick: () => GI.addSite() }, '添加站点'))
        : empty('暂无可访问的站点', '请联系系统管理员分配站点'))));
      list.replaceChildren(h('p', { class: 'site-trend-note muted' },
        '近 7 天趋势图中，水线之上是人类访客，之下是 AI 抓取'), siteSheet(d));
    } catch (e) { list.replaceChildren(empty('没有读取到站点', e.message)); }
  };
  GI.addSite = () => {
    const n = inp({ required: true, placeholder: '我的网站' }), d = inp({ required: true, placeholder: 'example.com', autocapitalize: 'off' }), b = h('button', { class: 'btn primary' }, '添加');
    const m = GI.modal('添加站点', h('form', { onsubmit: submit(b, async () => { const r = await GI.api.post('sites', { name: n.value.trim(), domain: d.value.trim(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }); m.close(); await GI.refreshSites(); location.hash = `#/s/${r.pid}/install`; }) }, field('s-n', '网站名称', n), field('s-d', '网站域名', d, '不用写 https:// ，子域名会自动计入'), h('footer', h('button', { class: 'btn', type: 'button', onclick: () => m.close() }, '取消'), b))); n.focus();
  };

  /* —— 接入 —— */
  let logWay = 'file', wayOf = '';
  GI.pages.install = {
    title: '数据接入', load: () => GI.api.get(`sites/${S.site.pid}/install`), poll: 0,
    render(d) {
      const at = GI.api.base.replace(/\/$/, ''), fix = t => t.replaceAll('{{BASE}}', at), plain = at.startsWith('http:') && !/^http:\/\/(localhost|127\.|192\.168\.|10\.)/.test(at); for (const k of ['snippet', 'agent', 'worker', 'php']) if (d[k]) d[k] = fix(d[k]);
      const st = x => x.last ? tag(`${F.ago(x.last)}收到数据`, 'good') : tag('等待数据', 'warn'), path = inp({ class: 'input mono', placeholder: '/www/wwwlogs/example.com.log' }), add = h('button', { class: 'btn primary' }, '开始读取'), wayBox = h('div'), pid = S.site.pid;
      const ways = {
        file: ['本机日志', () => h('div', h('p', { class: 'muted', style: { 'margin-bottom': '12px' } }, '统计服务和网站在同一台服务器时使用；填写 Nginx、Apache 或 Caddy 的访问日志路径，格式自动识别，日志切割后自动续读'), h('form', { class: 'row', onsubmit: submit(add, async () => { const r = await GI.api.post(`sites/${pid}/logs`, { path: path.value.trim() }); toast(r.message || '已开始读取'); GI.reload(); }) }, path, add), d.found.length ? h('div', { style: { 'margin-top': '12px' } }, h('span', { class: 'hint' }, '在这台服务器上找到的日志：'), h('div', { class: 'row wrap', style: { 'margin-top': '6px' } }, d.found.map(p => h('button', { class: 'btn small mono', onclick: () => { path.value = p; } }, p)))) : null)],
        agent: ['其他服务器', () => h('div', h('p', { class: 'muted', style: { 'margin-bottom': '12px' } }, '在网站所在的服务器上执行一次；脚本只依赖 curl，每 10 秒把新增日志发到这里，断网后自动补传'), code(d.agent), h('p', { class: 'hint', style: { 'margin-top': '10px' } }, '命令里包含这个站点的接收密钥，请勿公开'))],
        cdn: ['Cloudflare', () => h('div', h('p', { class: 'muted', style: { 'margin-bottom': '12px' } }, '网站使用 Cloudflare 代理时，把下面的 Worker 绑定到站点路由；它只上报机器人的请求，不影响页面响应'), code(d.worker))],
        code: ['程序上报', () => h('div', h('p', { class: 'muted', style: { 'margin-bottom': '12px' } }, 'WordPress 网站下载插件后，在后台「插件 · 安装插件 · 上传插件」中启用即可；插件已填好站点信息，同时统计人类访客与 AI 爬虫'), h('a', { class: 'btn', href: `${GI.api.base}api/sites/${pid}/wordpress?base=${encodeURIComponent(at)}`, download: '' }, icon('dl', 15), '下载 WordPress 插件'), h('p', { class: 'muted', style: { margin: '20px 0 12px' } }, '其他 PHP 网站把下面的代码放在入口文件（如 index.php）最前面，只上报机器人的请求'), code(d.php))],
        upload: ['上传历史日志', () => { const fn = h('span', { class: 'muted', style: { flex: 1, 'overflow-wrap': 'anywhere' } }, '还没有选择文件'), f = h('input', { type: 'file', class: 'sr', accept: '.log,.gz,.txt,.json', 'aria-label': '选择日志文件', onchange: () => { fn.textContent = f.files[0] ? `${f.files[0].name}（${F.bytes(f.files[0].size)}）` : '还没有选择文件'; } }), b = h('button', { class: 'btn primary' }, '上传并分析'); return h('div', h('p', { class: 'muted', style: { 'margin-bottom': '12px' } }, '补录接入之前的抓取记录，支持 .log 与 .gz；与已有数据重叠的时段会自动跳过'), h('form', { class: 'row', onsubmit: submit(b, async () => { if (!f.files[0]) return toast('请先选择一个日志文件', true); b.textContent = '正在分析…'; try { const r = await GI.api.upload(`sites/${pid}/import?name=${encodeURIComponent(f.files[0].name)}`, f.files[0]); toast(`读取 ${F.int(r.lines)} 行，识别 ${F.int(r.bots)} 次机器人请求${r.skipped ? `，跳过重叠时段 ${F.int(r.skipped)} 行` : ''}${r.otherHost ? `，其他域名 ${F.int(r.otherHost)} 行` : ''}`); GI.reload(); } finally { b.textContent = '上传并分析'; } }) }, h('label', { class: 'btn file' }, f, icon('page', 15), '选择文件'), fn, b)); }]
      };
      const srcBox = h('div', { class: 'src-box' }), drawSrc = list => { const k = JSON.stringify(list.map(r => [r, F.ago(r.last)])); if (k === srcBox.key) return; srcBox.key = k; GI.keepFocus(srcBox, () => srcBox.replaceChildren(list.length ? sheet(cell(12, '日志来源', {}, table([{ k: 'name', t: '来源', cell: r => h('div', h('code', r.name), r.error ? h('div', { style: { color: 'var(--bad)', 'font-size': '12.5px' } }, r.error) : null) }, { k: 'format', t: '格式', f: v => v || '等待识别' }, { k: 'lines', t: '已读行数', r: 1, f: F.int }, { k: 'bad', t: '无法解析', r: 1, f: F.int }, { k: 'last', t: '最近数据', r: 1, f: F.ago }, { k: 'op', t: '', nosort: 1, r: 1, cell: r => h('button', { class: 'btn small danger', onclick: async () => { if (await GI.confirm('停止读取这个日志？', '已经统计的数据会保留', { ok: '停止读取', danger: true })) { await GI.api.del(`sites/${pid}/logs/${r.id}`); GI.reload(); } } }, '移除') }], list))) : '')); }; if (d.sources) drawSrc(d.sources);
      const s1 = h('span', st(d.tracker)), s2 = h('span', st(d.logs)), watch = setInterval(() => {
        if (!GI.isActive(s1)) return clearInterval(watch);
        if (!document.hidden) GI.api.get(`sites/${pid}/install`).then(x => {
          if (!GI.isActive(s1)) return;
          s1.replaceChildren(st(x.tracker)); s2.replaceChildren(st(x.logs)); if (x.sources) drawSrc(x.sources);
        }).catch(() => {});
      }, 3000);
      if (wayOf !== pid) { wayOf = pid; logWay = 'file'; } const drawWay = () => wayBox.replaceChildren(h('div', { class: 'tabs', role: 'tablist' }, Object.entries(ways).map(([k, [t]]) => h('button', { role: 'tab', 'aria-selected': String(k === logWay), onclick: () => { logWay = k; GI.keepFocus(wayBox, drawWay); } }, t))), ways[logWay][1]()); if (GI.isAdmin()) drawWay();
      return h('div', sheet(
        cell(12, '第一步：统计人类访客', { right: s1 }, h('p', { class: 'muted', style: { 'margin-bottom': '12px' } }, '把这行代码放进网站每个页面的 <head>，单页应用的路由切换会自动识别'), code(d.snippet), plain ? h('p', { class: 'hint', style: { 'margin-top': '10px', color: 'var(--warn)' } }, '当前通过 HTTP 访问统计后台；如果网站使用 HTTPS，浏览器会拦截 HTTP 脚本，请先为统计服务配置 HTTPS 域名') : null, h('div', { class: 'row wrap', style: { 'margin-top': '14px' } }, h('button', { class: 'btn', onclick: async e => { const b = e.currentTarget; b.disabled = true; try { const r = await GI.api.post(`sites/${pid}/verify`); toast(r.message, !r.ok); if (r.ok) GI.reload(); } catch (x) { toast(x.message, true); } b.disabled = false; } }, '检查是否装好'), h('span', { class: 'hint' }, d.scriptSize ? `脚本压缩后 ${F.bytes(d.scriptSize)}，不使用 Cookie` : ''))),
        cell(12, '第二步：统计 AI 爬虫', { right: s2 }, GI.isAdmin() ? [h('p', { class: 'muted', style: { 'margin-bottom': '14px' } }, 'AI 爬虫不执行网页脚本，需要从服务器日志中识别；选择一种适合你的方式'), wayBox] : h('p', { class: 'muted' }, '请联系系统管理员接入服务器日志'))),
      GI.isAdmin() ? srcBox : null,
      sheet(cell(6, '记录事件', { sub: '按钮点击、表单提交等，可用于转化目标' }, code("gi('signup')\ngi('purchase', { plan: '专业版' })"), h('p', { class: 'hint', style: { margin: '10px 0 8px' } }, '也可以直接写在 HTML 上，不需要写脚本'), code('<button data-gi="signup">注册</button>')), cell(6, '不统计自己的访问', { sub: '在你的网站地址后加上参数打开一次，当前浏览器会记住这个选择' }, code(`https://${S.site.domain}/?gi-ignore=1`), h('p', { class: 'hint', style: { margin: '10px 0 8px' } }, '恢复统计'), code(`https://${S.site.domain}/?gi-ignore=0`))));
    }
  };

  /* —— 设置 —— */
  const settingsTabs = () => [
    ['site', '站点', `sites/${S.site.pid}`, siteTab],
    ...(GI.isAdmin() ? [['data', '数据', 'system', dataTab], ['bots', '爬虫目录', 'bots', botsTab], ['users', '用户管理', 'users', usersTab]] : []),
    ['account', '账户与安全', 'account', accountTab]
  ];
  GI.pages.settings = {
    title: '系统设置',
    async load() {
      const tabs = settingsTabs(), current = tabs.find(([key]) => key === S.q.t) || tabs[0];
      if (current[0] === 'users') await GI.refreshSites();
      return { tabs, current, d: await GI.api.get(current[2]) };
    },
    render({ tabs, current, d }) {
      const bar = h('div', { class: 'tabs settings-tabs', role: 'tablist' }, tabs.map(([k, n]) => h('button', { role: 'tab', 'aria-selected': String(k === current[0]), onclick: () => GI.go('settings', { extra: { t: k } }) }, n)));
      return h('div', bar, current[3](d));
    }
  };
  const line = (title, desc, ctl) => h('div', { class: 'check', style: { 'grid-template-columns': 'minmax(0,1fr) auto', 'align-items': 'center' } }, h('div', h('b', title), h('p', desc)), ctl);
  function siteTab(d) {
    const mode = d.humanFromLog ? 'log' : d.documentsFromLog ? 'mixed' : 'script';
    const source = h('select', { class: 'input', style: { width: '136px' }, 'aria-label': '真人访问统计方式', onchange: async () => {
      source.disabled = true;
      try { await save({ humanFromLog: source.value === 'log', documentsFromLog: source.value === 'mixed' }); }
      finally { source.disabled = false; }
    } }, [['script', '网页脚本'], ['mixed', '混合统计'], ['log', '全站日志']].map(([value, label]) => h('option', { value, selected: mode === value }, label)));
    const put = async (b, msg = '已保存') => { await GI.api.put(`sites/${S.site.pid}`, b); await GI.refreshSites(); toast(msg); }, save = (b, msg) => put(b, msg).catch(e => { toast(e.message, true); GI.reload(); }); // 表单出错时保留已填内容，开关出错时恢复原状
    const n = inp({ value: d.name, required: true }), dm = inp({ value: d.domain, disabled: !GI.isAdmin(), required: true }), tz = inp({ value: d.timezone, list: 'tzs', required: true }), b = h('button', { class: 'btn primary' }, '保存'), qs = inp({ value: (d.keepQuery || []).join(', '), placeholder: '例如 id, category' }), ex = h('textarea', { class: 'input mono', rows: 3, placeholder: '/admin/*' }, (d.exclude || []).join('\n')), b2 = h('button', { class: 'btn primary' }, '保存');
    return h('div', sheet(
      cell(6, '基本信息', {}, h('form', { onsubmit: submit(b, async () => { await put({ name: n.value.trim(), domain: GI.isAdmin() ? dm.value.trim() : undefined, timezone: tz.value.trim() }); GI.reload(); }) }, field('st-n', '网站名称', n), field('st-d', '网站域名', dm, GI.isAdmin() ? '多个域名用逗号分隔' : '由系统管理员管理'), field('st-z', '统计时区', tz, '决定每天从几点开始；修改后只影响之后的数据'), h('datalist', { id: 'tzs' }, (Intl.supportedValuesOf?.('timeZone') || []).map(z => h('option', { value: z }))), b)),
      cell(6, '采集范围', {}, h('form', { onsubmit: submit(b2, () => put({ keepQuery: qs.value.split(/[,，\s]+/).filter(Boolean), exclude: ex.value.split('\n').map(x => x.trim()).filter(Boolean) })) }, field('st-q', '保留的网址参数', qs, '默认去掉问号后的内容，避免同一页面被拆成很多条'), field('st-x', '不统计的路径', ex, '每行一条，可用 * 通配，对人类与 AI 都生效'), b2))),
    sheet(cell(12, '统计方式', {}, line('访客标识', '开启后在访客浏览器保存一个随机编号，可计算留存、新老访客与跨天去重；关闭时完全无痕，每天更换标识', toggle(d.persist, '访客标识', v => save({ persist: v }, v ? '已开启，从现在起计算留存' : '已切换为无痕统计'))), line('真人访问', '混合统计用脚本统计网页，用日志统计 PDF、Word 和站点标记的原始附件。全站日志模式会停用脚本计数。', source), line('网站使用了 CDN', '日志中记录的是 CDN 节点地址时开启，改用 X-Forwarded-For 里的来源地址核验爬虫；需要先在日志格式中加入这个字段', toggle(d.cdn, '网站使用了 CDN', v => save({ cdn: v }))), line('遵守「请勿跟踪」', '浏览器开启 DNT 或 GPC 时不统计', toggle(d.dnt, '遵守请勿跟踪', v => save({ dnt: v }))))),
    GI.isAdmin() && sheet(cell(12, '分享与删除', {}, line('公开只读链接', d.share ? h('span', { style: { 'overflow-wrap': 'anywhere' } }, GI.api.base + '#/share/' + d.share) : '生成一个不需要登录的只读链接，不包含访问明细、日志与设置', h('div', { class: 'row' }, d.share ? h('button', { class: 'btn small', onclick: () => GI.copy(GI.api.base + '#/share/' + d.share) }, '复制') : null, toggle(d.share, '公开只读链接', async v => { await save({ share: v }, v ? '分享链接已生成' : '分享链接已失效'); GI.reload(); }))), line('清空统计数据', '删除这个站点的全部访问与抓取记录，保留站点与设置', h('button', { class: 'btn danger', onclick: async () => { if (await GI.confirm(`清空「${d.name}」的全部数据？`, '访问、抓取与汇总记录都会删除，无法恢复', { ok: '清空数据', danger: true })) { await GI.api.post(`sites/${S.site.pid}/clear`); toast('数据已清空'); } } }, '清空数据')), line('删除站点', '同时删除站点设置与全部数据', h('button', { class: 'btn danger', onclick: async () => { if (await GI.confirm(`删除「${d.name}」？`, '站点设置与全部统计数据都会删除，无法恢复', { ok: '删除站点', danger: true })) { await GI.api.del(`sites/${S.site.pid}`); await GI.refreshSites(); S.site = null; location.hash = '#/sites'; toast('站点已删除'); } } }, '删除站点')))));
  }
  function dataTab(d) {
    const set = async b => { try { await GI.api.put('system', b); toast('已保存'); } catch (e) { toast(e.message, true); GI.reload(); } }, act = (b, p, msg) => async () => { b.disabled = true; try { const r = await GI.api.post(p); toast(r.message || msg); GI.reload(); } catch (e) { toast(e.message, true); } b.disabled = false; };
    const sel = (k, v, opts, label) => h('select', { class: 'input', style: { width: '150px' }, 'aria-label': label, onchange: e => set({ [k]: +e.target.value }) }, opts.map(([x, t]) => h('option', { value: x, selected: x === v }, t))), ip = h('button', { class: 'btn' }, '立即更新'); ip.onclick = act(ip, 'system/refresh-ranges', 'IP 段已更新');
    const Z = d.storage;
    return h('div', sheet(
      cell(7, '存储', { sub: '近期明细用于筛选与逐条查看，汇总长期保留，过期明细压缩归档' }, C.segbar([{ name: '汇总（长期）', value: Z.rollup, color: 'var(--human)' }, { name: '近期明细', value: Z.hot, color: 'var(--ai)' }, { name: '压缩归档', value: Z.cold, color: 'var(--search)' }], { fmt: F.bytes }), h('div', { style: { margin: '10px 0 18px' } }, GI.legend([['汇总', Z.rollup, 'var(--human)'], ['近期明细', Z.hot, 'var(--ai)'], ['压缩归档', Z.cold, 'var(--search)']].map(([t, v, c]) => ({ name: `${t} ${F.bytes(v)}（${F.pct(v / ((Z.rollup + Z.hot + Z.cold) || 1), 0)}）`, color: c })))), line('保留明细', '超过时间的明细按月压缩归档，汇总报表不受影响', sel('rawDays', d.settings.rawDays, [[30, '30 天'], [60, '60 天'], [90, '90 天'], [180, '180 天']], '保留明细')), line('保留归档', '到期后自动删除归档文件', sel('archiveMonths', d.settings.archiveMonths, [[0, '不保留'], [6, '6 个月'], [12, '12 个月'], [36, '3 年']], '保留归档')), line('备份', '下载站点设置与全部汇总数据，恢复时改名为 core.db 放回数据目录', h('a', { class: 'btn', href: GI.api.base + 'api/backup', download: '' }, icon('dl', 15), '下载备份'))),
      cell(5, '运行状态', {}, h('dl', { class: 'kv' }, [['版本', `${d.version}（Node ${d.node}）`], ['已运行', F.dur(d.uptime)], ['内存占用', F.bytes(d.memory)], ['数据目录', h('code', d.dir)], ['数据库', `SQLite ${d.sqlite}`], ['累计写入', F.int(d.written) + ' 条'], ['待写入', F.int(d.pending) + ' 条'], ['报表缓存命中', F.pct(d.cacheHit, 0)], ['上次维护', F.ago(d.maintained)]].map(([k, v]) => [h('dt', k), h('dd', v)])))),
    d.archives.length ? sheet(cell(12, '归档文件', {}, table([{ k: 'name', t: '月份', cell: r => h('code', r.name) }, { k: 'size', t: '大小', r: 1, f: F.bytes }, { k: 'op', t: '', r: 1, nosort: 1, cell: r => r.restored ? h('span', { class: 'faint' }, '已恢复') : h('button', { class: 'btn small', onclick: async e => { const b = e.currentTarget; b.disabled = true; try { const x = await GI.api.post('system/restore', { name: r.name }); toast(x.message); GI.reload(); } catch (x) { toast(x.message, true); b.disabled = false; } } }, '恢复为明细') }], d.archives))) : null,
    sheet(cell(12, '识别数据', {}, line('官方 IP 段', `用于核验爬虫身份，共 ${F.int(d.ranges.count)} 段，${F.ago(d.ranges.at)}更新`, h('div', { class: 'row' }, h('span', { class: 'hint' }, '每天自动更新'), toggle(d.settings.autoRanges, '自动更新官方 IP 段', v => set({ autoRanges: v })), ip)), line('IP 地域库', !d.geo.region ? '未找到 IP 库，当前按浏览器时区识别国家；把 ip2region_v4.xdb 与 ip2region_v6.xdb 放入 data 目录后重启即可' : d.geo.v4 && d.geo.v6 ? `${d.geo.name}，IPv4 与 IPv6 都可识别省份与城市；IPv6 只采用能确认的部分，识别率低于 IPv4` : `${d.geo.name}，没有 ${d.geo.v4 ? 'IPv6' : 'IPv4'} 库，这类访客只能识别到国家；把 ip2region_${d.geo.v4 ? 'v6' : 'v4'}.xdb 放入 data 目录后重启即可`, tag(!d.geo.region ? '仅国家' : d.geo.v4 && d.geo.v6 ? '已启用' : '部分启用', d.geo.v4 && d.geo.v6 ? 'good' : 'warn')))));
  }
  function botsTab(d) {
    const nm = inp({ placeholder: 'MyBot', required: true }), pt = inp({ class: 'input mono', placeholder: 'mybot/', required: true }), pu = h('select', { class: 'input' }, [...Object.entries(GI.PURPOSE).map(([k, v]) => [k, v[0]]), ['seo_search', '搜索引擎'], ['other', '其他']].map(([k, n]) => h('option', { value: k }, n))), b = h('button', { class: 'btn primary' }, '添加');
    const ev = { official: ['官方文档', 'good'], secondary: ['第三方佐证', ''], custom: ['自定义', ''], common: ['常见标识', ''], unconfirmed: ['未证实', 'warn'] }, box = h('div'); draw('');
    return h('div', sheet(cell(12, '自定义规则', { sub: 'User-Agent 包含指定文字时识别为这只爬虫，不区分大小写，优先于内置目录；只影响之后的请求' }, h('form', { class: 'row wrap', style: { 'align-items': 'flex-end' }, onsubmit: submit(b, async () => { await GI.api.post('bots', { name: nm.value.trim(), pattern: pt.value.trim(), purpose: pu.value }); toast('已添加'); GI.reload(); }) }, ...[['b-n', '名称', nm], ['b-p', '包含的文字', pt], ['b-u', '用途', pu]].map(([i, t, el]) => { el.id = i; return h('div', { class: 'field', style: { flex: '1 1 170px', margin: 0 } }, h('label', { for: i }, t), el); }), b))),
      sheet(cell(12, '爬虫目录', { right: h('div', { class: 'search-in' }, icon('search', 15), h('input', { class: 'input', type: 'search', placeholder: '搜索名称或厂商', 'aria-label': '搜索爬虫', oninput: e => draw(e.target.value.trim().toLowerCase()) })), sub: `共 ${d.list.length} 个标识；AI 与搜索引擎的标识逐一对照厂商公开文档，采集于 ${d.collectedAt}，未获证实的会识别但单独标注` }, box)));
      function draw(q) { const RK = { custom: -1, official: 0, secondary: 1, common: 2, unconfirmed: 3 }, AIP = ['training', 'search', 'user', 'agent', 'mixed']; box.replaceChildren(table([{ k: 'name', t: '名称', cell: r => h('b', { style: { 'font-weight': 500 } }, r.name) }, { k: 'vendor', t: '厂商' }, { k: 'purpose', t: '用途', cell: r => r.control ? tag('仅控制用途') : GI.purposeTag(r.purpose) }, { k: 'robots', t: '遵守 robots', cell: r => r.robots === true ? '声明遵守' : r.robots === false ? '可能不遵守' : h('span', { class: 'faint' }, '未说明') }, { k: 'verify', t: '核验方式', cell: r => r.verify || h('span', { class: 'faint' }, '无') }, { k: 'evidence', t: '依据', cell: r => { const e = ev[r.evidence] || ev.unconfirmed; return r.doc ? h('a', { href: r.doc, target: '_blank', rel: 'noopener noreferrer', title: r.doc }, tag(e[0], e[1])) : tag(e[0], e[1]); } }, { k: 'op', t: '', nosort: 1, r: 1, cell: r => r.evidence === 'custom' ? h('button', { class: 'btn small danger', onclick: async () => { await GI.api.del('bots/' + r.id); GI.reload(); } }, '删除') : '' }], d.list.filter(r => !q || (r.name + r.vendor).toLowerCase().includes(q)).map(r => ({ ...r, rank: (RK[r.evidence] ?? 2) * 2 + (AIP.includes(r.purpose) ? 0 : 1) })).sort((a, b) => a.rank - b.rank), { size: 25, em: '没有匹配的爬虫' })); }
  }
  function usersTab(users) {
    const add = h('button', { class: 'btn primary', onclick: () => userForm() }, icon('plus', 14), '新增用户');
    const remove = async user => {
      if (!await GI.confirm('删除用户？', `「${user.username}」会立即退出所有设备，站点与统计数据将保留。`, { ok: '删除用户', danger: true })) return;
      await GI.api.del('users/' + user.id);
      toast('用户已删除');
      GI.reload();
    };
    const names = new Map(S.sites.map(s => [s.pid, s.name]));
    const rows = [{ username: S.me, role: 'admin' }, ...users];
    return sheet(cell(12, '用户列表', { right: add }, h('ul', { class: 'users' }, rows.map(user => {
      const admin = user.role === 'admin', sites = user.sites || [];
      const list = sites.slice(0, 3).map(pid => names.get(pid) || pid).join('、');
      return h('li', { class: 'user-row' },
        h('div', { class: 'user-name' }, h('b', user.username), tag(admin ? '系统管理员' : '站点管理员')),
        h('span', { class: 'muted' }, admin ? '全部站点' : sites.length > 3 ? `${list} 等 ${sites.length} 个站点` : list || '未分配站点'),
        admin ? null : h('div', { class: 'row' },
          h('button', { class: 'btn small', onclick: () => userForm(user) }, '编辑'),
          h('button', { class: 'btn small danger', onclick: () => remove(user) }, '删除')));
    }))));
  }

  function userForm(user) {
    const name = inp({ required: true, value: user?.username || '', readonly: !!user, maxlength: 64, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
    const pw = inp({ type: 'password', required: true, autocomplete: 'new-password', minlength: 8, placeholder: '至少 8 位' });
    const reset = h('input', { type: 'checkbox', onchange: () => {
      password.hidden = pw.disabled = !reset.checked;
      if (reset.checked) pw.focus(); else pw.value = '';
    } });
    const password = field('user-password', user ? '新密码' : '初始密码', pw);
    password.hidden = pw.disabled = !!user;
    const count = h('span', { class: 'hint num', 'aria-live': 'polite' });
    const save = h('button', { class: 'btn primary' }, user ? '保存' : '创建用户');
    const selected = new Set(user?.sites || []);
    const update = () => { count.textContent = `已选 ${selected.size} / ${S.sites.length}`; save.disabled = !selected.size; };
    const items = S.sites.map(site => h('label', { class: 'site-choice' },
      h('input', { type: 'checkbox', checked: selected.has(site.pid), value: site.pid, onchange: e => {
        if (e.target.checked) selected.add(site.pid); else selected.delete(site.pid);
        update();
      } }),
      h('span', site.name, h('small', { class: 'hint' }, site.domain))));
    const empty = h('p', { class: 'muted', hidden: true }, '没有匹配的站点');
    const search = S.sites.length > 6 ? inp({ type: 'search', placeholder: '搜索站点名称或域名', 'aria-label': '搜索站点', oninput: e => {
      const q = e.target.value.trim().toLowerCase();
      items.forEach(item => { item.hidden = !item.textContent.toLowerCase().includes(q); });
      empty.hidden = items.some(item => !item.hidden);
    } }) : null;
    update();
    const modal = GI.modal(user ? '编辑用户' : '新增用户', h('form', { class: 'user-form', onsubmit: submit(save, async () => {
      if (!selected.size) throw new Error('请至少选择一个站点');
      const body = { username: name.value.trim(), role: 'site_admin', sites: [...selected], previousSites: user?.sites };
      if (!pw.disabled) body.password = pw.value;
      if (user) await GI.api.put('users/' + user.id, body);
      else await GI.api.post('users', body);
      modal.close();
      toast(user ? '用户已更新' : '用户已创建');
      GI.reload();
    }) },
    field('user-name', '用户名', name),
    user ? h('label', { class: 'row reset-password' }, reset, '重置密码') : null,
    password,
    h('div', { class: 'row user-role' }, h('span', { class: 'label' }, '角色'), tag('站点管理员')),
    h('div', { class: 'field', role: 'group', 'aria-labelledby': 'user-sites' },
      h('div', { class: 'row between' }, h('span', { class: 'label', id: 'user-sites' }, '可查看和设置的站点'), count),
      search, h('div', { class: 'site-choices' }, items, empty)),
    h('footer', h('button', { class: 'btn', type: 'button', onclick: () => modal.close() }, '取消'), save)));
  }

  function accountTab(d) {
    const o = inp({ type: 'password', autocomplete: 'current-password', required: true }), n = inp({ type: 'password', autocomplete: 'new-password', minlength: 8, required: true }), b = h('button', { class: 'btn primary' }, '修改密码');
    return h('div', sheet(cell(6, '修改密码', {}, h('form', { onsubmit: submit(b, async () => { await GI.api.post('password', { old: o.value, next: n.value }); toast('密码已修改，其他设备需要重新登录'); GI.reload(); }) }, field('a-o', '当前密码', o), field('a-n', '新密码', n, '至少 8 位'), b)),
      cell(6, '登录设备', {}, d.sessions.map(x => h('div', { class: 'check', style: { 'grid-template-columns': 'minmax(0,1fr) auto' } }, h('div', h('b', x.device), h('p', `最近使用 ${F.ago(x.seen)}`)), x.current ? tag('当前设备', 'good') : h('button', { class: 'btn small danger', onclick: async () => { await GI.api.del('sessions/' + x.id); GI.reload(); } }, '退出'))))),
    GI.isAdmin() && sheet(cell(12, '数据接口', { sub: '只读令牌，可用于把数据接到自己的看板；请求时放在 Authorization: Bearer 之后' }, d.token ? h('div', code(d.token), h('p', { class: 'hint', style: { 'margin-top': '10px' } }, '只显示这一次，请立即保存')) : line(d.hasToken ? '已创建令牌' : '还没有令牌', d.hasToken ? `创建于 ${F.ago(d.tokenAt)}，重新生成后旧令牌立即失效` : '生成后可读取全部站点的报表数据', h('div', { class: 'row' }, h('button', { class: 'btn', onclick: async () => { const r = await GI.api.post('token'); GI.modal('只读令牌', h('div', code(r.token), h('p', { class: 'hint', style: { 'margin-top': '10px' } }, '只显示这一次，请立即保存')), { onclose: GI.reload }); } }, d.hasToken ? '重新生成' : '生成令牌'), d.hasToken ? h('button', { class: 'btn danger', onclick: async () => { await GI.api.del('token'); GI.reload(); } }, '撤销') : null)))));
  }
})();
