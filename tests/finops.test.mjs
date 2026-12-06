import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateScenario, scenarioCSV, heldoutDataset } from "../ui/finops.mjs";

const input = { requests:100000, inputTokens:400, outputTokens:150, mix:{economy:60,standard:30,premium:10} };
const close = (actual, expected) => assert.ok(Math.abs(actual-expected)<1e-8,actual + " ≠ " + expected);

test("el escenario de referencia reproduce la descomposición mensual y el gasto marginal", () => {
  const s = estimateScenario(input);
  assert.deepEqual(s.byTier.map(t=>t.requestsProjected),[60000,30000,10000]);
  assert.deepEqual(s.byTier.map(t=>t.monthUsd),[6,14.85,20]);
  close(s.monthUsd,40.85); close(s.premiumMonthUsd,200); close(s.savingsUsd,159.15); close(s.savingsPct,79.575);
  close(s.unitUsd,0.0004085); close(s.marginalPerThousandUsd,0.4085);
  const next=estimateScenario({...input,requests:input.requests+1});
  close(next.monthUsd-s.monthUsd,s.unitUsd);
});
test("cero tráfico tiene gasto cero y marginal calculable con el mismo reparto", () => {
  const s=estimateScenario({...input,requests:0});
  assert.deepEqual([s.monthUsd,s.premiumMonthUsd,s.savingsUsd,s.savingsPct],[0,0,0,null]);
  close(s.unitUsd,0.0004085);
});
test("cero tokens deja en cero el marginal y el gasto, con porcentaje indefinido", () => {
  const s=estimateScenario({...input,inputTokens:0,outputTokens:0});
  assert.deepEqual([s.unitUsd,s.monthUsd,s.premiumMonthUsd,s.savingsPct],[0,0,0,null]);
});
test("reparto totalmente premium y solo entrada o salida", () => {
  for(const [ins,outs,premium] of [[400,0,50],[0,150,150]]) {
    const s=estimateScenario({...input,inputTokens:ins,outputTokens:outs,mix:{economy:0,standard:0,premium:100}});
    assert.equal(s.monthUsd,s.premiumMonthUsd); close(s.monthUsd,premium); assert.equal(s.savingsPct,0);
  }
});
test("acepta mezclas fraccionarias y conserva cantidades y costos sin redondeo previo", () => {
  const s=estimateScenario({...input,requests:7,mix:{economy:33.33,standard:33.33,premium:33.34}});
  close(s.byTier.reduce((a,v)=>a+v.requestsProjected,0),7); close(s.byTier.reduce((a,v)=>a+v.monthUsd,0),s.monthUsd);
  close(s.byTier[0].requestsProjected,2.3331);
});
test("rechaza porcentajes inválidos, números sin valor y promedios fuera del rango", () => {
  for(const [settings,field] of [
    [{mix:{economy:55,standard:20,premium:24}},"mix"],[{mix:{economy:55,standard:20,premium:26}},"mix"],
    [{mix:{economy:-1,standard:1,premium:100}},"economy"],[{mix:{economy:0,standard:0,premium:101}},"premium"],
    [{mix:{economy:NaN,standard:30,premium:10}},"economy"],[{mix:undefined},"economy"],
    [{requests:null},"requests"],[{requests:1.01},"requests"],[{requests:-1},"requests"],
    [{inputTokens:200001},"inputTokens"],[{outputTokens:Infinity},"outputTokens"]
  ]) assert.throws(()=>estimateScenario({...input,...settings}), e=>e instanceof RangeError && e.field===field);
});
test("CSV incluye mezcla, precios, costos y porcentaje sin base como campo vacío", () => {
  const c=scenarioCSV(estimateScenario({...input,requests:0}));
  for(const key of ["reparto","tarifa_entrada","tarifa_salida","solicitudes_mensuales","gasto_router","gasto_premium","costo_marginal_unitario"]) assert.ok(c.includes('"'+key+'"'));
  assert.ok(c.includes('"ahorro_relativo","porcentaje",""'));
  assert.equal(c.split('"modelo_referencia"').length-1,3);
});
const perfect = {correct:3,accuracyPct:100,macroF1Pct:100,confusion:[[1,0,0],[0,1,0],[0,0,1]],errors:[]};
const fixture = {tiers:["economy","standard","premium"],datasets:[
  {id:"v1-regression",count:1}, {id:"v2-holdout",count:3,v1:perfect,v2:perfect}
]};
test("elige el conjunto reservado y rechaza resultados incompletos o internamente incompatibles", () => {
  assert.equal(heldoutDataset(fixture).item.id,"v2-holdout");
  const invalid = [
    {}, {...fixture,tiers:["economy","economy","premium"]},
    {...fixture,datasets:[{...fixture.datasets[1],count:4}]},
    {...fixture,datasets:[{...fixture.datasets[1],v2:{...perfect,correct:2}}]},
    {...fixture,datasets:[{...fixture.datasets[1],v2:{...perfect,macroF1Pct:105}}]}
  ];
  for(const item of invalid) assert.throws(()=>heldoutDataset(item),/incompletos/);
});
