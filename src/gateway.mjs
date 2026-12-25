// 固定入口只转发请求，SQLite 的写入锁始终由一个版本进程持有。
import { fork } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { ROOT } from './config.mjs';
import { endpoint, digest, signed, stage, maxSize } from './release.mjs';
import { isPrivate, cleanIp } from './ip.mjs';

const challenge = () => crypto.randomBytes(24).toString('base64url');
const valid = id => id==='base' || /^[a-f0-9]{40,64}$/.test(id);
const respond = (res,status,data) => {
  res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
  res.end(JSON.stringify({protocol:1,...data}));
};
async function until(test, ms=15000) {
  const end = Date.now()+ms;
  while (!test()) {
    if (Date.now()>=end) throw Error('等待超时');
    await sleep(15);
  }
}

function launch(root, cfg, onExit) {
  const child = fork(new URL('./runner.mjs',import.meta.url),[root],{
    cwd:root,execArgv:[],env:{...process.env,GI_DATA:cfg.dir,GI_URL:cfg.publicUrl||'',GI_OFFLINE:cfg.offline?'1':'',GI_FLUSH_MS:String(cfg.flushMs||1000)},silent:false
  });
  const ended = once(child,'exit').catch(()=>{});
  const worker = {
    ended, child,
    ask(action, pages) {
      return new Promise((resolve,reject)=>{
        const timer = setTimeout(()=>done(null,Error('版本进程超时')),20000);
        const exit = () => done(null,Error('版本进程提前退出'));
        function done(msg,err) {
          clearTimeout(timer);
          child.off('message',done); child.off('exit',exit); child.off('error',exit);
          if (err || msg.error) reject(err || Error('版本未通过 '+msg.error));
          else resolve(msg);
        }
        child.once('message',done); child.once('exit',exit); child.once('error',exit);
        if (action) child.send({action, dir:cfg.dir, pages},err=>{if(err) exit();});
      });
    },
    async discard() {
      if (child.exitCode===null && child.signalCode===null) child.kill('SIGKILL');
      await ended;
    },
  };
  ended.then(()=>onExit(worker));
  worker.ready = worker.ask();
  return worker;
}

export async function serve(cfg, options={}) {
  const store = path.resolve(options.store || process.env.GI_RELEASE_DIR || path.join(cfg.dir,'releases'));
  fs.mkdirSync(store,{recursive:true,mode:0o700});
  const key = options.publicKey || process.env.GI_RELEASE_PUBLIC_KEY;
  const pub = key && crypto.createPublicKey({key:Buffer.from(key,'base64'),format:'der',type:'spki'});
  if (pub && pub.asymmetricKeyType!=='ed25519') throw Error('请使用 Ed25519 发布公钥');
  const record = path.join(store,'active.json');
  let state = fs.existsSync(record) ? JSON.parse(fs.readFileSync(record)) : {current:'base',previous:null};
  if (!valid(state.current) || (state.previous && !valid(state.previous))) throw Error('版本记录无效');
  let active, switching=false, busy=false, closing=false, inFlight=0, nonce=challenge();
  const queue = new Set(), assets = new Map();
  const status = () => ({...state, busy, queued:queue.size, inFlight, ready:!!active && !switching});
  const directory = id => id==='base' ? ROOT : path.join(store,id);
  function save(next) {
    const tmp = record+'.new';
    fs.writeFileSync(tmp,JSON.stringify(next),{mode:0o600,flush:true});
    fs.renameSync(tmp,record); state = next;
  }
  function forward(req,res) {
    if (switching || !active) {
      if (queue.size>=1024) return respond(res,503,{error:'交接队列已满'});
      const item = {req,res};
      queue.add(item);
      res.once('close',()=>queue.delete(item));
      return;
    }
    const cached = assets.get(req.url.split('?')[0]);
    if (cached && ['GET','HEAD'].includes(req.method)) {
      res.writeHead(200,cached.headers); return res.end(req.method==='GET'?cached.body:undefined);
    }
    const headers = {...req.headers,connection:'close'};
    delete headers['proxy-connection']; delete headers.upgrade; delete headers['keep-alive'];
    const peer = cleanIp(req.socket.remoteAddress);
    if (!isPrivate(peer)) {
      for (const k of Object.keys(headers)) if (/^(x-forwarded-|cf-|x-real-ip)/.test(k)) delete headers[k];
      headers['x-real-ip']=peer; headers['x-forwarded-for']=peer;
    }
    inFlight++;
    const up = http.request({host:active.host||'127.0.0.1',port:active.port,method:req.method,path:req.url,headers,agent:false},
      r => {
        const h = {...r.headers}; delete h.connection; delete h['keep-alive'];
        if (!res.destroyed) { res.writeHead(r.statusCode,h); r.pipe(res); } else r.resume();
        r.on('error',()=>res.destroy());
      });
    up.once('close',()=>{inFlight--;});
    up.once('error',()=>{if (!res.headersSent) respond(res,502,{error:'上游连接失败'}); else res.destroy();});
    req.once('aborted',()=>up.destroy());
    req.on('error',()=>up.destroy());
    req.pipe(up);
  }
  function resume(worker) {
    active=worker; switching=false;
    for (const item of queue) {
      queue.delete(item);
      if (!item.res.destroyed) forward(item.req,item.res);
    }
  }
  function exited(worker) {
    if (active!==worker || switching || closing) return;
    active=null;
    // 运行期崩溃交给服务管理器按持久化版本重启，禁止重放已转发的写请求。
    console.error('活动版本退出');
    if (options.onCrash) options.onCrash(); else process.exit(1);
  }
  async function prepare(id) {
    const worker = launch(directory(id),cfg,exited);
    try {
      await worker.ready;
      await worker.ask('prepare');
      return worker;
    } catch (e) { await worker.discard(); throw e; }
  }
  async function activate(worker, pages) {
    const r = await worker.ask('activate',pages);
    if (!r.ok || !r.port) throw Error('无法取得新版本端口');
    worker.port=r.port;
    // 切换前取得的 HTML 可以继续加载旧版的带指纹资源。
    const url = 'http://127.0.0.1:'+worker.port;
    const html = await (await fetch(url+'/')).text();
    for (const [,name] of html.matchAll(/["'](app\.[\w-]+\.(?:css|js))["']/g)) {
      const asset = await fetch(url+'/'+name);
      if (!asset.ok) throw Error('资源预检失败');
      const headers = {'Content-Type':asset.headers.get('content-type'),'Cache-Control':'public, max-age=31536000, immutable','X-Content-Type-Options':'nosniff'};
      assets.set('/'+name,{headers,body:Buffer.from(await asset.arrayBuffer())});
    }
    while (assets.size>12) assets.delete(assets.keys().next().value);
    return worker;
  }
  async function switchTo(target) {
    if (target===state.current) return {unchanged:true};
    const candidate = await prepare(target);
    const old = active;
    let draining=false, pages;
    switching=true;
    const start=Date.now();
    try {
      await until(()=>inFlight===0,5000);
      draining=true;
      const answer=await old.ask('drain');
      if (answer.busy) { draining=false; throw Error('后台维护或重算中，请稍后重试'); }
      pages=answer.pages;
      await old.ended;
      await activate(candidate,pages);
      save({current:target,previous:state.current});
      const queued=queue.size;
      resume(candidate);
      return {handoffMs:Date.now()-start,heldRequests:queued};
    } catch (e) {
      await candidate.discard();
      if (!draining && old.child.connected) resume(old);
      else {
        if (old.child.connected) old.child.disconnect();
        await old.ended;
        const restore=await prepare(state.current);
        try { resume(await activate(restore,pages)); }
        catch (failure) { await restore.discard(); throw failure; }
      }
      throw e;
    }
  }
  async function control(req,res) {
    if (!pub) return respond(res,404,{error:'未启用远程发布'});
    if (req.method==='GET') return respond(res,200,{...status(),nonce});
    const op=req.headers['x-gi-operation'], hash=req.headers['x-gi-hash'];
    if (req.method!=='POST' || !['deploy','rollback'].includes(op) || !/^[a-f0-9]{64}$/.test(hash) ||
        !crypto.verify(null,signed(op,nonce,state.current,hash),pub,Buffer.from(req.headers['x-gi-signature']||'','base64')))
      return respond(res,403,{error:'发布签名无效或已使用'});
    if (busy || closing || !active) return respond(res,409,{error:'已有操作进行中'});
    busy=true; nonce=challenge();
    try {
      let size=0; const parts=[];
      for await (const block of req) {
        size+=block.length;
        if(size>maxSize) throw Error('发布包超限');
        parts.push(block);
      }
      const body=Buffer.concat(parts);
      if (digest(body)!==hash) throw Error('发布包校验失败');
      const target = op==='deploy' ? stage(body,store) : state.previous;
      if (!target) throw Error('无可回滚版本');
      const result=await switchTo(target);
      respond(res,200,{...state,...result});
    } catch(e) {
      console.error('发布未完成',e.message);
      respond(res,409,{error:'发布未完成，请核对状态和服务日志',...state});
      if (switching) { console.error('交接失败，需要恢复持久化版本'); process.exitCode=1; setImmediate(()=>process.exit(1)); }
    } finally { busy=false; }
  }

  const server=http.createServer({requestTimeout:600000,headersTimeout:20000},(req,res)=>{
    if(req.url.split('?')[0]===endpoint) return void control(req,res).catch(()=>respond(res,400,{error:'发布请求错误'}));
    forward(req,res);
  });
  async function boot() {
    const worker=await prepare(state.current);
    try { resume(await activate(worker)); }
    catch(e) { await worker.discard(); throw e; }
  }
  // 首次迁移旧服务时，只允许由服务器本地的文件控制交接。
  const marker = name=>path.join(store,'adopt-'+name);
  const legacy=process.env.GI_LEGACY;
  if (legacy && !fs.existsSync(record) && fs.existsSync(marker('legacy'))) {
    const origin=new URL(legacy);
    busy=true; active={host:origin.hostname,port:Number(origin.port)};
    const old=active;
    const timer=setInterval(async()=>{
      if(!fs.existsSync(marker('hold'))) return;
      clearInterval(timer);
      try {
        const next=await prepare(state.current);
        try {
          switching=true;
          await until(()=>inFlight===0,8000);
          fs.writeFileSync(marker('drained'),'1');
          await until(()=>fs.existsSync(marker('go')) || !fs.existsSync(marker('hold')),30000);
          if(!fs.existsSync(marker('go'))) throw Error('取消接管');
          await activate(next);
          save(state); resume(next); busy=false;
        } catch(e) { await next.discard(); throw e; }
      } catch(e) {
        fs.writeFileSync(marker('error'),'1'); console.error('接管失败',e.message);
        resume(old);
      }
    },100);
  } else await boot();
  server.listen(cfg.port,cfg.host);
  try { await once(server,'listening'); }
  catch (e) { if (active?.child) await active.ask('drain'); throw e; }
  return {port:server.address().port,status,async close(){
    closing=true;
    await until(()=>!busy || !!active?.host,85000);
    server.close();
    await until(()=>inFlight===0,30000);
    if(active?.child) {
      const a=active;
      if ((await a.ask('drain')).busy) a.child.disconnect();
      await a.ended;
    }
  }};
}
