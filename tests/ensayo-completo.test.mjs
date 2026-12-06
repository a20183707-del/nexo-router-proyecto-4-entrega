import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync, mkdirSync, mkdtempSync, copyFileSync, rmSync, readdirSync, existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const repo=fileURLToPath(new URL('../',import.meta.url));
const bash=spawnSync('sh',['-c','command -v bash && command -v jq && command -v flock && command -v sha256sum'],{encoding:'utf8'});
const hasShell=bash.status===0;
const shell=bash.stdout?.split('\n')[0]??'bash';
const runner=(command,args,opts={})=>spawnSync(command,args,{encoding:'utf8',...opts});
function fixture(t) {
  const root=mkdtempSync(path.join(tmpdir(),'nexo-ensayo-v4-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const work=path.join(root,'src'),bin=path.join(root,'bin'),output=path.join(root,'out');
  mkdirSync(path.join(work,'infra'),{recursive:true});mkdirSync(bin);
  for(const filename of ['ensayo-completo.sh','paquete-ensayo.mjs','catalogo-vertex-global.json']) copyFileSync(path.join(repo,'infra',filename),path.join(work,'infra',filename));
  writeFileSync(path.join(work,'infra/lab-catalog.mjs'),"console.log('local check');");
  const fake=(n,contents)=>writeFileSync(path.join(bin,n),'#!/bin/sh\n'+contents+'\n',{mode:0o700});
  fake('docker','echo docker >> "$FAKE_CALLS"');
  fake('gcloud','echo gcloud >> "$FAKE_CALLS"; echo secret-token-test-do-not-export');
  fake('sleep','exit 0');
  const env={...process.env,PATH:bin+path.delimiter+process.env.PATH,HOME:root,XDG_STATE_HOME:path.join(root,'state'),
    FAKE_CALLS:path.join(root,'calls'),MOCK:process.execPath,STAGES:path.join(root,'stages')};
  writeFileSync(path.join(work,'infra/lab-gcp.sh'),'#!/usr/bin/env bash\nexec "$MOCK" "$(dirname "$0")/fixture.mjs" "$1"\n');
  writeFileSync(path.join(work,'infra/fixture.mjs'),`
import fs from 'node:fs';import path from 'node:path';
const stage=process.argv[2], e=process.env, state=path.join(e.XDG_STATE_HOME,'nexo-router-lab',e.GCP_PROJECT_ID,e.GCP_REGION);
fs.appendFileSync(e.STAGES,stage+'\\n');
const put=(n,obj)=>fs.writeFileSync(path.join(state,n),JSON.stringify(obj));
const svc=min=>({metadata:{name:'nexo-lab-test',annotations:{'run.googleapis.com/minScale':String(min)},labels:{nexo_owner:'PRIVATE-CONTROL'}},status:{url:'https://nexo-test.run.app',latestReadyRevisionName:'nexo-lab-test-1'},spec:{template:{spec:{containers:[{image:'digest',env:[{name:'KEY',value:'EXCLUDED-SERVICE-SECRET'}]}]}}}});
const rows=Array.from({length:6},(_,i)=>({requestId:'00000000-0000-4000-8000-00000000000'+i,selectedTier:'premium',modelId:'gemini-x',inputTokens:20,outputTokens:10,costUsd:0.00016}));
if(stage==='configure')fs.writeFileSync(path.join(state,'owner'),'PRIVATE-CONTROL');
if(stage==='build' && e.FAIL_STAGE==='build')process.exit(8);
if(stage==='deploy')put('service.json',svc(0));
if(stage==='accept'){
 fs.writeFileSync(path.join(state,'accept-attempt'),'2026-11-25T00:00:00Z');put('service-warm.json',svc(1));
 if(e.FAIL_STAGE==='accept'){put('acceptance-progress.json',{state:'in-progress',inferenceCallsAttempted:3,rounds:[{rows:rows.slice(0,1)}]});process.exit(8);}
 put('acceptance.json',{state:'passed',inferenceCallsAttempted:6,rounds:[{rows:rows.slice(0,3)},{rows:rows.slice(3)}]});
}
if(stage==='measure-scaling'){
 const prof=svc(0);prof.metadata.annotations['run.googleapis.com/maxScale']='2';prof.status.latestReadyRevisionName='nexo-lab-test-2';
 put('service-scaling.json',prof);
 const restored=svc(0);restored.metadata.annotations['run.googleapis.com/maxScale']='1';
 restored.spec.template.metadata={annotations:{'autoscaling.knative.dev/maxScale':'1'}};put('service-restored.json',restored);
 if(e.FAIL_STAGE==='scale'){put('scaling.json',{state:'unavailable',modelCalls:0});process.exit(8);}
 put('scaling.json',{state:'completed',profile:'bounded-demo',modelCalls:0,attempted:300,origin:prof.status.url,
  project:e.GCP_PROJECT_ID,region:e.GCP_REGION,service:prof.metadata.name,revision:prof.status.latestReadyRevisionName,
  monitoring:{scaleOut:e.FAIL_STAGE==='no-increase'?'no-increase-demonstrated':'observed-in-window',readErrors:[]}});
}
if(stage==='cool-if-present' && fs.existsSync(path.join(state,'service.json')))put('service-cool.json',svc(0));
if(stage==='collect-logs'){
 const count=e.FAIL_STAGE==='accept'?1:e.FAIL_STAGE==='logs'?5:6;
 put('observed-logs.json',rows.slice(0,count).map(r=>({event:'route',mode:'live',provider:'vertex',requestId:r.requestId,model:r.modelId,tier:r.selectedTier,inputTokens:r.inputTokens,outputTokens:r.outputTokens,costUsd:r.costUsd})));
}
if(stage==='verify-clean'){put('cleanup-verification.json',{verified:e.FAIL_STAGE!=='cleanup'});if(e.FAIL_STAGE==='cleanup')process.exit(5);}
`);
  const run=(...args)=>runner(shell,[path.join(work,'infra/ensayo-completo.sh'),...args],{cwd:work,env});
  const execute=(...extra)=>run('--execute','--project','prueba-nexo','--region','us-central1','--budget-usd','5','--output',output,...extra);
  const recover=()=>run('--recover','--project','prueba-nexo','--region','us-central1','--output',output);
  const archive=()=>{
    const f=path.join(output,readdirSync(output).filter(x=>x.endsWith('.tar.gz')).sort().at(-1));
    const r=runner('tar',['-xOzf',f,'./resumen.json']);assert.equal(r.status,0,r.stderr);
    const data=runner('tar',['-xOzf',f]);assert.doesNotMatch(data.stdout,/EXCLUDED-SERVICE-SECRET|secret-token-test-do-not-export|PRIVATE-CONTROL/);
    return {summary:JSON.parse(r.stdout),names:runner('tar',['tzf',f]).stdout,filename:f};
  };
  return {root,env,run,execute,recover,archive,output,steps:()=>readFileSync(env.STAGES,'utf8').trim().split('\n')};
}
test('el plan y los argumentos incompletos no consultan cuenta ni crean evidencia',{skip:!hasShell},t=>{
 const f=fixture(t);assert.equal(f.run().status,0);assert.equal(f.run('--plan').status,0);
 assert.notEqual(f.run('--execute','--project','prueba-nexo','--region','us-central1').status,0);
 assert.ok(!existsSync(f.env.FAKE_CALLS));assert.ok(!existsSync(f.output));assert.ok(!existsSync(f.env.XDG_STATE_HOME));
});
test('flujo completo, seis coincidencias y archivo verificable sin credenciales',{skip:!hasShell},t=>{
 const f=fixture(t),r=f.execute();assert.equal(r.status,0,r.stderr+r.stdout);
 const {summary:s,names,filename}=f.archive();assert.equal(s.state,'verified');assert.equal(s.matchedLogRecords,6);assert.equal(s.cleanupVerified,true);assert.equal(s.totalBilledUsd,null);
 assert.deepEqual(s.verifiedTokens,{input:120,output:60});assert.match(names,/SHA256SUMS/);assert.match(names,/logs.json/);
 const verify=path.join(f.root,'verify');mkdirSync(verify);assert.equal(runner('tar',['xzf',filename,'-C',verify]).status,0);
 assert.equal(runner('sha256sum',['-c','SHA256SUMS'],{cwd:verify}).status,0);
 assert.deepEqual(f.steps(),['configure','build','deploy','accept','cool-if-present','collect-logs','cleanup','verify-clean']);
 assert.notEqual(f.execute().status,0);assert.equal(f.steps().filter(x=>x==='accept').length,1);
});
test('fallo de aceptación conserva tokens parciales y recuperar nunca lanza generaciones',{skip:!hasShell},t=>{
 const f=fixture(t);f.env.FAIL_STAGE='accept';assert.notEqual(f.execute().status,0);
 const a=f.archive();assert.equal(a.summary.state,'partial');assert.equal(a.summary.verifiedProviderResponses,1);assert.equal(a.summary.cleanupVerified,true);assert.match(a.names,/acceptance-progress.json/);
 assert.ok(!a.names.includes('./acceptance.json'));assert.notEqual(f.recover().status,0);
 assert.equal(f.steps().filter(x=>x==='accept').length,1);
});
test('la ausencia de una traza o de limpieza verificable impide certificar el ensayo',{skip:!hasShell},t=>{
 for(const fail of ['logs','cleanup','build']){
  const f=fixture(t);f.env.FAIL_STAGE=fail;assert.notEqual(f.execute().status,0,fail);const {summary:s}=f.archive();
  assert.equal(s.state,'partial');assert.equal(s.cleanupVerified,fail!=='cleanup');
  if(fail==='logs')assert.equal(s.matchedLogRecords,5);
  if(fail==='build')assert.ok(!f.steps().includes('accept'));assert.ok(f.steps().includes('verify-clean'));
 }
});

test('opt-in horizontal archiva el origen y separa observado, no observado y sin datos; el cierre siempre se ejecuta',{skip:!hasShell},t=>{
 for(const [failure,expected] of [['','observado'],['no-increase','no observado'],['scale','sin datos']]){
  const f=fixture(t);f.env.FAIL_STAGE=failure;const r=f.execute('--measure-scaling'), a=f.archive();
  assert.equal(r.status,failure==='scale'?8:0,r.stderr);assert.equal(a.summary.horizontalScaling.result,expected);
  assert.equal(a.summary.acceptanceVerified,true);assert.equal(a.summary.cleanupVerified,true);
  assert.deepEqual(f.steps().filter(s=>s==='accept'||s==='measure-scaling'),['accept','measure-scaling']);
  assert.match(a.names,/escala.json/);assert.match(a.names,/servicio-restaurado.json/);
 }
});
