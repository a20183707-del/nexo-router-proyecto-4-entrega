import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {evaluateV4} from '../scripts/eval-ciego-v4.mjs';

const saved=JSON.parse(await readFile(new URL('../docs/evidencia/evaluacion-ciega-v4.json',import.meta.url),'utf8'));
test('el corpus ciego contiene 75 consultas únicas, equilibra dominio y nivel y precede a la evaluación',()=>{
  assert.equal(saved.count,75);
  assert.equal(new Set(saved.cases.map(c=>c.prompt)).size,75);
  assert.equal(new Set(saved.cases.map(c=>c.id)).size,75);
  assert.ok(Date.parse(saved.frozenAt)<=Date.parse(saved.classifierFrozenAt));
  assert.ok(Date.parse(saved.classifierFrozenAt)<=Date.parse(saved.measuredAt));
  for(const domain of Object.keys(saved.domainCounts))for(const tier of saved.tierOrder) {
    assert.equal(saved.cases.filter(c=>c.domain===domain&&c.expectedTier===tier).length,5);
  }
  assert.ok(saved.cases.every(c=>c.rationale.length>15));
  const short=saved.cases.filter(c=>c.challenge==='razonamiento breve');
  const long=saved.cases.filter(c=>c.challenge==='extracción extensa');
  assert.equal(short.length,8);
  assert.equal(long.length,5);
  assert.ok(short.every(c=>c.expectedTier==='premium'&&c.prompt.length<=100));
  assert.ok(long.every(c=>c.expectedTier==='economy'&&c.prompt.length>=350));
});
test('dos implementaciones congeladas reproducen las 150 predicciones y las tasas asimétricas con su denominador correcto',async()=>{
  const rerun=await evaluateV4();
  assert.deepEqual(rerun.cases,saved.cases);assert.deepEqual(rerun.classifiers,saved.classifiers);
  assert.deepEqual(rerun.engineFilesSha256,saved.engineFilesSha256);assert.deepEqual(rerun.changeCounts,saved.changeCounts);
  assert.equal(saved.changeCounts.changed,saved.changeCounts.corrected+saved.changeCounts.regressed+saved.changeCounts.wrongBoth);
  for(const s of rerun.classifiers){
    const rows=rerun.cases, pred=r=>r.predictions[s.classifier];
    const cases=(exp,chosen)=>rows.filter(c=>c.expectedTier===exp&&pred(c)===chosen).length;
    const percent=(exp,chosen)=>100*cases(exp,chosen)/rows.filter(c=>c.expectedTier===exp).length;
    assert.equal(s.asymmetric.premiumRecallPct,percent('premium','premium'));
    assert.equal(s.asymmetric.premiumToEconomy.n,cases('premium','economy'));
    assert.equal(s.asymmetric.economyToPremium.pct,percent('economy','premium'));
    assert.equal(s.errors.length+s.correct,75);
    for(const group of [s.byDomain,s.byChallenge,s.byLength]){
      assert.equal(Object.values(group).reduce((sum,item)=>sum+item.count,0),75);
      assert.equal(Object.values(group).reduce((sum,item)=>sum+item.correct,0),s.correct);
    }
  }
});
