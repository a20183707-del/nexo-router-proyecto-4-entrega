import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {blindEvaluation} from '../scripts/eval-ciego-v3.mjs';

test('el banco ciego conserva nueve casos por dominio, dieciocho por clase y justificaciones previas',async()=>{
  const r=await blindEvaluation();
  assert.equal(r.count,54);assert.equal(Object.keys(r.domainCounts).length,6);
  assert.deepEqual(Object.values(r.expectedCounts),[18,18,18]);
  for(const domain of Object.keys(r.domainCounts))for(const tier of r.tierOrder){
    assert.equal(r.cases.filter(c=>c.domain===domain && c.expectedTier===tier).length,3);
  }
  assert.ok(r.cases.every(c=>c.rationale.length>15));
});
test('los resultados distribuidos se reproducen y cada discrepancia figura en la matriz y su detalle',async()=>{
  const saved=JSON.parse(await readFile(new URL('../docs/evidencia/evaluacion-ciega-v3.json',import.meta.url),'utf8'));
  const r=await blindEvaluation();
  assert.deepEqual(r.classifiers,saved.classifiers);assert.deepEqual(r.engineFilesSha256,saved.engineFilesSha256);
  assert.deepEqual(r.cases,saved.cases);assert.ok(Date.parse(saved.frozenAt)<=Date.parse(saved.measuredAt));
  for(const s of r.classifiers){
    const errors=r.cases.filter(c=>c.predictions[s.classifier]!==c.expectedTier);
    assert.equal(s.correct+errors.length,r.count);
    assert.deepEqual(errors.map(c=>c.id),s.errors.map(c=>c.id));
    const matrix=r.tierOrder.map(expected=>r.tierOrder.map(selected=>r.cases.filter(c=>c.expectedTier===expected&&c.predictions[s.classifier]===selected).length));
    assert.deepEqual(s.confusion,matrix);assert.equal(s.macroF1Pct,s.perClass.reduce((sum,c)=>sum+c.f1Pct,0)/3);
  }
});
