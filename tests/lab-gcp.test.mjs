import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const repo=fileURLToPath(new URL('../',import.meta.url));
const shell=spawnSync('sh',['-c','command -v bash'],{encoding:'utf8'}).stdout?.trim();
const haveTools=Boolean(shell) && spawnSync('sh',['-c','command -v jq && command -v flock'],{stdio:'ignore'}).status===0;
function setup(t) {
  const dir=mkdtempSync(path.join(tmpdir(),'nexo-lab-plan-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const bin=path.join(dir,'bin'),state=path.join(dir,'nexo-router-lab','prueba-nexo','us-central1');mkdirSync(bin);
  const logfile=path.join(dir,'calls');
  const env={...process.env,PATH:bin+path.delimiter+process.env.PATH,XDG_STATE_HOME:dir,GCP_PROJECT_ID:'prueba-nexo',GCP_REGION:'us-central1',NEXO_LAB_BUDGET_USD:'5',CALLS:logfile};
  const fake=(name,cmd)=>writeFileSync(path.join(bin,name),'#!/bin/sh\n'+cmd+'\n',{mode:0o700});
  const run=(...args)=>spawnSync(shell,['infra/lab-gcp.sh',...args],{cwd:repo,env,encoding:'utf8'});
  return {bin,dir,state,env,logfile,fake,run};
}
test('plan por defecto sin autenticar ni modificar recursos o directorio de estado',{skip:!shell}, t=>{
  const x=setup(t);x.fake('gcloud','touch "$CALLS"; exit 72');delete x.env.GCP_PROJECT_ID;delete x.env.NEXO_LAB_BUDGET_USD;
  const r=x.run();assert.equal(r.status,0);assert.match(r.stdout,/USD 0,30/);assert.match(r.stdout,/mínimo 0, máximo 1/);assert.ok(!existsSync(x.logfile));assert.ok(!existsSync(x.state));
  assert.notEqual(x.run('otros').status,0);
});
test('las acciones rechazan presupuesto incorrecto y estado ausente antes de llamar a la nube',{skip:!shell}, t=>{
  const x=setup(t);x.fake('gcloud','touch "$CALLS"; exit 72');x.env.NEXO_LAB_BUDGET_USD='50';
  assert.notEqual(x.run('configure').status,0);x.env.NEXO_LAB_BUDGET_USD='5';assert.notEqual(x.run('cleanup').status,0);assert.ok(!existsSync(x.logfile));
});
test('limpieza se detiene antes de borrar un servicio con el mismo nombre y otra propiedad',{skip:!haveTools},t=>{
  const x=setup(t);const owner='a'.repeat(24),name='nexo-lab-'+owner.slice(0,12);
  mkdirSync(x.state,{recursive:true});writeFileSync(path.join(x.state,'owner'),owner);
  x.fake('gcloud',`echo "$*" >> "$CALLS"; echo '[{"metadata":{"name":"${name}","labels":{"nexo_owner":"otro"}}}]'`);
  const r=x.run('cleanup');assert.notEqual(r.status,0);assert.doesNotMatch(readFileSync(x.logfile,'utf8'),/delete|remove-iam/);
});
test('un fallo de aceptación restaura min=0 y no autoriza una segunda generación',{skip:!haveTools},t=>{
  const x=setup(t);const owner='a'.repeat(24),name='nexo-lab-'+owner.slice(0,12);
  mkdirSync(x.state,{recursive:true});writeFileSync(path.join(x.state,'owner'),owner);
  for(const file of ['preflight.json','service.json'])writeFileSync(path.join(x.state,file),'{}');
  x.fake('gcloud',`echo "$*" >> "$CALLS"; case "$*" in
  *"services list"*) echo '[{"metadata":{"name":"${name}","labels":{"nexo_owner":"${owner}"}}}]';;
  *"services describe"*) echo '{"status":{"url":"https://nexo-prueba.run.app"}}';;
  *"services update"*) exit 0;;
  *) exit 83;; esac`);
  x.env.ROUTER_ID_TOKEN='mock-for-contract';x.fake('curl','echo 403');x.fake('timeout','exit 94');
  assert.notEqual(x.run('accept').status,0);assert.deepEqual(readFileSync(x.logfile,'utf8').match(/--min=\d/g),['--min=1','--min=0']);
  assert.notEqual(x.run('accept').status,0);assert.deepEqual(readFileSync(x.logfile,'utf8').match(/--min=\d/g),['--min=1','--min=0']);
});
test('catálogo exige tres ID, precios positivos y una referencia oficial sin conectarse a Vertex',t=>{
  const x=setup(t);const file=path.join(x.dir,'catalog.json'),catalog={};
  for (const [i,tier] of ['economy','standard','premium'].entries()) catalog[tier]={id:'gemini-test-'+tier,inputRate:1+i,outputRate:2+i,priceLocation:'global',priceCheckedOn:'2025-01-01',priceSource:'https://cloud.google.com/vertex-ai/generative-ai/pricing'};
  const check=()=>{writeFileSync(file,JSON.stringify(catalog));return spawnSync(process.execPath,['infra/lab-catalog.mjs','check',file,'prueba-nexo','global'],{cwd:repo,env:x.env,encoding:'utf8'});};
  assert.equal(check().status,0);catalog.premium.priceSource='https://example.com/pricing';assert.notEqual(check().status,0);
});

test('el catálogo global distribuido se acepta localmente y se rechaza para otra región',()=>{
  for (const location of ['global','us-central1']) {
    const r=spawnSync(process.execPath,['infra/lab-catalog.mjs','check','infra/catalogo-vertex-global.json','prueba-nexo',location],{cwd:repo,encoding:'utf8'});
    if (location==='global') assert.equal(r.status,0); else assert.notEqual(r.status,0);
  }
});

test('la retirada recupera un push interrumpido sólo si coincide el tag propio y el único digest',{skip:!haveTools},t=>{
  for (const foreign of [false,true]) {
    const x=setup(t),owner='b'.repeat(24),name='nexo-lab-'+owner.slice(0,12),digest='sha256:'+'5'.repeat(64);
    const registry='us-central1-docker.pkg.dev/prueba-nexo/'+name;
    mkdirSync(x.state,{recursive:true});writeFileSync(path.join(x.state,'owner'),owner);writeFileSync(path.join(x.state,'push-intent'),registry+'/router:'+owner);
    x.fake('gcloud',`echo "$*" >> "$CALLS"; case "$*" in
      *"run services list"*|*"service-accounts list"*) echo '[]';;
      *"repositories list"*) echo '[{"name":"${name}","labels":{"nexo_owner":"${owner}"}}]';;
      *"packages list"*) echo '[{"name":"packages/router"}]';;
      *"tags list"*) echo '[{"name":"tags/${foreign?'externo':owner}","version":"versions/${digest}"}]';;
      *"versions list"*) echo '[{"name":"versions/${digest}"}]';;
      *"repositories delete"*) exit 0;;
      *) exit 64;; esac`);
    const result=x.run('cleanup');
    if(foreign){assert.notEqual(result.status,0);assert.doesNotMatch(readFileSync(x.logfile,'utf8'),/repositories delete/);}
    else {assert.equal(result.status,0,result.stderr);assert.equal(readFileSync(path.join(x.state,'image'),'utf8').trim(),registry+'/router@'+digest);}
  }
});

test('un fallo de la carga horizontal restaura min0/máx1 y no repite carga ni generación',{skip:!haveTools},t=>{
 const x=setup(t), owner='c'.repeat(24), name='nexo-lab-'+owner.slice(0,12);
 mkdirSync(x.state,{recursive:true});writeFileSync(path.join(x.state,'owner'),owner);
 for(const file of ['runtime.json','scaling-opt-in'])writeFileSync(path.join(x.state,file),'{}');
 writeFileSync(path.join(x.state,'acceptance.json'),'{"state":"passed","inferenceCallsAttempted":6}');
 x.fake('gcloud',`echo "$*" >> "$CALLS"; case "$*" in
  *"run services list"*) echo '[{"metadata":{"name":"${name}","labels":{"nexo_owner":"${owner}"}}}]';;
  *"services enable"*|*"services update"*) exit 0;;
  *"auth print"*) echo temporary-test-token;;
  *"services describe"*) echo '{"metadata":{"name":"${name}","annotations":{"run.googleapis.com/minScale":"0","run.googleapis.com/maxScale":"1"}},"spec":{"template":{"metadata":{"annotations":{"autoscaling.knative.dev/maxScale":"1"}}}}}';;
  *) exit 91;; esac`);
 x.fake('timeout','echo "$*" >> "$CALLS"; exit 66');
 assert.notEqual(x.run('measure-scaling').status,0);assert.notEqual(x.run('measure-scaling').status,0);
 const calls=readFileSync(x.logfile,'utf8');
 assert.equal((calls.match(/--max=2 /g)??[]).length,1);assert.equal((calls.match(/measure-scaling.mjs/g)??[]).length,1);
 assert.match(calls,/--min=0 --max=2 --max-instances=2 --concurrency=1 --set-env-vars=NEXO_SCALING_PROBE=1/);
 assert.match(calls,/--min=0 --max=1 --max-instances=1 --concurrency=3 --env-vars-file=/);
 assert.doesNotMatch(calls,/acceptance-live|generateContent/);
 assert.ok(existsSync(path.join(x.state,'service-restored.json')));
 assert.equal(JSON.parse(readFileSync(path.join(x.state,'scaling.json'))).state,'unavailable');
});
