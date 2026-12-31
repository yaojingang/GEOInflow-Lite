import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import { ROOT } from '../src/config.mjs';
import { UA, assert, combined } from './helper.mjs';
import { Catalog } from '../src/catalog.mjs';
import { CH_KEY, classify } from '../src/channel.mjs';
import { Cidrs, cleanIp, extractCidrs, isPrivate } from '../src/ip.mjs';
import { Parser } from '../src/logs.mjs';
import { allowed, parseRobots, parseSitemap } from '../src/robots.mjs';
import { parseUa } from '../src/ua.mjs';
import { HLL_M, Limiter, addDays, dayKey, dayStart, hllAdd, hllCount, hourKey, normPath, visitorHash, weekStart } from '../src/util.mjs';

test('时区：日界线、夏令时与半小时时区', () => {
  assert.equal(hourKey(Date.UTC(2026, 11, 22, 16, 0), 'Asia/Shanghai'), 2026122300);
  assert.equal(hourKey(Date.UTC(2026, 11, 22, 18, 30), 'Asia/Kolkata'), 2026122300);
  // 纽约 2026-03-08 只有 23 小时，2026-11-01 有 25 小时
  assert.equal((dayStart(20260309, 'America/New_York') - dayStart(20260308, 'America/New_York')) / 36e5, 23);
  assert.equal((dayStart(20261102, 'America/New_York') - dayStart(20261101, 'America/New_York')) / 36e5, 25);
  for (const tz of ['Asia/Shanghai', 'America/New_York', 'Asia/Kolkata', 'Pacific/Auckland']) for (let d = 20260101; d < 20270101; d = addDays(d, 1)) assert.equal(dayKey(dayStart(d, tz), tz), d, `${tz} ${d}`);
  assert.equal(weekStart(20261223), 20261221); assert.equal(addDays(20261231, 1), 20270101);
});

test('总览默认查询今天，带时间范围的链接保留选择', async () => {
  const location = { hash: '', replace(hash) { this.hash = hash; } }, site = { pid: 'demo' };
  const GI = { closePop() {}, closeLayers() {}, mock: async () => ({}), gate: { login() {} } };
  const document = { getElementById() {}, addEventListener() {}, documentElement: { dataset: {} } };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'public/js/app.js'), 'utf8'), {
    window: { GI }, location, document, URLSearchParams, addEventListener() {},
    matchMedia: () => ({ addEventListener() {} }), localStorage: { getItem() {} }, clearTimeout, clearInterval
  });
  GI.state.site = site;
  const query = async hash => { location.hash = hash; await GI.route(); return new URLSearchParams(GI.query()); };
  assert.equal((await query('#/s/demo/overview')).get('r'), 'today');
  assert.equal((await query('#/s/demo/overview?r=7d')).get('r'), '7d');
  const custom = await query('#/s/demo/overview?r=custom&from=2026-01-02&to=2026-01-06&c=0');
  assert.deepEqual(Object.fromEntries(custom), { site: 'demo', r: 'custom', from: '2026-01-02', to: '2026-01-06', c: '0' });
  assert.equal((await query('#/s/demo/overview?r=custom')).get('r'), 'today');
  assert.equal((await query('#/s/demo/overview?r=yesterday')).get('r'), 'yesterday');
  assert.equal((await query('#/s/demo/overview?c=1')).get('r'), 'today');
  assert.equal((await query('#/s/demo/sources')).get('r'), '7d');
  GI.state.me = 'admin'; GI.state.sites = [site]; location.hash = '#/';
  await GI.route();
  assert.equal(location.hash, '#/s/demo/overview?r=today&c=1');
});

test('路径归一：去参数、保留指定参数、畸形编码不报错', () => {
  assert.equal(normPath('/a//b/?x=1#h'), normPath('/a//b/')); assert.match(normPath('/p?id=9&utm_source=x', ['id']), /^\/p\?id=9$/);
  assert.doesNotThrow(() => normPath('/%E4%BD%A0%ZZ')); assert.equal(normPath('/%E4%BD%A0'), '/你'); assert.ok(normPath('/' + 'a'.repeat(9000)).length < 1100);
});

test('去重估算：1 万访客误差在 4% 以内', () => {
  const r = new Uint8Array(HLL_M); for (let i = 0; i < 1e4; i++) hllAdd(r, visitorHash('salt', 1, 'v' + i)); const n = hllCount(r); assert.ok(Math.abs(n / 1e4 - 1) < .04, String(n));
});

test('限流器：突发用完后拒绝，随时间恢复', () => { const l = new Limiter(1, 3); assert.deepEqual([1, 2, 3, 4].map(() => l.ok('a', 1000)), [true, true, true, false]); assert.equal(l.ok('b', 1000), true); assert.equal(l.ok('a', 2100), true); });

test('IP：IPv4、IPv6、映射地址与 CIDR', () => {
  assert.equal(cleanIp('::ffff:8.8.8.8'), '8.8.8.8'); for (const x of ['10.0.0.1', '192.168.1.1', '172.16.0.9', '127.0.0.1', '::', '::1', 'fd00::1', '169.254.169.254', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '0:0:0:0:0:ffff:169.254.169.254', '::ffff:10.0.0.1', '::127.0.0.1']) assert.ok(isPrivate(x), x); for (const x of ['8.8.8.8', '2606:4700::1111', '172.32.0.1', '::ffff:8.8.8.8', '::ffff:808:808']) assert.ok(!isPrivate(x), x);
  const c = new Cidrs(['20.171.206.0/24', '2001:db8::/32']); assert.ok(c.has('20.171.206.77')); assert.ok(!c.has('20.171.207.1')); assert.ok(c.has('2001:db8:1::5')); assert.ok(!c.has('2001:db9::1'));
  assert.deepEqual(extractCidrs('{"creationTime":"2026-01-02T00:00:00","prefixes":[{"ipv4Prefix":"1.2.3.0/24"},{"ipv6Prefix":"2a01::/48"}]}'), ['1.2.3.0/24', '2a01::/48']);
});

test('爬虫目录：每个标识都能识别出自己，普通浏览器一个都不误判', () => {
  const c = new Catalog();
  for (const b of c.bots.filter(b => b.ua)) { const m = c.match(`Mozilla/5.0 (compatible; ${b.ua}/1.0)`); assert.ok(m, b.name); assert.ok(m.id === b.id || m.ua.length > b.ua.length, `${b.name} 被识别为 ${m.name}`); }
  assert.equal(c.match(UA.gpt).name, 'GPTBot'); assert.equal(c.match('Mozilla/5.0 (compatible; ChatGPT-User/1.0; +https://openai.com/bot)').purpose, 'user');
  const people = [UA.chrome, UA.iphone,
    'Mozilla/5.0 (Linux; Android 15; CUBOT KINGKONG) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.50(0x1800323c) NetType/WIFI Language/zh_CN',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:145.0) Gecko/20100101 Firefox/145.0',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0',
    'Mozilla/5.0 (Linux; U; Android 14; zh-cn; 23127PN0CC Build/UKQ1) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/123.0.0.0 Mobile Safari/537.36 XiaoMi/MiuiBrowser/19.1',
    'Mozilla/5.0 (Phone; OpenHarmony 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36 ArkWeb/4.1 Mobile'];
  for (const ua of people) assert.equal(c.match(ua), null, ua); for (const ua of ['curl/8.7.1', 'python-requests/2.32', '', '-', 'Go-http-client/2.0']) assert.ok(c.match(ua), ua || '空标识');
  c.setCustom([{ id: 1, name: '自家巡检', pattern: 'MyMonitor', purpose: 'other' }]); assert.equal(c.match('MyMonitor/2').name, '自家巡检');
});

test('爬虫目录：每条都有用途、依据与规范的说明', () => {
  const c = new Catalog(), ids = new Set(); for (const b of c.bots) { assert.ok(!ids.has(b.id)); ids.add(b.id); assert.match(b.purpose, /^(training|search|user|agent|mixed|seo_search|seo|other)$/); assert.match(b.evidence, /^(official|secondary|common|unconfirmed)$/); if (b.evidence === 'official') assert.match(b.doc, /^https:/, b.name); assert.doesNotMatch(b.note || '', /。$/, b.name); }
});

test('来源归类：AI、搜索、付费、社交、站内与应用内浏览器', () => {
  const k = (ref, query = '', app = '') => { const r = classify({ ref, query, domains: ['shop.example'], app }); return [CH_KEY[r.ch], r.src]; };
  assert.deepEqual(k('https://chatgpt.com/'), ['ai', 'ChatGPT']); assert.deepEqual(k('', 'utm_source=chatgpt.com'), ['ai', 'ChatGPT']); assert.equal(k('https://www.doubao.com/chat/')[1], '豆包');
  assert.equal(k('https://www.baidu.com/')[0], 'search'); assert.equal(k('https://chat.baidu.com/search')[0], 'ai'); assert.equal(k('https://gemini.google.com/')[0], 'ai'); assert.deepEqual(k('https://www.google.com.hk/'), ['search', 'Google']);
  assert.equal(k('https://www.google.com/', 'gclid=1')[0], 'campaign'); assert.deepEqual(k('', 'utm_source=edm&utm_campaign=双十二'), ['campaign', 'edm']);
  assert.equal(k('https://www.shop.example/a')[0], 'direct'); assert.equal(k('https://partner.example/x')[0], 'referral'); assert.deepEqual(k('', '', '微信'), ['social', '微信']); assert.equal(k('乱码://%%')[0], 'direct');
});

test('浏览器识别', () => {
  const p = u => { const r = parseUa(u); return [r.browser, r.os, r.device]; }; assert.deepEqual(p(UA.chrome), ['Chrome', 'Windows', '电脑']); assert.deepEqual(p(UA.iphone), ['Safari', 'iOS', '手机']); assert.equal(parseUa('').browser.length > 0, true);
});

test('robots.txt：最长匹配、通配、分组与空规则', () => {
  const R = parseRobots('User-agent: *\nDisallow: /admin/\nAllow: /admin/public\nDisallow: /*.pdf$\n\nUser-agent: GPTBot\nUser-agent: CCBot\nDisallow: /\n\nUser-agent: ClaudeBot\nDisallow:\n\nSitemap: https://a.example/s.xml');
  assert.equal(allowed(R, 'Bingbot', '/admin/x'), false); assert.equal(allowed(R, 'Bingbot', '/admin/public/1'), true); assert.equal(allowed(R, 'Bingbot', '/a.pdf'), false); assert.equal(allowed(R, 'Bingbot', '/a.pdf?x'), true);
  assert.equal(allowed(R, 'GPTBot', '/'), false); assert.equal(allowed(R, 'CCBot', '/x'), false); assert.equal(allowed(R, 'ClaudeBot', '/admin/x'), true); assert.deepEqual(R.sitemaps, ['https://a.example/s.xml']); assert.equal(allowed(parseRobots(''), 'GPTBot', '/x'), true);
});

test('站点地图：索引与页面列表', () => { assert.equal(parseSitemap('<sitemapindex><sitemap><loc>https://a/1.xml</loc></sitemap></sitemapindex>').index, true); assert.deepEqual(parseSitemap('<urlset><url><loc> https://a/x?a=1&amp;b=2 </loc></url><url><loc><![CDATA[https://a/y]]></loc></url></urlset>').locs, ['https://a/x?a=1&b=2', 'https://a/y']); });

test('robots.txt 生成器：只改动被勾选的爬虫', () => {
  const s = fs.readFileSync(path.join(ROOT, 'public/js/pages/ai.js'), 'utf8'), f = vm.runInNewContext(`(${s.slice(s.indexOf('  function robotsText('), s.indexOf('  GI.robotsText')).trim()})`), S = (...a) => new Set(a), names = ['GPTBot', 'CCBot', 'ClaudeBot'];
  const body = 'User-agent: GPTBot\nUser-agent: CCBot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin/\n\nSitemap: https://a.example/sitemap.xml\n', ok = (t, m) => { const R = parseRobots(t); for (const n of names) assert.equal(allowed(R, n, '/'), m[n], `${n}\n${t}`); assert.equal(allowed(R, 'Bingbot', '/admin/'), false); };
  ok(f(body, names, S('GPTBot', 'CCBot'), S('GPTBot', 'CCBot', 'ClaudeBot'), ''), { GPTBot: false, CCBot: false, ClaudeBot: false }); ok(f(body, names, S('GPTBot', 'CCBot'), S('CCBot'), ''), { GPTBot: true, CCBot: false, ClaudeBot: true });
  const all = parseRobots(f('User-agent: *\nDisallow: /\n', names, S(...names), S('CCBot'), '')); assert.equal(allowed(all, 'GPTBot', '/'), true); assert.equal(allowed(all, 'CCBot', '/'), false); assert.equal(allowed(all, 'Bingbot', '/'), false);
});

test('日志解析：Nginx、Apache、Caddy、IIS 与自定义 JSON', () => {
  const ts = Date.UTC(2026, 11, 22, 16, 5, 9), p = new Parser(), r = p.line(combined(ts, { path: '/a?b=1', st: 404 })); assert.deepEqual([r.ts, r.path, r.status, r.ua, p.format], [ts, '/a?b=1', 404, UA.gpt, 'combined']);
  assert.equal(new Parser().line('1.2.3.4 - - [23/Dec/2026:00:05:09 +0800] "GET /x HTTP/2.0" 200 5').ts, ts); // 时区偏移
  assert.equal(new Parser().line('shop.example:443 1.2.3.4 - - [23/Dec/2026:00:05:09 +0800] "GET / HTTP/1.1" 200 5 "-" "x"').host.startsWith('shop.example'), true);
  assert.equal(new Parser().line(combined(ts) + ' "203.0.113.7, 10.0.0.1" 0.123').ms, 123); assert.match(new Parser().line(combined(ts) + ' "203.0.113.7, 10.0.0.1"').xff, /203\.0\.113\.7/);
  const c = new Parser().line(JSON.stringify({ level: 'info', ts: ts / 1000, logger: 'http.log.access', msg: 'handled request', request: { client_ip: '9.9.9.9', method: 'GET', host: 'shop.example', uri: '/caddy', headers: { 'User-Agent': [UA.gpt] } }, duration: .004, size: 77, status: 200 })); assert.deepEqual([c.ts, c.ip, c.path, c.ua, c.bytes], [ts, '9.9.9.9', '/caddy', UA.gpt, 77]);
  const n = new Parser().line(JSON.stringify({ time_iso8601: '2026-12-23T00:05:09+08:00', remote_addr: '9.9.9.9', request: 'GET /n HTTP/1.1', status: '200', http_user_agent: UA.claude, body_bytes_sent: '10' })); assert.deepEqual([n.ts, n.path, n.ua], [ts, '/n', UA.claude]);
  const w = new Parser(); assert.equal(w.line('#Fields: date time cs-method cs-uri-stem cs-uri-query c-ip cs(User-Agent) sc-status sc-bytes'), undefined); const i = w.line('2026-12-22 16:05:09 GET /iis q=1 9.9.9.9 Mozilla/5.0+(compatible;+GPTBot/1.4) 200 9'); assert.deepEqual([i.ts, i.path, i.ua], [ts, '/iis?q=1', 'Mozilla/5.0 (compatible; GPTBot/1.4)']);
  assert.equal(new Parser().line('这不是日志'), null); assert.equal(new Parser().line('1.2.3.4 - - [23/Dec/2026:00:05:09 +0800] "\\x16\\x03\\x01" 400 5 "-" "-"'), null);
});
