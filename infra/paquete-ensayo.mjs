import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';

const [action, state, dest, project, region, stateRoot] = process.argv.slice(2);
if (!['coverage','package'].includes(action) || !state) throw Error('Uso interno inválido.');
const read = name => {
  try { return JSON.parse(readFileSync(path.join(state,name),'utf8')); }
  catch (e) { if (e.code === 'ENOENT' || e instanceof SyntaxError) return null; throw e; }
};
const acceptance = read('acceptance.json'), progress = read('acceptance-progress.json');
const records = read('observed-logs.json') ?? [];
const rows = (acceptance ?? progress)?.rounds?.flatMap(r=>r.rows) ?? [];
const matches = rows.filter(row=>records.some(log=> log.event==='route' && log.mode==='live' && log.provider==='vertex' &&
  log.requestId===row.requestId && log.model===row.modelId && log.tier===row.selectedTier &&
  log.inputTokens===row.inputTokens && log.outputTokens===row.outputTokens &&
  typeof log.costUsd==='number' && typeof row.costUsd==='number' && Math.abs(log.costUsd-row.costUsd)<1e-10));
const full = rows.length===6 && new Set(matches.map(r=>r.requestId)).size===6;
if (action==='coverage') {
  process.exitCode=full ? 0 : 1;
} else {
  const write = (name,data)=>writeFileSync(path.join(dest,name),JSON.stringify(data,null,2)+'\n',{mode:0o600});
  const selection = (obj,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(obj,k)).map(k=>[k,obj[k]]));
  const last=JSON.parse(readFileSync(path.join(stateRoot,'ultima-verificacion.json'),'utf8'));
  const previous=read('cleanup-verification.json');
  const cleanup=last.verified && previous?.verified===true ? {...previous,...last}
    : {verified:false,checkedAt:last.checkedAt,latestAvailableInventory:previous};
  const preflight = read('preflight.json');
  const service = read('service.json');
  for (const [from,to] of [['service.json','servicio.json'],['service-warm.json','servicio-min1.json'],['service-cool.json','servicio-min0.json'],['service-scaling.json','servicio-escalado.json'],['service-restored.json','servicio-restaurado.json']]) {
    const r=read(from);
    if (!r) continue;
    const svc=r.metadata?.annotations??{}, rev=r.spec?.template?.metadata?.annotations??{};
    write(to,{name:r.metadata?.name,createdAt:r.metadata?.creationTimestamp,url:r.status?.url,
      latestReadyRevision:r.status?.latestReadyRevisionName,image:r.spec?.template?.spec?.containers?.[0]?.image,
      serviceMin:svc['run.googleapis.com/minScale']??'0',serviceMax:svc['run.googleapis.com/maxScale']??null,
      revisionMin:rev['autoscaling.knative.dev/minScale']??'0',revisionMax:rev['autoscaling.knative.dev/maxScale']??null,
      concurrency:r.spec?.template?.spec?.containerConcurrency,timeoutSeconds:r.spec?.template?.spec?.timeoutSeconds});
  }
  if (acceptance) write('acceptance.json',acceptance);
  if (progress) write('acceptance-progress.json',progress);
  if (preflight) write('preflight.json',preflight);
  if (read('observed-logs.json')) write('logs.json',records);
  if (cleanup) write('limpieza.json',cleanup);
  const catalog=read('archive-catalog.json');
  if (catalog) write('catalogo.json',Object.fromEntries(['economy','standard','premium'].map(t=>[t,selection(catalog[t],
    ['id','name','inputRate','outputRate','cachedInputRate','priceLocation','priceSource','priceCheckedOn','modelSource'])])));
  const imageFile=path.join(state,'image');
  if (existsSync(imageFile)) write('imagen.json',{image:readFileSync(imageFile,'utf8').trim()});
  const ledger=path.join(stateRoot,'pasos.tsv');
  if(existsSync(ledger)) writeFileSync(path.join(dest,'pasos.tsv'),readFileSync(ledger));
  const warm = read('service-warm.json')?.metadata?.annotations?.['run.googleapis.com/minScale'];
  const cool = read('service-cool.json');
  const scalingRequested=existsSync(path.join(state,'scaling-opt-in'));
  const measurement=read('scaling.json');
  const profile=read('service-scaling.json'), restored=read('service-restored.json');
  const sameRevision=Boolean(measurement?.revision && profile && measurement.project===project && measurement.region===region &&
    measurement.service===profile.metadata?.name && measurement.revision===profile.status?.latestReadyRevisionName &&
    measurement.origin===profile.status?.url && measurement.profile==='bounded-demo' && measurement.modelCalls===0);
  const reading=sameRevision?measurement.monitoring?.scaleOut:null;
  const hasSamples=['observed-in-window','increase-spans-load-start','multiple-instances-without-proven-increase','no-increase-demonstrated'].includes(reading);
  const result=!scalingRequested?'no solicitado':!hasSamples?'sin datos':reading==='observed-in-window'?'observado':'no observado';
  const restoredCap=Boolean(restored && String(restored.metadata?.annotations?.['run.googleapis.com/maxScale'])==='1' &&
    String(restored.spec?.template?.metadata?.annotations?.['autoscaling.knative.dev/maxScale'])==='1' &&
    String(restored.metadata?.annotations?.['run.googleapis.com/minScale']??0)==='0');
  const horizontal={requested:scalingRequested,result,metricInterpretation:reading,originAndRevisionVerified:sameRevision,
    configuredMaximumDuringProbe:profile?.metadata?.annotations?.['run.googleapis.com/maxScale']??null,
    restoredMinimumZeroMaximumOne:restoredCap,applicationRequests:measurement?.attempted??null,
    modelCallsDuringLoad:measurement?.modelCalls??null,revision:measurement?.revision??null,
    startupComparison:measurement?.startupComparison??null};
  if(measurement) write('escala.json',measurement);
  const complete=acceptance?.state==='passed' && acceptance.inferenceCallsAttempted===6 && full &&
    String(warm)==='1' && cool!=null && String(cool.metadata?.annotations?.['run.googleapis.com/minScale']??'0')==='0' &&
    cleanup?.verified===true;
  const scalingClosed=!scalingRequested || (hasSamples && measurement?.state==='completed' && !measurement?.monitoring?.readErrors?.length && restoredCap);
  write('resumen.json',{state:complete && scalingClosed?'verified':'partial',acceptanceVerified:complete,packagedAt:new Date().toISOString(),project,region,
    service:service?.metadata?.name??null,serviceUrlDuringTrial:service?.status?.url??null,
    acceptanceState:acceptance?.state??(progress?'interrupted':'unavailable'),
    attemptedRequests:(acceptance??progress)?.inferenceCallsAttempted??null,verifiedProviderResponses:rows.length,
    matchedLogRecords:matches.length,allSixResponsesAndLogsMatched:full,configuredWarmMinimum:warm??null,
    cooldownRecorded:Boolean(cool),cleanupVerified:cleanup?.verified===true,
    verifiedTokens:rows.length?{input:rows.reduce((a,r)=>a+r.inputTokens,0),output:rows.reduce((a,r)=>a+r.outputTokens,0)}:null,
    estimateForVerifiedResponsesUsd:rows.length?rows.reduce((a,r)=>a+r.costUsd,0):null,
    totalBilledUsd:null,operationalBudgetUsd:5,maxEstimatedInferenceUsd:0.30,maxInstances:profile?.metadata?.annotations?.['run.googleapis.com/maxScale']==='2'?2:1,horizontalScalingMeasured:hasSamples,horizontalScaling:horizontal});
}
