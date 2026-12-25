import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { ROOT } from './config.mjs';

export const endpoint = '/_gi/release';
export const digest = data => crypto.createHash('sha256').update(data).digest('hex');
export const signed = (op, nonce, current, hash) => Buffer.from(['GEOInflow/1', op, nonce, current, hash].join('\n'));
export const maxSize = 5 * 1024 * 1024;
const shared = ['assets/ip2region_v4.xdb','assets/ip2region_v6.xdb'];
const fixed = ['src/gateway.mjs','src/runner.mjs','src/release.mjs','src/db.mjs'];
const allowed = name => /^(?:geoinflow\.mjs|package\.json|LICENSE|THIRD_PARTY\.md|src\/[\w-]+\.mjs|(?:public|integrations|assets)\/(?:[\w-]+\/)*[\w.-]+\.(?:js|sh|css|php|json|svg|xdb))$/.test(name);
const check = (ok, reason) => { if (!ok) throw new Error(reason); };

// 只封装 Git 已跟踪的运行文件。固定入口和数据库结构变更要单独升级。
export function build(root = ROOT) {
  const git = (...a) => execFileSync('git',a,{cwd:root,encoding:'utf8'}).trim();
  const commit = git('rev-parse','HEAD');
  const files = {};
  for (const name of git('ls-tree','-r','--name-only',commit,'--','src','public','assets','integrations','geoinflow.mjs','package.json','LICENSE','THIRD_PARTY.md').split('\n')) {
    check(allowed(name), '未列入运行文件白名单 ' + name);
    const data = execFileSync('git',['show',commit+':'+name],{cwd:root,maxBuffer:64*1024*1024});
    files[name] = shared.includes(name) ? digest(data) : data.toString('base64');
  }
  const body = zlib.gzipSync(JSON.stringify({commit,files}));
  check(body.length <= maxSize, '发布包过大');
  return {commit, body, hash:digest(body), count:Object.keys(files).length};
}

export function stage(body, store, root = ROOT) {
  const { commit,files } = JSON.parse(zlib.gunzipSync(body,{maxOutputLength:20*1024*1024}));
  check(/^[0-9a-f]{40,64}$/.test(commit) && files && typeof files==='object','版本信息无效');
  const dest = path.join(store,commit);
  const tmp = fs.mkdtempSync(path.join(store,'incoming-'));
  try {
    for (const [name, value] of Object.entries(files)) {
      check(allowed(name) && typeof value === 'string', '不允许的运行路径');
      const f = path.join(tmp,name), src = path.join(root,name);
      fs.mkdirSync(path.dirname(f),{recursive:true});
      if (shared.includes(name)) {
        check(value===digest(fs.readFileSync(src)), '地域库有变化，需要更新基础镜像');
        fs.symlinkSync(src, f);
      } else {
        const b = Buffer.from(value,'base64');
        if (fixed.includes(name)) check(b.equals(fs.readFileSync(src)), '固定入口或数据库有变化，需要先升级基础版本');
        fs.writeFileSync(f,b,{flag:'wx',mode:0o600});
      }
    }
    for (const f of [...shared,...fixed,'src/app.mjs','package.json','geoinflow.mjs']) check(Object.hasOwn(files,f),'缺少运行文件 '+f);
    fs.writeFileSync(path.join(tmp,'.sha256'),digest(body));
    if (fs.existsSync(dest)) {
      check(fs.readFileSync(path.join(dest,'.sha256'),'utf8')===digest(body),'同版本的发布内容不一致');
    } else fs.renameSync(tmp,dest);
    return commit;
  } finally { fs.rmSync(tmp,{recursive:true,force:true}); }
}

export async function release(op,o) {
  if (op==='keygen') {
    check(o.out, '需要 --out 私钥文件路径');
    const pair = crypto.generateKeyPairSync('ed25519');
    fs.writeFileSync(o.out,pair.privateKey.export({type:'pkcs8',format:'pem'}),{mode:0o600,flag:'wx'});
    return {publicKey:pair.publicKey.export({format:'der',type:'spki'}).toString('base64')};
  }
  check(['plan','status','deploy','rollback'].includes(op),'未知发布操作');
  if (o.out) throw new Error('仅 keygen 接受 --out');
  const { profile,privateText } = await import('./cli.mjs');
  const cfg = profile(o.profile), url = cfg.url + endpoint;
  const response = async (options = {}) => {
    const r = await fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(90000)});
    const j = await r.json().catch(()=>({}));
    check(r.ok && j.protocol===1, j.error || '热发布入口不可用，HTTP '+r.status);
    return j;
  };
  const { nonce,...state } = await response();
  if (op==='status') return state;
  const pkg = op==='rollback' ? {body:Buffer.alloc(0),commit:state.previous} : build();
  check(pkg.commit,'没有可回滚版本');
  const hash = digest(pkg.body);
  const plan = { ...state, target:pkg.commit, bytes:pkg.body.length, files:pkg.count, sha256:hash };
  if (op==='plan' || !o.apply) return {preview:true, ...plan};
  check(o.expect===state.current,'请核对 release status 并用 --expect 指定当前版本');
  check(!state.busy && typeof nonce==='string' && cfg.signingKey,'入口繁忙或未配置 signingKey');
  const signature = crypto.sign(null,signed(op,nonce,state.current,hash),privateText(cfg.signingKey));
  const result = await response({method:'POST',body:pkg.body,headers:{
    'x-gi-operation':op,'x-gi-signature':signature.toString('base64'),'x-gi-hash':hash,
  }});
  check(result.current===pkg.commit,'返回版本不一致，请重新检查状态');
  for (const [p,type] of [['/healthz','text/plain'],['/','text/html'],['/t.js','javascript']]) {
    const r = await fetch(cfg.url+p,{redirect:'error',signal:AbortSignal.timeout(10000)});
    check(r.ok && r.headers.get('content-type')?.includes(type) && (await r.text()).length, '发布后外部探测失败 '+p);
  }
  return {...result,verified:true};
}
