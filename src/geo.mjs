// IP → 国家 / 省份 / 城市。使用 ip2region xdb；只在内存中用 IP，不落库
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { ROOT, warn } from './config.mjs';
import { ipBytes } from './ip.mjs';
import { MAINLAND, V6Rules } from './ipv6.mjs';
import { CHINA, byCode, normalize } from './places.mjs';
import { LRU } from './util.mjs';

const TZ = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/tz.json'), 'utf8')), val = x => x && x !== '0' ? x : '';
const EMPTY = { country: '', region: '', city: '' };

/** ip2region xdb 文件，IPv4 与 IPv6 各一个 */
class Xdb {
  constructor(file, six) {
    this.fd = fs.openSync(file, 'r'); const h = this.read(0, 256); if (h.readUInt16LE(0) !== 3 || h.readUInt16LE(2) !== 1 || (h.readUInt16LE(16) === 6) !== six) { fs.closeSync(this.fd); throw new Error('文件版本不受支持'); }
    this.six = six; this.z = six ? 38 : 14; this.vec = this.read(256, 256 * 256 * 8); this.idx = new LRU(2000);
  }
  read(p, n) { const b = Buffer.alloc(n); fs.readSync(this.fd, b, 0, n, p); return b; }
  row(b, q) { const { z } = this, r = { text: this.read(b.readUInt32LE(q + z - 4), b.readUInt16LE(q + z - 6)).toString(), s: 0, w: 0 }; if (this.six) { r.s = b.readUInt32BE(q + 2); r.w = b.readUInt32BE(q + 18) - r.s + 1; } return r; } // s、w：段在 /16 内的起点与宽度，以 /48 为单位
  /** 一个 /16 内的全部记录 */
  rows(head) { const s = this.vec.readUInt32LE(head * 8), e = this.vec.readUInt32LE(head * 8 + 4), b = this.read(s, e - s), l = []; for (let q = 0; q < b.length; q += this.z) l.push(this.row(b, q)); return l; }
  find(ip) {
    const { z, six } = this, k = ipBytes(ip), n = six ? 0 : k.readUInt32BE(0), o = k.readUInt16BE(0) * 8, s = this.vec.readUInt32LE(o), e = this.vec.readUInt32LE(o + 4); if (!s) return null;
    const cmp = six ? (b, q) => k.compare(b, q, q + 16) < 0 ? -1 : k.compare(b, q + 16, q + 32) > 0 ? 1 : 0 : (b, q) => n < b.readUInt32LE(q) ? -1 : n > b.readUInt32LE(q + 4) ? 1 : 0;
    let l = 0, h = (e - s) / z - 1, at = 0, b;
    if (six) { while (h - l >= 100) { const m = l + h >> 1, c = cmp(this.read(s + m * z, z), 0); if (!c) l = h = m; else if (c < 0) h = m - 1; else l = m + 1; } if (l > h) return null; at = l; b = this.read(s + l * z, (h - l + 1) * z); } // IPv6 一个 /16 的索引可达 7 MB，先在文件里缩小到 4 KB 以内
    else if (!(b = this.idx.get(s))) this.idx.set(s, b = this.read(s, e - s)); // IPv4 一个 /16 的索引块整段读入
    while (l <= h) { const m = l + h >> 1, q = (m - at) * z, c = cmp(b, q); if (!c) return this.row(b, q); if (c < 0) h = m - 1; else l = m + 1; }
    return null;
  }
}

export class Geo {
  constructor(dir) {
    this.cache = new LRU(20000);
    for (const [k, six] of [['v4', false], ['v6', true]]) {
      const f = [path.join(dir, `ip2region_${k}.xdb`), path.join(ROOT, `assets/ip2region_${k}.xdb`)].filter(x => fs.existsSync(x)); this[k] = null;
      for (const x of f) try { const db = new Xdb(x, six); if (six) this.rules = new V6Rules(db); this[k] = db; break; } catch (e) { warn(`IP 地域库不可用：${x}，${e.message}`); }
    }
    this.region = !!(this.v4 || this.v6);
  }
  /** cc：反向代理给出的国家代码；tz：浏览器时区。IP 库没有结果时使用；IP 库只知道是中国、不知道省份时，用来补上香港、澳门、台湾 */
  lookup(ip, cc, tz) {
    const four = net.isIPv4(ip || ''), db = four ? this.v4 : net.isIPv6(ip || '') ? this.v6 : null;
    if (db) {
      let r = this.cache.get(ip);
      if (r === undefined) { const f = db.find(ip), p = f ? f.text.split('|') : []; if (f && !four) { const k = ipBytes(ip); r = this.rules.place(f.text, k.readUInt16BE(0), k.readUInt32BE(2), f.w); } else r = p.length >= 5 && val(p[4]) ? normalize(p[4], val(p[1]), val(p[2])) : null; this.cache.set(ip, r?.country ? r : r = null); }
      if (r && r.country === CHINA && !r.region && r !== MAINLAND) { const b = [byCode(cc), byCode(TZ[tz])].find(x => x?.country === CHINA && x.region); if (b) return b; }
      if (r) return r;
    }
    return byCode(cc) || byCode(TZ[tz]) || EMPTY;
  }
}
