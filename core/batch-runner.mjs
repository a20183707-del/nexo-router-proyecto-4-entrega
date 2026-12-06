import { validatePrompt } from './engine.mjs';
import { rougeLF1 } from './benchmark.mjs';
import { summarizeGeneratedBatch } from './batch-data.mjs';

const tiers = ['economy', 'standard', 'premium'];
const count = n => Number.isSafeInteger(n) && n >= 0;
const money = n => Number.isFinite(n) && n >= 0;
const utc = () => new Date().toISOString();
const issue = (code, message) => Object.assign(new Error(message), {code});
const receiptId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function immutable(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(immutable);
    Object.freeze(value);
  }
  return value;
}
function prepareCases(cases) {
  if (!Array.isArray(cases) || !cases.length || cases.length > 12) {
    throw issue('BATCH_SIZE', 'Selecciona entre una y doce consultas para ejecutar el lote.');
  }
  const ids = new Set(), prompts = new Set();
  return cases.map((item, index) => {
    if (!item || typeof item !== 'object') throw issue('INVALID_CASE', 'Revisa la fila '+(index+1)+'.');
    const id = item.id ?? String(index+1);
    if (typeof id !== 'string' || !id.trim() || id.length > 64 || /[\x00-\x1f\x7f]/u.test(id) || ids.has(id.trim())) {
      throw issue('INVALID_CASE_ID', 'Cada fila necesita un ID único de hasta 64 caracteres.');
    }
    ids.add(id.trim());
    let prompt;
    try { prompt = validatePrompt(item.prompt); } catch (e) { throw issue('INVALID_PROMPT', e.message); }
    const key = prompt.normalize('NFC');
    if (prompts.has(key)) throw issue('DUPLICATE_PROMPT', 'El lote contiene una consulta duplicada.');
    prompts.add(key);
    const expectedTier = item.expectedTier || null;
    if (expectedTier !== null && !tiers.includes(expectedTier)) throw issue('INVALID_TIER','Revisa el nivel esperado.');
    const reference = item.reference ?? '';
    if (typeof reference !== 'string' || reference.length > 4000) throw issue('INVALID_REFERENCE','La referencia debe ser texto de hasta 4 000 caracteres.');
    return {id:id.trim(), prompt, expectedTier, reference:reference.trim() || null};
  });
}
function verifiedModels(models, mode) {
  if (!Array.isArray(models)) return false;
  const ids = new Set();
  for (const tier of tiers) {
    const rows = models.filter(m => m?.tier === tier);
    if (rows.length !== 1) return false;
    const m = rows[0];
    if (typeof m.id !== 'string' || !m.id || ids.has(m.id)) return false;
    if (mode === 'ollama' ? m.installed !== true : ![m.inputRate,m.outputRate,m.cachedInputRate ?? m.inputRate].every(money)) return false;
    ids.add(m.id);
  }
  return true;
}
function checkedCatalog(catalog) {
  if (catalog == null) return null;
  if (!tiers.every(t => {
    const m = catalog[t];
    return m && typeof m.id === 'string' && typeof m.priceSource === 'string' &&
      typeof m.priceCheckedOn === 'string' && [m.inputRate,m.outputRate].every(money);
  })) throw issue('INVALID_CATALOG','El catálogo de escenario debe identificar sus tres tarifas, fuentes y fechas.');
  return immutable(structuredClone(catalog));
}
async function jsonRequest(fetcher, url, init) {
  const res = await fetcher(url, {...init, redirect:'error', cache:'no-store'});
  let value;
  try { value = await res.json(); } catch { throw issue('INVALID_RECEIPT','La API devolvió un comprobante ilegible.'); }
  if (!res.ok) {
    const error = issue(value?.error?.code || 'API_ERROR', value?.error?.message || 'La API devolvió HTTP '+res.status+'.');
    error.requestId = receiptId.test(value?.requestId) ? value.requestId : null;
    throw error;
  }
  return value;
}
function emptyRun(strategy, plan) {
  return {strategy,status:'pending',mode:plan.mode,provider:plan.provider,tier:null,modelId:null,answer:null,
    inputTokens:null,outputTokens:null,cachedInputTokens:null,tokenSource:null,costUsd:null,costBasis:'unmeasured',billedUsd:null,
    latencyMs:null,requestId:null,routeCorrect:null,rougeLF1Pct:null,error:null,dispatchStartedAt:null,completedAt:null,
    feeCapUsd:plan.perRequestCapUsd,reservedUsd:plan.mode==='live'?0:null,checkedMaxUsd:null,providerCalls:null,cacheStatus:null,partial:null};
}
function decodeReceipt(row, data, item, plan, seen) {
  const bad = () => { throw issue('INVALID_RECEIPT','El comprobante no acredita esta generación, sus tokens o su costo.'); };
  const model = plan.models.find(m => m.tier === data?.tier);
  if (!model || !receiptId.test(data.requestId) || seen.has(data.requestId) || data.provider !== plan.provider ||
    data.modelId !== model.id || data.mode !== plan.mode || data.strategy !== row.strategy || data.classifier !== 'balanced' ||
    (row.strategy === 'premium' && data.tier !== 'premium') || data.cacheStatus !== 'off' || data.providerCalls !== 1 ||
    data.tokenSource !== 'provider' || !count(data.inputTokens) || !count(data.outputTokens) || !data.inputTokens || !data.outputTokens ||
    typeof data.answer !== 'string' || !data.answer.trim()) bad();
  const live = plan.mode === 'live';
  let costUsd = null, costBasis = 'unmeasured', checkedMaxUsd = null;
  if (live) {
    const cap = data.costDecision?.feeCapUsd;
    checkedMaxUsd = data.costDecision?.checkedMaxUsd;
    if (cap !== plan.perRequestCapUsd || !money(checkedMaxUsd) || checkedMaxUsd > cap ||
      !money(data.costUsd) || data.costUsd > cap || !count(data.cachedInputTokens) || data.cachedInputTokens > data.inputTokens) bad();
    const fresh = data.inputTokens-data.cachedInputTokens;
    const recomputed = (fresh*model.inputRate+data.cachedInputTokens*(model.cachedInputRate??model.inputRate)+data.outputTokens*model.outputRate)/1e6;
    if (Math.abs(recomputed-data.costUsd) > 1e-12) bad();
    costUsd = data.costUsd; costBasis = 'provider-estimate';
  } else if (plan.scenarioCatalog) {
    const tariff = plan.scenarioCatalog[data.tier];
    costUsd = (data.inputTokens*tariff.inputRate+data.outputTokens*tariff.outputRate)/1e6;
    costBasis = 'ollama-scenario';
  }
  seen.add(data.requestId);
  return {status:'success',tier:data.tier,modelId:data.modelId,answer:data.answer,inputTokens:data.inputTokens,outputTokens:data.outputTokens,
    tokenSource:'provider',cachedInputTokens:live?data.cachedInputTokens:null,costUsd,costBasis,checkedMaxUsd,
    requestId:data.requestId,routeCorrect:item.expectedTier?data.tier===item.expectedTier:null,
    rougeLF1Pct:item.reference?100*rougeLF1(data.answer,item.reference):null,cacheStatus:'off',providerCalls:1,partial:data.partial===true};
}

export function createBatchRunner({fetchImpl=globalThis.fetch,apiBase='',scenarioCatalog=null,timeoutMs=130000}={}) {
  if (typeof fetchImpl !== 'function' || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 150000) {
    throw issue('INVALID_RUNNER','Revisa el transporte y el tiempo máximo de la ejecución.');
  }
  const base = apiBase.replace(/\/$/,'');
  const catalog = checkedCatalog(scenarioCatalog);
  const planned = new WeakSet(), used = new WeakSet();
  let active = null;
  async function providers({signal}={}) {
    const deadline = AbortSignal.timeout(6000);
    const status = await jsonRequest(fetchImpl, base+'/api/status',{signal:signal?AbortSignal.any([signal,deadline]):deadline});
    const local = status?.ollama || {};
    const localReady = local.available===true && verifiedModels(local.models,'ollama');
    const cap = status?.maxRequestUsd;
    const enforced = status?.requestBudgetEnforced===true && money(cap) && cap>0 && cap<=0.05;
    const liveReady = status?.liveAvailable===true && ['vertex','gemini','bedrock'].includes(status.provider) && verifiedModels(status.liveModels,'live') && enforced;
    return {ollama:{available:localReady,reason:localReady?'ready':local.reason||'unavailable',models:local.models||[]},
      live:{available:liveReady,reason:liveReady?'ready':status?.liveAvailable?(enforced?'invalid-config':'budget-unsupported'):'unavailable',
        provider:status?.provider||null,models:status?.liveModels||[],maxRequestUsd:enforced?cap:null,budgetEnforced:enforced}};
  }
  async function plan(cases,{mode,budgetUsd=null,signal}={}) {
    if (!['live','ollama'].includes(mode)) throw issue('INVALID_MODE','Selecciona Ollama o un proveedor en vivo.');
    const rows = prepareCases(cases);
    const n = rows.length*2;
    if (mode==='live' && (!Number.isFinite(budgetUsd) || budgetUsd<=0 || budgetUsd>n*0.05)) {
      throw issue('INVALID_BUDGET','El presupuesto debe ser positivo y como máximo USD '+(n*.05).toFixed(2)+' para este lote.');
    }
    const state = (await providers({signal}))[mode];
    if (!state.available) throw issue('PROVIDER_UNAVAILABLE',mode==='ollama'?'Activa Ollama e instala los tres modelos locales.':'Se requiere un proveedor en vivo con tres modelos y límite de costo por consulta.');
    const micro = mode==='live'?Math.min(Math.floor(state.maxRequestUsd*1e6),Math.floor(Math.floor(budgetUsd*1e6)/n)):null;
    if (mode==='live' && (micro<1 || micro*n>budgetUsd*1e6)) throw issue('BUDGET_TOO_SMALL','Reserva al menos un microdólar por solicitud.');
    const result = immutable({id:crypto.randomUUID(),cases:rows,mode,provider:mode==='live'?state.provider:'ollama',plannedCalls:n,
      budgetUsd:mode==='live'?budgetUsd:null,perRequestCapUsd:micro===null?null:micro/1e6,maximumTotalUsd:micro===null?null:micro*n/1e6,
      models:structuredClone(state.models),scenarioCatalog:mode==='ollama'?catalog:null});
    planned.add(result);
    return result;
  }
  async function run(plan,{onProgress,signal,confirmLiveBudget=false}={}) {
    if (!planned.has(plan) || used.has(plan)) throw issue('PLAN_CONSUMED','Prepara un nuevo plan para una nueva ejecución.');
    if (active) throw issue('BATCH_RUNNING','Ya hay un lote en ejecución.');
    if (signal?.aborted) throw issue('CANCELLED','Se canceló antes de iniciar.');
    if (plan.mode==='live' && confirmLiveBudget!==true) throw issue('CONFIRM_BUDGET','Confirma expresamente el presupuesto del plan antes de generar.');
    used.add(plan);
    const controller = new AbortController();
    active = controller;
    const combined = signal ? AbortSignal.any([controller.signal,signal]) : controller.signal;
    const {cases,...metadata} = structuredClone(plan);
    const report = {...metadata,version:1,status:'running',startedAt:utc(),endedAt:null,dispatchedCalls:0,reservedUsd:plan.mode==='live'?0:null,
      cases:cases.map((item,i)=>({...item,order:i%2?['premium','adaptive']:['adaptive','premium'],
        runs:{adaptive:emptyRun('adaptive',plan),premium:emptyRun('premium',plan)}}))};
    const seen = new Set();
    let aborted = false, stopped = false;
    function snapshot() {
      const result = structuredClone(report);
      result.summary = summarizeGeneratedBatch(result);
      return result;
    }
    function notify() {
      if (typeof onProgress==='function') {
        try { onProgress(snapshot()); } catch { onProgress=null; }
      }
    }
    try {
      notify();
      for (const item of report.cases) {
        for (const strategy of item.order) {
          const row = item.runs[strategy];
          if (combined.aborted || stopped) {
            row.status='skipped';
            aborted ||= combined.aborted;
            continue;
          }
          row.status='running'; row.dispatchStartedAt=utc(); report.dispatchedCalls++;
          if (plan.mode==='live') {
            row.reservedUsd=plan.perRequestCapUsd;
            report.reservedUsd=report.dispatchedCalls*Math.round(row.reservedUsd*1e6)/1e6;
          }
          const start=performance.now();
          const timeout=AbortSignal.timeout(timeoutMs);
          const requestSignal=AbortSignal.any([combined,timeout]);
          const body={prompt:item.prompt,mode:plan.mode,strategy,classifier:'balanced',cache:false};
          if (item.expectedTier) body.expectedTier=item.expectedTier;
          if (plan.mode==='live') body.maxRequestUsd=plan.perRequestCapUsd;
          try {
            const pending = jsonRequest(fetchImpl,base+'/api/route',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:requestSignal});
            notify();
            const data = await pending;
            Object.assign(row,decodeReceipt(row,data,item,plan,seen));
          } catch (e) {
            aborted ||= combined.aborted;
            let code = aborted?'CANCELLED':timeout.aborted?'REQUEST_TIMEOUT':typeof e?.code==='string'?e.code:'TRANSPORT_ERROR';
            if (e?.requestId) {
              if (seen.has(e.requestId)) code='INVALID_RECEIPT';
              else { seen.add(e.requestId); row.requestId=e.requestId; }
            }
            row.status=aborted?'cancelled':'error';
            row.error={code,message:aborted?'Solicitud cancelada.':timeout.aborted?'La solicitud superó el tiempo máximo.':e?.message||'Error de transporte.'};
            // Only a pre-generation refusal can safely continue a live batch after a failed dispatch.
            if ((plan.mode==='live' && code!=='COST_LIMIT') || ['INVALID_RECEIPT','TRANSPORT_ERROR','REQUEST_TIMEOUT'].includes(code)) stopped=true;
          } finally {
            row.latencyMs=performance.now()-start; row.completedAt=utc(); notify();
          }
        }
      }
      const success=report.cases.every(c=>c.order.every(s=>c.runs[s].status==='success'));
      report.status=aborted?'cancelled':success?'completed':'partial';
      report.endedAt=utc();
      notify();
      return snapshot();
    } finally { active=null; }
  }
  return {providers,plan,run,cancel(){active?.abort();}};
}
