// IPv6 地域记录的取舍。IP 库按地址段登记地点，但很多大段写的是运营商总部或随手填的城市，直接采用会让北京、广州虚高
import { CHINA, normalize } from './places.mjs';

const B32 = 0x10000, B29 = 0x80000, NARROW = 0x2000; // 段的宽度以 /48 为单位：/32、/29、/35
const CARRIERS = [0x240e, 0x2408, 0x2409]; // 电信、联通、移动
/** 移动 2409:80xx–8fxx 按省编址，xx 的分界如下；与库中 270 个细分段核对，264 个吻合。海南、青海、宁夏在库里没有单列，会计入相邻省份 */
const MOBILE = Object.entries({ 0x00: '北京', 0x02: '天津', 0x04: '河北', 0x0c: '山西', 0x10: '内蒙古', 0x14: '辽宁', 0x18: '吉林', 0x1a: '黑龙江', 0x1e: '上海', 0x20: '江苏', 0x28: '浙江', 0x30: '安徽', 0x34: '福建', 0x38: '江西', 0x3c: '山东', 0x44: '河南', 0x4c: '湖北', 0x50: '湖南', 0x54: '广东', 0x5c: '广西', 0x60: '重庆', 0x62: '四川', 0x6a: '贵州', 0x6c: '云南', 0x70: '陕西', 0x74: '甘肃', 0x7c: '新疆', 0x7e: '西藏', 0x80: '' }).map(([k, v]) => [+k, v]);
const mobile = x => { const hi = x >>> 24, lo = x >>> 16 & 255; if (hi < 0x80 || hi > 0x8f) return ''; let r = ''; for (const [k, v] of MOBILE) if (lo >= k) r = v; return r; };
const val = x => x && x !== '0' ? x : '', parse = t => { const p = t.split('|'); return p.length >= 5 && val(p[4]) ? { ...normalize(p[4], val(p[1]), val(p[2])), isp: p[3] } : null; };
const only = (region = '', town = '') => normalize('CN', region, town), mainland = r => r?.country === CHINA && r.region && !r.region.startsWith(CHINA);

/** 确定在内地、但省份无法确认。与「只知道是中国」不同，不再用时区猜测是否在香港、澳门、台湾 */
export const MAINLAND = Object.freeze(only());

/** 一家运营商：找出兜底地点，再用可信的细分段推断兜底段的省份 */
class Carrier {
  constructor(prefix, rows) {
    this.prefix = prefix; const n = new Map(), list = rows.map(r => ({ ...r, p: parse(r.text) })).filter(r => mainland(r.p)); for (const { p } of list) { const k = p.region + p.city; n.set(k, (n.get(k) || 0) + 1); }
    this.filler = [...n].sort((a, b) => b[1] - a[1])[0]?.[0]; this.votes = [new Map(), new Map()]; this.base = new Set(); // base：同一 /30 内大段上填的城市，不代表访客所在城市
    for (const r of list) if (this.trusted(r.p, r.w)) for (let x = r.s >>> 16; x <= Math.floor((r.s + r.w - 1) / B32); x++) { if (r.w > NARROW) this.base.add((x >>> 2) + r.p.region + r.p.city); for (const [i, k] of [[0, x], [1, x >>> 2]]) (this.votes[i].get(k) || this.votes[i].set(k, new Set()).get(k)).add(r.p.region); }
  }
  /** 省级地址块不会大于 /29 */
  trusted(p, w) { return !!p.region && p.region + p.city !== this.filler && w <= B29; }
  guess(x) { const a = this.votes[0].get(x >>> 16), b = a || this.votes[1].get(x >>> 18); return b?.size === 1 ? [...b][0] : ''; } // 先看同一 /32，没有样本再看同一 /30；样本不一致时不推断
  place(x, p, w) {
    const ok = this.trusted(p, w), plan = this.prefix === 0x2409 ? only(mobile(x)).region : '', region = plan || (ok ? p.region : this.guess(x));
    return !region ? MAINLAND : only(region, ok && region === p.region && w <= NARROW && !this.base.has((x >>> 18) + p.region + p.city) ? p.city : '');
  }
}

export class V6Rules {
  constructor(db) { this.carriers = new Map(CARRIERS.map(k => [k, new Carrier(k, db.rows(k))])); }
  /** head：地址的前 16 位；x：第 17–48 位；w：所在段的宽度 */
  place(text, head, x, w) {
    const p = parse(text); if (!p?.country) return null; const { isp, ...r } = p;
    if (r.country !== CHINA) return w > B32 ? { country: r.country, region: '', city: '' } : r;
    if (r.region.startsWith(CHINA)) return w < B32 ? r : only(r.region);
    const c = this.carriers.get(head); if (c) return c.place(x, r, w);
    if (w > B29 || isp.includes('教育') && r.region === '北京市') return only(); // 教育网没有细分的地址都登记在北京
    return w < B32 ? r : only(r.region);
  }
}
