// Only normalized technical fields leave this module. Arbitrary error messages,
// provider payloads, prompt text, references and answers never enter an event.
export const EVENT_SCHEMA = 'nexo-route-event-1';
export const SESSION_LIMIT = 200;
export const TIERS = ['economy','standard','premium'];
const modes=['live','demo','ollama','calculation','support','device','cpu','gpu','device-cpu','device-gpu','onnx-cpu','webgpu','auto'];
const enumOrNull=(v,allowed)=>allowed.includes(v)?v:null;
const nonnegative=v=>typeof v==='number' && Number.isFinite(v) && v>=0?v:null;
const idOrNull=id=>typeof id==='string' && /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)?id:null;
const modelName=s=>typeof s==='string' && s.length<=120 && /^[\p{L}\p{N}][\p{L}\p{N} ._:/@+-]*$/u.test(s)
  && !/^(bearer|authorization|sk-|ghp_|AIza|ya29\.)/i.test(s)?s:null;
const isoOrNull=v=>typeof v==='string' && /^\d{4}-\d\d-\d\dT/.test(v) && Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;
const codeOrNull=s=>typeof s==='string' && /^[A-Z][A-Z0-9_]{0,47}$/.test(s)?s:null;

export function normalizeEvent(input) {
  if (!input || typeof input!=='object') return null;
  const r=input.jsonPayload ?? input;
  if (r.event!=='route' && r.event!=='route_error') return null;
  const mode=enumOrNull(r.mode,modes) ?? 'unknown';
  const success=r.event==='route';
  const normalized=r.schema===EVENT_SCHEMA;
  const source=normalized?enumOrNull(r.source,['browser','server']) ?? 'server':'server';
  const cost=nonnegative(r.costUsd);
  const inferred=mode==='live'?'catalog-estimate':mode==='demo'?'simulation':'unmeasured';
  const declared=r.costBasis==null?inferred:r.costBasis==='counterfactual'?'simulation':r.costBasis;
  const basis=success && cost!==null && declared===inferred?inferred:'unmeasured';
  const status=Number.isInteger(r.status) && r.status>=100 && r.status<=599?r.status:null;
  const labelConflict=normalized && r.labelConflict===true;
  return {
    schema:EVENT_SCHEMA, event:r.event, timestamp:isoOrNull(r.timestamp) ?? isoOrNull(input.timestamp),
    requestId:idOrNull(r.requestId), source, mode, provider:enumOrNull(r.provider,['vertex','gemini','bedrock','ollama','demo','local','webllm','transformers','transformers.js','onnx','webgpu','cpu','browser']),
    tier:enumOrNull(r.tier,TIERS), expectedTier:labelConflict?null:enumOrNull(r.expectedTier,TIERS), labelConflict,
    model:modelName(r.modelId) ?? modelName(r.model),
    classifier:enumOrNull(r.classifier,['rules','hybrid','embeddings','semantic','balanced','off']),
    strategy:enumOrNull(r.strategy,['adaptive','economy','standard','premium']),
    method:enumOrNull(r.method,['cpu','gpu','onnx','onnx-cpu','webgpu','device','rules','hybrid','semantic','balanced','arithmetic','calculation','support','source-lookup','notice-template','validate-parameters','sla-downtime','observed-availability','transfer-time','free-space-loss','link-budget','model-load','generation']),
    clientLatencyMs:normalized?nonnegative(r.clientLatencyMs):null,
    serverLatencyMs:normalized?nonnegative(r.serverLatencyMs):nonnegative(r.latencyMs),
    costBasis:basis,costUsd:basis==='unmeasured'?null:cost,
    cacheStatus:enumOrNull(r.cacheStatus,['hit','miss','bypass']),
    status,code:success?null:codeOrNull(r.code)
  };
}

export function mergeEvents(list) {
  const events=[], indices=new Map();
  let duplicates=0;
  for (const input of list) {
    const event=normalizeEvent(input);
    if (!event) continue;
    const idx=event.requestId?indices.get(event.requestId):undefined;
    if (idx===undefined) {
      if(event.requestId)indices.set(event.requestId,events.length);
      events.push(event);continue;
    }
    duplicates++;
    const old=events[idx];
    const [primary,other]=event.source==='server' || old.source!=='server' ? [event,old] : [old,event];
    const conflict=old.labelConflict || event.labelConflict || Boolean(old.expectedTier && event.expectedTier && old.expectedTier!==event.expectedTier);
    events[idx]={...primary,expectedTier:conflict?null:(primary.expectedTier ?? other.expectedTier), labelConflict:conflict,
      clientLatencyMs:primary.clientLatencyMs??other.clientLatencyMs,serverLatencyMs:primary.serverLatencyMs??other.serverLatencyMs};
  }
  return {events,duplicates};
}

const costGroup=()=>({knownN:0,totalUsd:null,meanUsd:null});
const avg=(sum,n)=>n?sum/n:null;
export function aggregateEvents(inputs) {
  const {events,duplicates}=mergeEvents(inputs);
  const groups=new Map();
  function stats(rows){
    let successes=0,errors=0,labeledN=0,correct=0,conflicts=0,clientN=0,serverN=0,clientSum=0,serverSum=0,unknownCostN=0;
    const costs={catalog:costGroup(),simulation:costGroup()};
    for(const r of rows){
      if(r.event==='route')successes++; else errors++;
      if(r.labelConflict)conflicts++;
      if(r.event==='route' && r.expectedTier && r.tier && !r.labelConflict){
        labeledN++;if(r.tier===r.expectedTier)correct++;
      }
      if(r.clientLatencyMs!==null){clientN++;clientSum+=r.clientLatencyMs;}
      if(r.serverLatencyMs!==null){serverN++;serverSum+=r.serverLatencyMs;}
      const c=r.costBasis==='catalog-estimate'?costs.catalog:r.costBasis==='simulation'?costs.simulation:null;
      if(c && r.costUsd!==null){c.totalUsd=(c.totalUsd??0)+r.costUsd;c.knownN++;}else unknownCostN++;
    }
    for(const c of Object.values(costs)) c.meanUsd=avg(c.totalUsd,c.knownN);
    return {requests:rows.length,successes,errors,errorPct:rows.length?100*errors/rows.length:null,labeledN,correct,
      accuracyPct:labeledN?100*correct/labeledN:null,labelConflicts:conflicts,
      clientLatency:{n:clientN,meanMs:avg(clientSum,clientN)},serverLatency:{n:serverN,meanMs:avg(serverSum,serverN)},costs,unknownCostN};
  }
  for (const r of events) {
    const key=JSON.stringify([r.mode,r.model]);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(r);
  }
  const errorCodes=new Map();
  for (const e of events) if(e.event==='route_error') {
    const k=e.code??'SIN_CODIGO';errorCodes.set(k,(errorCodes.get(k)??0)+1);
  }
  return {...stats(events),duplicates,byModel:[...groups.values()].map(rows=>({mode:rows[0].mode,model:rows[0].model,...stats(rows)}))
    .sort((a,b)=>b.requests-a.requests || (a.model??'').localeCompare(b.model??'')),
    byError:[...errorCodes].map(([code,n])=>({code,n})).sort((a,b)=>b.n-a.n)};
}
