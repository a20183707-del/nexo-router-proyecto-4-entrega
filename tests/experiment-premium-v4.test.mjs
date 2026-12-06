import test from 'node:test';
import assert from 'node:assert/strict';
import {compareAgainstPremium,efficiency} from '../scripts/experiment-premium-v4.mjs';
import {orderFor} from '../scripts/experiment-policies.mjs';

function response(selectedTier,cost,time,passed){
  return {ok:true,selectedTier,modelId:selectedTier,answer:'salida',checks:[{pass:passed}],
    inputTokens:9,outputTokens:2,scenarioCostUsd:cost,observedProviderCalls:1,rougeLF1Pct:50,latencyMs:time};
}
const cases=[
  {id:'x',expectedTier:'economy',type:'simple',runs:{adaptive:response('economy',.002,200,true),premium:response('premium',.006,500,true)}},
  {id:'y',expectedTier:'premium',type:'reasoning',runs:{adaptive:response('premium',.006,800,false),premium:response('premium',.006,500,false)}}
];
test('El comparador usa premium como denominador y duración en segundos para el rendimiento',()=>{
  const {policies:[a,p],comparison:c}=compareAgainstPremium(cases);
  assert.equal(a.classifier,p.classifier); assert.equal(a.strategy,'adaptive');assert.equal(p.strategy,'premium');
  assert.equal(a.scenarioCostPer1kUsd,4);assert.equal(p.scenarioCostPer1kUsd,6);
  assert.ok(Math.abs(c.scenarioSavingsPct-100/3)<1e-10);assert.ok(Math.abs(c.efficiencyScore-50)<1e-10);
  assert.equal(p.efficiencyScore,0);assert.equal(c.deltaAccuracyPp,50);assert.equal(c.deltaChecksPp,0);
  assert.equal(a.throughputRps,2);assert.equal(a.byType.simple.meanLatencyMs,200);assert.equal(a.byType.generation.p95LatencyMs,null);
  assert.equal(c.identicalAnswersForSameModel,1);assert.equal(a.providerCalls+p.providerCalls,4);
  assert.deepEqual(orderFor(1,['adaptive','premium']),['premium','adaptive']);
});
test('Errores, escenarios más caros y costos cero no crean ahorro ni índices ficticios',()=>{
  assert.equal(efficiency(100,-10),0);assert.equal(efficiency(0,15),0);assert.equal(efficiency(70,null),null);
  const partial=structuredClone(cases);partial[1].runs.premium={ok:false,latencyMs:450};
  const r=compareAgainstPremium(partial);assert.equal(r.comparison.completePairs,1);assert.equal(r.comparison.scenarioSavingsPct,null);
  assert.equal(r.policies[1].throughputRps,1000/950);assert.equal(r.policies[1].efficiencyScore,null);
  const zero=structuredClone(cases);for(const c of zero)c.runs.premium.scenarioCostUsd=0;
  assert.equal(compareAgainstPremium(zero).comparison.efficiencyScore,null);
});
