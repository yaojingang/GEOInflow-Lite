// GEOInflow Lite：只上报机器人请求，不影响页面响应
const URL_ = '__BASE__/b', KEY = '__KEY__';
const BOT = /__BOTS__/i;
export default {
  async fetch(req, env, ctx) {
    const t = Date.now(), res = await fetch(req), ua = req.headers.get('user-agent') || '', sig = req.headers.get('signature-agent') || '';
    if (BOT.test(ua) || sig) {
      const u = new URL(req.url);
      ctx.waitUntil(fetch(URL_ + '?k=' + KEY + '&n=Cloudflare', { method: 'POST', body: JSON.stringify([{
        ts: t, ip: req.headers.get('cf-connecting-ip'), ua, sig, method: req.method, host: u.hostname, path: u.pathname + u.search,
        status: res.status, bytes: +res.headers.get('content-length') || 0, ms: Date.now() - t, ref: req.headers.get('referer') || ''
      }]) }).catch(() => {}));
    }
    return res;
  }
};
