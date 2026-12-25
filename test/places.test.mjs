// 地域识别：IP、省份、城市、国家/地区的名称，以及旧数据升级
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { classify } from '../src/channel.mjs';
import { clientIp, edgeIp } from '../src/collect.mjs';
import { ROOT } from '../src/config.mjs';
import { Geo } from '../src/geo.mjs';
import { cleanIp } from '../src/ip.mjs';
import { PROVINCES, aliases, byCode, city, isDomesticCity, normalize, placeName, province, upgradePlace } from '../src/places.mjs';
import { Report } from '../src/report.mjs';
import { upgradePlaces } from '../src/upgrade.mjs';
import { assert, bare, core, serve, UA, until } from './helper.mjs';

const geo = new Geo('/nonexistent'), TW = '中国台湾省', HK = '中国香港特别行政区', MO = '中国澳门特别行政区', bad = /(?<!中国)(台湾|香港|澳门)/;
const env = place => () => ({ ...classify({ ref: '', query: '', domains: ['shop.example'], app: '' }), ...place, browser: 'Chrome', os: 'Windows', device: '电脑', screen: '', lang: '简体中文' });
const report = (a, name, q = '') => new Report(a.store, a.catalog, a.engine.byPid.get('site1'), new URLSearchParams('r=30d&_geo=1' + q), Date.now(), name)[name]();

test('台湾识别为中国台湾省，香港、澳门识别为中国的特别行政区，不会出现在国外', () => {
  assert.equal(PROVINCES.size, 34); for (const x of [TW, HK, MO]) assert.ok(PROVINCES.has(x)); for (const x of ['台湾', '台湾省', '中国台湾', '中国台湾省']) assert.equal(province(x), TW);
  for (const [ip, region] of [['168.95.1.1', TW], ['203.198.7.66', HK], ['202.175.3.8', MO]]) { const r = geo.lookup(ip); assert.equal(r.country, '中国', ip); assert.equal(r.region, region, ip); assert.doesNotMatch(placeName(r), bad); assert.equal(placeName(r, true), region); }
  for (const [cc, tz, region] of [['TW', 'Asia/Taipei', TW], ['HK', 'Asia/Hong_Kong', HK], ['MO', 'Asia/Macau', MO]]) for (const r of [geo.lookup('2001:db8::1', cc), geo.lookup('', '', tz), geo.lookup('2001:db8::2', 'XX', tz), byCode(cc.toLowerCase())]) { assert.equal(r.country, '中国'); assert.equal(r.region, region); }
  assert.deepEqual(normalize('CN', '台湾省', '台北市'), { country: '中国', region: TW, city: '台北市' }); assert.equal(placeName(normalize('CN', '台湾省', '台北市')), '中国台湾省 台北市'); for (const c of ['台北市', '高雄市', '花莲县', '中国香港', '中国澳门']) assert.ok(isDomesticCity(c), c);
});

test('IP 识别：省份与城市使用规范名称，自治州、盟、地区写全', () => {
  for (const [ip, region, c] of [['114.114.114.114', '江苏省', '南京市'], ['223.5.5.5', '浙江省', '杭州市'], ['202.96.134.133', '广东省', '深圳市'], ['202.96.209.5', '上海市', '上海市'], ['202.106.0.20', '北京市', '北京市']]) assert.deepEqual(geo.lookup(ip), { country: '中国', region, city: c }, ip);
  for (const [a, b] of [['广州', '广州市'], ['苏州市', '苏州市'], ['延边', '延边州'], ['恩施州', '恩施州'], ['大兴安岭', '大兴安岭地区'], ['锡林郭勒盟', '锡林郭勒盟'], ['新竹', '新竹市'], ['新竹县', '新竹县'], ['喀什地区', '喀什地区'], ['', '']]) { assert.equal(city(a), b); assert.equal(city(b), b); }
  assert.equal(city('海南', '青海省'), '海南州'); assert.equal(city('', '重庆市'), '重庆市'); assert.equal(province('广西'), '广西壮族自治区'); assert.equal(province('加利福尼亚州'), ''); assert.equal(placeName({ country: '中国', region: '北京市', city: '北京市' }), '北京市'); assert.equal(placeName({ country: '中国' }), '中国'); assert.equal(placeName({}), '');
});

test('IP 识别：国外名称固定为中文，同名城市分属各自国家', () => {
  assert.deepEqual(normalize('US', 'California', 'Los Angeles'), { country: '美国', region: '美国·加利福尼亚州', city: '美国·洛杉矶' }); assert.notEqual(normalize('GB', 'England', 'London').city, normalize('CA', 'Ontario', 'London').city); assert.equal(normalize('SG', 'Singapore', 'Singapore').city, '新加坡'); assert.equal(normalize('US', '', 'Nowhere Town').city, '美国·Nowhere Town');
  for (const [cc, n] of [['AE', '阿联酋'], ['PS', '巴勒斯坦'], ['KR', '韩国'], ['CD', '刚果（金）'], ['GB', '英国']]) assert.equal(byCode(cc).country, n); for (const x of ['XX', 'T1', '', 'DD', null]) assert.equal(byCode(x), null); assert.equal(geo.lookup('8.8.8.8').country, '美国'); assert.equal(placeName(normalize('US', 'California', 'Los Angeles')), '美国 洛杉矶');
  const J = f => JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', f), 'utf8')), names = J('geo-names.json'), tz = J('tz.json'); assert.doesNotMatch(JSON.stringify(names), /台湾|香港|澳门/); for (const [z, cc] of Object.entries(tz)) assert.ok(byCode(cc), `${z} 的代码 ${cc} 没有名称`);
  for (const z of Intl.supportedValuesOf('timeZone')) if (!/^(Etc|UTC|GMT)/.test(z)) assert.ok(tz[z], z); assert.equal(geo.lookup('', '', 'Europe/Berlin').country, '德国'); for (const c of Object.values(names.cities).flatMap(Object.values)) assert.ok(!isDomesticCity('美国·' + c));
});

test('访客 IP：代理头里的端口、方括号、映射地址与无效内容', () => {
  for (const [a, b] of [['1.2.3.4:5678', '1.2.3.4'], ['[2001:db8::1]:443', '2001:db8::1'], ['[2001:DB8::1]', '2001:db8::1'], ['::ffff:8.8.8.8', '8.8.8.8'], ['::ffff:808:808', '8.8.8.8'], ['fe80::1%en0', 'fe80::1'], ['"1.2.3.4"', '1.2.3.4'], ['unknown', ''], ['1.2.3', ''], ['', '']]) assert.equal(cleanIp(a), b, a);
  const q = (h, peer = '127.0.0.1') => ({ socket: { remoteAddress: peer }, headers: h }); assert.equal(clientIp(q({ 'x-forwarded-for': 'unknown, 10.0.0.8, 168.95.1.1:8080, 127.0.0.1' })), '168.95.1.1'); assert.equal(clientIp(q({ 'x-forwarded-for': '[2001:b000::1]:9000' })), '2001:b000::1');
  assert.equal(clientIp(q({ 'cf-connecting-ip': '202.175.3.8', 'x-forwarded-for': '8.8.8.8' })), '202.175.3.8'); assert.equal(clientIp(q({ 'x-forwarded-for': '8.8.8.8' }, '114.114.114.114')), '114.114.114.114'); assert.equal(edgeIp(q({ 'x-forwarded-for': '8.8.8.8, 114.114.114.114' })), '114.114.114.114');
});

test('上报到报表：每个页面都显示中国台湾省，国内国外分开列出，简称也能筛选', async t => {
  const a = await serve(t), send = (ip, i) => a.c.send({ s: 'site1', t: 'v', u: 'https://shop.example/', n: '首页', i: 'p' + i, w: '1920x1080', l: 'zh-CN', z: 'Asia/Shanghai' }, { 'x-forwarded-for': ip, origin: 'https://shop.example' });
  const ips = ['168.95.1.1', '203.198.7.66', '202.175.3.8', '223.5.5.5', '212.58.244.20', '8.8.8.8']; for (const [i, ip] of ips.entries()) assert.equal((await send(ip, i)).status, 204, ip);
  const au = await until(async () => { const r = await a.c.ok('r/audience?site=site1&r=today'); return r.regions.length === 4 && r; }); assert.deepEqual(au.countries.map(x => x.name).sort(), ['中国', '美国', '英国'].sort()); assert.equal(au.countries.find(x => x.name === '中国').uv, 4); assert.deepEqual(new Set(au.regions.map(x => x.name)), new Set([TW, HK, MO, '浙江省'])); assert.ok(au.abroad.every(x => !isDomesticCity(x.name))); assert.ok(au.cities.every(x => isDomesticCity(x.name))); assert.ok(au.abroad.some(x => x.name === '英国·伦敦'));
  const all = { au, ov: await a.c.ok('r/overview?site=site1&r=today'), rt: await a.c.ok('r/realtime?site=site1'), vs: await a.c.ok('r/visits?site=site1&r=today'), op: await a.c.ok('r/options?site=site1&r=today&dim=region') }; for (const k in all) { const x = JSON.stringify(all[k]); assert.match(x, /中国台湾省/, k); assert.doesNotMatch(x, bad, k); }
  const v = all.vs.rows.find(r => r.place.startsWith(TW)); assert.ok((await a.c.ok('r/visit?site=site1&id=' + v.id)).visit.place.startsWith(TW)); assert.ok(all.vs.rows.some(r => r.place === '浙江省 杭州市') && all.vs.rows.some(r => r.place === '英国 伦敦'));
  for (const f of ['region~is~台湾', 'region~is~台湾省', 'region~is~中国台湾省', 'region~has~台湾', 'city~is~杭州']) assert.equal((await a.c.ok('r/visits?site=site1&r=today&f=' + encodeURIComponent(f))).rows.length, 1, f); assert.deepEqual(aliases('region', '广西'), ['广西', '广西壮族自治区']);
});

test('旧数据升级：名称统一、合计不变，可重复执行，只剩汇总的日期也会换算', t => {
  const a = bare(t), now = Date.now(), old = [['中国', '台湾', '台北'], ['中国', '香港', ''], ['中国', '浙江', '杭州'], ['中国', '湖北', '恩施'], ['中国', '北京', ''], ['英国', 'England', 'London'], ['英国', 'England', 'London'], ['加拿大', 'Ontario', 'London'], ['阿拉伯联合酋长国', 'Dubai', 'Dubai'], ['新加坡', 'Singapore', 'Singapore'], ['', '', '']];
  old.forEach(([country, region, c], i) => { for (const d of [0, 1]) a.engine.view(a.site, { ts: now - d * 864e5 - 6e4, ip: `203.0.113.${i + 1}`, ua: UA.chrome, path: '/', env: env({ country, region, city: c }) }); }); a.engine.flush();
  const id = s => a.store.id(s), day = 20250105; for (const [dim, k] of [[7, '台湾'], [7, 'California'], [8, '杭州'], [8, 'Los Angeles'], [8, 'London'], [6, '阿拉伯联合酋长国']]) a.store.run('INSERT INTO d_dim VALUES(?,?,?,?,5,4,3,2,1,0)', a.site.id, dim, day, id(k)); a.store.run('DELETE FROM kv WHERE k=?', 'places');
  const T = () => a.store.all('SELECT dim,day,sum(pv) pv,sum(uv) uv,sum(visits) v,sum(bounces) b,sum(eng) e FROM d_dim GROUP BY 1,2 ORDER BY 1,2').map(r => Object.values(r).join()), before = T(); assert.equal(upgradePlaces(a.engine), true); assert.deepEqual(T(), before); assert.equal(upgradePlaces(a.engine), false);
  const names = (dim, d) => a.store.all('SELECT s,sum(visits) n FROM d_dim JOIN dict ON dict.id=k WHERE dim=? AND (day=?)=? GROUP BY 1', dim, day, d ? 1 : 0).map(r => r.s + r.n).sort(); assert.deepEqual(names(7, true), [TW + 3, '美国·加利福尼亚州3'].sort()); assert.deepEqual(names(8, true), ['杭州市3', '美国·洛杉矶3', '英国·伦敦3'].sort()); assert.deepEqual(names(6, true), ['阿联酋3']);
  assert.deepEqual(names(8, false), ['中国香港2', '加拿大·伦敦2', '北京市2', '台北市2', '恩施州2', '新加坡2', '杭州市2', '英国·伦敦4', '阿联酋·迪拜2'].sort()); const r = report(a, 'audience'); assert.doesNotMatch(JSON.stringify(r), bad); assert.ok(r.regions.some(x => x.name === TW));
  a.store.run('DELETE FROM kv WHERE k=?', 'places'); assert.equal(upgradePlaces(a.engine), false); assert.deepEqual(T(), before); assert.deepEqual(upgradePlace('中国', TW, '台北市'), { country: '中国', region: TW, city: '台北市' }); a.store.close(); const b = core({ dir: a.dir, offline: true, flushMs: 1e6 }); assert.equal(b.store.kv('places'), 2); b.store.close();
});

test('界面：详情统一用居中弹窗，原型使用规范地域名称', () => {
  const read = f => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8'), js = ['js/ui.js', 'js/app.js', 'js/charts.js', ...fs.readdirSync(path.join(ROOT, 'public/js/pages')).map(f => 'js/pages/' + f)].map(read).join('\n'), css = read('css/app.css'); assert.doesNotMatch(js + css, /drawer|抽屉/i); assert.match(css, /\.scrim \{[^}]*justify-content: center; align-items: center/);
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'prototype/mock.js'), 'utf8'), bad);
});

test('世界地图按需加载，省份简称与国家、地区点位覆盖报表规范名称', async t => {
  const a = await serve(t), window = { GI: {} };
  const res = await a.c.raw('/atlas.js');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /javascript/);
  vm.runInNewContext(await res.text(), { window });
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'public/js/charts.js'), 'utf8'), { window });
  const { atlas, C } = window.GI;
  assert.deepEqual(Object.keys(atlas).sort(), ['landmark', 'points', 'world']);
  for (const name of PROVINCES) {
    const short = name.replace(/^中国/, '').replace(/(特别行政区|壮族自治区|回族自治区|维吾尔自治区|自治区|省|市)$/, '');
    assert.equal(C.province(short), name);
  }
  const all = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/geo-names.json'), 'utf8')).countries;
  assert.deepEqual(new Set([...Object.keys(atlas.world), ...Object.keys(atlas.points)]), new Set(Object.values(all)));
  for (const [name, [x, y]] of Object.entries(atlas.points)) assert.ok(x >= 0 && x <= 540 && y >= 0 && y <= 330, name);
  // 相对线段跨越半幅图说明 180° 经线两侧被错误连接。
  for (const [name, d] of Object.entries(atlas.world)) {
    const deltas = [...d.matchAll(/l([^Z]+)Z/g)].flatMap(m => m[1].match(/-?\d+/g).map(Number));
    assert.ok(deltas.length && deltas.every(n => Math.abs(n) < 540 * 5 / 2), name);
  }
});

test('国内访客覆盖所有省份，按人数排序，点击省份可下钻到城市', async t => {
  const a = await serve(t);
  const h = (tag, attrs, ...children) => ({ tag, attrs, children });
  const window = { GI: { h, F: { int: String }, empty: (label, note) => ({ label, note }) } };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'public/js/charts.js'), 'utf8'), { window });
  const { placeGrid } = window.GI.C;
  let selected;
  const grid = placeGrid([{ name: '广东省', uv: 24 }, { name: '上海市', uv: 3 }], '', name => { selected = name; });
  const tiles = grid.children[0].children[0];
  assert.deepEqual(new Set(tiles.map(t => t.attrs['data-place'])), PROVINCES);
  assert.equal(tiles[0].tag, 'button');
  tiles[0].attrs.onclick({ detail: 0 });
  assert.equal(selected, '广东省');
  assert.equal(tiles[1].attrs['aria-label'], '上海市，3 位访客');
  assert.equal(tiles[2].attrs.style['--heat'], '0%');
  const cities = placeGrid([{ name: '深圳市', uv: 4 }, { name: '广州市', uv: 20 }], '');
  assert.equal(cities.children[0].children[0][0].attrs['data-place'], '广州市');
  assert.equal(placeGrid([], '未识别').note, '未识别');
  assert.equal((await a.c.api('r/audience?site=site1&r=today&province=invalid')).status, 400);
});

test('省内排行仅统计本省访问，按访客数排序并保留时间、筛选与未识别城市', t => {
  const a = bare(t), ts = Date.now() - 60000;
  const add = (i, region, city, ago = 0) => a.engine.view(a.site, {
    ts: ts - ago * 864e5, ip: '203.0.113.' + i, ua: UA.chrome, path: '/', env: env({ country: '中国', region, city })
  });
  add(1, '广东省', '广州市', 8);
  add(1, '广东省', '广州市');
  add(1, '广东省', '广州市');
  add(2, '广东省', '广州市');
  add(3, '广东省', '深圳市');
  add(4, '广东省', '');
  add(5, '浙江省', '杭州市');
  add(6, '浙江省', '广州市');
  a.engine.flush();
  const query = (f = '') => report(a, 'audience', '&province=广东省' + f);
  assert.deepEqual(query(), { cities: [{ name: '广州市', uv: 3 }, { name: '深圳市', uv: 1 }], unknown: 1, clipped: false });
  assert.deepEqual(query('&f=city~is~深圳市'), { cities: [{ name: '深圳市', uv: 1 }], unknown: 0, clipped: false });
  assert.deepEqual(query('&f=region~is~浙江省').cities, []);
  assert.deepEqual(report(a, 'audience', '&province=青海省'), { cities: [], unknown: 0, clipped: false });
  const q = new URLSearchParams('r=7d&province=广东省');
  const recent = new Report(a.store, a.catalog, a.site, q, ts, 'audience').audience();
  assert.equal(recent.cities[0].uv, 2);
  a.store.run('UPDATE d_dim SET visits=visits+1 WHERE dim=7 AND k=?', a.store.find('广东省'));
  assert.equal(query().clipped, true);
});

test('地域报表保留低流量国家和地区，超过 60 项时仍能完整绘图', t => {
  const a = bare(t), countries = Object.values(JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/geo-names.json'), 'utf8')).countries);
  const ts = Date.now() - 60000;
  countries.forEach((country, i) => a.engine.view(a.site, { ts, ip: '203.0.113.' + (i + 1), ua: UA.chrome, path: '/', env: env({ country, region: '', city: '' }) }));
  a.engine.flush();
  const rows = report(a, 'audience').countries;
  assert.deepEqual(new Set(rows.map(r => r.name)), new Set(countries));
  assert.ok(rows.every(r => r.uv === 1));
});

test('IPv6：能确认的给出省份，运营商兜底地点与整省大段上的城市不采用', () => {
  const at = (ip, cc, tz) => { const r = geo.lookup(ip, cc, tz); return [r.country, r.region, r.city].join('|'); }; assert.ok(geo.v4 && geo.v6);
  for (const [ip, want] of [
    ['2409:8a00:1::1', '中国|北京市|北京市'], ['2409:8928:1::1', '中国|浙江省|'], ['2409:8a55:1::1', '中国|广东省|'], ['2409:8934:1::1', '中国|福建省|'], // 移动按省编址；手机网段在库里没有细分，按编址识别
    ['240e:360:1::1', '中国|安徽省|'], ['240e:3b0:1::1', '中国|广东省|'], ['240e:3b0:2c01::1', '中国|广东省|深圳市'], // 电信：整省大段不给城市，兜底段按同一地址块的样本推断，窄段保留城市
    ['2408:8207:1::1', '中国||'], ['240e:388:1::1', '中国||'], ['240e:fff:1::1', '中国||'], ['2001:da8::1', '中国||'], // 没有依据的不写成北京
    ['2001:250:3c00::1', '中国|广东省|深圳市'], ['2400:3200::1', '中国|浙江省|'],
    ['2001:b000:168::1', '中国|中国台湾省|'], ['2404:c800::1', '中国|中国香港特别行政区|中国香港'], ['2001:200::1', '日本|日本·东京都|日本·东京'], ['2a02:8108::1', '德国||'],
  ]) assert.equal(at(ip), want, ip);
  assert.equal(at('2408:8207:1::1', '', 'Asia/Taipei'), '中国||'); assert.equal(at('240e:388:1::1', 'HK', 'Asia/Hong_Kong'), '中国||'); // 运营商的内地地址不按时区改成香港、台湾
  for (const x of ['fe80::1', 'fd00::1', '::1', '2001:db8::1']) { assert.equal(at(x), '||', x); assert.equal(at(x, 'JP'), '日本||', x); }
});

test('IPv6：读取结果与库文件逐段一致，只有一个库时另一类地址仍能识别国家', t => {
  const f = path.join(ROOT, 'assets/ip2region_v6.xdb'), fd = fs.openSync(f, 'r'), h = Buffer.alloc(16), st = (fs.readSync(fd, h, 0, 16, 0), h.readUInt32LE(8)), en = h.readUInt32LE(12), b = Buffer.alloc(38); let n = 0;
  for (let i = 0, N = (en - st) / 38; i <= N; i += 997) { fs.readSync(fd, b, 0, 38, st + i * 38); const w = Buffer.alloc(b.readUInt16LE(32)); fs.readSync(fd, w, 0, w.length, b.readUInt32LE(34)); for (const o of [0, 16]) { assert.equal(geo.v6.find(b.toString('hex', o, o + 16).match(/.{4}/g).join(':')).text, w.toString()); n++; } } fs.closeSync(fd); assert.ok(n > 1400);
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gi-geo-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); fs.copyFileSync(path.join(ROOT, 'assets/ip2region_v4.xdb'), path.join(d, 'ip2region_v6.xdb')); const g = new Geo(d); assert.equal(g.lookup('2409:8a00:1::1').region, '北京市'); // 放错的文件会跳过，改用自带的库
});

test('两个 IP 库的名称统一：县级地名归入地级市，拼写不同的国外名称对应同一个译名', () => {
  for (const [p, c, r, x] of [['浙江省', '瑞安市', '浙江省', '温州市'], ['四川省', '西昌市', '四川省', '凉山州'], ['江西省', 'Xinyu', '江西省', '新余市'], ['台湾省', 'Taichung County', TW, '台中市'], ['广州', '广州市', '广东省', '广州市'], ['武汉', '武汉市', '湖北省', '武汉市'], ['湖北省', 'Unknown Town', '湖北省', '']]) assert.deepEqual(normalize('CN', p, c), { country: '中国', region: r, city: x });
  for (const [cc, a, b] of [['BR', 'São Paulo', 'Sao Paulo'], ['FR', 'Île-de-France', 'Ile-de-France'], ['JP', 'Hyōgo', 'Hyogo'], ['SE', 'Skåne', 'Skåne County'], ['DE', 'Berlin', 'State of Berlin']]) { assert.equal(normalize(cc, a, '').region, normalize(cc, b, '').region, b); assert.match(normalize(cc, b, '').region, /[\u4e00-\u9fff]$/); }
  assert.deepEqual(upgradePlace('巴西', '巴西·Sao Paulo', '巴西·Nowhere'), { country: '巴西', region: '巴西·圣保罗州', city: '巴西·Nowhere' }); assert.deepEqual(upgradePlace('新加坡', '新加坡', '新加坡'), { country: '新加坡', region: '新加坡', city: '新加坡' }); // 当时没有译名的旧记录
  assert.notEqual(normalize('RU', 'Moscow', '').region, normalize('RU', 'Moscow Oblast', '').region); assert.notEqual(normalize('AR', 'Buenos Aires', '').region, normalize('AR', 'Buenos Aires F.D.', '').region);
});
