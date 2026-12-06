import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const COUNT = 'run.googleapis.com/container/instance_count';
const STARTUP = 'run.googleapis.com/container/startup_latencies';
const iso = ms => new Date(ms).toISOString();
const required = (ok, text) => { if (!ok) throw Error(text); };
const positive = n => Number.isSafeInteger(n) && n >= 0;
const defaults = { requests:120, concurrency:8, seconds:60, waitSeconds:150 };

export function parseScalingArgs(args) {
  const flags = { '--project':'project', '--region':'region', '--service':'service', '--requests':'requests',
    '--concurrency':'concurrency', '--seconds':'seconds', '--wait-seconds':'waitSeconds' };
  const parsed = {};
  for (let i=0; i<args.length; i++) {
    const a=args[i];
    if (a==='--plan' || a==='--execute') {
      required(parsed.mode===undefined, 'Selecciona solo un modo.');
      parsed.mode=a.slice(2);
    } else if (a==='--bounded-probe') {
      required(!parsed.boundedProbe,'Opción duplicada.');
      parsed.boundedProbe=true;
    } else {
      const key=flags[a];
      required(key && parsed[key]===undefined && args[i+1] && !args[i+1].startsWith('--'), 'Opción o valor no reconocido.');
      const value=args[++i];
      parsed[key]=Object.hasOwn(defaults,key) ? Number(value) : value;
    }
  }
  return parsed;
}

function settings(input) {
  const cfg={...defaults,...input};
  for (const [k,lo,hi] of [['requests',3,480],['concurrency',1,16],['seconds',1,90],['waitSeconds',0,180]]) {
    required(Number.isSafeInteger(cfg[k]) && cfg[k]>=lo && cfg[k]<=hi, 'Valor fuera de límites: '+k+'.');
  }
  return cfg;
}

function trimRevision(name) {
  const value=typeof name==='string' ? name.split('/').pop() : '';
  required(/^[a-z][a-z0-9-]{0,62}$/.test(value), 'Revisión de servicio inválida.');
  return value;
}

function decodeTarget(service, requestedService) {
  const rows=service?.trafficStatuses;
  required(Array.isArray(rows) && rows.filter(r=>Number(r.percent)>0).length===1,'Se requiere tráfico 100 % hacia una única revisión.');
  const live=rows.find(r=>Number(r.percent)===100);
  required(live, 'Falta la revisión que recibe el 100 % del tráfico.');
  const revision=trimRevision(live.revision || (live.type==='TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST' && service.latestReadyRevision));
  let origin;
  try { origin=new URL(service.uri); } catch { throw Error('Cloud Run no devolvió una URI de servicio válida.'); }
  required(origin.protocol==='https:' && /^([a-z0-9-]+\.)+run\.app$/.test(origin.hostname) && origin.href===origin.origin+'/', 'Se requiere una URI HTTPS canónica de Cloud Run.');
  required(service.name?.split('/').pop()===requestedService && !service.reconciling, 'El servicio no coincide o está reconciliando cambios.');
  required([undefined,'SCALING_MODE_UNSPECIFIED','AUTOMATIC'].includes(service.scaling?.scalingMode), 'La revisión debe usar autoescalado.');
  return {revision,origin:origin.origin};
}

function scalingOf(service, revision, target) {
  required(trimRevision(revision.name)===target.revision, 'Configuración de revisión inesperada.');
  const levels=[service.scaling ?? {}, revision.scaling ?? {}];
  const mins=levels.map(r=>r.minInstanceCount ?? 0);
  const caps=levels.map(r=>r.maxInstanceCount).filter(n=>n!==undefined && n!==0);
  required(mins.every(n=>n===0) && caps.length && caps.every(n=>positive(n) && n>=2),
    'Requiere un laboratorio existente con mínimo 0 y máximo explícito de 2 o más instancias.');
  return { minimum:0, maximum:Math.min(...caps), revisionConcurrency:revision.maxInstanceRequestConcurrency ?? null };
}

function compactSeries(series, type) {
  return series.flatMap(s=>(s.points ?? []).map(p=>{
    const from=Date.parse(p.interval?.startTime), to=Date.parse(p.interval?.endTime);
    if (!Number.isFinite(to)) return null;
    if (type===COUNT) {
      const num=p.value?.int64Value;
      return num!==undefined && positive(Number(num)) && ['active','idle'].includes(s.metric?.labels?.state)
        ? {time:iso(to),state:s.metric.labels.state,instances:Number(num)} : null;
    }
    const dist=p.value?.distributionValue;
    return dist?.count!==undefined && Number.isFinite(from) && positive(Number(dist.count))
      ? {start:iso(from),end:iso(to),count:Number(dist.count),meanMs:Number.isFinite(dist.mean)?dist.mean:null} : null;
  })).filter(Boolean);
}

export function interpretScaling(countRows, startupRows, begin, end) {
  const groups=new Map();
  for (const p of countRows) {
    const t=Date.parse(p.time);
    const bucket=groups.get(t) ?? {};
    // Filtered to one project, region, service and revision. Multiple series for
    // the same state and timestamp are ambiguous; avoid counting them twice.
    if (bucket[p.state]!==undefined) bucket.ambiguous=true;
    bucket[p.state]=p.instances;
    groups.set(t,bucket);
  }
  const samples=[...groups.entries()].filter(([,s])=>!s.ambiguous).sort((a,b)=>a[0]-b[0]).map(([t,s])=>({
    time:iso(t), active:s.active ?? null, idle:s.idle ?? null, lowerBound:(s.active??0)+(s.idle??0),
    complete:s.active!==undefined && s.idle!==undefined
  }));
  const recentBefore=samples.filter(s=>Date.parse(s.time)<begin && Date.parse(s.time)>=begin-120_000).at(-1);
  const during=samples.filter(s=>Date.parse(s.time)>=begin && Date.parse(s.time)<=end);
  let previous=recentBefore;
  let increase=null;
  let spansStart=null;
  for (const point of during) {
    if (previous?.complete && point.lowerBound>=2 && point.lowerBound>previous.lowerBound) {
      const transition={before:previous,after:point};
      if (Date.parse(previous.time)>=begin) { increase=transition; break; }
      spansStart=transition;
    }
    previous=point;
  }
  const parallel=during.some(s=>s.lowerBound>=2);
  const contained=startupRows.filter(s=>s.count>0 && Date.parse(s.start)>=begin && Date.parse(s.end)<=end);
  const overlap=startupRows.filter(s=>s.count>0 && Date.parse(s.start)<end && Date.parse(s.end)>begin);
  return {scaleOut:increase?'observed-in-window':spansStart?'increase-spans-load-start':parallel?'multiple-instances-without-proven-increase':during.length?'no-increase-demonstrated':'no-sample-in-window',
    increase:increase ?? spansStart, samples, starts:startupRows,
    containerStartup:contained.length?'observed-in-window':overlap.length?'overlapping-sample-only':'no-start-observed',
    firstRequestColdStart:'not-attributable', metricSamplingSeconds:60, possiblePublicationLagSeconds:120 };
}

export async function measureScaling(input={}, deps={}) {
  const cfg=settings(input);
  const plan={schema:'nexo-cloud-run-scaling-1',applicationMethod:'GET',applicationPath:'/api/status',
    maxApplicationRequests:cfg.requests,maxSimultaneousRequests:cfg.concurrency,loadLimitSeconds:cfg.seconds,
    metricsWaitSeconds:cfg.waitSeconds,maxControlPlaneGets:8,modelCalls:0, profile:cfg.boundedProbe?'bounded-demo':'status',
    fixedWaitMsDuringBurst:cfg.boundedProbe?400:0};
  if ((cfg.mode??'plan')==='plan') return {...plan,state:'plan',networkCalls:0};
  required(cfg.mode==='execute', 'Usa --plan o --execute.');
  const {project,region,service}=cfg;
  required(typeof project==='string' && /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project) &&
    typeof region==='string' && /^[a-z]+-[a-z]+\d+$/.test(region) && typeof service==='string' && /^[a-z](?:[a-z0-9-]{0,47}[a-z0-9])?$/.test(service), 'Indica el proyecto, región y nombre del servicio propio.');
  const env=deps.env ?? process.env, http=deps.fetchFn ?? fetch;
  const iam=env.ROUTER_ID_TOKEN, oauth=env.GCP_READ_ACCESS_TOKEN;
  required([iam,oauth].every(t=>typeof t==='string' && t.length>0 && !/\s/.test(t)), 'Se requieren ROUTER_ID_TOKEN y GCP_READ_ACCESS_TOKEN en el entorno.');
  const now=deps.now ?? Date.now, clock=deps.clock ?? (()=>performance.now());
  const sleep=deps.sleep ?? (ms=>new Promise(r=>setTimeout(r,ms)));
  let controlPlaneGets=0;
  const getJSON=async (url,token,limit=8000,onHeaders) => {
    let res;
    try { res=await http(url,{method:'GET',redirect:'error',credentials:'omit',headers:{authorization:'Bearer '+token},signal:AbortSignal.timeout(Math.max(1,Math.ceil(limit)))}); }
    catch { throw Error('Tiempo límite, redirección o error de transporte.'); }
    required(res.ok,'HTTP '+res.status+'.');
    if(onHeaders)onHeaders(res.headers);
    try { return await res.json(); } catch { throw Error('Respuesta JSON inválida.'); }
  };
  const control=url=>{ controlPlaneGets++; return getJSON(url,oauth); };
  const base='https://run.googleapis.com/v2/projects/'+project+'/locations/'+region+'/services/'+service;
  const definition=await control(base);
  const target=decodeTarget(definition,service);
  const revision=await control(base+'/revisions/'+target.revision);
  const scaling=scalingOf(definition,revision,target);
  if(cfg.boundedProbe) required(scaling.maximum===2 && scaling.revisionConcurrency===1 &&
    definition.scaling?.maxInstanceCount===2 && revision.scaling?.maxInstanceCount===2,
    'La ventana integrada requiere máximos de servicio y revisión de 2 y concurrencia 1.');
  async function series(type,from,to) {
    const query=new URL('https://monitoring.googleapis.com/v3/projects/'+project+'/timeSeries');
    const filter='metric.type="'+type+'" AND resource.type="cloud_run_revision" AND resource.labels.project_id="'+project+'" AND resource.labels.location="'+region+'" AND resource.labels.service_name="'+service+'" AND resource.labels.revision_name="'+target.revision+'"';
    Object.entries({filter,'interval.startTime':iso(from),'interval.endTime':iso(to),view:'FULL',pageSize:'500'}).forEach(([k,v])=>query.searchParams.set(k,v));
    const rows=[];
    for (let page=0;page<2;page++) {
      const data=await control(query.toString());
      required(!data.executionErrors?.length && !data.unreachable?.length, 'Monitoring indicó datos parciales.');
      rows.push(...compactSeries(data.timeSeries ?? [],type));
      if (!data.nextPageToken) return rows;
      query.searchParams.set('pageToken',data.nextPageToken);
    }
    throw Error('La respuesta de Monitoring superó el límite de páginas.');
  }
  // Verify read access before producing application traffic. A missing baseline is valid.
  const preflightEnd=now();
  await series(COUNT,preflightEnd-180_000,preflightEnd);
  const begin=now(), start=clock(), deadline=start+cfg.seconds*1000;
  const attempts=[];
  const probe=async (sequence,delayed=false)=>{
    const at=clock(), wall=now();
    try {
      let witness;
      const readHeaders=cfg.boundedProbe ? headers=>{
        const revision=headers.get('x-nexo-probe-revision'), processId=headers.get('x-nexo-probe-process');
        const ordinal=Number(headers.get('x-nexo-probe-sequence')), delay=headers.get('x-nexo-probe-delay-ms');
        required(revision===target.revision && /^[0-9a-f-]{36}$/.test(processId??'') &&
          Number.isSafeInteger(ordinal) && ordinal>0 && delay===String(delayed?400:0), 'Origen, revisión o perfil de la sonda inesperado.');
        witness={revision,processId,sequenceAtProcess:ordinal,localDelayMs:Number(delay)};
      } : undefined;
      const body=await getJSON(target.origin+'/api/status'+(delayed?'?probe=scaling':''),iam,Math.min(10_000,deadline-at),readHeaders);
      required(body?.demo===true && (!cfg.boundedProbe || body.liveAvailable===false),'La ruta o la disponibilidad de Vertex no corresponden al perfil.');
      return {sequence,startedAt:iso(wall),latencyMs:clock()-at,ok:true,...witness};
    } catch(err) { return {sequence,startedAt:iso(wall),latencyMs:clock()-at,ok:false,error:err.message}; }
  };
  const ordinary=cfg.boundedProbe?Math.min(4,cfg.requests):1;
  for(let n=1;n<=ordinary;n++) {
    attempts.push(await probe(n));
    if(!attempts.at(-1).ok || clock()>=deadline) break;
  }
  const waves=Math.ceil((cfg.requests-ordinary)/cfg.concurrency);
  if (attempts.length===ordinary && attempts.every(r=>r.ok)) {
    for (let wave=0;wave<waves;wave++) {
      const targetTime=start+(cfg.seconds*1000*wave/waves);
      if (targetTime>clock()) await sleep(targetTime-clock());
      if (clock()>=deadline) break;
      const size=Math.min(cfg.requests-attempts.length,cfg.concurrency);
      const rows=await Promise.all(Array.from({length:size},(_,i)=>probe(attempts.length+i+1,Boolean(cfg.boundedProbe))));
      attempts.push(...rows);
      if (rows.some(r=>!r.ok)) break;
    }
  }
  const end=now(), elapsedMs=clock()-start;
  // Wait only for metric publication. No more application requests follow.
  if (cfg.waitSeconds) await sleep(cfg.waitSeconds*1000);
  const until=now(), from=begin-180_000;
  const evidence=await Promise.allSettled([series(COUNT,from,until),series(STARTUP,from,until)]);
  const values=evidence.map(r=>r.status==='fulfilled'?r.value:[]);
  const interpretations=interpretScaling(...values,begin,end);
  if (evidence[0].status==='rejected') interpretations.scaleOut='monitoring-unavailable';
  if (evidence[1].status==='rejected') interpretations.containerStartup='monitoring-unavailable';
  const success=attempts.filter(r=>r.ok);
  const later=success.filter(r=>r.sequence>1).map(r=>r.latencyMs).sort((a,b)=>a-b);
  const p=q=>later[Math.max(0,Math.ceil(q*later.length)-1)]??null;
  const sameProcess=cfg.boundedProbe ? success.filter(row=>row.sequence>1 && row.localDelayMs===0 &&
    row.processId===attempts[0].processId).map(row=>row.latencyMs).sort((a,b)=>a-b) : [];
  const warmPercentile=q=>sameProcess.length ? sameProcess[Math.ceil(q*sameProcess.length)-1] : null;
  const startupComparison=cfg.boundedProbe?{firstOrdinaryMs:attempts[0].ok?attempts[0].latencyMs:null,
    firstRecordedStatusOnProcess:attempts[0].ok?attempts[0].sequenceAtProcess===1:null,
    sameProcessOrdinarySamples:sameProcess.length,sameProcessP50Ms:warmPercentile(.5),sameProcessP95Ms:warmPercentile(.95),
    platformColdStartProven:false,distinctProcessesServingProbes:new Set(success.map(r=>r.processId)).size}:null;
  return {...plan,state:success.length===cfg.requests?'completed':'partial',runId:randomUUID(),
    project,region,service,revision:target.revision,origin:target.origin,configuration:scaling, startedAt:iso(begin),finishedLoadAt:iso(end),readMetricsAt:iso(until),controlPlaneGets,
    attempted:attempts.length,succeeded:success.length,elapsedMs,throughputRps:elapsedMs>0?success.length*1000/elapsedMs:null,
    firstRequest:attempts[0],startupComparison,followingRequests:{successful:later.length,p50Ms:p(.5),p95Ms:p(.95)},attempts,
    monitoring:{...interpretations,readErrors:evidence.map((r,i)=>r.status==='rejected'?{metric:i===0?COUNT:STARTUP,error:r.reason.message}:null).filter(Boolean)},
    scope:'Observación de la revisión seleccionada. Tráfico simultáneo ajeno al ensayo puede influir. La primera solicitud incluye red y posible inicialización.'};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try {
    const r=await measureScaling(parseScalingArgs(process.argv.slice(2)));
    console.log(JSON.stringify(r,null,2));
    if(r.state==='partial' || r.monitoring?.readErrors.length)process.exitCode=2;
  }catch(e){console.error(e.message);process.exitCode=1;}
}
