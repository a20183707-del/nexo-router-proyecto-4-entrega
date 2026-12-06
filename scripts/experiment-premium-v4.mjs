import {createHash} from 'node:crypto';
import {readFile,writeFile,rename} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {measurements,runPairedExperiment} from './experiment-policies.mjs';

const protocolURL=new URL('./fixtures/finops-premium-v4-protocol.json',import.meta.url);
const protocolSha='38e8853832f63797928c36236e825bc6175bf1d0fe382e01db08c0000f71e3bc';
const groups=['simple','generation','reasoning'];
export function efficiency(accuracyPct,savingsPct){
  if (accuracyPct==null||savingsPct==null)return null;
  const s=Math.max(0,savingsPct);
  return accuracyPct>0&&s>0?2*accuracyPct*s/(accuracyPct+s):0;
}
function latencyBreakdown(cases,strategy){
  return Object.fromEntries(groups.map(type=>{
    const targets=cases.filter(c=>c.type===type);
    const times=targets.map(c=>c.runs[strategy]).filter(r=>r?.ok).map(r=>r.latencyMs).sort((a,b)=>a-b);
    return [type,{requests:targets.length,successes:times.length,
      meanLatencyMs:times.length?times.reduce((sum,v)=>sum+v,0)/times.length:null,
      p95LatencyMs:times.length?times[Math.ceil(times.length*.95)-1]:null}];
  }));
}
export function compareAgainstPremium(cases){
  const policies=['adaptive','premium'].map(strategy=>{
    const stats=measurements(cases,strategy);
    const serviceMs=cases.reduce((sum,c)=>sum+(c.runs[strategy]?.latencyMs??0),0);
    return {...stats,classifier:'balanced',strategy,serviceMs,throughputRps:serviceMs?1000*stats.successes/serviceMs:null,byType:latencyBreakdown(cases,strategy)};
  });
  const [adaptive,premium]=policies;
  const pairs=cases.filter(c=>c.runs.adaptive?.ok&&c.runs.premium?.ok);
  const complete=pairs.length>0&&pairs.length===cases.length;
  const scenarioSavingsUsd=complete?premium.scenarioCostUsd-adaptive.scenarioCostUsd:null;
  const scenarioSavingsPct=complete&&premium.scenarioCostUsd>0?100*scenarioSavingsUsd/premium.scenarioCostUsd:null;
  const delta=(a,b)=>complete&&a!=null&&b!=null?a-b:null;
  for(const p of policies){
    p.savingsPctComparedToPremium=p.strategy==='adaptive'?scenarioSavingsPct:(complete&&premium.scenarioCostUsd>0?0:null);
    p.efficiencyScore=efficiency(p.accuracyPct,p.savingsPctComparedToPremium);
  }
  const same=pairs.filter(c=>c.runs.adaptive.modelId===c.runs.premium.modelId);
  return {policies,comparison:{completePairs:pairs.length,sameModelPairs:same.length,identicalAnswersForSameModel:same.filter(c=>c.runs.adaptive.answer===c.runs.premium.answer).length,
    changedRoutes:pairs.length-same.length,premiumDelta:delta(adaptive.premiumSelections,premium.premiumSelections),scenarioSavingsUsd,scenarioSavingsPct,
    deltaAccuracyPp:delta(adaptive.accuracyPct,premium.accuracyPct),deltaRougePp:delta(adaptive.rougeLF1Pct,premium.rougeLF1Pct),
    deltaChecksPp:delta(adaptive.checks.passPct,premium.checks.passPct),efficiencyScore:adaptive.efficiencyScore,measuredCostUsd:null}};
}
async function execute(target){
  const raw=await readFile(protocolURL);
  if(createHash('sha256').update(raw).digest('hex')!==protocolSha)throw Error('Cambió el prerregistro FinOps.');
  const protocol=JSON.parse(raw);
  const report=await runPairedExperiment({arms:protocol.arms,summarize:compareAgainstPremium,title:'Comparación FinOps V4 con inferencia Ollama real. Balanced adaptativa frente a premium fijo.'});
  if(report.caseCount!==protocol.caseCount||report.fixtureSha256!==protocol.fixtureSha256||report.preRegistration.controlCount!==protocol.controlCount)throw Error('El banco difiere del prerregistro.');
  const {seed,temperature,maxOutputTokens,contextTokens,concurrency,cache}=report.configuration;
  const actual=[seed,temperature,maxOutputTokens,contextTokens,concurrency,cache];
  const expected=['seed','temperature','num_predict','num_ctx','concurrency','cache'].map(k=>protocol.inference[k]);
  if(!actual.every((v,i)=>v===expected[i]))throw Error('La generación difiere del prerregistro.');
  report.preRegistration={...report.preRegistration,protocolPath:'scripts/fixtures/finops-premium-v4-protocol.json',protocolSha256:protocolSha,protocolFixedAtUtc:protocol.registeredAtUtc,priorExposure:protocol.priorExposure};
  report.comparison.overallWallThroughputRps=1000*report.policies.reduce((n,p)=>n+p.successes,0)/report.wallClockMs;
  report.comparison.efficiencyDefinition='A = porcentaje de rutas que coinciden con la etiqueta. S = máximo entre cero y ahorro porcentual contra premium. RES = 2 × A × S / (A + S), cero si uno es cero.';
  await writeFile(target+'.tmp',JSON.stringify(report,null,2)+'\n'); await rename(target+'.tmp',target);
  if(report.comparison.completePairs!==report.caseCount) process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv[2]!=='--run'||!process.argv[3])console.log('Use --run ARCHIVO.json con los dos servicios locales. Véase docs/finops-premium-v4.md.');
  else await execute(process.argv[3]);
}
