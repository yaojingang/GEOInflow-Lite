import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { assert, tmp, core, addSite, PW, Client, combined, sleep } from './helper.mjs';
import { ROOT } from '../src/config.mjs';
import { serve } from '../src/gateway.mjs';
import { digest, signed, endpoint } from '../src/release.mjs';

function artifact(id, modify) {
  const files={};
  for(const name of ['package.json','geoinflow.mjs',...['public','integrations','src','assets'].flatMap(d=>
    fs.readdirSync(path.join(ROOT,d),{recursive:true}).map(s=>d+'/'+s))]){
    const f=path.join(ROOT,name);
    if (!fs.statSync(f).isFile() || name.includes('.DS_Store')) continue;
    files[name]=name.endsWith('.xdb')?digest(fs.readFileSync(f)):fs.readFileSync(f).toString('base64');
  }
  modify(files);
  return zlib.gzipSync(JSON.stringify({commit:id.repeat(40),files}));
}
test('热发布保留会话和日志偏移，切换期间无丢失及重放，坏版本自动恢复',async t=>{
  const dir=tmp(t), store=tmp(t);
  const a=core({dir,offline:true,flushMs:1000});
  await a.auth.setPassword(PW);
  addSite(a,{domain:'shop.example'});
  a.store.close();
  const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');
  const gateway=await serve({host:'127.0.0.1',port:0,dir},{store,publicKey:publicKey.export({type:'spki',format:'der'}).toString('base64')});
  t.after(()=>gateway.close());
  const c=new Client(gateway.port);
  await c.ok('login','POST',{password:PW});
  const post=async(op,body=Buffer.alloc(0))=>{
    const state=await (await c.raw(endpoint)).json(), hash=digest(body);
    const sig=crypto.sign(null,signed(op,state.nonce,state.current,hash),privateKey);
    return ()=>c.raw(endpoint,{method:'POST',headers:{'x-gi-operation':op,'x-gi-signature':sig.toString('base64'),'x-gi-hash':hash},body});
  };
  assert.equal((await c.raw(endpoint,{method:'POST',body:'unsigned'})).status,403);
  const log=Buffer.from(combined(Date.now()-3000)+'\n'), uri='/log?k=gi_key_site1&n=online&i=1';
  assert.equal(await (await c.raw(uri+'&o=0',{method:'POST',body:log})).text(),String(log.length));
  const previous=(await (await c.raw('/')).text()).match(/app\.[\w-]+\.js/)[0];
  const send=await post('deploy',artifact('a',f=>{
    f['public/js/app.js']=Buffer.from(Buffer.from(f['public/js/app.js'],'base64')+'\nwindow.releaseProbe=true;').toString('base64');
  }));
  const statuses=[],events=[];
  let running=true;
  const traffic=(async()=>{
    while(running) {
      const r=await c.raw('/healthz'); statuses.push([r.status,await r.text()]);
      await sleep(10);
    }
  })();
  await c.send({t:'v',s:'site1',u:'https://shop.example/started',i:'before'});
  const result=send();
  for(let i=0;i<25;i++) {
    const r=await c.send({t:'v',s:'site1',u:'https://shop.example/p'+i,i:String(i)});
    events.push(r.headers.get('x-gi')); await sleep(22);
  }
  const fresh=await result;
  running=false;await traffic;
  assert.equal(fresh.status,200);
  assert.ok(statuses.length>5 && statuses.every(([n,v])=>n===200 && v==='ok'));
  assert.ok(events.every(x=>x==='ok'));
  assert.equal((await c.ok('r/overview?site=site1')).kpi.pv.v,26);
  await c.send({t:'g',s:'site1',u:'https://shop.example/started',i:'before',e:1,c:60});
  const page=(await c.ok('r/visits?site=site1')).rows[0];
  assert.equal(page.eng,1);
  assert.equal((await c.raw('/'+previous)).status,200);
  assert.ok(!(await (await c.raw('/')).text()).includes(previous));
  assert.equal((await send()).status,403);
  assert.equal(await (await c.raw(uri)).text(),String(log.length));
  await c.raw(uri+'&o=0',{method:'POST',body:log});
  assert.equal((await c.ok('r/crawlers?site=site1')).kpi.hits.v,1);
  const bad=await post('deploy',artifact('b',f=>{f['public/js/app.js']=Buffer.from('let = ;').toString('base64');}));
  assert.equal((await bad()).status,409);
  const broken=await post('deploy',artifact('c',f=>{
    f['src/app.mjs']=Buffer.from(Buffer.from(f['src/app.mjs'],'base64').toString().replace('const unlock = lock(cfg.dir);','if (!cfg.offline) throw Error("probe failure"); const unlock = lock(cfg.dir);')).toString('base64');
  }));
  assert.equal((await broken()).status,409);
  assert.equal(gateway.status().current,'a'.repeat(40));
  assert.equal((await c.ok('me')).user,'admin');
  const back=await (await post('rollback'))();
  assert.equal((await back.json()).current,'base');
  assert.equal((await c.ok('r/overview?site=site1')).kpi.pv.v,26);
  assert.equal((await c.ok('r/crawlers?site=site1')).kpi.hits.v,1);
  assert.equal(fs.existsSync(path.join(store,'active.json')),true);
});
