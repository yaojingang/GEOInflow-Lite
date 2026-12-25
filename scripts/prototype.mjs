// 把原型合并成一个可以双击打开、直接发给别人的文件：npm run prototype
import fs from 'node:fs';
const at = new URL('../prototype/', import.meta.url), read = f => fs.readFileSync(new URL(f, at), 'utf8');
const html = read('index.html')
  .replace(/<link rel="stylesheet" href="([^"]+)">/g, (_, f) => `<style>\n${read(f)}\n</style>`)
  .replace(/<script src="([^"]+)"><\/script>/g, (_, f) => `<script>\n${read(f).replace(/<\/script/gi, '<\\/script')}\n</script>`);
fs.writeFileSync(new URL('原型-单文件.html', at), html); console.log(`已生成 prototype/原型-单文件.html，${(html.length / 1024).toFixed(0)} KB`);
