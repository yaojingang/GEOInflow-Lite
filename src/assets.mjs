// 启动时合并前端文件、生成带指纹的地址，并预先压缩
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ROOT } from './config.mjs';
const PUB = path.join(ROOT, 'public'), read = f => fs.readFileSync(path.join(PUB, f), 'utf8'), JS = ['js/ui.js', 'js/charts.js', 'js/app.js', 'js/pages/overview.js', 'js/pages/human.js', 'js/pages/ai.js', 'js/pages/system.js'];
export const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path d="M2 15C7 15 8 5 13 5s6 7 10 7 5-3 7-3v6Z" fill="#d9541e"/><path d="M2 17h28v2c-3 0-4 8-9 8s-6-6-10-6-6 3-9 3Z" fill="#2456d6"/></svg>';
const pack = (body, type) => { const b = Buffer.from(body); return { body: b, type, gz: zlib.gzipSync(b, { level: 9 }), br: zlib.brotliCompressSync(b, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 10 } }), etag: `"${createHash('sha1').update(b).digest('base64url').slice(0, 16)}"` }; };
/** 去注释与缩进；不改动语句，避免引入压缩器 */
const slim = s => s.replace(/^\s*\/\*[\s\S]*?\*\/\s*$/gm, '').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('//')).join('\n');
export function bundle() {
  const js = pack(JS.map(f => slim(read(f))).join('\n;') + '\nGI.start();', 'text/javascript; charset=utf-8'), css = pack(read('css/app.css').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*\n\s*/g, ''), 'text/css; charset=utf-8'), h = a => a.etag.slice(1, 11);
  const files = new Map([[`app.${h(js)}.js`, js], [`app.${h(css)}.css`, css]]), [jn, cn] = [...files.keys()]; for (const f of files.values()) f.immutable = true; files.set('icon.svg', pack(ICON, 'image/svg+xml'));
  files.set('atlas.js', pack(read('js/atlas.js'), 'text/javascript; charset=utf-8'));
  files.set('', pack(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="color-scheme" content="light dark"><title>GEOInflow Lite</title><link rel="icon" href="icon.svg" type="image/svg+xml"><link rel="stylesheet" href="${cn}"></head><body><div id="app"></div><noscript>请启用 JavaScript 后查看统计后台</noscript><script src="${jn}"></script></body></html>`, 'text/html; charset=utf-8')); return files;
}
const src = read('t.js'), tc = new Map();
/** 网页脚本按站点选项生成，关闭的功能不下发对应开关 */
export function tracker(opt) { const k = `${+opt.persist}${+opt.dnt}`; let r = tc.get(k); if (!r) tc.set(k, r = pack(slim(src).replaceAll('__DNT__', opt.dnt ? '1' : '0').replaceAll('__PERSIST__', opt.persist ? '1' : '0').replace(/\s*([{}();,:?=&|<>+])\s*/g, (m, c) => c), 'text/javascript; charset=utf-8')); return r; }
