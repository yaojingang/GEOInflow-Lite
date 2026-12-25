/* GEOInflow Lite 网页脚本：不使用 Cookie；阅读时长只计前台可见时间 */
(function (w, d) {
  var me = d.currentScript || d.querySelector('script[src*="t.js?s="]'), n = navigator, L = location, S;
  if (!me || w.gi && w.gi.v) return;
  try { S = w.localStorage; S.getItem('gi'); } catch (e) { S = null; }
  var site = (/[?&]s=([\w-]+)/.exec(me.src) || [])[1], api = me.src.replace(/t\.js.*$/, 'e'), m = /[?&]gi-ignore=([01])/.exec(L.search);
  if (m && S) { m[1] === '1' ? S.setItem('gi-ignore', 1) : S.removeItem('gi-ignore'); }
  if (!site || n.webdriver || (S && S.getItem('gi-ignore')) || (__DNT__ && (n.doNotTrack === '1' || n.globalPrivacyControl))) { w.gi = function () {}; return; }
  var id, url, ref = d.referrer, at, acc = 0, t0 = 0, sent = 0, deep = 0, sdeep = 0, now = function () { return Date.now(); }, rid = function () { return Math.random().toString(36).slice(2, 11) + now().toString(36); }, vid;
  if (__PERSIST__ && S) { vid = S.getItem('gi'); if (!vid) S.setItem('gi', vid = rid() + rid()); }
  function send(o, last) {
    o.s = site; o.u = url; if (vid) o.v = vid;
    var b = JSON.stringify(o);
    if (last && n.sendBeacon && n.sendBeacon(api, b)) return;
    try { fetch(api, { method: 'POST', body: b, keepalive: true, credentials: 'omit', mode: 'cors' }).catch(function () {}); } catch (e) {}
  }
  function on() { return d.visibilityState === 'visible' && (!d.hasFocus || d.hasFocus()); }
  function tick() { if (t0) { acc += now() - t0; t0 = 0; } if (on()) t0 = now(); }
  function depth() { var e = d.documentElement, h = Math.max(e.scrollHeight, 1); deep = Math.max(deep, Math.min(100, Math.round((w.scrollY + w.innerHeight) / h * 100))); }
  function flush(last) { tick(); var s = Math.round(acc / 1000); if (id && (s - sent >= (last ? 1 : 10) || (last && deep > sdeep + 4))) { sent = s; sdeep = deep; send({ t: 'g', i: id, e: s, c: deep }, last); } }
  /* soft：replaceState 只改参数时仍是同一次浏览 */
  function view(soft) {
    var u = L.href.split('#')[0]; if (u === url) return; if (soft === 1 && id && at === L.pathname) { url = u; return; }
    if (id) { flush(1); ref = url; }
    url = u; at = L.pathname; id = rid(); acc = sent = deep = sdeep = 0; t0 = on() ? now() : 0;
    var i = id; setTimeout(function () { if (i !== id) return; depth(); send({ t: 'v', i: id, r: ref, n: d.title, w: screen.width + 'x' + screen.height, l: n.language, z: Intl.DateTimeFormat().resolvedOptions().timeZone }); }, 0);
  }
  function ev(name, p) { if (name) send({ t: 'x', k: String(name), p: p || undefined }, 1); }
  ['pushState', 'replaceState'].forEach(function (k) { var f = history[k]; history[k] = function () { var r = f.apply(this, arguments); setTimeout(function () { view(k === 'replaceState' ? 1 : 0); }, 0); return r; }; });
  w.addEventListener('popstate', view); w.addEventListener('hashchange', view); w.addEventListener('focus', tick); w.addEventListener('blur', tick);
  w.addEventListener('scroll', depth, { passive: true }); w.addEventListener('pagehide', function () { flush(1); });
  w.addEventListener('pageshow', function (e) { if (e.persisted) { url = 0; id = 0; ref = ''; view(0); } });
  d.addEventListener('visibilitychange', function () { d.visibilityState === 'hidden' ? flush(1) : tick(); });
  setInterval(function () { if (on()) flush(); }, 15000);
  d.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('[data-gi]'), l = e.target.closest && e.target.closest('a[href]');
    if (a) { var p = {}, k; for (k in a.dataset) if (/^gi./.test(k)) p[k.slice(2).toLowerCase()] = a.dataset[k]; ev(a.getAttribute('data-gi'), p); }
    if (l && /^https?:$/.test(l.protocol)) { if (/\.(pdf|zip|rar|7z|dmg|exe|apk|docx?|xlsx?|pptx?|csv|mp3|mp4)$/i.test(l.pathname)) ev('download', { file: l.pathname }); else if (l.host !== L.host) ev('outbound', { url: l.host + l.pathname }); }
  }, true);
  w.gi = ev; w.gi.v = 1;
  d.visibilityState === 'prerender' || d.prerendering ? d.addEventListener('prerenderingchange', view, { once: true }) : view(0);
})(window, document);
