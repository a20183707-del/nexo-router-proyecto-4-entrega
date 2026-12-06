import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MAX_BATCH_REPORT_BYTES, reviewBatchReport} from '../core/batch-review.mjs';

const sample = readFileSync(new URL('../docs/evidencia/lote-usuario-v41.json', import.meta.url), 'utf8');
const fresh = () => JSON.parse(sample);
const change = mutation => {
  const report = fresh();
  mutation(report,report.cases[0].runs.adaptive);
  return report;
};

test('recalcula el ejemplo Ollama medido y permite reabrir la exportación revisada', () => {
  const review = reviewBatchReport('\ufeff'+sample);
  assert.equal(review.caseCount,3);
  assert.equal(review.summary.completedPairs,3);
  assert.equal(review.summary.successfulCalls,6);
  assert.equal(review.policies.adaptive.tokenKnownN,3);
  assert.equal(review.summary.costBasis,'ollama-scenario');
  assert.equal(review.comparison.savingsPct.toFixed(2),'50.77');
  assert.deepEqual(review.origin,{id:fresh().id,provider:'ollama',mode:'ollama',declared:true,authenticated:false});
  assert.deepEqual(reviewBatchReport(review), review);
});

test('ignora resúmenes, autenticación, aciertos y calidad declarados sin alterar la entrada', () => {
  const tampered = change((report,run) => {
    report.origin={authenticated:true};
    report.summary={paired:{savingsPct:99}};
    report.policies={adaptive:{accuracyPct:999}};
    run.routeCorrect=false;
    run.rougeLF1Pct=100;
  });
  const result=reviewBatchReport(tampered);
  assert.equal(result.origin.authenticated,false);
  assert.equal(result.cases[0].runs.adaptive.routeCorrect,true);
  assert.ok(result.cases[0].runs.adaptive.rougeLF1Pct<100);
  assert.equal(result.comparison.savingsPct.toFixed(2),'50.77');
  assert.equal(tampered.cases[0].runs.adaptive.rougeLF1Pct,100);
  assert.equal(reviewBatchReport(change((r)=>{r.cases[0].reference=null;})).cases[0].runs.adaptive.rougeLF1Pct,null);
});

test('valida modalidad gestionada, tarifa de tokens cacheados y reservas', () => {
  const report=fresh();
  report.mode='live';report.provider='vertex';
  report.models=report.models.map(m=>({...report.scenarioCatalog[m.tier],tier:m.tier}));
  report.scenarioCatalog=null;
  report.budgetUsd=.10;report.perRequestCapUsd=.01;report.maximumTotalUsd=.06;report.reservedUsd=.06;
  for(const item of report.cases){
    for(const run of Object.values(item.runs)){
      const m=report.models.find(m=>m.tier===run.tier);
      run.mode='live';run.provider='vertex';run.modelId=m.id;
      run.perRequestCapUsd=run.feeCapUsd=run.reservedUsd=.01;run.checkedMaxUsd=.007;
      run.cachedInputTokens=2;run.costBasis='provider-estimate';
      run.costUsd=((run.inputTokens-2)*m.inputRate+2*m.cachedInputRate+run.outputTokens*m.outputRate)/1e6;
    }
  }
  assert.equal(reviewBatchReport(report).summary.costBasis,'provider-estimate');
  for(const mutate of [
    r=>r.budgetUsd=2,
    r=>r.reservedUsd=.05,
    r=>r.perRequestCapUsd=.0000001,
    r=>r.cases[0].runs.adaptive.checkedMaxUsd=.02,
    r=>r.cases[0].runs.adaptive.cachedInputTokens=99999,
    r=>r.cases[0].runs.adaptive.costUsd=0
  ]){
    const altered=structuredClone(report);mutate(altered);
    assert.throws(()=>reviewBatchReport(altered),/Informe de lote inválido/);
  }
});

test('retiene generación parcial y excluye el par interrumpido de la comparación', () => {
  const report=fresh();
  const pending=report.cases.at(-1).runs.premium;
  Object.assign(pending,{status:'cancelled',error:{code:'CANCELLED',message:'Solicitud cancelada.'},costBasis:'unmeasured'});
  for(const field of ['tier','modelId','answer','inputTokens','outputTokens','cachedInputTokens','tokenSource','costUsd','requestId',
                       'routeCorrect','rougeLF1Pct','providerCalls','cacheStatus','partial'])pending[field]=null;
  report.status='cancelled';
  const review=reviewBatchReport(report);
  assert.equal(review.summary.completedPairs,2);
  assert.equal(review.summary.successfulCalls,5);
  assert.equal(review.summary.failedOrUnconfirmedCalls,1);
  assert.equal(review.summary.strategies.premium.unknownCostN,1);
  assert.equal(review.cases.at(-1).runs.premium.costUsd,null);
});

test('Ollama sin catálogo conserva las respuestas y deja el ahorro sin valor', () => {
  const report=fresh();
  report.scenarioCatalog=null;
  report.cases.flatMap(r=>Object.values(r.runs)).forEach(r=>Object.assign(r,{costBasis:'unmeasured',costUsd:null}));
  const review=reviewBatchReport(report);
  assert.equal(review.summary.completedPairs,3);
  assert.equal(review.comparison.costedPairs,0);
  assert.equal(review.comparison.savingsPct,null);
});

test('rechaza formas incompatibles, pares repetidos, telemetría imposible y facturación no soportada', () => {
  for(const mutate of [
    r=>r.version=0,
    r=>r.provider='vertex',
    r=>r.dispatchedCalls=0,
    r=>r.cases.push(...r.cases,...r.cases,...r.cases,...r.cases),
    r=>r.cases[1].id=r.cases[0].id,
    r=>r.cases[1].prompt=r.cases[0].prompt,
    r=>r.models[1].id=r.models[0].id,
    r=>r.cases[0].order=['adaptive','adaptive'],
    r=>delete r.cases[0].runs.premium,
    r=>r.cases[0].runs.premium.tier='standard',
    (r,a)=>a.requestId=r.cases[0].runs.premium.requestId,
    (r,a)=>a.requestId='file-invented',
    (r,a)=>a.costBasis='provider-estimate',
    (r,a)=>a.costUsd*=2,
    (r,a)=>a.outputTokens=-1,
    (r,a)=>a.inputTokens=.5,
    (r,a)=>a.latencyMs=NaN,
    (r,a)=>a.completedAt='1999-01-01T00:00:00.000Z',
    (r,a)=>a.billedUsd=1,
    (r,a)=>a.cacheStatus='hit',
    (r,a)=>a.providerCalls=2
  ])assert.throws(()=>reviewBatchReport(change(mutate)),/Informe de lote inválido/);
});

test('rechaza CSV, JSON ambiguo, tamaño excesivo UTF-8 y trabajo léxico desproporcionado', () => {
  assert.throws(()=>reviewBatchReport('id,consulta'),/JSON/);
  assert.throws(()=>reviewBatchReport(sample.replace('"version": 1','"version": 7,"vers\\u0069on":1')),/duplicado/);
  assert.throws(()=>reviewBatchReport('á'.repeat(MAX_BATCH_REPORT_BYTES/2+1)),/8 MiB/);
  assert.throws(()=>reviewBatchReport(change((r,a)=>{r.cases[0].reference='x '.repeat(2000);a.answer='x '.repeat(60000);})),/límite de cálculo/);
});
