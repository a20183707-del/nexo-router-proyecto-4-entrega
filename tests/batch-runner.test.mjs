import test from 'node:test';
import assert from 'node:assert/strict';
import {createBatchRunner} from '../core/batch-runner.mjs';

const tiers=['economy','standard','premium'];
const catalog=Object.fromEntries(tiers.map((t,i)=>[t,{id:'catalog-'+t,priceSource:'https://cloud.google.com/model-garden/pricing',priceCheckedOn:'2026-11-24',inputRate:i+1,outputRate:2*(i+1)}]));
const models=tiers.map(tier=>({tier,id:'model-'+tier,installed:true,inputRate:1,outputRate:2,cachedInputRate:.5}));
const status={liveAvailable:true,requestBudgetEnforced:true,maxRequestUsd:.05,provider:'vertex',liveModels:models,ollama:{available:true,models}};
const cases=[{id:'1',prompt:'Una pregunta',expectedTier:'economy',reference:'respuesta exacta'},{id:'2',prompt:'Otra pregunta'}];
function setup({capability=status,scenarioCatalog=catalog,mutate,timeoutMs}={}) {
  const calls=[];
  const fetchImpl=async(url,init)=>{
    if(url.endsWith('/status'))return Response.json(capability);
    const b=JSON.parse(init.body);
    calls.push(b);
    const live=b.mode==='live',tier=b.strategy==='premium'?'premium':'economy';
    const receipt={...b,requestId:crypto.randomUUID(),provider:live?'vertex':'ollama',modelId:'model-'+tier,tier,
      inputTokens:10,outputTokens:3,answer:'respuesta exacta',tokenSource:'provider',cacheStatus:'off',providerCalls:1,partial:false,
      cachedInputTokens:live?2:null,costUsd:live?.000015:null,costDecision:live?{feeCapUsd:b.maxRequestUsd,checkedMaxUsd:.00002}:null};
    return mutate?mutate(receipt,init,calls.length):Response.json(receipt);
  };
  return {r:createBatchRunner({fetchImpl,scenarioCatalog,timeoutMs}),calls};
}
test('Los brazos alternan, las referencias son opcionales y se comprueban uso y costo del modelo local',async()=>{
  const {r,calls}=setup();const plan=await r.plan(cases,{mode:'ollama'});
  assert.equal(plan.maximumTotalUsd,null);
  const report=await r.run(plan);
  assert.equal(report.status,'completed');assert.deepEqual(calls.map(b=>b.strategy),['adaptive','premium','premium','adaptive']);
  assert.ok(calls.every(b=>b.cache===false && b.classifier==='balanced' && !('maxRequestUsd' in b)));
  assert.ok(!('expectedTier' in calls[2]));assert.equal(report.cases[1].runs.adaptive.rougeLF1Pct,null);
  assert.equal(report.cases[0].runs.adaptive.costBasis,'ollama-scenario');assert.equal(report.cases[0].runs.adaptive.costUsd,.000016);
  assert.equal(report.cases[0].runs.premium.costUsd,.000048);assert.equal(report.cases[0].runs.premium.routeCorrect,false);
  assert.equal(report.cases[0].runs.adaptive.rougeLF1Pct,100);assert.equal(report.cases[0].runs.premium.billedUsd,null);
  await assert.rejects(r.run(plan),{code:'PLAN_CONSUMED'});
});
test('El tope se divide sin redondear al alza, pide confirmación y verifica el comprobante live',async()=>{
  const {r,calls}=setup();const plan=await r.plan(cases,{mode:'live',budgetUsd:.0030037});
  assert.equal(plan.perRequestCapUsd,.00075);assert.equal(plan.maximumTotalUsd,.003);
  await assert.rejects(r.run(plan),{code:'CONFIRM_BUDGET'});assert.equal(calls.length,0);
  const report=await r.run(plan,{confirmLiveBudget:true});
  assert.equal(report.status,'completed');assert.equal(report.reservedUsd,.003);assert.ok(calls.every(b=>b.maxRequestUsd===.00075));
  assert.equal(report.cases[0].runs.adaptive.costBasis,'provider-estimate');
  assert.equal(report.cases[0].runs.adaptive.costUsd,.000015);
  const missing=setup({capability:{...status,requestBudgetEnforced:false}});await assert.rejects(missing.r.plan(cases,{mode:'live',budgetUsd:.001}),{code:'PROVIDER_UNAVAILABLE'});
  await assert.rejects(r.plan(cases,{mode:'live',budgetUsd:.000003}),{code:'BUDGET_TOO_SMALL'});
});
test('Cancelación y clic repetido conservan la respuesta y la reserva por solicitud ya enviada',async()=>{
  const {r,calls}=setup({mutate:(receipt,init,i)=>{
    if(i===1)return Response.json(receipt);
    return new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true}));
  }});
  const plan=await r.plan(cases,{mode:'live',budgetUsd:.04});
  const seen=[];const promise=r.run(plan,{confirmLiveBudget:true,onProgress(report){
    seen.push(report.dispatchedCalls);
    if(report.dispatchedCalls===2)r.cancel();
  }});
  await assert.rejects(r.run(plan,{confirmLiveBudget:true}),{code:'PLAN_CONSUMED'});
  const result=await promise;
  assert.equal(result.status,'cancelled');assert.equal(result.dispatchedCalls,2);assert.equal(result.reservedUsd,.02);
  assert.equal(result.cases[0].runs.adaptive.status,'success');assert.equal(result.cases[0].runs.premium.status,'cancelled');
  assert.equal(result.cases[0].runs.premium.costUsd,null);assert.equal(result.cases[1].runs.adaptive.status,'skipped');
  assert.ok(seen.includes(1));assert.equal(calls.length,2);
});
test('La caducidad y los comprobantes incoherentes bloquean nuevos envíos sin imputar un cobro',async()=>{
  const timeout=setup({timeoutMs:10,mutate:(_,init)=>new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('se agotó')),1000);
    init.signal.addEventListener('abort',()=>{clearTimeout(timer);reject(init.signal.reason);},{once:true});
  })});
  const plan=await timeout.r.plan(cases,{mode:'live',budgetUsd:.04});
  const timed=await timeout.r.run(plan,{confirmLiveBudget:true});
  assert.equal(timed.status,'partial');assert.equal(timed.cases[0].runs.adaptive.error.code,'REQUEST_TIMEOUT');
  assert.equal(timed.reservedUsd,.01);assert.equal(timed.cases[0].runs.adaptive.costUsd,null);assert.equal(timeout.calls.length,1);
  const {r,calls}=setup({mutate:receipt=>Response.json({...receipt,cacheStatus:'hit',providerCalls:0})});
  const bad=await r.run(await r.plan(cases,{mode:'ollama'}));
  assert.equal(bad.status,'partial');assert.equal(bad.cases[0].runs.adaptive.error.code,'INVALID_RECEIPT');assert.equal(calls.length,1);
});
test('Se rechazan duplicados, informes de costo inconsistentes y falta de catálogo no crea costos ficticios',async()=>{
  const {r}=setup({scenarioCatalog:null});
  await assert.rejects(r.plan([cases[0],{...cases[0],id:'otro'}],{mode:'ollama'}),{code:'DUPLICATE_PROMPT'});
  const noCost=await r.run(await r.plan([cases[0]],{mode:'ollama'}));assert.equal(noCost.cases[0].runs.adaptive.costUsd,null);
  const bad=setup({mutate:receipt=>Response.json({...receipt,costUsd:.000001})});
  const result=await bad.r.run(await bad.r.plan(cases,{mode:'live',budgetUsd:.04}),{confirmLiveBudget:true});
  assert.equal(result.cases[0].runs.adaptive.error.code,'INVALID_RECEIPT');assert.equal(bad.calls.length,1);
  await assert.rejects(bad.r.plan(Array(13).fill(cases[0]),{mode:'ollama'}),{code:'BATCH_SIZE'});
});
test('Una generación live sin comprobante detiene el lote, mientras un rechazo previo al modelo permite el siguiente despacho',async()=>{
  const make=code=>setup({mutate:(receipt,init,index)=>index===1?Response.json({requestId:receipt.requestId,error:{code,message:'Solicitud rechazada'}},{status:code==='COST_LIMIT'?422:502}):Response.json(receipt)});
  const unknown=make('MISSING_USAGE');
  const partial=await unknown.r.run(await unknown.r.plan(cases,{mode:'live',budgetUsd:.04}),{confirmLiveBudget:true});
  assert.equal(unknown.calls.length,1);assert.equal(partial.reservedUsd,.01);assert.equal(partial.cases[0].runs.premium.status,'skipped');
  const preflight=make('COST_LIMIT');
  const complete=await preflight.r.run(await preflight.r.plan(cases,{mode:'live',budgetUsd:.04}),{confirmLiveBudget:true});
  assert.equal(complete.status,'partial');assert.equal(preflight.calls.length,4);assert.equal(complete.reservedUsd,.04);
});
test('Otro plan no puede solaparse y un ID del proveedor repetido no valida la segunda generación',async()=>{
  const gate=Promise.withResolvers();
  const fixed=crypto.randomUUID();
  const {r,calls}=setup({mutate:async(receipt,init,i)=>{if(i===1)await gate.promise;return Response.json({...receipt,requestId:fixed});}});
  const first=await r.plan(cases,{mode:'ollama'}),second=await r.plan([cases[1]],{mode:'ollama'});
  const running=r.run(first);
  await assert.rejects(r.run(second),{code:'BATCH_RUNNING'});assert.equal(calls.length,1);
  gate.resolve();const report=await running;
  assert.equal(report.cases[0].runs.adaptive.requestId,fixed);
  assert.equal(report.cases[0].runs.premium.error.code,'INVALID_RECEIPT');assert.equal(calls.length,2);
});
