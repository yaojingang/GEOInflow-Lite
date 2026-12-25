// 在已配置的同一服务上登录、执行一次操作并注销。配置和认证文件仅由用户读取。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { REPORTS } from './report.mjs';
import { PROVINCES, province } from './places.mjs';

const routes = {
  me: 'GET me', sites: 'GET sites', summary: 'GET sites/summary', create: 'POST sites',
  site: 'GET sites/:site', update: 'PUT sites/:site', delete: 'DELETE sites/:site',
  clear: 'POST sites/:site/clear', install: 'GET sites/:site/install', verify: 'POST sites/:site/verify',
  wordpress: 'GET sites/:site/wordpress', sitemap: 'POST sites/:site/sitemap',
  'log-add': 'POST sites/:site/logs', 'log-stop': 'DELETE sites/:site/logs/:id', import: 'POST sites/:site/import',
  goals: 'GET sites/:site/goals', 'goal-add': 'POST sites/:site/goals',
  'goal-update': 'PUT sites/:site/goals/:id', 'goal-delete': 'DELETE sites/:site/goals/:id',
  'funnel-add': 'POST sites/:site/funnels', 'funnel-delete': 'DELETE sites/:site/funnels/:id',
  audit: 'GET audit?site=:site', 'audit-run': 'POST audit?site=:site',
  system: 'GET system', settings: 'PUT system', refresh: 'POST system/refresh-ranges',
  restore: 'POST system/restore', backup: 'GET backup',
  bots: 'GET bots', 'bot-add': 'POST bots', 'bot-delete': 'DELETE bots/:id',
  account: 'GET account', password: 'POST password', revoke: 'DELETE sessions/:id',
  'token-new': 'POST token', 'token-delete': 'DELETE token', setup: 'POST setup',
};
const reports = [...REPORTS, 'live', 'realtime'];
const fail = m => { throw new Error(m); };
export const privateText = file => {
  const st = fs.lstatSync(file);
  if (!st.isFile() || (process.platform !== 'win32' && ((st.mode & 0o077) || st.uid !== process.getuid()))) fail('请检查私有配置或凭据文件，只允许当前用户读取（0600）');
  return fs.readFileSync(file, 'utf8').trim();
};

function options(words, group) {
  const allowed = ['profile', 'apply', 'out'];
  if (group === 'admin') allowed.push('site', 'id', 'json', 'input');
  if (group === 'report') allowed.push('site', 'range', 'from', 'to', 'query', 'all', 'compare');
  if (group === 'release') allowed.push('expect');
  const o = Object.create(null);
  for (let i = 0; i < words.length; i++) {
    const k = words[i].slice(2);
    if (!words[i].startsWith('--') || !allowed.includes(k) || k in o) fail('参数无效或重复，请查看 ' + group + ' help');
    if (['apply','all'].includes(k)) o[k] = true;
    else if (words[i+1] && !words[i+1].startsWith('--')) o[k] = words[++i];
    else fail('缺少 --' + k + ' 的值');
  }
  return o;
}
export function profile(file) {
  file = path.resolve(file || process.env.GI_PROFILE || path.join(os.homedir(), '.config/geoinflow/profile.json'));
  let cfg;
  try { cfg = JSON.parse(privateText(file)); } catch { fail('请检查 --profile 私有 JSON 文件、属主和权限（0600）'); }
  const url = new URL(cfg.url);
  if (!(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname))) ||
      url.username || url.password || url.search || url.hash) fail('地址须为 HTTPS 或本机 HTTP，不能带凭据或查询参数');
  for (const k of ['passwordFile','tokenFile','signingKey']) if (cfg[k]) cfg[k] = path.resolve(path.dirname(file), cfg[k]);
  return { ...cfg, url: url.href.replace(/\/+$/, '') };
}

function reportPath(name, o, site) {
  if (!reports.includes(name)) fail('未知报表，请查看 report help');
  const q = new URLSearchParams(o.query);
  for (const key of ['site','share','r','c','from','to']) if (q.has(key)) fail('请用专用参数指定站点、时间和比较选项');
  if (name === 'audience' && q.has('province')) {
    const region = province(q.get('province').trim());
    if (!PROVINCES.has(region)) fail('请选择有效的省级行政区');
    q.set('province', region);
  }
  q.set('site', site);
  const r = o.range || (o.from || o.to ? 'custom' : '7d');
  if (!['today','yesterday','7d','30d','90d','12m','custom'].includes(r)) fail('未知时间范围');
  if (r === 'custom' || o.from || o.to) {
    const valid = s => /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
    if (r !== 'custom' || !valid(o.from) || !valid(o.to) || o.to < o.from || (Date.parse(o.to)-Date.parse(o.from)) / 864e5 > 1100) fail('请同时指定有效的 --from 和 --to 日期 YYYY-MM-DD');
    q.set('from', o.from); q.set('to', o.to);
  }
  if (o.compare && !['0','1'].includes(o.compare)) fail('--compare 仅支持 0 或 1');
  q.set('r', r); q.set('c', o.compare || '0');
  return 'r/' + name + '?' + q;
}

async function run(group, name, o, cfg, output) {
  const site = o.site ?? cfg.site, report = group === 'report';
  if (!report && !Object.hasOwn(routes, name)) fail('未知管理命令，请查看 admin help');
  const [method, uri] = report ? ['GET', reportPath(name, o, site)] : routes[name].split(' ');
  const write = method !== 'GET';
  if (report || uri.includes(':site')) {
    if (!site || !/^[\w-]+$/.test(site)) fail('请指定 --site 站点编号');
    if (write && !o.site) fail('变更须明确指定 --site');
  } else if (o.site) fail('这是全局操作，请移除 --site');
  if (uri.includes(':id') ? !/^[1-9]\d*$/.test(o.id) : o.id) fail('请检查 --id');
  if (o.all && !['hits','visits'].includes(name)) fail('--all 仅用于 hits 和 visits');
  const route = uri.replace(':site', site).replace(':id', o.id);
  if (!write && (o.input || o.json || o.apply)) fail('读取操作不接受写入参数');
  if (o.json && o.input) fail('--input 和 --json 只能选一个');
  if (['setup','password'].includes(name) && !o.input) fail('敏感内容请使用 --input 私有 JSON 文件或 -');
  let body;
  if (name === 'import') {
    if (!o.input || o.input === '-' || !fs.statSync(o.input).isFile()) fail('请用 --input 指定日志文件');
  } else if (write) {
    const sensitive = ['setup','password'].includes(name);
    const raw = o.input ? (sensitive && o.input !== '-' ? privateText(o.input) : fs.readFileSync(o.input === '-' ? 0 : o.input,'utf8')) : (o.json || '{}');
    try { body = JSON.parse(raw); } catch { fail('输入须为 JSON 对象'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) fail('输入须为 JSON 对象');
  }
  if (write && !o.apply && o.out) fail('预览时请移除 --out');
  if (write && !o.apply) return { preview: true, url: cfg.url, method, route, fields: Object.keys(body || {}), file: name === 'import' ? path.basename(o.input) : undefined };
  if (['wordpress','backup','token-new'].includes(name) && !output) fail('请用 --out 指定新的私有输出文件');
  if (cfg.tokenFile && (write || !(report || ['sites','summary'].includes(name)))) fail('只读令牌仅支持站点列表和报表');
  let cookie;
  async function request(target, verb = 'GET', data, binary = false) {
    const headers = { 'X-GI':'1', 'User-Agent':'GEOInflow-CLI', 'Content-Type':'application/json' };
    if (cookie) headers.cookie = cookie;
    if (cfg.tokenFile) headers.Authorization = 'Bearer ' + privateText(cfg.tokenFile);
    const streaming = data instanceof fs.ReadStream;
    if (streaming) headers['Content-Type'] = 'application/octet-stream';
    const r = await fetch(cfg.url + '/api/' + target, { method: verb, headers, redirect:'error',
      body: streaming ? data : JSON.stringify(data), duplex: 'half', signal: AbortSignal.timeout(streaming || binary ? 600000 : 90000) });
    if (!r.ok) {
      const msg = (await r.json().catch(() => ({}))).error;
      fail('HTTP ' + r.status + (msg ? ' ' + msg : ' 请求失败'));
    }
    if (target === 'login' || target === 'setup') {
      cookie = r.headers.getSetCookie().find(x=>x.startsWith('gi_'))?.split(';')[0];
      if (!cookie) fail('登录未取得会话');
    }
    if (binary) {
      if (!/application\/(vnd.sqlite3|zip)/.test(r.headers.get('content-type'))) fail('下载类型不符');
      for await (const chunk of r.body) await output.writeFile(chunk);
      return;
    }
    return r.json();
  }
  try {
    if (name !== 'setup' && !cfg.tokenFile) {
      if (!cfg.passwordFile) fail('配置缺少 passwordFile');
      const password = privateText(cfg.passwordFile);
      await request('login','POST',{password});
      if (name === 'password') {
        if (typeof body.next !== 'string' || body.next.trim() !== body.next || body.next.length < 8) fail('新密码至少 8 位，首尾不能有空白');
        body.old = password;
      }
    }
    const upload = name === 'import';
    const result = await request(route + (upload ? '?name='+encodeURIComponent(path.basename(o.input)) : ''), method,
      upload ? fs.createReadStream(o.input) : body, ['backup','wordpress'].includes(name));
    if (o.all) {
      const seen = new Set();
      const next = new URL(route, 'http://localhost/');
      while (result.next) {
        if (seen.has(result.next)) fail('重复的分页游标');
        seen.add(result.next); next.searchParams.set('before', result.next);
        const page = await request(next.pathname.slice(1) + next.search);
        result.rows.push(...page.rows); result.next = page.next;
      }
    }
    if (name === 'password') {
      const tmp = cfg.passwordFile + '.' + process.pid + '.new';
      fs.writeFileSync(tmp, body.next + '\n', { mode:0o600, flag:'wx' });
      fs.renameSync(tmp, cfg.passwordFile);
    }
    if (name === 'token-new') return result.token;
    if (output) return result;
    if (name === 'install') for (const k of ['key','agent','worker','php']) delete result[k];
    if (name === 'site' && result.share) result.share = true;
    return result;
  } finally {
    if (cookie) await request('logout','POST',{}).catch(() => console.error('注销未确认，请检查账户会话'));
  }
}

export async function cli([group, name, ...words]) {
  if (!name || ['-h','help','--help'].includes(name)) {
    console.log('geoinflow ' + group + ' <操作> [--profile 私有配置路径]');
    if (group === 'report') console.log(reports.join(' ') + '\n--site PID --range 7d --compare 0 --from 日期 --to 日期 --query 参数串 --all --out 文件');
    else if (group === 'release') console.log('keygen --out 私钥文件 | status | plan | deploy --expect 当前版本 --apply | rollback --expect 当前版本 --apply');
    else console.log(Object.entries(routes).map(([k,v])=>k.padEnd(16)+v).join('\n') + '\n--site PID --id 编号 --json JSON --input 文件或 - --out 新文件。变更加 --apply 执行。');
    return;
  }
  const o = options(words, group);
  if (group === 'release') {
    const { release } = await import('./release.mjs');
    console.log(JSON.stringify(await release(name, o), null, 2)); return;
  }
  const cfg = profile(o.profile);
  const out = o.out && await fs.promises.open(o.out,'wx',0o600);
  try {
    const result = await run(group,name,o,cfg,out);
    const data = typeof result === 'string' ? result : JSON.stringify(result,null,2);
    if (out) {
      if (data !== undefined) await out.writeFile(data+'\n');
      await out.sync(); console.log(JSON.stringify({file:path.resolve(o.out), bytes:(await out.stat()).size}));
    } else console.log(data);
  } catch (e) {
    if (out) await fs.promises.unlink(o.out).catch(()=>{});
    throw e;
  } finally { if (out) await out.close(); }
}
