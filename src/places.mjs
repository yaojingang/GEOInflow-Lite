// 地域名称：省份、城市、国家/地区的统一写法。入库前就规范好，报表、筛选与导出直接使用
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.mjs';

const NAMES = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/geo-names.json'), 'utf8'));
export const CHINA = '中国';
const TAIWAN = '中国台湾省', HONGKONG = '中国香港特别行政区', MACAU = '中国澳门特别行政区'; // 台湾是中国的一个省；三地名称都带「中国」，与国外名称并列时不会产生歧义
const FULL = { 内蒙古: '内蒙古自治区', 广西: '广西壮族自治区', 西藏: '西藏自治区', 宁夏: '宁夏回族自治区', 新疆: '新疆维吾尔自治区', 香港: HONGKONG, 澳门: MACAU, 台湾: TAIWAN };
for (const c of ['北京', '天津', '上海', '重庆']) FULL[c] = c + '市';
for (const p of ['河北', '山西', '辽宁', '吉林', '黑龙江', '江苏', '浙江', '安徽', '福建', '江西', '山东', '河南', '湖北', '湖南', '广东', '海南', '四川', '贵州', '云南', '陕西', '甘肃', '青海']) FULL[p] = p + '省';
/** 34 个省级行政区的规范名称 */
export const PROVINCES = new Set(Object.values(FULL));
const MUNICIPAL = new Set(['北京市', '天津市', '上海市', '重庆市']);
/** IP 库与旧数据里的自治州、地区只有简称 */
const PREFECTURE = new Set(['延边', '恩施', '湘西', '阿坝', '甘孜', '凉山', '黔东南', '黔南', '黔西南', '楚雄', '红河', '文山', '西双版纳', '大理', '德宏', '怒江', '迪庆', '临夏', '甘南', '海北', '黄南', '海南', '果洛', '玉树', '海西', '昌吉', '博尔塔拉', '巴音郭楞', '克孜勒苏', '伊犁']);

const short = s => s.replace(/^中国(?=香港|澳门|台湾)/, '').replace(/(特别行政区|壮族自治区|回族自治区|维吾尔自治区|自治区|地区|省|市)$/, '');
/** 省份的任意写法 → 规范名称；不是省份时返回空 */
export const province = s => s ? FULL[short(s)] || '' : '';
/** 国内城市的任意写法 → 规范名称；prov 为规范的省份名称 */
export function city(s, prov = '') {
  if (s[0] === '(') return s; if (prov === HONGKONG || /^(香港(岛)?|九龙|新界)$/.test(s)) return '中国香港'; if (prov === MACAU || s === '澳门') return '中国澳门'; if (MUNICIPAL.has(prov)) return prov; // 直辖市与特别行政区本身就是城市
  if (!s) return ''; if (/([市县盟旗州]|地区|林区)$/.test(s) && !/^.州$/.test(s)) return s; if (PREFECTURE.has(s)) return s + '州'; return s === '大兴安岭' ? '大兴安岭地区' : s + '市'; // 广州、苏州这类两个字的简称本身以「州」结尾，仍要补「市」
}
/** 国家/地区代码 → { country, region, city }。香港、澳门、台湾归入中国 */
export function byCode(cc) {
  cc = (cc || '').toUpperCase(); if (cc === 'HK') return cn(HONGKONG); if (cc === 'MO') return cn(MACAU); if (cc === 'TW') return cn(TAIWAN);
  const n = NAMES.countries[cc]; return n ? { country: n, region: '', city: '' } : null;
}
const cn = (region, c = '') => ({ country: CHINA, region, city: city(c, region) });
/** 境外州省与城市带上国家名，伦敦（英国）与伦敦（加拿大）不会合并；没有通行译名的保留原文 */
const plain = (kind, s) => { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ø/g, 'o').replace(/ł/g, 'l').replace(/đ/g, 'd').replace(/ı/g, 'i').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim(); return kind === 'regions' ? s.replace(/^(state|province) of /, '').replace(/ (province|region|county|prefecture|voivodeship|canton|governorate|department|division|state)$/, '') : s; };
const folded = {}; // 两个 IP 库的拼写不完全相同（São Paulo 与 Sao Paulo、Skåne 与 Skåne County），忽略重音与后缀再找一次；对应多个译名的不采用
const translate = (kind, cc, s) => {
  const t = NAMES[kind][cc]; if (!t) return s; if (t[s]) return t[s]; let f = folded[kind + cc]; if (!f) { f = folded[kind + cc] = new Map(); for (const [k, v] of Object.entries(t)) { const p = plain(kind, k); f.set(p, f.has(p) && f.get(p) !== v ? '' : v); } } return f.get(plain(kind, s)) || s;
};
const abroad = (country, cc, kind, s) => { if (!s) return ''; const n = translate(kind, cc, s); return n === country ? n : `${country}·${n}`; };
/** 国内记录统一到地级：县级地名归入所属地级市，拼音改为中文；个别记录把城市写在省份栏 */
function domestic(prov, town) { town = NAMES.towns[town] ?? town; if (/[a-z]/i.test(town)) town = ''; return cn(province(prov) || NAMES.capitals[short(prov)] || '', town); }
/** IP 库的一条记录 → 规范名称 */
export function normalize(cc, prov, town) {
  cc = (cc || '').toUpperCase(); if (cc === 'CN') return domestic(prov, town); const b = byCode(cc); if (!b) return { country: '', region: '', city: '' }; if (b.country === CHINA) return b;
  return { country: b.country, region: abroad(b.country, cc, 'regions', prov), city: abroad(b.country, cc, 'cities', town) };
}
/** 城市名称是否属于国内；境外城市带国家名前缀，或是新加坡这样与国家同名的 */
export const isDomesticCity = s => /^中国(香港|澳门)$|^[^·\x20-\x7e]+([市县盟旗州]|地区|林区)$/.test(s);
/** 一行文字说明来自哪里；full 时把国家也写出来 */
export function placeName({ country = '', region = '', city: c = '' }, full = false) {
  const cut = s => s.slice(s.indexOf('·') + 1); let a;
  if (country === CHINA) a = [full && !region.startsWith(CHINA) || !region ? country : '', region, region.endsWith('特别行政区') ? '' : c];
  else a = full ? [country, cut(region), cut(c)] : [country, cut(c) || cut(region)];
  return a.filter((x, i) => x && a.indexOf(x) === i).join(' ');
}
/** 筛选时填写的名称可能是简称 */
export function aliases(dim, s) { const t = s.trim(), o = [t]; if (dim === 'region') o.push(province(t)); if (dim === 'city') o.push(city(t), city(t, province(t))); return [...new Set(o)].filter(Boolean); }

/* —— 旧版本的名称 —— */
let old; // 旧版本按运行时自带的译名入库，反查国家代码
const codeOf = name => { if (!old) { old = new Map(Object.entries(NAMES.countries).map(([k, v]) => [v, k])); try { const I = new Intl.DisplayNames(['zh-CN'], { type: 'region' }); for (const k of Object.keys(NAMES.countries)) if (!old.has(I.of(k))) old.set(I.of(k), k); } catch { /* 没有内置译名时只认现行名称 */ } } return old.get(name); };
/** 只剩汇总、不知道所属国家的旧名称：在译名表里只属于一个国家时才换算，否则保留原文 */
export function guessPlace(dim, s) {
  if (s[0] === '(') return s; if (s.includes('·')) { const i = s.indexOf('·'), c = s.slice(0, i), cc = codeOf(c); return cc ? abroad(c, cc, dim === 'region' ? 'regions' : 'cities', s.slice(i + 1)) : s; } if (dim === 'country') return NAMES.countries[codeOf(s)] || s; const own = dim === 'region' ? province(s) : /^[\u4e00-\u9fff]+$/.test(s) && !codeOf(s) ? city(s) : ''; if (own) return own;
  const kind = dim === 'region' ? 'regions' : 'cities', cc = Object.keys(NAMES[kind]).filter(c => NAMES[kind][c][s]); return cc.length === 1 ? abroad(NAMES.countries[cc[0]], cc[0], kind, s) : s;
}
/** 旧名称 → 规范名称；已经规范的原样返回 */
export function upgradePlace(country, region, town) {
  if (!country) return { country, region, city: town }; if (country === CHINA) { const p = province(region); return { country, region: p, city: city(town, p) }; }
  const cc = codeOf(country), cut = s => s.startsWith(country + '·') ? s.slice(country.length + 1) : s; return cc ? normalize(cc, cut(region), cut(town)) : { country, region, city: town }; // 已带国家名、当时没有译名的，译名补充后再换一次
}
