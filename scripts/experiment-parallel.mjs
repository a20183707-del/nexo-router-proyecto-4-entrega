import {createHash} from 'node:crypto';
import {readFile,writeFile,rename,readdir} from 'node:fs/promises';
import {freemem} from 'node:os';
import {pathToFileURL} from 'node:url';
import {PARALLEL_CASES} from './fixtures/parallel-telecom.mjs';
import {createObserver} from './ollama-stream-observer.mjs';
import {rougeLF1} from '../core/benchmark.mjs';
export const vertexCatalog=JSON.parse(await readFile(new URL('../infra/catalogo-vertex-global.json',import.meta.url),'utf8'));

const expectedModels={economy:'smollm2:135m',standard:'qwen2.5:0.5b',premium:'qwen2.5:1.5b'};
const daemon='http://127.0.0.1:11435';
const site='http://127.0.0.1:18614';
const sum=(arr,fn)=>arr.reduce((n,r)=>n+fn(r),0);
const rounded=n=>Math.round(n*1000)/1000;
const nap=ms=>new Promise(r=>setTimeout(r,ms));
async function json(url,init) {
  const deadline=AbortSignal.timeout(150000);
  const signal=init?.signal?AbortSignal.any([deadline,init.signal]):deadline;
  const response=await fetch(url,{...init,redirect:'error',signal});
  if (!response.ok) {let code;try{code=(await response.json()).error?.code;}catch{} throw Error('HTTP '+response.status+(code?' · '+code:''));}
  return response.json();
}
function post(url,data,signal) {return json(url,{method:'POST',signal,headers:{'content-type':'application/json'},body:JSON.stringify(data)});}
export function scoreAnswer(text,item) {
  return {rougeLF1Pct:100*rougeLF1(text,item.reference),checks:item.checks.map(([name,pattern])=>({name,pass:new RegExp(pattern,'iu').test(text)}))};
}

// A/B/A is stronger evidence than overlapping HTTP intervals: a distinct model emitted
// a text fragment strictly between two emissions from the first model.
export function interleavingEvidence(rows) {
  const examples=[];
  for (const first of rows) {
    const a=first.trace?.fragmentTimesMs || [];
    if(a.length<2)continue;
    for(const second of rows) {
      const b=second.trace?.fragmentTimesMs || [];
      if(!second.modelId || second.modelId===first.modelId || !b.length) continue;
      const contained=b.find(t=>t>a[0] && t<a.at(-1));
      if(contained===undefined) continue;
      const i=a.findIndex(t=>t>contained);
      if(i<1)continue;
      const earlier=a.slice(0,i).findLast(t=>t<contained);
      if(earlier===undefined)continue;
      examples.push({firstCase:first.caseId,secondCase:second.caseId,firstModel:first.modelId,secondModel:second.modelId,fragmentA1Ms:earlier,fragmentBMs:contained,fragmentA2Ms:a[i]});
    }
  }
  return examples;
}
export function peakHttp(rows) {
  const events=rows.flatMap(r=>[[r.startMs,1],[r.endMs,-1]]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  let n=0,peak=0;for(const [,delta] of events){n+=delta;peak=Math.max(peak,n);}return peak;
}
export function summarize(strategy,batches,results,wallMs) {
  const ok=results.filter(r=>r.ok), n=results.length;
  const acc=rows=>rows.length?100*rows.filter(r=>r.selectedTier===r.expectedTier).length/rows.length:null;
  const average=(rows,fn)=>rows.length?sum(rows,fn)/rows.length:null;
  const cost=sum(ok,r=>r.scenarioCostUsd);
  const byTier={};
  for(const tier of Object.keys(expectedModels)){
    const group=ok.filter(r=>r.selectedTier===tier);
    byTier[tier]={requests:group.length,meanLatencyMs:average(group,r=>r.latencyMs),meanRougeLF1Pct:average(group,r=>r.rougeLF1Pct),
      inputTokens:sum(group,r=>r.inputTokens),outputTokens:sum(group,r=>r.outputTokens),scenarioCostUsd:sum(group,r=>r.scenarioCostUsd)};
  }
  return {strategy,requests:n,successes:ok.length,errors:n-ok.length,accuracyPct:n?100*ok.filter(r=>r.selectedTier===r.expectedTier).length/n:null,
    successfulAccuracyPct:acc(ok),meanRougeLF1Pct:average(ok,r=>r.rougeLF1Pct),meanLatencyMs:average(ok,r=>r.latencyMs),
    wallMs,throughputRps:wallMs?1000*ok.length/wallMs:null,inputTokens:sum(ok,r=>r.inputTokens),outputTokens:sum(ok,r=>r.outputTokens),
    scenarioCostUsd:cost,scenarioCostPer1kUsd:ok.length?cost*1000/ok.length:null,measuredCostUsd:null,byTier,batches,results};
}

export async function clearResident() {
  const before=(await json(daemon+'/api/ps')).models;
  for(const row of before)await post(daemon+'/api/generate',{model:row.name,keep_alive:0});
  for(let i=0;i<80;i++){
    if(!(await json(daemon+'/api/ps')).models.length)return;
    await nap(100);
  }
  throw Error('No se pudieron descargar de memoria todos los modelos antes de iniciar el bloque.');
}

export async function ollamaRssMiB() {
  if (process.platform !== 'linux') return null;
  const ids=(await readdir('/proc')).filter(id=>/^\d+$/.test(id));
  const rss=await Promise.all(ids.map(async id=>{
    try {
      const comm=(await readFile('/proc/'+id+'/comm','utf8')).trim();
      if(!['ollama','llama-server','ollama_llama_ser'].includes(comm))return 0;
      const status=await readFile('/proc/'+id+'/status','utf8');
      if(Number(status.match(/^Uid:\s+(\d+)/m)?.[1])!==process.getuid())return 0;
      return Number(status.match(/^VmRSS:\s+(\d+)/m)?.[1]||0)/1024;
    } catch { return 0; }
  }));
  const value=sum(rss,n=>n);
  return value>0?rounded(value):null;
}

export function scenarioCost(row,tier) {
  const rate=vertexCatalog[tier];
  if(!rate || ![row.inputTokens,row.outputTokens].every(x=>Number.isSafeInteger(x)&&x>=0))throw Error('Nivel o conteos inválidos para calcular el escenario.');
  return (row.inputTokens*rate.inputRate+row.outputTokens*rate.outputRate)/1000000;
}

export function priceObservedReport(report) {
  const value=structuredClone(report);
  const catalog=Object.fromEntries(Object.entries(vertexCatalog).map(([tier,row])=>[tier,{
    id:row.id,referenceModel:row.name,inputRate:row.inputRate,outputRate:row.outputRate,
    priceSource:row.priceSource,priceCheckedOn:row.priceCheckedOn,priceLocation:row.priceLocation}]));
  value.rates={source:'infra/catalogo-vertex-global.json',priceSource:catalog.economy.priceSource,priceCheckedOn:catalog.economy.priceCheckedOn,
    priceLocation:'global',unit:'USD por millón de tokens de texto. Inferencia estándar, entrada sin caché y contexto corto.',byTier:catalog};
  for(const policy of value.policies) {
    const ok=policy.results.filter(r=>r.ok);
    for(const result of ok)result.scenarioCostUsd=scenarioCost(result,result.selectedTier);
    policy.scenarioCostUsd=sum(ok,r=>r.scenarioCostUsd);
    policy.scenarioCostPer1kUsd=ok.length?1000*policy.scenarioCostUsd/ok.length:null;
    for(const tier of Object.keys(policy.byTier))policy.byTier[tier].scenarioCostUsd=sum(ok.filter(r=>r.selectedTier===tier),r=>r.scenarioCostUsd);
  }
  const [adaptive,fixed]=value.policies;
  const complete=value.policies.every(p=>p.successes===value.caseCount);
  const delta=complete?fixed.scenarioCostUsd-adaptive.scenarioCostUsd:null;
  value.comparison={scenarioSavingsUsd:delta,scenarioSavingsPct:delta!==null&&fixed.scenarioCostUsd?100*delta/fixed.scenarioCostUsd:null,measuredCostUsd:null,
    notes:'Simulación económica: se transfieren los conteos observados por Ollama a las tarifas estándar globales de Gemini en Vertex AI. Sus tokenizadores y salidas pueden diferir. No se invocó Vertex; estos importes no son una factura ni predicen el costo de una generación equivalente.'};
  return value;
}

export async function runExperiment() {
  const start=performance.now(),epoch=new Date().toISOString(),clock=()=>rounded(performance.now()-start);
  const stamp=ms=>new Date(Date.parse(epoch)+ms).toISOString();
  const traceByPrompt=new Map();
  const dispose=await createObserver(payload=>{
    const trace=traceByPrompt.get(payload.prompt);
    if(!trace || trace.modelId) return null;
    trace.modelId=payload.model; return trace;
  },clock);
  const policies=[],samples=[],guard=new AbortController();
  let memoryStop=null;
  let strategy,block,polling=true,pollFailures=0,firstPoll;
  async function ps() {
    const value=await json(daemon+'/api/ps');
    const models=value.models.map(m=>({model:m.model || m.name,digest:m.digest,sizeBytes:m.size,sizeVramBytes:m.size_vram}));
    const rssMiB=await ollamaRssMiB();
    const residentMiB=rounded(sum(models,m=>m.sizeBytes)/1048576);
    const availableMiB=rounded(freemem()/1048576);
    const row={atMs:clock(),strategy,batch:block,models,residentMiB,rssMiB,availableMiB};samples.push(row);
    if(residentMiB>3584 || rssMiB>3584 || availableMiB<768){
      memoryStop='Se alcanzó la cota de memoria del experimento.';
      guard.abort();
    }
    return row;
  }
  async function poll(){
    while(polling){try{await ps();}catch{pollFailures++;}if (polling)await nap(160);}
  }
  try{
    const {ollama}=await json(site+'/api/status');
    if(!ollama.available || Object.entries(expectedModels).some(([tier,id])=>ollama.models.find(m=>m.tier===tier)?.id!==id))throw Error('El perfil local del sitio debe disponer del catálogo de este experimento.');
    const release=await json(daemon+'/api/version');
    const tags=(await json(daemon+'/api/tags')).models.filter(m=>Object.values(expectedModels).includes(m.name)).map(m=>({model:m.name,digest:m.digest,sizeBytes:m.size,format:m.details?.format,quantization:m.details?.quantization_level}));
    firstPoll=poll();
    for(strategy of ['adaptive','premium']){
      block=null;await clearResident();
      const batches=[],results=[];
      const phaseStart=clock();
      for(let index=0;index<PARALLEL_CASES.length;index+=3){
        block=index/3+1;
        if(memoryStop)throw Error(memoryStop);
        const group=PARALLEL_CASES.slice(index,index+3);
        const before=await ps(),batchStart=clock();
        const completed=await Promise.all(group.map(async item=>{
          const trace={fragmentTimesMs:[]};traceByPrompt.set(item.prompt,trace);
          const startMs=clock();
          const base={caseId:item.id,queryType:item.type,expectedTier:item.expected,reference:item.reference,prompt:item.prompt,strategy,startMs,startedAtUtc:stamp(startMs)};
          try{
            const r=await post(site+'/api/route',{mode:'ollama',prompt:item.prompt,strategy,classifier:'rules'},guard.signal);
            const endMs=clock();
            if(r.mode!=='ollama'||r.modelId!==trace.modelId||!trace.fragmentTimesMs.length||typeof r.answer!=='string')throw Error('La generación no se pudo correlacionar con el flujo Ollama.');
            const performanceFields={serverLatencyMs:r.latencyMs,providerLatencyMs:r.providerLatencyMs,loadDurationMs:r.loadDurationMs,evalDurationMs:r.evalDurationMs};
            return {...base,ok:true,endMs,endedAtUtc:stamp(endMs),latencyMs:rounded(endMs-startMs),selectedTier:r.tier,modelId:r.modelId,requestId:r.requestId,
              answer:r.answer,inputTokens:r.inputTokens,outputTokens:r.outputTokens,partial:r.partial,provider:r.provider,measuredCostUsd:null,
              scenarioCostUsd:scenarioCost(r, r.tier),...scoreAnswer(r.answer,item),...performanceFields,trace};
          }catch(error){const endMs=clock();return {...base,ok:false,endMs,endedAtUtc:stamp(endMs),latencyMs:rounded(endMs-startMs),error:error.message,trace};}
          finally{traceByPrompt.delete(item.prompt);}
        }));
        const batchEnd=clock();results.push(...completed);
        batches.push({batch:block,caseIds:group.map(c=>c.id),startMs:batchStart,endMs:batchEnd,wallMs:rounded(batchEnd-batchStart),before:before.models,after:(await ps()).models,
          peakHttp:peakHttp(completed),interleavings:interleavingEvidence(completed)});
      }
      policies.push(summarize(strategy,batches,results,rounded(clock()-phaseStart)));
    }
    polling=false;await firstPoll;
    const examples=policies.flatMap(p=>p.batches.flatMap(b=>b.interleavings.map(e=>({...e,strategy:p.strategy,batch:b.batch}))));
    const allComplete=policies.every(p=>p.successes===PARALLEL_CASES.length);
    const fixture=await readFile(new URL('./fixtures/parallel-telecom.mjs',import.meta.url));
    return priceObservedReport({experiment:'Enrutamiento concurrente con inferencia real en Ollama',startedAtUtc:epoch,completedAtUtc:new Date().toISOString(),caseCount:PARALLEL_CASES.length,
      catalog:tags,fixtureSha256:createHash('sha256').update(fixture).digest('hex'),configuration:{provider:'Ollama CPU',version:release.version,emissionPath:'Nexo HTTP → observador por loopback → Ollama real',
        strategyOrder:['adaptive','premium'],classifier:'rules',clientConcurrency:3,groupOrder:PARALLEL_CASES.map(i=>i.id),samePrompts:true,replications:1,seed:null,memoryLimitMiB:3584,minimumFreeMiB:768,peakSampledOllamaResidentMiB:Math.max(0,...samples.map(s=>s.residentMiB)),peakSampledOllamaRssMiB:Math.max(0,...samples.map(s=>s.rssMiB||0))||null},
      policies,overlap:{crossModelInterleaving:examples.length>0,maxResidentModels:Math.max(0,...samples.map(s=>s.models.length)),maxConcurrentHttp:Math.max(0,...policies.flatMap(p=>p.batches.map(b=>b.peakHttp))),examples,
        interpretation:'Se registran tres emisiones de fragmentos con tiempos estrictamente ordenados A–B–A desde dos modelos distintos. También se muestreó residencia con /api/ps. Estas observaciones demuestran periodos intercalados de generación; no miden ocupación de núcleos ni simultaneidad de instrucciones.'},
      validation:{allComplete,psFailures:pollFailures,memoryStop,clock:'performance.now() monotónico común al cliente y al observador; UTC proyectado respecto del inicio.',quality:'ROUGE-L F1 léxico de la respuesta contra la referencia y controles literales predefinidos; no equivalen a una evaluación humana de exactitud semántica.',
        limitations:'Seis casos intencionales, un orden de políticas, una ejecución y muestreo sin semilla fija. Se vaciaron los modelos residentes al inicio de cada política. Persistió la caché del sistema de archivos; los siguientes lotes reutilizaron modelos según la política.'},psSamples:samples});
  }finally{polling=false;if(firstPoll)await firstPoll;await dispose();}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv[2]==='--reprice' && process.argv[3]){
    const target=process.argv[3], old=JSON.parse(await readFile(target,'utf8'));
    const report=priceObservedReport(old);
    await writeFile(target+'.tmp',JSON.stringify(report,null,2)+'\n');await rename(target+'.tmp',target);
  } else if(!process.argv.includes('--run')) console.log('Ensayo Ollama real de 12 consultas. Configuración y puertos: docs/experimento-paralelo.md. Use --run y una ruta JSON de salida.');
  else{
    const target=process.argv[process.argv.indexOf('--run')+1];
    if(!target||target.startsWith('-'))throw Error('Indique el archivo JSON de salida tras --run.');
    const report=await runExperiment();const tmp=target+'.tmp';
    await writeFile(tmp,JSON.stringify(report,null,2)+'\n');await rename(tmp,target);
    for(const p of report.policies)console.log(p.strategy,p.successes,p.errors,p.throughputRps,p.scenarioCostUsd);
    if(!report.validation.allComplete||!report.overlap.crossModelInterleaving)process.exitCode=1;
  }
}
