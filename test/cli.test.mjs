import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { assert, tmp, serve, combined, PW, UA } from './helper.mjs';
import { ROOT } from '../src/config.mjs';
import { REPORTS } from '../src/report.mjs';

test('CLI 用真实管理员会话查询全部报表，预览变更并安全读写文件', async t=>{
  const a = await serve(t), dir = tmp(t), profile=path.join(dir,'profile.json');
  const write=(name,text)=>{ const f=path.join(dir,name); fs.writeFileSync(f,text,{mode:0o600}); return f; };
  const pw=write('pw',PW);
  write('profile.json',JSON.stringify({url:a.c.at,passwordFile:pw,site:'site1'}));
  const run=async(...args)=>JSON.parse((await promisify(execFile)(process.execPath,[path.join(ROOT,'geoinflow.mjs'),...args,'--profile',profile],{timeout:12000})).stdout);
  const admin=(...args)=>run('admin',...args);
  const update=['update','--site','site1','--json','{"name":"修改后的站点"}'];
  assert.equal((await admin(...update)).preview,true);
  assert.equal((await admin('site')).name,'测试站');
  await admin(...update,'--apply');
  assert.equal((await admin('site')).name,'修改后的站点');
  await assert.rejects(admin('clear','--apply'),/--site/);
  await assert.rejects(admin('site','--site','../other'),/--site/);
  assert.equal((await admin('install')).key,undefined);
  const out=path.join(dir,'install.json');
  await admin('install','--out',out);
  assert.equal(JSON.parse(fs.readFileSync(out)).key,'gi_key_site1');
  assert.equal(fs.statSync(out).mode & 0o077,0);
  await assert.rejects(admin('install','--out',out),/EEXIST/);
  const logs=write('file.log',Array.from({length:105},(_,i)=>combined(Date.now()-200000+i*1000,{path:'/p/'+i})).join('\n')+'\n');
  const upload=()=>admin('import','--site','site1','--input',logs,'--apply');
  assert.equal((await upload()).bots,105);
  assert.equal((await upload()).skipped,105);
  assert.equal((await run('report','hits','--all')).rows.length,105);
  await a.c.send({u:'https://shop.example/p',t:'v',s:'site1'},{'user-agent':UA.chrome});
  const v=(await run('report','visits')).rows[0].id;
  for(const name of [...REPORTS,'live','realtime']){
    const query={visit:'id='+v,options:'dim=country',bot:'bot=1',page:'path=/p'}[name];
    assert.ok(await run('report',name,...(query?['--query',query]:[])),name);
  }
  const cities = region => run('report','audience','--query','province='+region);
  assert.deepEqual(await cities('广东'),await cities('广东省'));
  await assert.rejects(cities('无效省份'),/省级行政区/);
  await assert.rejects(run('report','hits','--query','site=x'),/专用/);
  await assert.rejects(run('report','hits','--from','2026-03-01'),/日期/);
  for (const [op,header] of [['wordpress','PK'],['backup','SQLite format 3']]) {
    const file=path.join(dir,op);
    await admin(op,'--out',file);
    assert.equal(fs.readFileSync(file).subarray(0,header.length).toString(),header);
  }
  const token=path.join(dir,'token');
  await admin('token-new','--out',token,'--apply');
  assert.match(fs.readFileSync(token,'utf8'),/^gi_/);
  write('profile.json',JSON.stringify({url:a.c.at,tokenFile:token,site:'site1'}));
  assert.equal((await run('report','hits','--all')).rows.length,105);
  await assert.rejects(admin(...update,'--apply'),/只读/);
  write('profile.json',JSON.stringify({url:a.c.at,passwordFile:pw,site:'site1'}));
  await admin('password','--input',write('new.json','{"next":"rotated-temporary-password"}'),'--apply');
  assert.equal((await admin('me')).user,'admin');
  assert.equal(a.store.all('SELECT id FROM session').length,0);
  write('profile.json',JSON.stringify({url:'http://example.com',passwordFile:pw}));
  await assert.rejects(admin('sites'),/HTTPS/);
});

test('CLI 初始化与跨站点管理、转化配置、爬虫规则和账户操作相互隔离', async t => {
  const a = await serve(t, { ready:false }), dir = tmp(t);
  const write = (name, data) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, data, {mode:0o600});
    return file;
  };
  const profile = write('profile.json', JSON.stringify({url:a.c.at,passwordFile:write('password',PW)}));
  const run = async (...args) => JSON.parse((await promisify(execFile)(process.execPath,
    [path.join(ROOT,'geoinflow.mjs'), ...args, '--profile', profile], { timeout:12000 })).stdout);
  const admin = (...args) => run('admin', ...args);
  const apply = (op, data, ...args) => admin(op, ...args, '--json', JSON.stringify(data), '--apply');
  const first = await admin('setup','--input',write('setup.json',JSON.stringify({
    code:a.auth.setupCode(),password:PW,name:'甲站',domain:'a.example',timezone:'Asia/Shanghai'
  })),'--apply');
  const {pid} = await apply('create',{name:'乙站',domain:'b.example',timezone:'Asia/Shanghai'});
  assert.notEqual(first.pid,pid);
  assert.equal((await admin('summary')).length,2);
  const site = ['--site',pid];
  await apply('goal-add',{name:'预约',type:'event',match:'book'},...site);
  const id = String((await admin('goals',...site)).goals[0].id);
  await apply('goal-update',{name:'提交',type:'event',match:'book'},...site,'--id',id);
  await apply('funnel-add',{name:'流程',steps:['/','event:book']},...site);
  const result = await run('report','goals',...site);
  assert.equal(result.goals[0].name,'提交');
  assert.equal(result.funnels[0].name,'流程');
  assert.equal((await admin('goals','--site',first.pid)).goals.length,0);
  await apply('goal-delete',{},...site,'--id',id);
  await apply('funnel-delete',{},...site,'--id',String(result.funnels[0].id));
  await apply('bot-add',{name:'SampleBot',pattern:'SampleBotTest',purpose:'other'});
  const bot = (await admin('bots')).list.find(b=>b.name==='SampleBot');
  await apply('bot-delete',{},'--id',String(bot.id));
  assert.ok(!(await admin('bots')).list.some(b=>b.id===bot.id));
  await apply('settings',{rawDays:60,autoRanges:false});
  assert.equal((await admin('system')).settings.rawDays,60);
  await a.c.ok('login','POST',{password:PW});
  const peer = (await admin('account')).sessions.find(s=>!s.current);
  await apply('revoke',{},'--id',String(peer.id));
  assert.equal((await a.c.api('sites')).status,401);
  await apply('clear',{},...site);
  await apply('delete',{},...site);
  assert.deepEqual((await admin('sites')).map(s=>s.pid),[first.pid]);
});
