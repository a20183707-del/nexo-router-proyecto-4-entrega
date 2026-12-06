import {test} from 'node:test';
import {once} from 'node:events';
import {createNodeServer} from '../server/node.mjs';
import assert from 'node:assert/strict';
import {measureScaling,parseScalingArgs,interpretScaling} from '../scripts/measure-scaling.mjs';

const start=Date.parse('2026-11-25T10:00:00Z'), stamp=t=>new Date(start+t*1000).toISOString();
const point=(t,state,instances)=>({time:stamp(t),state,instances});
test('una muestra incompleta, instancias preexistentes o una solicitud lenta no prueban un aumento',()=>{
  const rows=[point(-30,'active',1),point(10,'active',2),point(10,'idle',0)];
  let r=interpretScaling(rows,[{start:stamp(-20),end:stamp(40),count:1}],start,start+60e3);
  assert.equal(r.scaleOut,'multiple-instances-without-proven-increase');
  assert.equal(r.containerStartup,'overlapping-sample-only');
  assert.equal(r.firstRequestColdStart,'not-attributable');
  r=interpretScaling([point(-30,'active',1),point(-30,'idle',1),point(10,'active',2)],[],start,start+60e3);
  assert.equal(r.scaleOut,'multiple-instances-without-proven-increase');
  r=interpretScaling([],[],start,start+60e3);
  assert.equal(r.scaleOut,'no-sample-in-window');
});
test('evidencia positiva exige un aumento de mínimo a dos instancias y ventanas de arranque contenidas',()=>{
  const r=interpretScaling([point(2,'active',0),point(2,'idle',1),point(20,'active',2)],
    [{start:stamp(1),end:stamp(20),count:1,meanMs:413}],start,start+60e3);
  assert.equal(r.scaleOut,'observed-in-window');
  assert.equal(r.increase.before.lowerBound,1);
  assert.equal(interpretScaling([point(-10,'active',1),point(-10,'idle',0),point(20,'active',2)],[],start,start+60e3).scaleOut,'increase-spans-load-start');
  assert.equal(r.containerStartup,'observed-in-window');
});
const opts={mode:'execute',project:'nexo-lab',region:'us-central1',service:'nexo-router',seconds:1,requests:3,concurrency:2,waitSeconds:0};
const iam='private-id',oauth='private-oauth';
const origin='https://nexo-xyz.us-central1.run.app';
function deps(config={}) {
  let t=start, inFlight=0, peak=0, monitoringReads=0, ordinal=0;
  const calls=[];
  const fetchFn=async(url,init)=>{
    calls.push(String(url)); const u=new URL(url);
    assert.equal(init.method,'GET');assert.equal(init.redirect,'error');
    if (u.origin===origin) {
      assert.equal(init.headers.authorization,'Bearer '+iam);assert.equal(u.pathname,'/api/status');
      inFlight++; peak=Math.max(peak,inFlight); await Promise.resolve(); inFlight--;
      ordinal++;
      return Response.json({demo:true,liveAvailable:config.live??true},{headers:{
        'x-nexo-probe-revision':config.badRevision?'foreign':'nexo-router-001',
        'x-nexo-probe-process':'00000000-0000-4000-8000-000000000001','x-nexo-probe-sequence':String(ordinal),
        'x-nexo-probe-delay-ms':u.search?'400':'0'}});
    }
    assert.equal(init.headers.authorization,'Bearer '+oauth);
    if(u.hostname==='run.googleapis.com'){
      if(u.pathname.includes('/revisions/'))return Response.json({name:'nexo-router-001',scaling:{maxInstanceCount:config.revisionMax??3},maxInstanceRequestConcurrency:1});
      return Response.json({name:'nexo-router',uri:origin,trafficStatuses:[{percent:100,revision:'nexo-router-001'}],scaling:{minInstanceCount:0,maxInstanceCount:config.max??2}});
    }
    assert.equal(u.hostname,'monitoring.googleapis.com'); assert.match(u.searchParams.get('filter'),/resource.labels.revision_name="nexo-router-001"/);
    monitoringReads++;
    if(config.noMonitoring && monitoringReads>1)return new Response(null,{status:403});
    return Response.json({timeSeries:[]});
  };
  return {env:{ROUTER_ID_TOKEN:iam,GCP_READ_ACCESS_TOKEN:oauth},fetchFn,calls,getPeak:()=>peak,
    clock:()=>++t, now:()=>t,sleep:async ms=>{t+=ms;}};
}
test('el plan es offline y en ejecución solo usa GET y credenciales separadas',async()=>{
  const p=await measureScaling(parseScalingArgs([]),{fetchFn:()=>assert.fail('red')});
  assert.equal(p.networkCalls,0);assert.equal(p.modelCalls,0);
  const f=deps();const r=await measureScaling(opts,f);
  assert.equal(r.state,'completed');assert.equal(r.succeeded,3);assert.equal(f.getPeak(),2);
  assert.equal(r.monitoring.scaleOut,'no-sample-in-window');assert.equal(r.followingRequests.successful,2);
  assert.equal(r.controlPlaneGets,5);
  assert.ok(!JSON.stringify(r).includes(iam));assert.ok(!JSON.stringify(r).includes(oauth));
});
test('rechaza un servicio limitado a una instancia antes de generar carga, y rechaza límites excesivos',async()=>{
  const f=deps({max:1});
  await assert.rejects(measureScaling(opts,f),/máximo explícito/);
  assert.ok(f.calls.every(url=>!url.startsWith(origin)));
  for(const extra of [{seconds:100},{requests:999},{concurrency:20},{waitSeconds:999}]) {
    await assert.rejects(measureScaling({...opts,...extra},f));
  }
});
test('errores de Monitoring conservan las medidas del cliente y no prueban escalado',async()=>{
  const r=await measureScaling(opts,deps({noMonitoring:true}));
  assert.equal(r.succeeded,3);assert.equal(r.monitoring.scaleOut,'monitoring-unavailable');
  assert.equal(r.monitoring.containerStartup,'monitoring-unavailable');
  assert.equal(r.monitoring.readErrors.length,2);
});

test('perfil integrado valida ambos límites, mide cuatro GET ordinarios y limita la cuenta de carga',async()=>{
 const options={...opts,requests:8,concurrency:2,boundedProbe:true};
 for (const [conf,good] of [[{revisionMax:2,live:false},true],[{revisionMax:2,live:true},false],[{revisionMax:2,live:false,badRevision:true},false]]) {
  const f=deps(conf), r=await measureScaling(options,f);
  const app=f.calls.filter(url=>url.startsWith(origin));
  assert.ok(app.every(url=>new URL(url).pathname==='/api/status'));
  assert.equal(r.modelCalls,0);
  if(good){
    assert.equal(r.succeeded,8);assert.equal(app.filter(url=>url.endsWith('?probe=scaling')).length,4);
    assert.equal(r.startupComparison.sameProcessOrdinarySamples,3);assert.equal(r.startupComparison.platformColdStartProven,false);
    assert.equal(r.attempts[0].localDelayMs,0);assert.equal(r.attempts.at(-1).localDelayMs,400);
  } else {assert.equal(r.state,'partial');assert.equal(app.length,1);}
 }
 const tooLarge=deps({revisionMax:3,live:false});
 await assert.rejects(measureScaling(options,tooLarge),/máximos/);
 assert.ok(tooLarge.calls.every(url=>!url.startsWith(origin)));
});

test('la revisión exclusiva implementa espera fija y testigos por proceso; el perfil normal no los expone',async t=>{
 const worker={fetch:()=>Response.json({demo:true,liveAvailable:false})};
 for(const enabled of [true,false]){
  const server=createNodeServer(worker,enabled?{NEXO_SCALING_PROBE:'1',K_REVISION:'nexo-v4'}:{});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const base='http://127.0.0.1:'+server.address().port+'/api/status';
  const first=await fetch(base),start=performance.now();const second=await fetch(base+'?probe=scaling');
  await Promise.all([first.text(),second.text()]);
  if(enabled){
   assert.ok(performance.now()-start>=390);assert.equal(first.headers.get('x-nexo-probe-delay-ms'),'0');
   assert.equal(second.headers.get('x-nexo-probe-delay-ms'),'400');assert.equal(second.headers.get('x-nexo-probe-sequence'),'2');
   assert.equal(first.headers.get('x-nexo-probe-process'),second.headers.get('x-nexo-probe-process'));
  }else assert.equal(second.headers.get('x-nexo-probe-process'),null);
 }
});
