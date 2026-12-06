import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectCloudEvidence} from '../core/cloud-evidence.mjs';
import {CASES, runAcceptance} from '../scripts/acceptance-live.mjs';

async function contract() {
  const env={ROUTER_ID_TOKEN:'fixture'};
  const logs=[];
  const catalog=Object.entries({economy:1,standard:2,premium:3}).map(([tier,rate])=>({
    tier,id:'gemini-qa-'+tier,inputRate:rate,cachedInputRate:rate/2,outputRate:rate*4}));
  const report=await runAcceptance({mode:'execute',url:'https://fixture.run.app',maxUsd:0.30},{
    env, fetchFn:async (url,init) => {
      if (url.endsWith('/api/status')) return Response.json({provider:'vertex',liveAvailable:true,liveModels:catalog,maxRequestUsd:0.05});
      const body=JSON.parse(init.body), item=CASES.find(c=>c.prompt===body.prompt);
      const tier=body.strategy==='premium'?'premium':item.expectedTier;
      const m=catalog.find(row=>row.tier===tier), costUsd=(8*m.inputRate+2*m.cachedInputRate+7*m.outputRate)/1e6;
      const requestId=crypto.randomUUID();
      logs.push({timestamp:new Date().toISOString(),revision:'lab-r001',requestId,tier,model:m.id,classifier:body.classifier,
        inputTokens:10,outputTokens:7,costUsd,latencyMs:2,provider:'vertex',mode:'live',event:'route'});
      return Response.json({provider:'vertex',mode:'live',tier,modelId:m.id,strategy:body.strategy,classifier:body.classifier,
        tokenSource:'provider',requestId,inputTokens:10,cachedInputTokens:2,outputTokens:7,costUsd,latencyMs:2,answer:item.reference,partial:false});
    }});
  return {report,logs};
}

test('dos archivos del contrato de aceptación permiten recalcular costos y latencias sin confiar en su resumen',async()=>{
  const {report,logs}=await contract();
  const original=report.kpis.pairedSavingsPct;
  report.kpis.pairedSavingsPct=-999;
  const inspected=inspectCloudEvidence(report,logs.reverse());
  assert.equal(inspected.matchedTraces,6);assert.equal(inspected.correct,3);
  assert.ok(Math.abs(inspected.savingsPct-original)<1e-9);
  assert.ok(inspected.rows.every(row=>row.latencyByType.reasoning>=0 && row.rps>0));
});
test('el visor rechaza métricas adulteradas, trazas repetidas e incompletas y niveles incompatibles',async()=>{
  const {report,logs}=await contract();
  assert.throws(()=>inspectCloudEvidence(report,logs.slice(0,5)));
  assert.throws(()=>inspectCloudEvidence(report,[...logs,logs[0]]));
  assert.throws(()=>inspectCloudEvidence({...report,state:'incomplete'},logs));
  const other=structuredClone(report);other.rounds[1].rows[0].selectedTier='economy';
  assert.throws(()=>inspectCloudEvidence(other,logs));
  logs[0].outputTokens++;
  assert.throws(()=>inspectCloudEvidence(report,logs));
});
