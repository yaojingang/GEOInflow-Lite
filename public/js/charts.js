/* GEOInflow Lite 图表库：纯 SVG，无依赖，随容器宽度重绘，全部带悬停读数 */
(() => {
  const GI = window.GI, { h, s, F, tip, tipOn, legend, empty, metricChange } = GI;
  const C = {};

  function mount(height, draw, label) {
    const el = h('div', { class: 'chart', role: 'img', 'aria-label': label || '图表', style: { height: height + 'px' } });
    let w = 0;
    const run = () => { const n = Math.round(el.clientWidth); if (n && n !== w) { w = n; const svg = s('svg', { viewBox: `0 0 ${w} ${height}`, height }); draw(svg, w, height); el.replaceChildren(svg); } };
    new ResizeObserver(run).observe(el);
    return el;
  }
  /* 取整刻度 */
  function ticks(max, n = 3) {
    if (!(max > 0)) return [0, 1];
    const raw = max / n, p = 10 ** Math.floor(Math.log10(raw)), m = raw / p;
    let st = (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
    if (max >= 1 && st < 1) st = 1;
    const out = []; for (let v = 0; v < max + st * 0.999; v += st) out.push(+v.toFixed(6));
    return out;
  }
  /* 单调三次插值：平滑但不会冲出真实数值 */
  function curve(pts) {
    if (pts.length < 3) return pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('');
    const n = pts.length, d = [], m = [];
    for (let i = 0; i < n - 1; i++) d.push((pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]));
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]);
    let o = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
    for (let i = 0; i < n - 1; i++) { const dx = (pts[i + 1][0] - pts[i][0]) / 3; o += `C${(pts[i][0] + dx).toFixed(1)} ${(pts[i][1] + m[i] * dx).toFixed(1)} ${(pts[i + 1][0] - dx).toFixed(1)} ${(pts[i + 1][1] - m[i + 1] * dx).toFixed(1)} ${pts[i + 1][0].toFixed(1)} ${pts[i + 1][1].toFixed(1)}`; }
    return o;
  }
  /* 有空值时拆成若干段 */
  function runs(data, x, y) { const out = []; let cur = []; data.forEach((v, i) => { if (v == null) { if (cur.length) out.push(cur); cur = []; } else cur.push([x(i), y(v), i]); }); if (cur.length) out.push(cur); return out; }
  function xLabels(svg, labels, x, y, w, anchorEnds = true) {
    const fit = Math.max(1, Math.ceil(labels.length / Math.max(2, Math.floor(w / 62))));
    labels.forEach((t, i) => { if (i % fit) return; const px = x(i); svg.append(s('text', { x: px, y, 'text-anchor': anchorEnds && px < 16 ? 'start' : anchorEnds && px > w - 18 ? 'end' : 'middle' }, t)); });
  }
  /* 还没结束的那一格（今天、当前小时）用虚线，避免被看成下跌 */
  const partOf = full => full ? full.findIndex(t => t.endsWith('进行中）')) : -1;
  function area(svg, data, x, y, y0, color, { wash = 0.12, width = 2, part = -1 } = {}) {
    for (let r of runs(data, x, y)) {
      if (part > 0 && r.length > 1 && r.at(-1)[2] === part) { const [a, b] = r.slice(-2); svg.append(s('path', { d: `M${a[0]} ${a[1]}L${b[0]} ${b[1]}`, fill: 'none', stroke: color, 'stroke-width': width, 'stroke-dasharray': '2 5', 'stroke-linecap': 'round' }), s('circle', { cx: b[0], cy: b[1], r: 3, fill: 'var(--surface)', stroke: color, 'stroke-width': 1.5 })); r = r.slice(0, -1); if (r.length === 1) continue; }
      const d = curve(r);
      if (wash && r.length > 1) svg.append(s('path', { d: `${d}L${r.at(-1)[0]} ${y0}L${r[0][0]} ${y0}Z`, fill: color, opacity: wash }));
      svg.append(r.length > 1 ? s('path', { d, fill: 'none', stroke: color, 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }) : s('circle', { cx: r[0][0], cy: r[0][1], r: 3.5, fill: color }));
    }
  }
  const dashed = (svg, data, x, y, color) => { for (const r of runs(data, x, y)) if (r.length > 1) svg.append(s('path', { d: curve(r), fill: 'none', stroke: color, 'stroke-width': 1.5, 'stroke-dasharray': '3 4', opacity: 0.6 })); };
  /* 十字线：按 x 吸附最近数据点 */
  function cross(svg, { n, x, w, h: H, left, title, rows, dots, headings }) {
    const g = s('g', { visibility: 'hidden' }), line = s('line', { y1: 0, y2: H, stroke: 'var(--ink-3)' }); g.append(line);
    const hit = s('rect', { class: 'hit', x: left, y: 0, width: Math.max(0, w - left), height: H });
    const move = e => {
      const b = svg.getBoundingClientRect(), px = (e.clientX - b.left) / b.width * w;
      let i = 0, best = 1e9; for (let k = 0; k < n; k++) { const d = Math.abs(x(k) - px); if (d < best) { best = d; i = k; } }
      line.setAttribute('x1', x(i)); line.setAttribute('x2', x(i));
      g.replaceChildren(line, ...(dots ? dots(i) : []).filter(d => d && d.y != null).map(d => s('circle', { cx: x(i), cy: d.y, r: 4.5, fill: d.color, stroke: 'var(--surface)', 'stroke-width': 2 })));
      g.setAttribute('visibility', 'visible'); tip.show(e, title(i), rows(i), headings);
    };
    hit.addEventListener('pointermove', move); hit.addEventListener('pointerdown', move);
    hit.addEventListener('pointerleave', () => { g.setAttribute('visibility', 'hidden'); tip.hide(); });
    svg.append(g, hit);
  }

  function trendRows(series, i, fmt, alwaysCompare = false) {
    const compare = alwaysCompare || (GI.state.c && ['today', '7d', '30d'].includes(GI.state.r) && series.some(a => 'prev' in a));
    return series.flatMap(a => {
      const value = a.data[i], before = a.prev?.[i], row = { name: a.name, color: a.color, value: fmt(value) };
      if (compare) return { ...row, previous: fmt(before), change: metricChange(value, before) };
      if (GI.state.c && a.prev) return [row, { color: a.color, name: '上期', value: fmt(before) }];
      return row;
    });
  }

  /* ① 对流图（本产品的主图）：水线之上是人类，之下是 AI，共用时间轴、各自刻度 */
  C.inflow = ({ labels, full, hover, up, down, context = [], height = 330, fmt = F.int }) => {
    const band = 28, top = Math.round((height - band) * 0.55), bot = height - band - top, L = 44;
    return mount(height, (svg, w) => {
      const n = labels.length, x = i => n === 1 ? (L + w) / 2 : L + i * (w - L - 6) / (n - 1);
      const mu = Math.max(1, ...up.data, ...(up.prev || [])), md = Math.max(1, ...down.data, ...(down.prev || []), ...context.flatMap(c => c.data));
      const tu = ticks(mu, 3), td = ticks(md, 2), yu = v => top - v / tu.at(-1) * (top - 10), yd = v => top + band + v / td.at(-1) * (bot - 10), part = partOf(full);
      const g = s('g', { class: 'grid' }); svg.append(g);
      for (const t of tu.slice(1)) { g.append(s('line', { x1: L, x2: w, y1: yu(t), y2: yu(t) })); svg.append(s('text', { x: L - 8, y: yu(t) + 4, 'text-anchor': 'end' }, F.n(t))); }
      for (const t of td.slice(1)) { g.append(s('line', { x1: L, x2: w, y1: yd(t), y2: yd(t) })); svg.append(s('text', { x: L - 8, y: yd(t) + 4, 'text-anchor': 'end' }, F.n(t))); }
      area(svg, up.data, x, yu, top, up.color, { wash: 0.16, part }); area(svg, down.data, x, yd, top + band, down.color, { wash: 0.16, part });
      for (const c of context) area(svg, c.data, x, yd, top + band, c.color, { wash: 0, width: 1.5, part });
      if (up.prev) dashed(svg, up.prev, x, yu, up.color); if (down.prev) dashed(svg, down.prev, x, yd, down.color);
      svg.append(s('line', { class: 'base', x1: L, x2: w, y1: top, y2: top }), s('line', { class: 'base', x1: L, x2: w, y1: top + band, y2: top + band }));
      xLabels(svg, labels, x, top + band / 2 + 4, w);
      cross(svg, { n, x, w, h: height, left: L, title: i => (GI.state.c && hover || full || labels)[i], rows: i => trendRows([up, down, ...context], i, fmt),
        dots: i => [{ y: up.data[i] == null ? null : yu(up.data[i]), color: up.color }, { y: down.data[i] == null ? null : yd(down.data[i]), color: down.color }] });
    }, `${up.name}与${down.name}的对照趋势`);
  };

  /* ② 折线 / 面积 */
  C.lines = ({ labels, full, hover, series, height = 240, fmt = F.int, wash = true, axisFmt = F.n }) => mount(height, (svg, w) => {
    const L = 44, B = 26, H = height - B, n = labels.length, x = i => n === 1 ? (L + w) / 2 : L + i * (w - L - 6) / (n - 1);
    const tk = ticks(Math.max(0, ...series.flatMap(a => [...a.data, ...(a.prev || [])])), 4), y = v => H - v / tk.at(-1) * (H - 10);
    const g = s('g', { class: 'grid' }); svg.append(g);
    for (const t of tk) { if (t) g.append(s('line', { x1: L, x2: w, y1: y(t), y2: y(t) })); svg.append(s('text', { x: L - 8, y: y(t) + 4, 'text-anchor': 'end' }, axisFmt(t))); }
    for (const a of series) { if (a.prev) dashed(svg, a.prev, x, y, a.color); area(svg, a.data, x, y, H, a.color, { wash: wash && series.length === 1 ? 0.12 : 0, part: partOf(full) }); }
    svg.append(s('line', { class: 'base', x1: L, x2: w, y1: H, y2: H })); xLabels(svg, labels, x, height - 7, w);
    cross(svg, { n, x, w, h: H, left: L, title: i => (GI.state.c && hover || full || labels)[i], rows: i => trendRows(series, i, fmt), dots: i => series.map(a => ({ y: a.data[i] == null ? null : y(a.data[i]), color: a.color })) });
  }, series.map(a => a.name).join('、') + '趋势');

  /* ③ 堆叠柱 */
  C.stack = ({ labels, full, series, height = 240, fmt = F.int, share = false }) => mount(height, (svg, w) => {
    const L = 44, B = 26, H = height - B, n = labels.length, bw = (w - L) / n, bar = Math.min(24, Math.max(2, bw * 0.68)), x = i => L + bw * (i + 0.5);
    const sums = labels.map((_, i) => series.reduce((a, r) => a + (r.data[i] || 0), 0)), tk = share ? [0, 0.25, 0.5, 0.75, 1] : ticks(Math.max(0, ...sums), 4), y = v => H - v / tk.at(-1) * (H - 10), part = share ? -1 : partOf(full);
    const g = s('g', { class: 'grid' }); svg.append(g);
    for (const t of tk) { if (t) g.append(s('line', { x1: L, x2: w, y1: y(t), y2: y(t) })); svg.append(s('text', { x: L - 8, y: y(t) + 4, 'text-anchor': 'end' }, share ? F.pct(t, 0) : F.n(t))); }
    labels.forEach((_, i) => {
      let acc = 0; const last = series.findLastIndex(r => r.data[i] > 0);
      series.forEach((r, k) => {
        const v = share ? (sums[i] ? (r.data[i] || 0) / sums[i] : 0) : r.data[i] || 0; if (!v) return;
        const y1 = y(acc + v), y0 = y(acc); acc += v; const hh = Math.max(0.5, y0 - y1 - (k === last || y0 - y1 < 4 ? 0 : 2)), rr = k === last ? Math.min(4, hh, bar / 2) : 0, x0 = x(i) - bar / 2;
        svg.append(s('path', { d: `M${x0} ${y0}V${y0 - hh + rr}Q${x0} ${y0 - hh} ${x0 + rr} ${y0 - hh}H${x0 + bar - rr}Q${x0 + bar} ${y0 - hh} ${x0 + bar} ${y0 - hh + rr}V${y0}Z`, fill: r.color, opacity: i === part ? 0.45 : 1 }));
      });
    });
    svg.append(s('line', { class: 'base', x1: L, x2: w, y1: H, y2: H })); xLabels(svg, labels, x, height - 7, w);
    cross(svg, { n, x, w, h: H, left: L, title: i => (full || labels)[i], rows: i => [...series.map(r => ({ color: r.color, name: r.name, value: fmt(r.data[i]) + (sums[i] && share ? `（${F.pct(r.data[i] / sums[i])}）` : '') })), { name: '合计', value: fmt(sums[i]) }] });
  }, series.map(a => a.name).join('、') + '堆叠柱状图');

  /* ④ 分段条：一个整体的构成 */
  C.segbar = (parts, { fmt = F.int } = {}) => {
    const t = parts.reduce((a, p) => a + p.value, 0); if (!t) return empty('所选时间内没有数据');
    return h('div', { style: { display: 'flex', gap: '2px', height: '14px' } }, parts.filter(p => p.value).map(p => tipOn(h('div', { tabindex: 0, style: { width: p.value / t * 100 + '%', 'min-width': '3px', background: p.color, 'border-radius': '4px' } }), p.name, [{ color: p.color, name: F.pct(p.value / t), value: fmt(p.value) }])));
  };

  /* ⑤ 环图：≤ 6 段 */
  C.donut = (parts, { size = 172, center, sub } = {}) => {
    const t = parts.reduce((a, p) => a + p.value, 0), R = size / 2, r0 = R - 22, svg = s('svg', { width: size, height: size, viewBox: `0 0 ${size} ${size}`, style: { width: size + 'px', flex: 'none' } });
    if (!t) return empty('所选时间内没有数据');
    let a = -Math.PI / 2; const vis = parts.filter(p => p.value > 0);
    for (const p of vis) {
      const da = p.value / t * Math.PI * 2, gap = vis.length > 1 ? Math.min(0.02, da / 3) : 0, a0 = a + gap / 2, a1 = a + da - gap / 2; a += da;
      const P = (r, q) => `${(R + r * Math.cos(q)).toFixed(2)} ${(R + r * Math.sin(q)).toFixed(2)}`, big = a1 - a0 > Math.PI ? 1 : 0;
      const d = vis.length === 1 ? `M${R} 0A${R} ${R} 0 1 1 ${R - .01} 0ZM${R} ${R - r0}A${r0} ${r0} 0 1 0 ${R + .01} ${R - r0}Z` : `M${P(R, a0)}A${R} ${R} 0 ${big} 1 ${P(R, a1)}L${P(r0, a1)}A${r0} ${r0} 0 ${big} 0 ${P(r0, a0)}Z`;
      svg.append(tipOn(s('path', { d, fill: p.color, 'fill-rule': 'evenodd', tabindex: 0 }), p.name, [{ color: p.color, name: F.pct(p.value / t), value: F.int(p.value) }]));
    }
    if (center) svg.append(s('text', { x: R, y: R + (sub ? 2 : 7), 'text-anchor': 'middle', class: 'strong', style: 'font-size:22px' }, center));
    if (sub) svg.append(s('text', { x: R, y: R + 21, 'text-anchor': 'middle' }, sub));
    return h('div', { class: 'chart row wrap', style: { gap: '22px' } }, svg, h('ul', { style: { flex: '1 1 196px', 'white-space': 'nowrap' } }, parts.map(p => h('li', { class: 'row', style: { 'line-height': 2.1, 'font-size': '13.5px' } }, h('span', { class: 'key' }, h('i', { style: { background: p.color } }), p.name), h('b', { class: 'num', style: { 'margin-left': 'auto', 'font-weight': 500 } }, F.n(p.value)), h('span', { class: 'faint num', style: { width: '48px', 'text-align': 'right' } }, F.pct(p.value / t))))));
  };

  /* ⑥ 周 × 小时热力图；grid[7][24]，周一开始 */
  const WD = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  const mix = (color, k) => `color-mix(in srgb, ${color} ${Math.round(k * 100)}%, var(--sunken))`;
  const wash = (color, k) => mix(color, k * 0.7); // 上面要写字的色块：浓度不超过七成，正文色在深浅两种模式下都清晰
  C.heat = ({ grid, color = 'var(--human)', name = '访问' }) => mount(7 * 24 + 22, (svg, w) => {
    const L = 38, cw = (w - L) / 24, ch = 24, max = Math.max(1, ...grid.flat());
    grid.forEach((row, d) => {
      svg.append(s('text', { x: 0, y: d * ch + 16 }, WD[d]));
      row.forEach((v, i) => svg.append(tipOn(s('rect', { x: L + i * cw, y: d * ch, width: Math.max(1, cw - 2), height: ch - 2, rx: 3, fill: mix(color, v ? 0.07 + 0.93 * v / max : 0) }), `${WD[d]} ${String(i).padStart(2, '0')}:00–${String(i + 1).padStart(2, '0')}:00`, [{ name, value: F.int(v) }])));
    });
    for (let i = 0; i < 24; i += w < 520 ? 6 : 3) svg.append(s('text', { x: L + i * cw + cw / 2, y: 7 * ch + 15, 'text-anchor': 'middle' }, String(i).padStart(2, '0')));
  }, name + '的星期与小时分布');

  /* ⑦ 矩阵：行 × 列（页面 × 爬虫） */
  C.matrix = ({ rows, cols, color = 'var(--ai)', onrow }) => {
    const max = Math.max(1, ...rows.flatMap(r => r.values));
    return h('div', { class: 'tw' }, h('table', { style: { 'table-layout': 'fixed', 'min-width': 190 + cols.length * 62 + 'px' } }, h('thead', h('tr', h('th', { style: { width: '32%' } }, '页面'), cols.map(c => h('th', { title: c, style: { 'text-align': 'center', padding: '9px 3px', overflow: 'hidden', 'text-overflow': 'ellipsis' } }, c)))), h('tbody', rows.map(r => h('tr', { class: onrow ? 'go' : '', onclick: onrow && (() => onrow(r)) }, h('td', { class: 'path', style: { 'padding-top': '6px', 'padding-bottom': '6px' } }, h('b', { title: r.path }, r.title || r.path)), r.values.map((v, i) => h('td', { style: { padding: '2px' } }, tipOn(h('div', { tabindex: v ? 0 : null, style: { background: wash(color, v ? 0.1 + 0.9 * Math.sqrt(v / max) : 0), color: 'var(--ink)', 'border-radius': '4px', height: '30px', display: 'grid', 'place-items': 'center', 'font-size': '12px', 'min-width': '44px', 'font-variant-numeric': 'tabular-nums' } }, v ? F.n(v) : ''), r.title || r.path, [{ name: cols[i], value: F.int(v) + ' 次' }]))))))));
  };

  /* ⑧ 迷你趋势：单线，或上下对流 */
  C.spark = (data, color = 'var(--human)', height = 34) => mount(height, (svg, w) => { const m = Math.max(1, ...data), x = i => i * (w - 4) / Math.max(1, data.length - 1) + 2, y = v => height - 3 - v / m * (height - 6); area(svg, data, x, y, height, color, { width: 1.5 }); }, '迷你趋势');
  C.sparkFlow = (up, down, height = 44, trend) => mount(height, (svg, w) => {
    const mu = Math.max(1, ...up), md = Math.max(1, ...down), mid = height / 2, x = i => i * (w - 4) / Math.max(1, up.length - 1) + 2;
    const yu = v => mid - 1 - v / mu * (mid - 3), yd = v => mid + 1 + v / md * (mid - 3);
    const style = { width: 1.5, wash: 0.2, part: partOf(trend?.full) };
    area(svg, up, x, yu, mid - 1, 'var(--human)', style);
    area(svg, down, x, yd, mid + 1, 'var(--ai)', style);
    if (!trend) return;
    const series = [
      { name: '独立访客', color: 'var(--human)', data: up, prev: trend.uvPrev },
      { name: 'AI 抓取', color: 'var(--ai)', data: down, prev: trend.aiPrev }
    ];
    cross(svg, { n: up.length, x, w, h: height, left: 0, title: i => (trend.hover || trend.full)[i],
      headings: ['当天', '7 天前同期'], rows: i => trendRows(series, i, F.int, true),
      dots: i => [{ y: yu(up[i]), color: series[0].color }, { y: yd(down[i]), color: series[1].color }] });
  }, '人类与 AI 流量迷你趋势');

  /* ⑨ 象限散点：每个点是一个页面，横轴人类浏览、纵轴 AI 抓取，对数刻度 */
  C.quadrant = ({ points, height = 340, xName, yName, onpoint }) => mount(height, (svg, w) => {
    const L = 62, B = 40, H = height - B, lg = v => Math.log10(v + 1), ext = k => { const a = points.map(p => lg(p[k])), lo = Math.min(...a), hi = Math.max(...a), pad = Math.max(0.12, (hi - lo) * 0.1); return [Math.max(0, lo - pad), hi + pad]; };
    const [x0, x1] = ext('x'), [y0, y1] = ext('y'), x = v => L + 6 + (lg(v) - x0) / (x1 - x0) * (w - L - 14), y = v => H - 4 - (lg(v) - y0) / (y1 - y0) * (H - 12), g = s('g', { class: 'grid' }); svg.append(g);
    const dec = (a, b) => { const out = []; for (let e = 0; e < 8; e++) for (const m of b - a < 1.6 ? [1, 2, 5] : [1]) { const v = m * 10 ** e; if (lg(v) >= a && lg(v) <= b) out.push(v); } if (a === 0) out.unshift(0); return out; };
    let lastX = -99; for (const t of dec(x0, x1)) { g.append(s('line', { x1: x(t), x2: x(t), y1: 4, y2: H })); if (x(t) - lastX > 34) { svg.append(s('text', { x: x(t), y: H + 16, 'text-anchor': 'middle' }, F.n(t))); lastX = x(t); } }
    let lastY = 9999; for (const t of dec(y0, y1)) { g.append(s('line', { x1: L, x2: w, y1: y(t), y2: y(t) })); if (lastY - y(t) > 18) { svg.append(s('text', { x: L - 8, y: y(t) + 4, 'text-anchor': 'end' }, F.n(t))); lastY = y(t); } }
    const med = a => { const b = [...a].sort((p, q) => p - q); return b[b.length >> 1] || 0; }, mx = med(points.map(p => p.x)), my = med(points.map(p => p.y)), bias = p => (lg(p.y) - lg(my)) - (lg(p.x) - lg(mx));
    for (const [a, b, c, d] of [[x(mx), x(mx), 4, H], [L, w, y(my), y(my)]]) svg.append(s('line', { x1: a, x2: b, y1: c, y2: d, stroke: 'var(--ink-3)', 'stroke-dasharray': '6 4' }));
    svg.append(s('text', { x: L + 10, y: 20, class: 'strong' }, 'AI 偏爱'), s('text', { x: w - 6, y: 20, 'text-anchor': 'end', class: 'strong' }, '两边都热'), s('text', { x: w - 6, y: H - 10, 'text-anchor': 'end', class: 'strong' }, '人类偏爱'), s('text', { x: (L + w) / 2, y: height - 4, 'text-anchor': 'middle' }, xName + ' →'), s('text', { x: 11, y: H / 2, transform: `rotate(-90 11 ${H / 2})`, 'text-anchor': 'middle' }, yName + ' →'));
    for (const p of [...points].sort((a, b) => Math.abs(bias(a)) - Math.abs(bias(b)))) {
      const k = bias(p), hit = s('circle', { cx: x(p.x), cy: y(p.y), r: 12, fill: 'transparent', tabindex: 0, style: onpoint ? 'cursor:pointer' : '' });
      hit.addEventListener('click', () => onpoint?.(p)); svg.append(s('circle', { cx: x(p.x), cy: y(p.y), r: 6, fill: k > 0.15 ? 'var(--ai)' : k < -0.15 ? 'var(--human)' : 'var(--search)', stroke: 'var(--surface)', 'stroke-width': 2 }), tipOn(hit, p.name, [{ name: xName, value: F.int(p.x) }, { name: yName, value: F.int(p.y) }]));
    }
  }, '页面的人类与 AI 热度象限');

  /* ⑩ 桑基：AI 平台 → 落地页 */
  C.sankey = ({ left, right, links, height = 340, color = 'var(--human)', unit = '次访问' }) => {
    if (!links.length) return empty('所选时间内没有数据');
    return mount(height, (svg, w) => {
      const pad = 8, nw = 8, narrow = w < 560, LW = narrow ? 78 : 118, RW = narrow ? 130 : 230, tot = links.reduce((a, l) => a + l.value, 0);
      const lay = (names, key) => { const m = new Map(), k = (height - pad * (names.length - 1)) / tot; let y = 0; for (const n of names) { const v = links.filter(l => l[key] === n.id).reduce((a, l) => a + l.value, 0), hh = Math.max(2, v * k); m.set(n.id, { y, h: hh, o: y, v, name: n.name, color: n.color }); y += hh + pad; } return m; };
      const A = lay(left, 'from'), Z = lay(right, 'to'), x0 = LW + nw, x1 = w - RW - nw, xm = (x0 + x1) / 2;
      for (const n of left) for (const l of links.filter(q => q.from === n.id)) {
        const a = A.get(l.from), b = Z.get(l.to); if (!b) continue; const t1 = a.h * l.value / a.v, t2 = b.h * l.value / b.v;
        svg.append(tipOn(s('path', { d: `M${x0} ${a.o}C${xm} ${a.o} ${xm} ${b.o} ${x1} ${b.o}V${b.o + t2}C${xm} ${b.o + t2} ${xm} ${a.o + t1} ${x0} ${a.o + t1}Z`, fill: a.color || color, opacity: 0.24, tabindex: 0 }), `${a.name} → ${b.name}`, [{ value: F.int(l.value) + ' ' + unit }])); a.o += t1; b.o += t2;
      }
      const cut = (t, n) => t.length > n ? t.slice(0, n - 1) + '…' : t;
      for (const a of A.values()) svg.append(s('rect', { x: LW, y: a.y, width: nw, height: a.h, rx: 2, fill: a.color || color }), s('text', { x: LW - 8, y: a.y + a.h / 2 + 4, 'text-anchor': 'end', style: 'fill:var(--ink)' }, a.name));
      for (const b of Z.values()) svg.append(s('rect', { x: x1, y: b.y, width: nw, height: b.h, rx: 2, fill: 'var(--search)' }), s('text', { x: x1 + nw + 8, y: b.y + b.h / 2 + 4, style: 'fill:var(--ink)' }, s('title', b.name), cut(b.name, narrow ? 10 : 18)));
    }, 'AI 平台到落地页的流向');
  };

  /* ⑪ 漏斗 */
  C.funnel = steps => { const m = steps[0]?.value || 0; return m ? h('div', { style: { display: 'grid', gap: '10px' } }, steps.map((p, i) => h('div', h('div', { class: 'row between', style: { 'font-size': '13.5px', 'margin-bottom': '4px' } }, h('span', `${i + 1}. ${p.name}`), h('span', h('b', { class: 'num' }, F.int(p.value)), h('span', { class: 'faint' }, `　${F.pct(p.value / m)}`))), h('div', { style: { height: '24px', background: 'var(--sunken)', 'border-radius': '5px', overflow: 'hidden' } }, h('div', { style: { height: '100%', width: p.value / m * 100 + '%', background: 'var(--human)', 'border-radius': '5px' } })), i && steps[i - 1].value ? h('div', { class: 'faint', style: { 'font-size': '12.5px', 'margin-top': '3px' } }, `上一步流失 ${F.int(steps[i - 1].value - p.value)}（${F.pct(1 - p.value / steps[i - 1].value)}）`) : null))) : empty('还没有访问走进第一步'); };

  /* ⑫ 留存网格：rows [{label,size,cells:[人数|null]}] */
  C.cohort = (rows, head) => rows.length ? h('div', { class: 'tw' }, h('table', h('thead', h('tr', h('th', '首次访问'), h('th', { class: 'r' }, '新访客'), head.map(t => h('th', { style: { 'text-align': 'center', padding: '9px 2px' } }, t)))), h('tbody', rows.map(r => h('tr', h('td', { class: 'nowrap', style: { padding: '3px 12px 3px 20px' } }, r.label), h('td', { class: 'r', style: { padding: '3px 12px' } }, F.int(r.size)), head.map((t, i) => { const now = i > 0 && r.cells[i] != null && r.cells[i + 1] == null, v = r.cells[i], p = v == null || !r.size ? null : v / r.size; return h('td', { style: { padding: '2px' } }, p == null ? null : tipOn(h('div', { style: { height: '30px', 'min-width': '44px', 'border-radius': '4px', display: 'grid', 'place-items': 'center', 'font-size': '12px', background: wash('var(--human)', p ? Math.min(1, 0.1 + p * 1.6) : 0), color: 'var(--ink)', opacity: now ? 0.6 : 1 } }, F.pct(p, p < 0.1 ? 1 : 0)), `${r.label}　${t}${now ? '（进行中）' : ''}`, [{ name: '回访', value: F.int(v) + ' 人' }])); })))))) : empty('还没有可计算的访客分组');

  /* ⑬ 国内访客按省市展示，点击省份可查看城市。 */
  const provinces = {
    黑龙江省: '黑龙江', 吉林省: '吉林', 辽宁省: '辽宁', 内蒙古自治区: '内蒙古', 新疆维吾尔自治区: '新疆',
    甘肃省: '甘肃', 青海省: '青海', 西藏自治区: '西藏', 宁夏回族自治区: '宁夏', 陕西省: '陕西',
    山西省: '山西', 河北省: '河北', 北京市: '北京', 天津市: '天津', 山东省: '山东',
    河南省: '河南', 江苏省: '江苏', 安徽省: '安徽', 上海市: '上海', 浙江省: '浙江',
    福建省: '福建', 江西省: '江西', 湖北省: '湖北', 湖南省: '湖南', 重庆市: '重庆',
    四川省: '四川', 贵州省: '贵州', 云南省: '云南', 广西壮族自治区: '广西', 广东省: '广东',
    海南省: '海南', 中国台湾省: '台湾', 中国香港特别行政区: '香港', 中国澳门特别行政区: '澳门'
  };
  C.province = n => {
    const short = n.replace(/^中国/, '').replace(/(特别行政区|省|市)$/, '');
    return Object.keys(provinces).find(k => provinces[k] === short) || n;
  };
  C.placeGrid = (rows, note, drill) => {
    const counts = new Map(rows.map(r => [r.name, r.uv]));
    const names = drill ? Object.keys(provinces) : [...counts.keys()];
    const value = name => counts.get(name) || 0;
    names.sort((a, b) => value(b) - value(a));
    const max = value(names[0]);
    if (!max && !drill) return empty('暂无城市数据', note);
    const cells = names.map(name => {
      const n = value(name), label = drill ? provinces[name] : name;
      return h(drill ? 'button' : 'div', {
        class: 'geo-tile', 'data-place': name, 'aria-label': name + '，' + F.int(n) + ' 位访客',
        style: { '--heat': (n ? 8 + 45 * Math.sqrt(n / max) : 0) + '%' },
        onclick: drill ? e => drill(name, e.detail === 0) : null
      }, h('span', label), h('strong', { class: 'num' }, F.int(n)));
    });
    return h('div', { class: 'geo-map' }, h('div', { class: 'geo-grid' }, cells),
      note ? h('p', { class: 'geo-note' }, note) : null);
  };

  // 世界视图只标有访问且能放下地名的区域，小面积地区用点表示。
  const worldLabels = {
    中国: [414, 104], 美国: [135, 99], 加拿大: [139, 65], 澳大利亚: [462, 225], 巴西: [191, 197],
    印度: [382, 133], 俄罗斯: [378, 53], 日本: [495, 102, 462, 105], 新加坡: [373, 186, 423, 173],
    德国: [320, 74, 283, 76], 英国: [229, 70, 267, 70], 法国: [229, 94, 273, 84], 韩国: [494, 125, 446, 105]
  };
  C.worldMap = (rows, note) => {
    const a = window.GI.atlas;
    if (!a) return empty('地图加载失败', '刷新页面后重试');
    const { world: paths, points } = a;
    const values = new Map(rows.map(r => [r.name, r.uv])), value = n => values.get(n) || 0;
    const names = new Set([...Object.keys(paths), ...Object.keys(points)]);
    const max = Math.max(0, ...Array.from(names, value));
    // 世界各地的流量可能相差几个数量级，使用对数色阶保留小流量之间的差别。
    const level = n => Math.log1p(n) / Math.log1p(max);
    const color = k => `color-mix(in srgb, var(--map-high) ${(100 * k).toFixed(2)}%, var(--map-low))`;
    const fill = n => value(n) ? color(level(value(n))) : 'var(--map-zero)';
    const svg = s('svg', { viewBox: value('南极洲') ? '0 0 540 330' : '0 0 540 310', role: 'group', 'aria-label': '各国家和地区访客数' });
    const shapes = s('g', { transform: 'scale(.2)' }), markers = s('g', {}), labels = s('g', {});
    svg.append(shapes, markers, labels);

    function region(el, name, focusable) {
      if (!name) return el;
      const count = value(name), info = [{ name: '访客', value: F.int(count) }];
      el.dataset.place = name;
      el.setAttribute('aria-label', `${name}，${F.int(count)} 位访客`);
      el.setAttribute('tabindex', focusable && count ? '0' : '-1');
      el.addEventListener('keydown', e => { if (e.key === 'Escape') tip.hide(); });
      el.addEventListener('click', e => { if (e.detail) tip.show(e, name, info); });
      return tipOn(el, name, info);
    }
    shapes.append(s('path', { d: a.landmark, fill: 'var(--map-zero)' }));
    for (const [name, d] of Object.entries(paths)) {
      shapes.append(region(s('path', { d, class: 'geo-area', fill: fill(name) }), name, !points[name]));
    }
    for (const [name, [cx, cy]] of Object.entries(points)) {
      if (value(name)) markers.append(region(s('circle', { cx, cy, r: 3.6, class: 'geo-dot', fill: fill(name) }), name, true));
    }
    for (const [name, pos] of Object.entries(worldLabels)) {
      if (!value(name)) continue;
      const [text, x, y, ax, ay] = [name, ...pos];
      const label = s('g', { class: 'geo-label', style: { '--halo': ax == null ? fill(name) : 'var(--surface)' } });
      if (ax != null) {
        const end = x + Math.sign(ax - x) * (text.length * 7 + 4);
        const bend = Math.min(Math.abs(y - ay), Math.abs(end - ax) * .85);
        label.append(s('path', { d: `M${ax} ${ay}L${ax + Math.sign(x - ax) * bend} ${y}H${end}` }),
          s('circle', { cx: ax, cy: ay, r: 2.8, fill: fill(name) }));
      }
      const deep = ax == null && value(name) && level(value(name)) > .76;
      label.append(s('text', { x, y, class: deep ? 'deep' : null }, text));
      labels.append(region(label, name, false));
    }
    const scale = h('div', { class: 'geo-scale' }, h('span', { class: 'geo-zero' }, '无访客'),
      max > 1 ? ['1', h('i', { style: { background: `linear-gradient(to right, ${color(level(1))}, var(--map-high))` } })] : h('i', { class: 'single' }),
      F.int(max) + ' 位访客');
    return h('div', { class: 'geo-map world' },
      h('div', { class: 'geo-frame' }, svg),
      max ? scale : null, note || !max ? h('p', { class: 'geo-note' }, note || '所选时间内暂无访客') : null);
  };

  /* ⑭ 矩形树图：目录抓取分布 */
  C.treemap = ({ items, height = 260, color = 'var(--ai)', unit = '次' }) => {
    const data = items.filter(d => d.value > 0).sort((a, b) => b.value - a.value); if (!data.length) return empty('所选时间内没有数据');
    return mount(height, (svg, w) => {
      const tot = data.reduce((a, d) => a + d.value, 0), max = data[0].value; let x = 0, y = 0, W = w, H = height, rest = data.map(d => ({ ...d, a: d.value / tot * w * height }));
      const worst = (r, sd) => { const q = r.reduce((a, d) => a + d.a, 0); return Math.max(...r.map(d => Math.max(sd * sd * d.a / (q * q), q * q / (sd * sd * d.a)))); };
      while (rest.length) {
        const sd = Math.min(W, H); let r = [rest[0]], i = 1; while (i < rest.length && worst([...r, rest[i]], sd) <= worst(r, sd)) r.push(rest[i++]);
        const q = r.reduce((a, d) => a + d.a, 0), t = q / sd; let o = 0;
        for (const d of r) { const l = d.a / t, b = W >= H ? { x, y: y + o, w: t, h: l } : { x: x + o, y, w: l, h: t }; o += l; const k = 0.28 + 0.72 * Math.sqrt(d.value / max);
          svg.append(tipOn(s('rect', { x: b.x, y: b.y, width: Math.max(0, b.w - 2), height: Math.max(0, b.h - 2), rx: 4, fill: wash(color, k), tabindex: 0 }), d.name, [{ name: F.pct(d.value / tot), value: F.int(d.value) + ' ' + unit }]));
          if (b.w > d.name.length * 8 + 18 && b.h > 26) svg.append(s('text', { x: b.x + 10, y: b.y + 20, style: `pointer-events:none;font-weight:600;fill:var(--ink)` }, d.name)); if (b.w > 60 && b.h > 46) svg.append(s('text', { x: b.x + 10, y: b.y + 38, style: `pointer-events:none;fill:var(--ink)` }, F.n(d.value))); }
        if (W >= H) { x += t; W -= t; } else { y += t; H -= t; } rest = rest.slice(i);
      }
    }, '目录分布');
  };

  /* ⑮ 实时：最近 30 分钟，上人类下 AI，按分钟 */
  C.minutes = (up, down, height = 190) => mount(height, (svg, w) => {
    const n = up.length, bw = w / n, mid = Math.round(height * 0.52), mu = Math.max(4, ...up), md = Math.max(4, ...down);
    up.forEach((v, i) => { const a = v / mu * (mid - 12), b = down[i] / md * (height - mid - 24), x = i * bw + 1, W = Math.min(20, bw - 3), t = n - 1 - i, g = s('g', s('rect', { x, y: 0, width: bw, height, fill: 'transparent' }), s('rect', { x, y: mid - a - 1, width: W, height: a, rx: Math.min(3, a / 2), fill: 'var(--human)' }), s('rect', { x, y: mid + 1, width: W, height: b, rx: Math.min(3, b / 2), fill: 'var(--ai)' })); svg.append(tipOn(g, t ? `${t} 分钟前` : '当前这一分钟', [{ color: 'var(--human)', name: '人类浏览', value: F.int(v) }, { color: 'var(--ai)', name: 'AI 抓取', value: F.int(down[i]) }])); });
    svg.append(s('line', { class: 'base', x1: 0, x2: w, y1: mid, y2: mid }), s('text', { x: 0, y: height - 2 }, '30 分钟前'), s('text', { x: w, y: height - 2, 'text-anchor': 'end' }, '现在'));
  }, '最近 30 分钟');

  /* ⑯ 对数横条：抓取与引荐对照 */
  C.pair = rows => { const ma = Math.max(1, ...rows.map(r => r.a)), mb = Math.max(1, ...rows.map(r => r.b)); return h('div', { style: { display: 'grid', gap: '9px' } }, rows.map(r => tipOn(h('div', { style: { display: 'grid', 'grid-template-columns': 'minmax(0,1fr) 96px minmax(0,1fr)', gap: '10px', 'align-items': 'center' } }, h('div', { style: { display: 'flex', 'justify-content': 'flex-end', gap: '8px', 'align-items': 'center' } }, h('span', { class: 'num' }, F.n(r.a)), h('i', { style: { height: '18px', 'border-radius': '4px 0 0 4px', background: 'var(--ai)', width: r.a / ma * 72 + '%', 'min-width': r.a ? '2px' : 0 } })), h('b', { style: { 'text-align': 'center', 'font-weight': 500, 'font-size': '13.5px' } }, r.name), h('div', { style: { display: 'flex', gap: '8px', 'align-items': 'center' } }, h('i', { style: { height: '18px', 'border-radius': '0 4px 4px 0', background: 'var(--human)', width: r.b / mb * 72 + '%', 'min-width': r.b ? '2px' : 0 } }), h('span', { class: 'num' }, F.n(r.b)))), r.name, [{ color: 'var(--ai)', name: 'AI 抓取', value: F.int(r.a) }, { color: 'var(--human)', name: '引荐访问', value: F.int(r.b) }, { name: '抓取引荐比', value: r.b ? F.ratio(r.a / r.b) : '暂无引荐' }]))); };

  window.GI.C = C;
})();
