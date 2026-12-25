import fs from 'node:fs';
import test from 'node:test';
import { assert, serve } from './helper.mjs';

const config = name => fs.readFileSync(new URL('../deploy/' + name, import.meta.url), 'utf8');

test('Nginx 独立域名和子路径优先代理后台资源，避免站点静态文件正则截走脚本', () => {
  const host = config('nginx.conf'), sub = config('nginx-subpath.conf');
  assert.match(host, /location\s+\^~\s+\/\s*\{\s*proxy_pass http:\/\/127\.0\.0\.1:8931;/);
  assert.match(sub, /location\s+\^~\s+\/stats\/\s*\{\s*proxy_pass http:\/\/127\.0\.0\.1:8931\/;/);
  assert.match(sub, /proxy_set_header X-Forwarded-Prefix \/stats;/);
});

test('首页在脚本执行前已有排查提示，资源和健康检查地址跟随部署路径', async t => {
  const { c } = await serve(t, { ready: false });
  const page = await c.raw('/'), html = await page.text();
  assert.equal(page.status, 200);
  assert.equal(await (await c.raw('/index.html')).text(), html);
  assert.match(page.headers.get('content-security-policy'), /script-src 'self';/);
  const fallback = html.match(/<div id="app">([\s\S]*?)<\/div>/)?.[1];
  assert.match(fallback, /反向代理/);
  assert.match(fallback, /href="healthz"/);
  assert.match(html, /<noscript>.*启用 JavaScript/);
  for (const [ext, type] of [['js', 'text/javascript'], ['css', 'text/css']]) {
    const file = html.match(new RegExp('(?:src|href)="(app\\.[\\w-]+\\.' + ext + ')"'))?.[1];
    assert.ok(file);
    assert.ok(fallback.includes(file));
    const res = await c.raw('/' + file);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type').split(';')[0], type);
    const body = await res.text();
    assert.ok(body.length > 1000);
    if (ext === 'css') assert.match(body, /:root\s*\{[^}]*--font:/, '启动时用主题字体变量检查样式是否生效');
  }
});
