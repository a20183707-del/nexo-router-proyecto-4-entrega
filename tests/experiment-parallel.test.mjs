import test from 'node:test';
import assert from 'node:assert/strict';
import {scoreAnswer,interleavingEvidence,peakHttp,summarize,priceObservedReport} from '../scripts/experiment-parallel.mjs';
import {watchGeneration} from '../scripts/ollama-stream-observer.mjs';
import {PARALLEL_CASES} from '../scripts/fixtures/parallel-telecom.mjs';
import {classify} from '../core/engine.mjs';

test('El banco paralelo contiene dos casos por nivel con referencia y controles previos ejecutables',()=>{
  assert.equal(new Set(PARALLEL_CASES.map(r=>r.prompt)).size,6);
  for(const expected of ['economy','standard','premium'])assert.equal(PARALLEL_CASES.filter(c=>c.expected===expected).length,2);
  for(const item of PARALLEL_CASES){assert.equal(scoreAnswer(item.reference,item).rougeLF1Pct,100);assert.ok(scoreAnswer(item.reference,item).checks.every(c=>c.pass));assert.ok(classify(item.prompt).tier);}
  assert.equal(scoreAnswer('La biblioteca cierra a las 10:30.',PARALLEL_CASES[1]).checks.find(c=>c.name==='hora inicial').pass,false);
});

test('El observador reconstruye NDJSON y UTF-8 aunque el transporte divida una línea o un carácter',async()=>{
  const bytes=new TextEncoder().encode('{"response":"Señal","done":false}\n{"response":" sí","done":false}\n{"done":true,"eval_count":4,"response":""}\n');
  const stream=new ReadableStream({start(ctrl){for(const byte of bytes)ctrl.enqueue(new Uint8Array([byte]));ctrl.close();}});
  let emissions=0;const r=await watchGeneration(new Response(stream),()=>emissions++);
  assert.equal(r.response,'Señal sí');assert.equal(r.eval_count,4);assert.equal(emissions,2);
  await assert.rejects(watchGeneration(new Response('{"response":"x"}\n'),()=>{}),/incompleto/);
});

test('HTTP concurrente no acredita generación intercalada entre modelos',()=>{
  const row=(id,modelId,times,start=0,end=11)=>({caseId:id,modelId,startMs:start,endMs:end,trace:{fragmentTimesMs:times}});
  const a=row('a','modelA',[1,6,9]),b=row('b','modelB',[4,7]);
  assert.equal(peakHttp([a,b]),2);
  assert.ok(interleavingEvidence([a,b]).length>0);
  assert.equal(interleavingEvidence([a,row('b','modelB',[10,11])]).length,0);
  assert.equal(interleavingEvidence([a,row('b','modelA',[4,7])]).length,0);
  assert.equal(interleavingEvidence([a,row('b','modelB',[1])]).length,0);
  assert.equal(peakHttp([row('a','mod',[1],0,4),row('b','mod',[7],4,8)]),1);
});

test('Los fallos quedan en el denominador general y no suman tokens ni costos imputados',()=>{
  const ok={ok:true,expectedTier:'economy',selectedTier:'economy',rougeLF1Pct:50,latencyMs:4,inputTokens:4,outputTokens:2,scenarioCostUsd:0.00001};
  const s=summarize('adaptive',[],[ok,{ok:false}],100);
  assert.equal(s.errors,1);assert.equal(s.successes,1);assert.equal(s.accuracyPct,50);assert.equal(s.throughputRps,10);
  assert.equal(s.meanRougeLF1Pct,50);assert.equal(s.scenarioCostPer1kUsd,.01);assert.equal(s.measuredCostUsd,null);
});

test('La revalorización aplica únicamente las tarifas Vertex globales y conserva evidencia de inferencia y fechas',()=>{
  const row={ok:true,selectedTier:'economy',expectedTier:'economy',latencyMs:224,modelId:'local-small',requestId:'a',answer:'Texto observado',inputTokens:1000,outputTokens:1000,scenarioCostUsd:9,rougeLF1Pct:84,trace:{fragmentTimesMs:[11,14,28]}};
  const fixture={startedAtUtc:'2026-11-24T00:00:00Z',caseCount:1,policies:[summarize('adaptive',[],[row],224),summarize('premium',[],[{...row,selectedTier:'premium'}],300)]};
  const report=priceObservedReport(fixture);
  assert.equal(fixture.policies[0].results[0].scenarioCostUsd,9);
  assert.equal(report.policies[0].results[0].scenarioCostUsd,0.00175);
  assert.equal(report.policies[1].scenarioCostUsd,0.014);
  assert.equal(report.policies[0].byTier.economy.scenarioCostUsd,0.00175);
  assert.equal(report.policies[1].scenarioCostPer1kUsd,14);
  assert.equal(report.comparison.scenarioSavingsPct,87.5);
  assert.equal(report.comparison.measuredCostUsd,null);
  assert.equal(report.rates.priceLocation,'global');
  assert.equal(report.rates.priceCheckedOn,'2026-11-24');
  assert.match(report.rates.priceSource,/cloud.google.com/);
  assert.equal(report.startedAtUtc,fixture.startedAtUtc);
  assert.deepEqual(report.policies[0].results[0].trace,row.trace);
  assert.deepEqual(priceObservedReport(report),report);
});
