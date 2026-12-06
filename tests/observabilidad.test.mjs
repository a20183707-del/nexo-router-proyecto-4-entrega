import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {aggregateEvents, normalizeEvent, EVENT_SCHEMA} from '../core/observability.mjs';
import {summarizeLogText} from '../scripts/observabilidad.mjs';
import {handleApi} from '../server/api.mjs';

const entry=(fields={})=>({event:'route',mode:'demo',requestId:randomUUID(),tier:'economy',model:'Modelo académico',latencyMs:12,...fields});
test('reporta denominadores válidos, costos por origen y desconocidos por separado',()=>{
  const items=[
    entry({expectedTier:'economy',costUsd:0}),
    entry({expectedTier:'premium',costUsd:0.002}),
    entry({mode:'live',costBasis:'catalog-estimate',costUsd:0.01}),
    entry({mode:'demo',costBasis:'unmeasured',costUsd:0}),
    entry({mode:'cpu',costUsd:0,latencyMs:null}),
    entry({event:'route_error',mode:'live',code:'PROVIDER_TIMEOUT',expectedTier:'economy',costUsd:0,status:504}),
  ];
  const s=aggregateEvents(items);
  assert.equal(s.requests,6);assert.equal(s.errors,1);assert.equal(s.correct,1);assert.equal(s.labeledN,2);assert.equal(s.accuracyPct,50);
  assert.deepEqual(s.costs.simulation,{knownN:2,totalUsd:0.002,meanUsd:0.001});
  assert.deepEqual(s.costs.catalog,{knownN:1,totalUsd:0.01,meanUsd:0.01});
  assert.equal(s.unknownCostN,3);
  assert.equal(s.serverLatency.n,5);assert.equal(s.serverLatency.meanMs,12);assert.equal(s.clientLatency.meanMs,null);
  assert.deepEqual(s.byError,[{code:'PROVIDER_TIMEOUT',n:1}]);
});
test('sin muestras muestra valores nulos y nunca convierte costos desconocidos a cero',()=>{
  const s=aggregateEvents([]);
  assert.equal(s.accuracyPct,null);assert.equal(s.clientLatency.meanMs,null);assert.equal(s.errorPct,null);
  assert.equal(s.costs.catalog.totalUsd,null);assert.equal(s.costs.simulation.meanUsd,null);
  const old=aggregateEvents([entry({mode:'ollama',costUsd:null,latencyMs:0})]);
  assert.equal(old.unknownCostN,1);assert.equal(old.serverLatency.meanMs,0);
});
test('aplica una lista cerrada de campos y separa los costos de las etiquetas de evaluación',()=>{
  const raw=entry({timestamp:'2026-11-25T01:02:03Z',query:'secret words',prompt:'secret words',answer:'secret words',
    headers:{authorization:'secret words'},message:'secret words',modelId:'sk-abcdef',model:'normal/model-v1',
    code:'secret words',classifier:'semantic',method:'source-lookup'});
  const normalized=normalizeEvent({jsonPayload:raw,timestamp:'2026-11-25T04:00:00Z'});
  assert.ok(!JSON.stringify(normalized).includes('secret words'));
  assert.equal(normalized.model,'normal/model-v1');
  assert.equal(normalized.timestamp,'2026-11-25T01:02:03.000Z');
  assert.equal(normalized.classifier,'semantic');assert.equal(normalized.method,'source-lookup');
  const noLabel=normalizeEvent(entry({tier:'premium'}));assert.equal(noLabel.expectedTier,null);
});
test('fusiona eco de cliente/servidor por UUID y conserva latencias independientes',()=>{
  const id=randomUUID();
  const raw=entry({requestId:id,expectedTier:'economy',costUsd:0.01});
  const browser={...normalizeEvent(raw),source:'browser',clientLatencyMs:39,serverLatencyMs:null};
  const s=aggregateEvents([browser,raw]);
  assert.equal(s.duplicates,1);assert.equal(s.requests,1);assert.equal(s.labeledN,1);assert.equal(s.clientLatency.meanMs,39);assert.equal(s.serverLatency.meanMs,12);
  const conflict=aggregateEvents([browser,{...raw,expectedTier:'standard'}]);
  assert.equal(conflict.labelConflicts,1);assert.equal(conflict.labeledN,0);assert.equal(conflict.accuracyPct,null);
});
test('analiza JSONL/array de Cloud Logging, descarta líneas ajenas y contabiliza inválidas',()=>{
  const raw=entry({costUsd:0.02});
  const a=summarizeLogText(JSON.stringify([{jsonPayload:raw},{jsonPayload:{event:'other'}}]));
  assert.equal(a.stats.requests,1);assert.equal(a.ignored,1);
  const b=summarizeLogText(JSON.stringify(raw)+'\n'+'{bad'+'\n'+JSON.stringify(raw));
  assert.equal(b.stats.duplicates,1);assert.equal(b.malformed,1);
  assert.throws(()=>summarizeLogText('a'.repeat(8*1024*1024+1)));
});
test('el agregador acepta eventos efectivos del API de Node tras una consulta y un rechazo',async()=>{
  const actual=[];
  for (const body of [{mode:'demo',prompt:'¿Qué es la latencia?'},{mode:'live',prompt:'Define la latencia.'}]){
    await handleApi(new Request('https://local.test/api/route',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),{}, {log:e=>actual.push(e)});
  }
  assert.equal(actual.length,2);
  const s=summarizeLogText(actual.map(r=>JSON.stringify(r)).join('\n')).stats;
  assert.equal(s.requests,2);assert.equal(s.successes,1);assert.equal(s.errors,1);assert.equal(s.serverLatency.n,2);
  assert.equal(s.costs.simulation.knownN,1);assert.equal(s.costs.catalog.knownN,0);assert.equal(s.unknownCostN,1);
});
test('la sesión conserva solo 200 registros normalizados y permite añadir o retirar la etiqueta',async()=>{
  const store=new Map();
  const saved=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
  Object.defineProperty(globalThis,'sessionStorage',{value:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},configurable:true});
  try{
    const {recordRouteSuccess,recordRouteError,setExpectedTier}=await import('../ui/observabilidad.mjs?test=session');
    const first=recordRouteSuccess({mode:'support',tier:'standard',model:null,answer:'ONLY PRIVATE TEXT',costUsd:null},{durationMs:6});
    setExpectedTier(first,'standard');
    const data=()=>JSON.parse([...store.values()][0]);
    assert.equal(data()[0].expectedTier,'standard');assert.equal(data()[0].schema,EVENT_SCHEMA);
    setExpectedTier(first,null);assert.equal(data()[0].expectedTier,null);
    for(let i=0;i<201;i++)recordRouteError({mode:'cpu',code:'DEVICE_FAILURE',durationMs:i,prompt:'ONLY PRIVATE TEXT'});
    assert.equal(data().length,200);assert.ok(!JSON.stringify(data()).includes('ONLY PRIVATE TEXT'));
    assert.equal(data().at(-1).clientLatencyMs,200);
  }finally{if(saved)Object.defineProperty(globalThis,'sessionStorage',saved);else delete globalThis.sessionStorage;}
});

test('acepta política balanced, cálculo aritmético y caché bypass sin modificar el costo reportado',()=>{
  const e=normalizeEvent(entry({mode:'live',classifier:'balanced',method:'arithmetic',cacheStatus:'bypass',costUsd:0.014,costBasis:'catalog-estimate'}));
  assert.equal(e.classifier,'balanced');assert.equal(e.method,'arithmetic');assert.equal(e.cacheStatus,'bypass');
  assert.equal(e.costUsd,0.014);assert.equal(normalizeEvent({...e,method:'balanced'}).method,'balanced');
  assert.equal(normalizeEvent(entry({mode:'ollama',cacheStatus:'bypass',costUsd:null})).costUsd,null);
});
