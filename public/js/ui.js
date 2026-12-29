/* GEOInflow Lite 界面基础：建节点、格式化、图标、浮层、表格。
   所有外部文本都经 textContent 写入，页面内没有任何 innerHTML 拼接数据的路径 */
window.GI = window.GI || {};
(() => {
  const GI = window.GI;
  const SVG = 'http://www.w3.org/2000/svg';

  function put(el, kids) {
    for (const k of kids) {
      if (k == null || k === false || k === true) continue;
      if (Array.isArray(k)) put(el, k);
      else el.append(k.nodeType ? k : document.createTextNode(String(k)));
    }
    return el;
  }
  /* 替换内容；与原生 replaceChildren 不同，空值会被忽略而不是显示成 null */
  const fill = (el, ...kids) => { el.replaceChildren(); return put(el, kids); };
  function attrs(el, props) {
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.setAttribute('class', v);
      else if (k === 'style' && typeof v === 'object') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value' && 'value' in el) el.value = v;
      else if (k === 'checked' || k === 'disabled' || k === 'selected') el[k] = !!v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    return el;
  }
  const h = (tag, props, ...kids) => {
    if (props && (props.nodeType || typeof props !== 'object' || Array.isArray(props))) { kids.unshift(props); props = null; }
    return put(attrs(document.createElement(tag), props), kids);
  };
  const s = (tag, props, ...kids) => put(attrs(document.createElementNS(SVG, tag), props), kids);

  /* —— 图标：16px 描边，统一 1.5 线宽 —— */
  const I = {
    home: 'M2.5 7 8 2.5 13.5 7v6a.5.5 0 0 1-.5.5H9.8V9.6H6.2v3.9H3a.5.5 0 0 1-.5-.5z',
    pulse: 'M1.5 8.5h3l2-5.5 3 10 2-4.5h3',
    trend: 'M2 12.5 6 8l3 2.5 5-6M10.5 4.5H14V8',
    source: 'M2.5 3.5h4l3 9h4M2.5 12.5h4l1-3M8.5 6.5l1-3h4M11.8 1.8l1.9 1.7-1.9 1.7M11.8 10.8l1.9 1.7-1.9 1.7',
    page: 'M4 1.8h5L12.5 5v9.2H4zM9 1.8V5h3.5M6 8h4.5M6 10.7h4.5',
    geo: 'M8 14.2S3 9.9 3 6.4a5 5 0 0 1 10 0c0 3.5-5 7.8-5 7.8zM8 8.2a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6z',
    target: 'M8 14a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM8 10.6a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z',
    repeat: 'M3 7a5 5 0 0 1 9-2.3M13 9a5 5 0 0 1-9 2.3M12.4 1.8v3h-3M3.6 14.2v-3h3',
    list: 'M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01',
    grip: 'M5.5 3h.01M10.5 3h.01M5.5 8h.01M10.5 8h.01M5.5 13h.01M10.5 13h.01',
    bot: 'M3 6.2h10v6.3H3zM8 6.2V3.4M8 3.4a.8.8 0 1 0 0-1.6.8.8 0 0 0 0 1.6M6 9.2h.01M10 9.2h.01M1.4 8.4v2M14.6 8.4v2',
    grid: 'M2.5 2.5h4.4v4.4H2.5zM9.1 2.5h4.4v4.4H9.1zM2.5 9.1h4.4v4.4H2.5zM9.1 9.1h4.4v4.4H9.1z',
    refer: 'M9.5 2.5h4v4M13.5 2.5 7.7 8.3M12 9.5v3.6a.4.4 0 0 1-.4.4H2.9a.4.4 0 0 1-.4-.4V4.4c0-.2.2-.4.4-.4h3.6',
    shield: 'M8 1.8 13 3.6v4c0 3.2-2.1 5.6-5 6.6-2.9-1-5-3.4-5-6.6v-4zM5.8 7.9l1.6 1.6 2.9-3',
    plug: 'M5.5 1.8v3.4M10.5 1.8v3.4M3.5 5.2h9v2.3a4.5 4.5 0 0 1-9 0zM8 12v2.2',
    gear: 'M8 10.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4zM8 1.8v1.6M8 12.6v1.6M14.2 8h-1.6M3.4 8H1.8M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1M12.4 12.4l-1.1-1.1M4.7 4.7 3.6 3.6',
    down: 'M4 6l4 4 4-4', right: 'M6 4l4 4-4 4', left: 'M10 4 6 8l4 4', up: 'M4 10l4-4 4 4',
    x: 'M4 4l8 8M12 4l-8 8', check: 'M3.2 8.4 6.5 11.7 12.8 4.8', plus: 'M8 3v10M3 8h10', menu: 'M2.5 4.5h11M2.5 8h11M2.5 11.5h11',
    search: 'M7 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM10.8 10.8l3 3', filter: 'M2 3.5h12M4.5 8h7M6.8 12.5h2.4',
    cal: 'M2.5 3.8h11v9.7h-11zM2.5 6.8h11M5.4 2v3M10.6 2v3', dl: 'M8 2.2v7.6M4.8 6.8 8 10l3.2-3.2M2.8 13.4h10.4',
    sun: 'M8 10.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6zM8 1.5v1.3M8 13.2v1.3M14.5 8h-1.3M2.8 8H1.5M12.6 3.4l-.9.9M4.3 11.7l-.9.9M12.6 12.6l-.9-.9M4.3 4.3l-.9-.9',
    moon: 'M13.4 9.6A5.8 5.8 0 0 1 6.4 2.6a5.8 5.8 0 1 0 7 7z', out: 'M6.2 13.5H3a.5.5 0 0 1-.5-.5V3c0-.3.2-.5.5-.5h3.2M10.5 11l3-3-3-3M13.3 8H6',
    info: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 7.3v3.6M8 5h.01', warn: 'M8 2.2 14.4 13.4H1.6zM8 6.4v3.3M8 11.6h.01', refresh: 'M13 8a5 5 0 1 1-1.5-3.5M12.6 1.9v3h-3',
    arrowUp: 'M8 12.8V3.4M4.4 7 8 3.4 11.6 7', arrowDown: 'M8 3.2v9.4M4.4 9 8 12.6 11.6 9', clock: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 4.8V8l2.2 1.6', link: 'M6.8 9.2a2.7 2.7 0 0 0 3.9 0l2-2a2.75 2.75 0 0 0-3.9-3.9l-.8.8M9.2 6.8a2.7 2.7 0 0 0-3.9 0l-2 2a2.75 2.75 0 0 0 3.9 3.9l.8-.8', db: 'M8 6.4c3 0 5-.9 5-2.1s-2-2.1-5-2.1-5 .9-5 2.1 2 2.1 5 2.1zM3 4.3v7.4c0 1.2 2 2.1 5 2.1s5-.9 5-2.1V4.3M3 8c0 1.2 2 2.1 5 2.1S13 9.200 13 8'
  };
  const icon = (n, size = 16, label) => s('svg', { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': label ? null : 'true', role: label ? 'img' : null, 'aria-label': label }, s('path', { d: I[n] || I.info }));
  const logo = (size = 24) => s('svg', { width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true' },
    s('path', { d: 'M1 11C5 11 5.500 3 10 3s5 8 13 8z', fill: 'var(--human)' }),
    s('path', { d: 'M1 13c7 0 8.500 8 13 8s5-8 9-8z', fill: 'var(--ai)' }));

  /* —— 格式化 —— */
  const nf = new Intl.NumberFormat('zh-CN');
  /* 时间按站点的统计时区显示，与报表的日期划分一致；没有站点时用浏览器时区 */
  const zones = {}, at = ts => { const z = GI.state?.site?.timezone || undefined, f = zones[z] ||= new Intl.DateTimeFormat('en-CA', { timeZone: z, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); return Object.fromEntries(f.formatToParts(ts).map(p => [p.type, p.value])); };
  const F = {
    int: v => v == null ? '–' : nf.format(Math.round(v)),
    n: v => {
      if (v == null) return '–';
      const a = Math.abs(v);
      if (a < 10000) return nf.format(Math.round(v));
      if (a < 1e8) return (a < 1e5 && a % 1e4 ? (v / 1e4).toFixed(1) : trim(v / 1e4, a < 1e7 ? 1 : 0)) + '万';
      return trim(v / 1e8, 1) + '亿';
    },
    pct: (v, d = 1) => v == null || !isFinite(v) ? '–' : (v > 0 && v < 0.001 ? '<0.1%' : trim(v * 100, d) + '%'),
    dur: sec => {
      if (sec == null) return '–';
      sec = Math.round(sec);
      if (sec < 60) return sec + ' 秒';
      const m = Math.floor(sec / 60);
      return m < 60 ? `${m} 分 ${String(sec % 60).padStart(2, '0')} 秒` : m < 2880 ? `${Math.floor(m / 60)} 时 ${m % 60} 分` : `${Math.floor(m / 1440)} 天`;
    },
    /* 指标带用的紧凑时长：1分16秒，单位小一号 */
    durK: sec => { if (sec == null) return '–'; sec = Math.round(sec); const u = t => h('small', t); return sec < 60 ? [sec, u('秒')] : sec < 3600 ? [Math.floor(sec / 60), u('分'), String(sec % 60).padStart(2, '0'), u('秒')] : [Math.floor(sec / 3600), u('时'), Math.floor(sec % 3600 / 60), u('分')]; },
    bytes: b => { if (b == null) return '–'; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (b >= 1024 && i < 4) { b /= 1024; i++; } return trim(b, i > 1 ? 1 : 0) + ' ' + u[i]; },
    ratio: v => v == null ? '–' : v >= 100 ? nf.format(Math.round(v)) + ' : 1' : trim(v, 1) + ' : 1',
    day: d => { d = String(d); return `${+d.slice(4, 6)}月${+d.slice(6, 8)}日`; },
    dayFull: d => { d = String(d); return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`; },
    time: ts => { const p = at(ts); return `${p.hour}:${p.minute}:${p.second}`; },
    dt: ts => { const p = at(ts); return `${+p.month}月${+p.day}日 ${p.hour}:${p.minute}`; },
    iso: ts => { const p = at(ts); return `${p.year}-${p.month}-${p.day}`; },
    stamp: ts => { if (!ts) return ''; const p = at(ts); return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`; },
    ago: ts => { if (!ts) return '尚无'; const x = (Date.now() - ts) / 1000; return x < 60 ? '刚刚' : x < 3600 ? Math.floor(x / 60) + ' 分钟前' : x < 86400 ? Math.floor(x / 3600) + ' 小时前' : Math.floor(x / 86400) + ' 天前'; }
  };
  function trim(v, d) { return nf.format(+v.toFixed(d)); }

  /* 环比；bad=true 表示上升是坏事（跳出率、错误数） */
  function delta(cur, prev, { invert = false, neutral = false } = {}) {
    if (prev == null || cur == null) return null;
    if (!prev) return h('span', { class: 'delta' }, cur ? '上期为 0' : '持平');
    const d = (cur - prev) / prev;
    if (Math.abs(d) < 0.005) return h('span', { class: 'delta' }, '持平');
    const up = d > 0;
    return h('span', { class: 'delta ' + (neutral ? '' : up !== invert ? 'good' : 'bad'), title: '与上一周期相比' }, icon(up ? 'arrowUp' : 'arrowDown', 12), F.pct(Math.abs(d), Math.abs(d) >= 1 ? 0 : 1));
  }

  /* —— 提示框 —— */
  let tipEl;
  const previousLabel = () => GI.state?.r === 'today' ? '昨日同期' : '上期同期';
  function comparisonTip(rows, [current, previous] = ['本期', previousLabel()]) {
    const wide = rows.some(r => r.value.length > 6 || r.previous.length > 6);
    return h('section', { class: 'tip-trend num' + (wide ? ' wide' : '') },
      h('span'), h('span', current), h('span', previous), h('span', '涨跌'),
      rows.map(r => [
        h('span', { class: 'key' }, h('i', { style: { background: r.color } }), r.name),
        h('b', r.value), h('span', r.previous), r.change || h('span', '–')
      ]));
  }
  const tip = {
    show(e, title, rows = [], headings) {
      if (!tipEl) document.body.append(tipEl = h('div', { class: 'tip', role: 'status' }));
      fill(tipEl, title && h('h5', title), rows[0]?.previous != null ? comparisonTip(rows, headings) :
        rows.map(r => h('div', r.color ? h('i', { style: { background: r.color } }) : null, r.name ? h('span', r.name) : null, r.value != null ? h('b', r.value) : null)));
      tipEl.classList.add('on');
      const b = tipEl.getBoundingClientRect(), x = e.clientX ?? 0, y = e.clientY ?? 0;
      tipEl.style.left = Math.max(8, x + 16 + b.width > innerWidth - 8 ? x - b.width - 14 : x + 16) + 'px';
      tipEl.style.top = Math.max(8, Math.min(innerHeight - b.height - 8, y - b.height / 2)) + 'px';
    },
    hide() { tipEl && tipEl.classList.remove('on'); }
  };
  const tipOn = (el, title, rows) => {
    const go = e => { const r = el.getBoundingClientRect(); tip.show(e.type === 'focus' ? { clientX: r.right, clientY: r.top + r.height / 2 } : e, title, typeof rows === 'function' ? rows() : rows); };
    el.addEventListener('pointermove', go); el.addEventListener('focus', go);
    el.addEventListener('pointerleave', tip.hide); el.addEventListener('blur', tip.hide);
    return el;
  };
  const q = text => tipOn(h('span', { class: 'q', tabindex: 0, 'aria-label': text }, icon('info', 14)), null, [{ name: text }]);

  /* 重绘会移除正在操作的按钮，键盘用户的焦点随之丢失；重绘后把焦点放回同一个控件 */
  function keepFocus(box, fn) {
    const a = document.activeElement; if (!a || a === document.body || !box.contains(a)) return fn();
    const name = e => e.getAttribute('aria-label') || e.textContent, all = () => [...box.querySelectorAll(a.tagName)], n = name(a), i = all().indexOf(a), j = all().filter(e => name(e) === n).indexOf(a); fn();
    if (box.contains(document.activeElement)) return; const l = all(); let t = l.filter(e => name(e) === n)[j] || l[i]; if (t?.disabled) t = [...t.parentNode.querySelectorAll('button')].find(b => !b.disabled); t?.focus({ preventScroll: true });
  }

  /* —— 弹出菜单与弹窗 —— */
  let openPop;
  function closePop() { if (openPop) { const back = openPop.el.contains(document.activeElement); openPop.el.remove(); document.removeEventListener('pointerdown', openPop.out, true); const a = openPop.anchor; openPop = null; a.setAttribute('aria-expanded', 'false'); if (back) a.focus({ preventScroll: true }); } }
  function pop(anchor, content, { align = 'left' } = {}) {
    if (openPop && openPop.anchor === anchor) return closePop();
    closePop();
    const el = h('div', { class: 'pop' }, content);
    document.body.append(el);
    const r = anchor.getBoundingClientRect(), w = el.offsetWidth;
    el.style.top = scrollY + r.bottom + 6 + 'px';
    el.style.left = Math.max(8, Math.min(document.documentElement.clientWidth - w - 8, align === 'right' ? r.right - w : r.left)) + 'px';
    const out = e => { if (!el.contains(e.target) && !anchor.contains(e.target)) closePop(); };
    document.addEventListener('pointerdown', out, true);
    anchor.setAttribute('aria-expanded', 'true');
    openPop = { el, anchor, out };
    (el.querySelector('input,button,a') || el).focus?.();
    return el;
  }
  const layers = [];
  /** 弹窗打开期间锁住背后的页面，并补上滚动条的宽度，避免内容左右跳动 */
  function lock(on) {
    const r = document.documentElement, before = document.body.clientWidth;
    document.getElementById('app').inert = on; r.style.overflow = on ? 'hidden' : '';
    const delta = document.body.clientWidth - before;
    document.body.style.paddingRight = on && delta > 0 ? delta + 'px' : '';
  }
  function layer(cls, title, body, { onclose } = {}) {
    const back = document.activeElement;
    const close = () => { const i = layers.indexOf(close); if (i < 0) return; scrim.remove(); tip.hide(); layers.splice(i, 1); if (!layers.length) lock(false); back?.focus?.({ preventScroll: true }); onclose?.(); };
    const box = h('div', { class: cls, role: 'dialog', 'aria-modal': 'true', 'aria-label': title, tabindex: -1 }, h('header', h('h2', title), h('button', { class: 'icon-btn', 'aria-label': '关闭', onclick: close }, icon('x'))), body);
    let down; const scrim = h('div', { class: 'scrim', onpointerdown: e => { down = e.target === scrim; }, onclick: e => { if (down && e.target === scrim) close(); } }, box); // 等点击完成再关闭：按下时就关闭，这次点击会落到背后的页面上
    closePop(); if (!layers.length) lock(true); document.body.append(scrim); layers.push(close); (box.querySelector('form input') || box).focus();
    return { close, box };
  }
  const closeLayers = () => { tip.hide(); while (layers.length) layers.at(-1)(); };
  /** 宽屏弹窗用来查看详情，窄弹窗用来填表与确认，都在当前页面居中 */
  const dialog = (title, body, o) => layer('dialog', title, body, o);
  const modal = (title, body, o) => layer('modal', title, body, o);
  function confirm(title, text, { ok = '确定', danger = false } = {}) {
    return new Promise(res => {
      let done = false;
      const m = modal(title, h('div', h('p', { class: 'muted' }, text), h('footer', h('button', { class: 'btn', onclick: () => m.close() }, '取消'), h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), onclick: () => { done = true; m.close(); } }, ok))), { onclose: () => res(done) });
    });
  }
  document.addEventListener('keydown', e => { if (e.key !== 'Escape' || (!openPop && !layers.length)) return; e.preventDefault(); if (openPop) closePop(); else layers.at(-1)(); });
  let toastT;
  function toast(text, bad) { document.querySelector('.toast')?.remove(); clearTimeout(toastT); const t = h('div', { class: 'toast' + (bad ? ' bad' : ''), role: 'status' }, text); document.body.append(t); toastT = setTimeout(() => t.remove(), bad ? 5200 : 2600); }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); } catch { const t = h('textarea', { style: { position: 'fixed', opacity: 0 } }); t.value = text; document.body.append(t); t.select(); document.execCommand('copy'); t.remove(); }
    toast('已复制');
  }
  const code = text => h('div', { class: 'code' }, h('pre', { tabindex: 0 }, text), h('button', { class: 'btn small', onclick: () => copy(text) }, '复制'));

  /* —— 组件 —— */
  const cell = (span, title, opts = {}, ...kids) => h('section', { class: `cell c${span}${opts.keep ? ' keep' : ''}` },
    title ? h('div', { class: 'cell-h' }, h('h2', title), opts.help ? q(opts.help) : null, opts.right ? h('div', { class: 'sp row wrap' }, opts.right) : null) : null,
    opts.sub ? h('p', { class: 'cell-sub' }, opts.sub) : null, kids);
  const sheet = (...kids) => h('div', { class: 'sheet' }, kids);
  const legend = items => h('div', { class: 'legend' }, items.map(i => h('span', { class: 'key' + (i.dash ? ' dash' : '') }, h('i', { style: { background: i.color, color: i.color } }), i.name)));
  const tag = (text, tone, color) => h('span', { class: 'tag ' + (tone || '') }, color ? h('i', { style: { background: color } }) : null, text);
  const empty = (title, sub, action) => h('div', { class: 'empty' }, h('b', title), sub ? h('span', sub) : null, action || null);
  const seg = (items, value, on) => {
    const el = h('div', { class: 'seg', role: 'group' }, items.map(([k, t]) => h('button', { 'aria-pressed': String(k === value), onclick: e => { for (const b of el.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); on(k); } }, t)));
    return el;
  };
  const largeChange = new Intl.NumberFormat('zh-CN', { style: 'percent', notation: 'compact', maximumSignificantDigits: 3 });
  function metricChange(value, before, { invert = false, neutral = false } = {}) {
    if (value == null || before == null) return null;
    if (value === before) return h('span', { class: 'delta', title: '与上期持平' }, '0%');
    const up = value > before, direction = up ? '上涨' : '下降';
    const rate = before === 0 ? null : Math.abs(value - before) / before;
    const percent = rate == null ? '新增' : F.pct(rate, rate >= 10 ? 0 : 1);
    const compact = rate != null && Math.round(rate * 100) >= 10000;
    const title = rate == null ? '上期为 0，本期新增' : '比上期' + direction + percent;
    return h('span', { class: 'delta ' + (neutral ? '' : up !== invert ? 'good' : 'bad') + (compact ? ' compact' : ''), title },
      icon(up ? 'arrowUp' : 'arrowDown', compact ? 10 : 12, direction), compact ? largeChange.format(rate) : percent);
  }

  function kpi({ name, cur, prev, format = F.n, value = format(cur), prevValue, unit, help, invert, neutral, onclick, pressed }) {
    const compare = GI.state?.c !== false && prev !== undefined;
    const label = previousLabel();
    const before = compare ? prevValue ?? format(prev) : null;
    let detail = prev == null ? prevValue ?? '暂无数据' : before;
    if (prev != null && format === F.n) detail = F.int(prev);
    if (prev != null && format === F.durK) detail = F.dur(prev);
    return h(onclick ? 'button' : 'div', { class: 'kpi', onclick, 'aria-pressed': onclick ? String(!!pressed) : null },
      h('div', { class: 'k' }, name, help ? q(help) : null),
      h('div', { class: 'v' }, value, unit ? h('small', unit) : null),
      compare && h('span', { class: 'sr' }, label),
      compare && h('div', { class: 'kpi-previous faint', title: label + ' ' + detail }, before),
      compare && metricChange(cur, prev, { invert, neutral }));
  }

  /* 排行条：rows [{label,value,sub,onclick,title}] */
  function bars(rows, { kind = 'human', head, fmt = F.n, sub, limit = 8, empty: em } = {}) {
    if (!rows || !rows.length) return empty(...[].concat(em || '所选时间内没有数据'));
    const max = Math.max(...rows.map(r => r.value)) || 1, total = rows.reduce((a, r) => a + r.value, 0) || 1;
    const make = r => {
      const el = h(r.onclick ? 'button' : 'div', { class: 'bar ' + (kind === 'human' ? '' : kind), onclick: r.onclick, title: r.title || r.label },
        h('u', { style: { width: Math.max(1.2, r.value / max * 100) + '%', background: r.bar } }), h('span', { class: 'n' }, r.color ? [h('i', { class: 'dot', style: { background: r.color, 'margin-right': '8px' } })] : null, r.label), h('span', { class: 'a' }, fmt(r.value)), sub !== false ? h('span', { class: 'b' }, r.sub ?? F.pct(r.value / total)) : null);
      return el;
    };
    const list = h('div', { class: 'bars' }, rows.slice(0, limit).map(make));
    const wrap = h('div', head ? h('div', { class: 'bars-h' }, head.map(t => h('span', t))) : null, list);
    if (rows.length > limit) wrap.append(h('button', { class: 'btn small', style: { 'margin-top': '10px' }, onclick: e => { e.currentTarget.remove(); list.append(...rows.slice(limit).map(make)); } }, `展开其余 ${rows.length - limit} 项`));
    return wrap;
  }

  /* 可排序、可翻页的表格：cols [{k,t,r,get,s,x,cell,help,expand}]，s 是排序依据，x 是导出内容 */
  function table(cols, rows, { sort, size = 20, onrow, em = '所选时间内没有数据' } = {}) {
    const box = h('div'), val = (c, r) => c.get ? c.get(r) : r[c.k], by = (c, r) => c.s ? c.s(r) : val(c, r);
    const first = k => { const c = cols.find(x => x.k === k), r = c && rows.find(x => by(c, x) != null); return r && typeof by(c, r) === 'string' ? 1 : -1; }; // 文字从小到大，数字从大到小
    let key = sort, dir = first(sort), page = 0;
    const draw = () => keepFocus(box, paint);
    // 按原数据行关联展开内容，表头排序后明细随主行移动。
    const expanded = new Map();
    function renderRow(r) {
      const tr = h('tr', { class: onrow ? 'go' : 'hov', tabindex: onrow ? 0 : null, onclick: onrow ? () => onrow(r) : null, onkeydown: onrow ? e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onrow(r); } } : null });
      for (const c of cols) {
        let value = c.cell ? c.cell(r) : c.f ? c.f(val(c, r)) : val(c, r) ?? '–';
        const detail = c.expand?.(r);
        if (detail) {
          const button = h('button', { class: 'row-toggle num', 'aria-label': detail.label, 'aria-expanded': String(expanded.has(r)), onclick: e => {
            e.stopPropagation();
            if (expanded.has(r)) {
              expanded.get(r).remove();
              expanded.delete(r);
            } else {
              const row = h('tr', { class: 'row-detail' }, h('td', { colspan: cols.length }, detail.render()));
              expanded.set(r, row);
              tr.after(row);
            }
            button.setAttribute('aria-expanded', String(expanded.has(r)));
          } }, icon('right', 14), value);
          value = button;
        }
        tr.append(h('td', { class: (c.r ? 'r ' : '') + (c.cls || '') }, value));
      }
      return [tr, expanded.get(r)];
    }
    function paint() {
      const c0 = cols.find(c => c.k === key);
      const data = c0 ? [...rows].sort((a, b) => { const x = by(c0, a), y = by(c0, b); return (x == null) - (y == null) || (typeof x === 'string' ? x.localeCompare(String(y), 'zh') : x - y) * dir; }) : rows;
      const pages = Math.ceil(data.length / size); page = Math.min(page, Math.max(0, pages - 1));
      const t = h('table', h('thead', h('tr', cols.map(c => h('th', { class: c.r ? 'r' : null, scope: 'col', 'aria-sort': c.k === key ? (dir < 0 ? 'descending' : 'ascending') : null }, c.nosort ? c.t : h('button', { title: c.help, onclick: () => { if (key === c.k) dir = -dir; else { key = c.k; dir = first(c.k); page = 0; } draw(); } }, c.t, c.k === key ? icon(dir < 0 ? 'down' : 'up', 11) : null))))),
        h('tbody', data.slice(page * size, page * size + size).map(renderRow)));
      box.replaceChildren(rows.length ? h('div', { class: 'tw' }, t) : empty(em));
      for (const [r, row] of expanded) if (!t.contains(row)) expanded.delete(r);
      if (pages > 1) box.append(h('div', { class: 'pager', style: { 'padding-top': '32px' } }, `共 ${F.int(data.length)} 条，第 ${page + 1} / ${pages} 页`, h('button', { class: 'btn small', disabled: !page, onclick: () => { page--; draw(); } }, '上一页'), h('button', { class: 'btn small', disabled: page >= pages - 1, onclick: () => { page++; draw(); } }, '下一页')));
    }
    draw();
    return box;
  }
  const pathCols = c => [{ t: '标题', x: r => r.title || '' }, c]; // 导出时标题与路径分成两列
  const pathCell = r => h('div', h('b', { title: r.path }, r.title || r.path), r.title ? h('span', { title: r.path }, r.path) : null);
  const pageUrl = r => `https://${GI.state.site.domain}${r.path}`;
  const pageCol = { k: 'path', t: '页面', cls: 'path page-url', cell: r => pathCell({ title: r.title, path: pageUrl(r) }), s: r => r.title || r.path };
  const pageVisitCol = { k: 'visit', t: '访问', nosort: true, cell: r => h('a', {
    class: 'link page-visit', href: pageUrl(r), target: '_blank', rel: 'noopener noreferrer',
    'aria-label': `访问${r.title || r.path}（在新标签页中打开）`, onclick: e => e.stopPropagation()
  }, '访问', icon('refer', 13)) };
  const mini = parts => { const t = parts.reduce((a, p) => a + p.v, 0) || 1; return h('div', { class: 'mini' }, parts.filter(p => p.v).map(p => h('i', { style: { width: p.v / t * 100 + '%', background: p.color } }))); };
  const toggle = (on, label, fn) => { const b = h('button', { class: 'switch', role: 'switch', 'aria-checked': String(!!on), 'aria-label': label, onclick: () => { const v = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(v)); fn(v, b); } }); return b; };
  /* 导出给人看的内容：比例写成百分数，时长以秒为单位；页面上筛掉的行不导出 */
  function csv(name, cols, rows) {
    if (typeof rows === 'function') rows = rows(); const out = (c, r) => { const v = c.x ? c.x(r) : c.get ? c.get(r) : r[c.k]; return typeof v !== 'number' ? v : c.f === F.pct ? +(v * 100).toFixed(1) + '%' : c.f === F.dur ? Math.round(v) : +v.toFixed(2); };
    const esc = v => { v = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const text = '\ufeff' + [cols.map(c => esc(c.t + (c.f === F.dur ? '（秒）' : ''))), ...rows.map(r => cols.map(c => esc(out(c, r))))].map(r => r.join(',')).join('\r\n');
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/csv' })), download: name + '.csv' });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  const csvBtn = (name, cols, rows) => h('button', { class: 'btn small', onclick: () => csv(name, cols, rows) }, icon('dl', 14), '导出 CSV');

  Object.assign(GI, { h, s, fill, icon, logo, F, delta, tip, tipOn, q, keepFocus, pop, closePop, closeLayers, dialog, modal, confirm, toast, copy, code, cell, sheet, legend, tag, empty, seg, kpi, metricChange, bars, table, pathCols, pathCell, pageUrl, pageCol, pageVisitCol, mini, toggle, csv, csvBtn });
})();
