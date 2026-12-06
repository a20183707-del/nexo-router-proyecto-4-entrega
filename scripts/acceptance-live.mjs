import { createHash, randomUUID } from 'node:crypto';
import { writeFileSync, renameSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { rougeLF1 } from '../core/benchmark.mjs';

export const CASES = Object.freeze([
  { id:'A01', type:'simple', expectedTier:'economy', prompt:'¿Qué es el jitter en una red?', reference:'El jitter es la variación del retardo entre paquetes sucesivos. Puede afectar a las llamadas de voz.' },
  { id:'A02', type:'generation', expectedTier:'standard', prompt:'Redacta un aviso breve de mantenimiento para usuarios: el jueves de 10 a 11 se interrumpirá el acceso a Internet.', reference:'Estimados usuarios, el jueves entre las 10 y las 11 se interrumpirá temporalmente el acceso a Internet por mantenimiento. Gracias por su comprensión.' },
  { id:'A03', type:'reasoning', expectedTier:'premium', prompt:'Compara fibra y radioenlace para conectar dos sedes rurales y justifica la elección según capacidad, permisos y tiempo de instalación.', reference:'La fibra ofrece capacidad y crecimiento, pero requiere permisos y obra civil. Un radioenlace puede instalarse antes si existe línea de vista. La elección depende del tráfico, los permisos y el plazo.' }
].map(Object.freeze));
const TIERS = ['economy', 'standard', 'premium'];
const STRATEGIES = ['adaptive', 'premium'];
const CLASSIFIER = 'balanced';
const REQUESTS = STRATEGIES.length * CASES.length;
const PER_CALL = 0.05;
const minimum = (REQUESTS * Math.round(PER_CALL * 1e6)) / 1e6;
const mean = values => values.length ? values.reduce((a,b) => a+b, 0) / values.length : null;
const safeNum = n => Number.isFinite(n) && n >= 0;
const schema = 'nexo-vertex-acceptance-1';
const msg = (flag, text) => { if (!flag) throw Error(text); };

function originOf(value) {
  let url;
  try { url = new URL(value); } catch { throw Error('Indica el origen HTTPS de tu servicio Cloud Run.'); }
  msg(url.protocol === 'https:' && /^([a-z0-9-]+\.)+run\.app$/.test(url.hostname) &&
    !url.username && !url.password && !url.port && url.pathname === '/' && !url.search && !url.hash,
    'Solo se admite el origen HTTPS de un servicio bajo run.app, sin credenciales, rutas ni consultas.');
  return url.origin;
}

export function parseArgs(args) {
  let mode;
  const options = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--plan' || arg === '--execute') {
      msg(!mode, 'Usa solo un modo, --plan o --execute.');
      mode = arg.slice(2);
    } else if (arg === '--url' || arg === '--max-usd') {
      const key = arg === '--url' ? 'url' : 'maxUsd';
      msg(options[key] === undefined && args[i+1] && !args[i+1].startsWith('--'), 'Falta un valor o hay una opción repetida.');
      const val = args[++i];
      if (key === 'maxUsd') {
        msg(/^\d+(?:\.\d{1,6})?$/.test(val), 'El presupuesto debe ser un importe decimal positivo en USD.');
        options[key] = Number(val);
      } else options[key] = val;
    } else throw Error('Opción no admitida. Usa --plan o --execute --url ORIGEN --max-usd IMPORTE.');
  }
  return { ...options, mode: mode ?? 'plan' };
}

function catalogOf(status) {
  msg(status?.liveAvailable === true && status.provider === 'vertex', 'El servicio no declara Vertex AI en modo live.');
  msg(status.maxRequestUsd === PER_CALL, 'El tope del backend difiere del tope presupuestado de USD 0,05.');
  msg(Array.isArray(status.liveModels) && status.liveModels.length === 3, 'El catálogo debe contener tres modelos.');
  const catalog = {};
  for (const tier of TIERS) {
    const item = status.liveModels.find(row => row?.tier === tier);
    msg(item && typeof item.id === 'string' && /^gemini-[a-z0-9][a-z0-9.-]{1,92}$/.test(item.id) &&
      Number.isFinite(item.inputRate) && item.inputRate > 0 && Number.isFinite(item.outputRate) && item.outputRate > 0,
      'Cada nivel debe tener un ID de Gemini y tarifas positivas.');
    catalog[tier] = { id:item.id, inputRate:item.inputRate, outputRate:item.outputRate, cachedInputRate:item.cachedInputRate ?? item.inputRate };
  }
  msg(new Set(Object.values(catalog).map(m => m.id)).size === 3, 'El catálogo debe declarar tres IDs distintos.');
  return catalog;
}

function verifyRow(body, c, strategy, catalog, elapsedMs, ids) {
  msg(body?.provider === 'vertex' && body.mode === 'live' && body.tokenSource === 'provider', 'Evidencia rechazada: modo, proveedor u origen de tokens.');
  msg(body.classifier === CLASSIFIER, 'El proveedor debe conservar el clasificador elegido por el router.');
  msg(body.strategy === strategy && TIERS.includes(body.tier) && body.modelId === catalog[body.tier].id,
    'El modelo o la estrategia no coinciden con el catálogo o la solicitud.');
  if (strategy === 'premium') msg(body.tier === 'premium', 'El comparador fijo no utilizó el modelo premium.');
  msg(typeof body.requestId === 'string' && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(body.requestId) && !ids.has(body.requestId), 'ID de solicitud ausente, inválido o duplicado.');
  msg(typeof body.answer === 'string' && body.answer.trim() && body.partial !== true, 'Respuesta vacía o truncada.');
  msg([body.inputTokens, body.outputTokens].every(n => Number.isSafeInteger(n) && n > 0), 'Falta consumo positivo de tokens de entrada o salida del proveedor.');
  const m = catalog[body.tier];
  const cached = body.cachedInputTokens ?? 0;
  msg(Number.isSafeInteger(cached) && cached >= 0 && cached <= body.inputTokens, 'Conteo de tokens en caché no válido.');
  const cost = ((body.inputTokens - cached) * m.inputRate + cached * m.cachedInputRate + body.outputTokens * m.outputRate) / 1e6;
  msg(safeNum(body.costUsd) && body.costUsd > 0 && body.costUsd <= PER_CALL && Math.abs(body.costUsd - cost) <= 1e-10,
    'El costo no coincide con tokens y tarifas, o excede el tope declarado.');
  msg(safeNum(body.latencyMs), 'Latencia del servidor inválida.');
  ids.add(body.requestId);
  return {
    caseId:c.id, type:c.type, expectedTier:c.expectedTier, selectedTier:body.tier, modelId:body.modelId,
    strategy, classifier:body.classifier, requestId:body.requestId, tokenSource:'provider', inputTokens:body.inputTokens, cachedInputTokens:cached, outputTokens:body.outputTokens,
    costUsd:body.costUsd, clientMs:elapsedMs, serverMs:body.latencyMs, rougeLF1Pct:100*rougeLF1(body.answer,c.reference),
    answerSha256:createHash('sha256').update(body.answer).digest('hex')
  };
}

function measurements(rounds) {
  const [adaptive,premium] = rounds;
  const aggregate = round => {
    const totalCostUsd = round.rows.reduce((a,r) => a+r.costUsd, 0);
    return {
      totalCostUsd, costPer1kUsd: 1000 * totalCostUsd / round.rows.length,
      meanClientLatencyMs:mean(round.rows.map(r => r.clientMs)), meanServerLatencyMs:mean(round.rows.map(r => r.serverMs)),
      meanClientLatencyMsByType:Object.fromEntries(CASES.map(c => [c.type, round.rows.find(r => r.caseId === c.id).clientMs])),
      throughputRps:round.elapsedMs > 0 ? 1000 * round.rows.length / round.elapsedMs : null,
      rougeLF1Pct:mean(round.rows.map(r => r.rougeLF1Pct))
    };
  };
  const a = aggregate(adaptive), p = aggregate(premium);
  const correct = adaptive.rows.filter(r => r.selectedTier === r.expectedTier).length;
  return { routingCorrect:correct, routingAccuracyPct:100*correct/adaptive.rows.length,
    pairedSavingsPct:100*(1-a.totalCostUsd/p.totalCostUsd), adaptive:a, premium:p,
    observedTotalInferenceCostUsd:a.totalCostUsd+p.totalCostUsd,
    paired:CASES.map(c => {
      const ar = adaptive.rows.find(r => r.caseId === c.id);
      const pr = premium.rows.find(r => r.caseId === c.id);
      return { caseId:c.id, adaptiveRequestId:ar.requestId, premiumRequestId:pr.requestId,
        adaptiveCostUsd:ar.costUsd, premiumCostUsd:pr.costUsd, savingsUsd:pr.costUsd-ar.costUsd,
        adaptiveClientMs:ar.clientMs, premiumClientMs:pr.clientMs };
    })
  };
}

export async function runAcceptance(options = {}, { env = process.env, fetchFn = fetch, onProgress } = {}) {
  const plan = { schema, classifier:CLASSIFIER, cases:CASES, strategies:STRATEGIES, plannedRequests:REQUESTS, maxPerRequestUsd:PER_CALL,
    requiredInferenceBudgetUsd:minimum, concurrencyPerRound:CASES.length };
  const mode = options.mode ?? 'plan';
  if (mode === 'plan') return { ...plan, state:'plan', callsMade:0 };
  msg(mode === 'execute', 'Modo de aceptación inválido.');
  const origin = originOf(options.url);
  msg(Number.isFinite(options.maxUsd) && options.maxUsd >= minimum && Number.isSafeInteger(Math.round(options.maxUsd * 1e6)),
    'La prueba requiere un presupuesto explícito de al menos USD ' + minimum.toFixed(2) + ' para las seis solicitudes.');
  const token = env.ROUTER_ID_TOKEN;
  msg(typeof token === 'string' && token.length > 0 && !/\s/.test(token), 'Define ROUTER_ID_TOKEN con identidad IAM para este servicio.');
  const request = async (path, body) => {
    const init = { redirect:'error', credentials:'omit', signal:AbortSignal.timeout(45_000),
      method:body ? 'POST' : 'GET', headers:{ authorization:'Bearer '+token } };
    if (body) {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    let response;
    try { response = await fetchFn(origin+path, init); }
    catch { throw Error('Error de transporte, redirección rechazada o tiempo de espera agotado.'); }
    msg(response.ok, 'El servicio devolvió HTTP ' + response.status + '.');
    try { return await response.json(); } catch { throw Error('El servicio no devolvió JSON legible.'); }
  };
  const catalog = catalogOf(await request('/api/status'));
  const startedAt = new Date().toISOString();
  const runId = randomUUID();
  const rounds = [];
  const ids = new Set();
  function checkpoint() {
    if (onProgress) onProgress({ schema, runId, startedAt, updatedAt:new Date().toISOString(),
      state:'in-progress', provider:'vertex', origin, catalog, rounds,
      inferenceCallsAttempted:rounds.reduce((sum,r) => sum+r.attempted,0) });
  }
  for (const strategy of STRATEGIES) {
    const start = performance.now();
    const round = { strategy, attempted:0, elapsedMs:0, rows:[], errors:[] };
    rounds.push(round);
    await Promise.all(CASES.map(async c => {
      const begin = performance.now();
      round.attempted++;
      checkpoint();
      try {
        const body = await request('/api/route', { prompt:c.prompt, mode:'live', strategy, classifier:CLASSIFIER, expectedTier:c.expectedTier });
        round.rows.push(verifyRow(body,c,strategy,catalog,performance.now()-begin,ids));
      } catch (error) {
        round.errors.push({ caseId:c.id, reason:error.message });
      }
      round.elapsedMs = performance.now()-start;
      checkpoint();
    }));
    round.rows.sort((a,b) => a.caseId.localeCompare(b.caseId));
    round.errors.sort((a,b) => a.caseId.localeCompare(b.caseId));
    if (round.errors.length) break;
  }
  const complete = rounds.length === 2 && rounds.every(r => !r.errors.length);
  const kpis = complete ? measurements(rounds) : null;
  const state = !complete ? 'incomplete' : kpis.routingCorrect === CASES.length ? 'passed' : 'route-mismatch';
  return { ...plan, runId, startedAt, finishedAt:new Date().toISOString(),
    state, origin, provider:'vertex', maxAuthorizedInferenceUsd:options.maxUsd, catalog,
    inferenceCallsAttempted:rounds.reduce((n,r) => n+r.attempted, 0), rounds, kpis,
    scope:'Tres consultas sintéticas y dos rondas de tres solicitudes concurrentes. Los importes usan tokens observados por el backend y tarifas del catálogo. Excluyen infraestructura e impuestos. Se requiere conciliación con la factura para certificar un cargo. ROUGE-L F1 mide coincidencia léxica con una referencia por caso.' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const checkpointFile = process.env.NEXO_ACCEPTANCE_PROGRESS;
    const onProgress = checkpointFile ? data => {
      const tmp = checkpointFile+'.tmp';
      writeFileSync(tmp, JSON.stringify(data,null,2)+'\n', { mode:0o600 });
      renameSync(tmp, checkpointFile);
    } : undefined;
    const data = await runAcceptance(parseArgs(process.argv.slice(2)), { onProgress });
    process.stdout.write(JSON.stringify(data,null,2)+'\n');
    if (!['passed','plan'].includes(data.state)) process.exitCode = 2;
  } catch (e) {
    process.stderr.write(e.message+'\n');
    process.exitCode = 1;
  }
}
