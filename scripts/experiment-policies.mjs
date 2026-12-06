import {createHash} from 'node:crypto';
import {readFile,writeFile,rename} from 'node:fs/promises';
import {freemem} from 'node:os';
import {pathToFileURL} from 'node:url';
import {POLICY_CASES} from './fixtures/policy-v4-cases.mjs';
import {createObserver} from './ollama-stream-observer.mjs';
import {clearResident,ollamaRssMiB,scenarioCost,vertexCatalog} from './experiment-parallel.mjs';
import {rougeLF1} from '../core/benchmark.mjs';

export const FROZEN_SHA='170e23ac3193512ffb06865dd2b4c359a8b759485589583b40c41ea3f97f936e';
const MODELS={economy:'smollm2:135m',standard:'qwen2.5:0.5b',premium:'qwen2.5:1.5b'};
const GENERATION={seed:20261124,temperature:0,num_predict:96,num_ctx:1024};
const site='http://127.0.0.1:18614',ollama='http://127.0.0.1:11435';
const sum=(rows,f)=>rows.reduce((n,r)=>n+f(r),0);
const avg=(rows,f)=>rows.length?sum(rows,f)/rows.length:null;
const sha=value=>createHash('sha256').update(value).digest('hex');
const now=()=>new Date().toISOString();
export function orderFor(index,arms=['semantic','balanced']){return index%2?[...arms].reverse():[...arms];}
async function json(url,init) {
  const response=await fetch(url,{...init,redirect:'error',signal:AbortSignal.timeout(150000)});
  if (!response.ok){let code='';try{code=(await response.json()).error?.code || '';}catch{} throw Error('HTTP '+response.status+' '+code);}
  return response.json();
}
export function measurements(cases,classifier){
  const ok=cases.filter(c=>c.runs[classifier]?.ok);
  const rows=ok.map(c=>c.runs[classifier]);
  const tierCounts=Object.fromEntries(Object.keys(MODELS).map(t=>[t,rows.filter(r=>r.selectedTier===t).length]));
  const passed=sum(rows,r=>r.checks.filter(c=>c.pass).length),total=sum(rows,r=>r.checks.length),cost=sum(rows,r=>r.scenarioCostUsd);
  return {classifier,requests:cases.length,successes:ok.length,errors:cases.length-ok.length,providerCalls:sum(cases,c=>c.runs[classifier]?.observedProviderCalls??0),
    accuracyPct:cases.length?100*ok.filter(c=>c.runs[classifier].selectedTier===c.expectedTier).length/cases.length:null,premiumSelections:tierCounts.premium,tierCounts,
    inputTokens:sum(rows,r=>r.inputTokens),outputTokens:sum(rows,r=>r.outputTokens),rougeLF1Pct:avg(rows,r=>r.rougeLF1Pct),
    checks:{passed,total,passPct:total?100*passed/total:null},meanLatencyMs:avg(rows,r=>r.latencyMs),scenarioCostUsd:cost,scenarioCostPer1kUsd:rows.length?1000*cost/rows.length:null,measuredCostUsd:null};
}
export function comparePolicies(cases){
  const policies=['semantic','balanced'].map(key=>measurements(cases,key));const [v3,v4]=policies;
  const pairs=cases.filter(c=>c.runs.semantic?.ok&&c.runs.balanced?.ok);
  const changed=pairs.filter(c=>c.runs.semantic.modelId!==c.runs.balanced.modelId);
  const same=pairs.filter(c=>c.runs.semantic.modelId===c.runs.balanced.modelId);
  const delta=pairs.length===cases.length?v3.scenarioCostUsd-v4.scenarioCostUsd:null;
  return {policies,comparison:{changedRoutes:changed.length,changedCaseIds:changed.map(c=>c.id),completePairs:pairs.length,sameModelPairs:same.length,
    identicalAnswersForSameModel:same.filter(c=>c.runs.semantic.answer===c.runs.balanced.answer).length,premiumDelta:v4.premiumSelections-v3.premiumSelections,
    scenarioSavingsUsd:delta,scenarioSavingsPct:delta!==null&&v3.scenarioCostUsd?100*delta/v3.scenarioCostUsd:null,measuredCostUsd:null}};
}
async function classifierFiles() {
  const names=['engine.mjs','semantic/router.mjs','semantic/prototypes.mjs','semantic/weights.mjs','balanced/router.mjs','balanced/coefficients.mjs','balanced/features.mjs','balanced/policy.mjs'];
  return Object.fromEntries(await Promise.all(names.map(async file=>['core/'+file,sha(await readFile(new URL('../core/'+file,import.meta.url)))])));
}
const classifierArms={semantic:{classifier:'semantic',strategy:'adaptive'},balanced:{classifier:'balanced',strategy:'adaptive'}};
export async function runPairedExperiment({
  arms=classifierArms, summarize=comparePolicies,
  title='Comparación emparejada de clasificadores semantic V3 y balanced V4 con inferencia local real'
}={}){
  const armKeys=Object.keys(arms);
  if(armKeys.length!==2) throw Error('El diseño requiere dos brazos.');
  const data=new URL('./fixtures/policy-v4-cases.mjs',import.meta.url);
  if(sha(await readFile(data))!==FROZEN_SHA) throw Error('La huella de los casos no coincide con el prerregistro.');
  const fingerprints=await classifierFiles();
  const startedAtUtc=now(),start=performance.now();const clock=()=>performance.now()-start;
  let active=null,rssPeak=0,lowMemStop=false;
  const dispose=await createObserver(payload=>{
    if(!active||active.prompt!==payload.prompt)return null;
    active.calls++;
    if(active.calls!==1)throw Error('Se detectó una segunda generación para la misma solicitud.');
    active.model=payload.model;
    return active.trace;
  },clock,{options:GENERATION,after:(payload,value)=>{
    active.observed={inputTokens:value.prompt_eval_count,outputTokens:value.eval_count,answerSha256:sha(value.response.trim()),options:payload.options,done:value.done,doneReason:value.done_reason};
  }});
  const monitor=setInterval(async()=>{
    try{const rss=await ollamaRssMiB();if(rss!==null)rssPeak=Math.max(rssPeak,rss);
      if(rss>3584||freemem()<768*1048576)lowMemStop=true;}catch{}
  },400);
  try{
    const status=await json(site+'/api/status');
    if(!status.ollama?.available||Object.entries(MODELS).some(([tier,id])=>status.ollama.models.find(x=>x.tier===tier)?.id!==id))throw Error('Faltan los tres modelos configurados para el ensayo.');
    const version=await json(ollama+'/api/version'),catalog=(await json(ollama+'/api/tags')).models.filter(m=>Object.values(MODELS).includes(m.name)).map(m=>({id:m.name,digest:m.digest,bytes:m.size,quantization:m.details?.quantization_level}));
    const cases=[];
    for(const [index,item] of POLICY_CASES.entries()){
      const c={id:item.id,type:item.type,expectedTier:item.expectedTier,prompt:item.prompt,reference:item.reference,controls:item.controls,order:orderFor(index,armKeys),runs:{}};
      for(const key of c.order){
        const {classifier,strategy}=arms[key];
        if(lowMemStop)throw Error('El ensayo alcanzó el límite de memoria.');
        await clearResident();
        const before=await json(ollama+'/api/ps');
        if(before.models.length)throw Error('Quedó un modelo residente antes del caso '+item.id);
        const apiRequest={prompt:item.prompt,mode:'ollama',strategy,classifier,cache:false};
        active={prompt:item.prompt,calls:0,observed:null,model:null,trace:{fragmentTimesMs:[]}};
        const from=performance.now(),ts=now();
        try{
          const r=await json(site+'/api/route',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(apiRequest)});
          const ms=performance.now()-from;
          if(active.calls!==1||!active.observed?.done||!active.trace.fragmentTimesMs.length||r.modelId!==active.model||r.providerCalls!==1||r.cacheStatus!=='off'||r.mode!=='ollama')throw Error('No se acreditó una generación real y sin caché por consulta.');
          if(r.classifier!==classifier||r.strategy!==strategy)throw Error('La API no devolvió la política solicitada.');
          if(sha(r.answer)!==active.observed.answerSha256 || r.inputTokens!==active.observed.inputTokens || r.outputTokens!==active.observed.outputTokens)throw Error('La respuesta de la API difiere del texto o conteo observado directamente en Ollama.');
          const checks=item.controls.map(check=>({name:check.name,pass:new RegExp(check.pattern,'iu').test(r.answer)}));
          c.runs[key]={ok:true,startedAtUtc:ts,completedAtUtc:now(),requestId:r.requestId,selectedTier:r.tier,modelId:r.modelId,
            classifier:r.classifier,strategy:r.strategy,classifiedType:r.queryType,score:r.score,answer:r.answer,inputTokens:r.inputTokens,outputTokens:r.outputTokens,latencyMs:ms,providerLatencyMs:r.providerLatencyMs,loadDurationMs:r.loadDurationMs,
            partial:r.partial,rougeLF1Pct:100*rougeLF1(r.answer,item.reference),checks,scenarioCostUsd:scenarioCost(r,r.tier),measuredCostUsd:null,cacheStatus:r.cacheStatus,observedProviderCalls:active.calls,
            audit:{modelsResidentBefore:[],modelDigest:catalog.find(x=>x.id===r.modelId)?.digest,forwardedOptions:active.observed.options,rawAnswerSha256:active.observed.answerSha256,
              textFragments:active.trace.fragmentTimesMs.length,firstEmissionAtMs:active.trace.fragmentTimesMs[0],lastEmissionAtMs:active.trace.fragmentTimesMs.at(-1)}};
        }catch(error){
          c.runs[key]={ok:false,startedAtUtc:ts,completedAtUtc:now(),latencyMs:performance.now()-from,error:error.message,observedProviderCalls:active.calls};
        }finally{active=null;}
      }
      cases.push(c);console.log(c.id,...c.order.map(key=>key+' '+(c.runs[key].ok?c.runs[key].selectedTier:c.runs[key].error)));
    }
    const summary=summarize(cases);
    const unchanged=JSON.stringify(fingerprints)===JSON.stringify(await classifierFiles());
    if(!unchanged)throw Error('El código de clasificación cambió durante la medición. Repita después de estabilizar el checkout.');
    return {experiment:title,startedAtUtc,completedAtUtc:now(),wallClockMs:clock(),
      caseCount:cases.length,fixtureSha256:FROZEN_SHA,preRegistration:{fixedAtUtc:'2026-11-25T02:46:12.209Z',controlCount:POLICY_CASES.reduce((n,c)=>n+c.controls.length,0),perLevel:4,classifierFilesSha256:fingerprints},fixture:'scripts/fixtures/policy-v4-cases.mjs',configuration:{ollamaVersion:version.version,catalog,
        cache:false,seed:GENERATION.seed,temperature:GENERATION.temperature,maxOutputTokens:GENERATION.num_predict,contextTokens:GENERATION.num_ctx,
        concurrency:1,modelColdStartPerCall:true,peakSampledOllamaRssMiB:rssPeak||null,systemFileCache:'No purgada',strategy:new Set(Object.values(arms).map(a=>a.strategy)).size===1?Object.values(arms)[0].strategy:'paired',arms,mode:'ollama',
        controls:'El observador conserva el prompt/modelo y los campos del sitio, habilita streaming para auditar y fija únicamente seed, temperature, num_ctx y num_predict. Se descargan los modelos residentes antes de cada llamada; el proceso y el caché de archivos del SO permanecen activos.'},
      rates:{source:'infra/catalogo-vertex-global.json',priceSource:vertexCatalog.economy.priceSource,priceCheckedOn:vertexCatalog.economy.priceCheckedOn,byTier:vertexCatalog,
        interpretation:'Los tokens efectivamente contados por Ollama se valorizan hipotéticamente como tokens Gemini. La tokenización, la salida y los importes reales podrían diferir. No se llamó a Vertex AI.'},
      ...summary,cases,limitations:'Doce casos intencionales, cuatro por nivel. Una generación por política y caso, orden contrabalanceado. La presencia de términos y ROUGE-L contra una sola referencia no acreditan corrección semántica integral.'};
  }finally{clearInterval(monitor);await dispose();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv[2]!=='--run'||!process.argv[3])console.log('Use --run ARCHIVO.json con el daemon y el sitio locales del ensayo. Véase docs/experimento-politicas-v4.md.');
  else{
    const target=process.argv[3],report=await runPairedExperiment();
    await writeFile(target+'.tmp',JSON.stringify(report,null,2)+'\n');await rename(target+'.tmp',target);
    if(report.comparison.completePairs!==report.caseCount)process.exitCode=1;
  }
}
