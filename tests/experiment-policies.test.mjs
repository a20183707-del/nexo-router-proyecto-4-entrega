import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {POLICY_CASES} from '../scripts/fixtures/policy-v4-cases.mjs';
import {FROZEN_SHA,orderFor,comparePolicies} from '../scripts/experiment-policies.mjs';

test('El corpus de V4 conserva su preregistro y alterna cuál política genera primero',async()=>{
  const bytes=await readFile(new URL('../scripts/fixtures/policy-v4-cases.mjs',import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),FROZEN_SHA);
  assert.equal(new Set(POLICY_CASES.map(c=>c.prompt)).size,12);
  assert.equal(POLICY_CASES.reduce((n,c)=>n+c.controls.length,0),27);
  for(const c of POLICY_CASES)for(const k of c.controls)assert.ok(new RegExp(k.pattern,'iu').test(c.reference),c.id+' '+k.name);
  assert.equal(POLICY_CASES.filter((_,i)=>orderFor(i)[0]==='balanced').length,6);
});
test('El comparador cuenta dos llamadas reales con rutas idénticas y conserva ahorro nulo si falta evidencia',()=>{
  const sample={ok:true,selectedTier:'economy',modelId:'smollm2:135m',answer:'443',checks:[{pass:true}],inputTokens:12,outputTokens:2,scenarioCostUsd:.00001,observedProviderCalls:1,rougeLF1Pct:100,latencyMs:500};
  const c={id:'one',expectedTier:'economy',runs:{semantic:sample,balanced:{...sample}}};
  const result=comparePolicies([c]);
  assert.equal(result.comparison.changedRoutes,0);assert.equal(result.comparison.identicalAnswersForSameModel,1);
  assert.equal(result.comparison.scenarioSavingsPct,0);assert.equal(result.policies.reduce((n,p)=>n+p.providerCalls,0),2);
  c.runs.balanced={ok:false,observedProviderCalls:0};assert.equal(comparePolicies([c]).comparison.scenarioSavingsPct,null);
});
test('La diferencia de costo y selecciones premium utiliza el signo V4 frente a V3',()=>{
  const sample={ok:true,selectedTier:'premium',modelId:'pro',answer:'ok',checks:[{pass:true}],inputTokens:5,outputTokens:10,scenarioCostUsd:.006,observedProviderCalls:1,rougeLF1Pct:22,latencyMs:250};
  const c={id:'test',expectedTier:'standard',runs:{semantic:sample,balanced:{...sample,selectedTier:'standard',modelId:'mid',scenarioCostUsd:.004}}};
  const r=comparePolicies([c]);assert.equal(r.comparison.premiumDelta,-1);assert.equal(r.comparison.changedRoutes,1);
  assert.equal(r.policies[1].accuracyPct,100);assert.equal(r.policies[0].accuracyPct,0);assert.ok(Math.abs(r.comparison.scenarioSavingsPct-100/3)<1e-12);
});
