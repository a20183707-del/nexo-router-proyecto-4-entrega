import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { CASES, parseArgs, runAcceptance } from '../scripts/acceptance-live.mjs';

const origin = 'https://nexo-pruebas-123456.us-central1.run.app';
const options = { mode:'execute', url:origin, maxUsd:0.3 };
const token = 'iam-fixture.private-value';
const env = { ROUTER_ID_TOKEN:token };
const catalog = [
  { tier:'economy', id:'gemini-lite', inputRate:0.1, outputRate:0.4 },
  { tier:'standard', id:'gemini-standard', inputRate:0.3, outputRate:2.5 },
  { tier:'premium', id:'gemini-premium', inputRate:1.25, outputRate:10 }
];

function fixture({statusOverride={}, tweak}={}) {
  const calls = [];
  let concurrent = 0, peak = 0;
  const fake = async (url, init) => {
    calls.push({url,init});
    assert.ok(url.startsWith(origin+'/api/'));
    assert.equal(init.redirect,'error');
    assert.equal(init.headers.authorization,'Bearer '+token);
    if (url.endsWith('/status')) {
      return Response.json({liveAvailable:true,provider:'vertex',liveModels:catalog,maxRequestUsd:0.05,...statusOverride});
    }
    const payload = JSON.parse(init.body);
    assert.equal(payload.mode,'live');
    assert.equal(payload.classifier,'balanced');
    const item = CASES.find(c=>c.prompt===payload.prompt);
    const chosen = payload.strategy === 'premium' ? 'premium' : item.expectedTier;
    const model = catalog.find(m=>m.tier===chosen);
    const body = { ...payload, provider:'vertex',tokenSource:'provider', tier:chosen,
      requestId:randomUUID(),modelId:model.id,inputTokens:12,outputTokens:payload.strategy==='premium'?80:20,
      answer:item.reference,latencyMs:5,partial:false };
    body.costUsd=(body.inputTokens*model.inputRate+body.outputTokens*model.outputRate)/1e6;
    // A fake counterfactual must have no influence on the two-call calculation.
    body.baselineUsd=9999999;
    const altered = tweak ? tweak(body,item) : body;
    concurrent++;
    peak=Math.max(peak,concurrent);
    await new Promise(resolve=>setTimeout(resolve,2));
    concurrent--;
    return Response.json(altered);
  };
  return {calls,getPeak:()=>peak,fetchFn:fake};
}

test('el modo por defecto y --plan nunca consultan la red', async ()=>{
  for (const args of [[],['--plan']]) {
    const plan=await runAcceptance(parseArgs(args),{env:{},fetchFn:()=>assert.fail('red')});
    assert.equal(plan.callsMade,0);
    assert.equal(plan.plannedRequests,6);
    assert.equal(plan.requiredInferenceBudgetUsd,0.30);
  }
});

test('presupuesto, credencial, destino y opciones inválidos se rechazan antes de la red',async()=>{
  const network={env,fetchFn:()=>assert.fail('red')};
  for (const maxUsd of [undefined,0.299999,NaN,Infinity]) await assert.rejects(runAcceptance({...options,maxUsd},network));
  for (const url of ['https://run.app','http://test.run.app','https://test.run.app.ejemplo.org','https://user@test.run.app','https://test.run.app:8443','https://test.run.app/api','https://test.run.app/?x=1']) {
    await assert.rejects(runAcceptance({...options,url},network));
  }
  await assert.rejects(runAcceptance(options,{...network,env:{}}));
  for(const args of [['--execute','--plan'],['--max-usd','Infinity'],['--token','abc'],['--url']]) assert.throws(()=>parseArgs(args));
});

test('un servicio de demostración, tres IDs repetidos o un tope incompatible impiden cualquier inferencia',async()=>{
  for(const statusOverride of [{liveAvailable:false},{provider:'gemini'},{maxRequestUsd:0.20},
    {liveModels:[catalog[0],catalog[1],{...catalog[2],id:catalog[0].id}]}]){
    const f=fixture({statusOverride});
    await assert.rejects(runAcceptance(options,{env,fetchFn:f.fetchFn}));
    assert.equal(f.calls.length,1);
  }
});

test('usa dos respuestas efectivas por caso con tokens distintos y calcula los cinco indicadores',async()=>{
  const f=fixture();
  const actual=await runAcceptance(options,{env,fetchFn:f.fetchFn});
  assert.equal(actual.state,'passed');
  assert.equal(f.calls.length,7);
  assert.equal(f.getPeak(),3);
  assert.ok(!JSON.stringify(actual).includes(token));
  const k=actual.kpis;
  assert.equal(k.routingAccuracyPct,100);
  assert.equal(actual.rounds[1].rows.every(r=>r.outputTokens===80),true);
  assert.equal(k.adaptive.rougeLF1Pct,100);
  assert.equal(k.premium.rougeLF1Pct,100);
  assert.ok(k.adaptive.throughputRps>0);
  assert.deepEqual(Object.keys(k.adaptive.meanClientLatencyMsByType),['simple','generation','reasoning']);
  const adaptive=(12*0.1+20*0.4+12*0.3+20*2.5+12*1.25+20*10)/1e6;
  const premium=3*(12*1.25+80*10)/1e6;
  assert.ok(Math.abs(k.pairedSavingsPct-100*(1-adaptive/premium))<1e-10);
  assert.ok(Math.abs(k.adaptive.costPer1kUsd-adaptive*1000/3)<1e-10);
  assert.ok(Math.abs(k.observedTotalInferenceCostUsd-adaptive-premium)<1e-10);
  assert.equal(k.paired.length,3);
  assert.equal(new Set(actual.rounds.flatMap(r=>r.rows.map(row=>row.requestId))).size,6);
});

test('las respuestas demo, proveedor falso o consumos incoherentes invalidan la ronda y detienen el gasto',async()=>{
  for(const override of [{mode:'demo'},{provider:'gemini'},{tokenSource:'estimated'},{partial:true},{inputTokens:0},
    {costUsd:0.20},{costUsd:0.00000001},{requestId:'ausente'},{modelId:'gemini-otro'}]) {
    const f=fixture({tweak:(b,c)=>c.id==='A01'?{...b,...override}:b});
    const report=await runAcceptance(options,{env,fetchFn:f.fetchFn});
    assert.equal(report.state,'incomplete');
    assert.equal(report.kpis,null);
    assert.equal(report.inferenceCallsAttempted,3);
    assert.equal(report.rounds[0].errors[0].caseId,'A01');
    assert.equal(report.rounds[0].rows.length,2);
  }
});

test('el informe conserva un error de enrutamiento real sin redefinir la etiqueta objetivo',async()=>{
  const f=fixture({tweak:(b,c)=>{
    if (b.strategy==='adaptive' && c.id==='A01') {
      const m=catalog[2];
      return {...b,tier:m.tier,modelId:m.id,costUsd:(b.inputTokens*m.inputRate+b.outputTokens*m.outputRate)/1e6};
    }
    return b;
  }});
  const report=await runAcceptance(options,{env,fetchFn:f.fetchFn});
  assert.equal(report.state,'route-mismatch');
  assert.equal(report.kpis.routingCorrect,2);
});
