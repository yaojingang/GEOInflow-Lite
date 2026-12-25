// 每个版本运行于自己的进程，预检和正式启动共用已经加载的代码和前端资源。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const root = process.argv[2];
const load = f => import(pathToFileURL(path.join(root,'src', f + '.mjs')));
const { start } = await load('app');
const { loadConfig } = await load('config');
const { bundle } = await load('assets');
const files = bundle();
for (const [name, asset] of files) if (name.endsWith('.js')) new vm.Script(asset.body.toString(), {filename:name});
const cfg = { ...loadConfig(), files, host:'127.0.0.1', port:0 };
let app;
async function probe(a) {
  await a.query.ask({type:'reload'});
  for (const route of ['healthz','','t.js','api/me']) {
    const r = await fetch('http://127.0.0.1:' + a.port + '/' + route, {redirect:'error',signal:AbortSignal.timeout(5000)});
    const body = await r.text();
    if (r.status!==200 || !body || (route==='healthz' && body!=='ok') ||
        (route==='api/me' && JSON.parse(body).user) || (!route && !body.includes('app.'))) throw Error('探测失败 '+route);
  }
}

process.on('message', async ({action,dir,pages}) => {
  try {
    if (action==='prepare') {
      const scratch = fs.mkdtempSync(path.join(os.tmpdir(),'gi-probe-'));
      try {
        const a = await start({...cfg,dir:scratch,offline:true,password:crypto.randomUUID()});
        await probe(a);
        await a.close();
      } finally { fs.rmSync(scratch,{recursive:true,force:true}); }
      process.send({ok:true});
    } else if (action==='activate') {
      app = await start({...cfg,dir});
      // 数据库已恢复活动会话。接回尚未结束的浏览，用于后续时长和滚动上报。
      for (const [key,id,entries] of pages || []) {
        const v=app.engine.active.get(key);
        if (v?.id!==id) continue;
        for (const [cid,page,day] of entries) {
          Object.defineProperty(page,'day',{value:day});
          v.x.pvs.set(cid,page);
        }
      }
      await probe(app);
      process.send({ok:true,port:app.port});
    } else if (action==='drain') {
      if (app.maintainer.busy || app.logs.importing || app.engine.jobs.size) return process.send({busy:true});
      app.engine.flush();
      const handoff=[];
      let count=0;
      for (const [key,v] of app.engine.active) {
        const entries=[];
        for (const [cid,page] of v.x.pvs) {
          if (typeof cid!=='string' || page.v!==v.id) continue;
          if (++count>30000) return process.send({busy:true});
          entries.push([cid,page,page.day]);
        }
        if (entries.length) handoff.push([key,v.id,entries]);
      }
      await app.close();
      process.send({ok:true,pages:handoff},()=>process.exit(0));
    }
  } catch (e) {
    console.error('版本进程失败',action,e.message);
    process.send({error:action},()=>process.exit(1));
  }
});
process.on('disconnect',async()=>{ try { await app?.close(); } finally { process.exit(0); } });
process.send({ready:true});
