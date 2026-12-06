import { createResponseCache, responseCacheKey, reuseResponse } from './request-cache.mjs';
import { resolveArithmetic, validateArithmeticOutput } from '../core/arithmetic.mjs';
import { resolveSupport } from '../core/support.mjs';
import { classify, runDemo, estimateTokens, MAX_PROMPT_LENGTH, DEFAULT_THRESHOLDS, STRATEGIES } from '../core/engine.mjs';

export const MAX_PROMPT_CHARS = MAX_PROMPT_LENGTH;
export const MAX_OUTPUT_TOKENS = 1024;
export const MAX_REQUEST_USD = 0.05;
const responseCache = createResponseCache();
const BODY_BYTES = 65536;
const TIMEOUT_MS = 30000;
const LIVE_TIER_ORDER = ['economy', 'standard', 'premium'];
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isCount = value => Number.isSafeInteger(value) && value >= 0;

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function providerTimeoutError() {
  return new ApiError(504, 'PROVIDER_TIMEOUT', 'El proveedor excedió el tiempo disponible para responder.');
}

function respond(value, status = 200, additionalHeaders = {}) {
  return Response.json(value, {
    status,
    headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...additionalHeaders },
  });
}

function liveConfig(env) {
  const project = env.VERTEX_PROJECT_ID?.trim();
  const location = env.VERTEX_LOCATION?.trim() || 'global';
  const provider = project ? 'vertex' : env.GEMINI_API_KEY?.trim() ? 'gemini' : null;
  if (!provider || !env.ROUTER_LIVE_CATALOG) return null;
  if (project && (!/^[a-z0-9][a-z0-9-]{2,62}$/.test(project) || !/^(global|[a-z]+-[a-z]+[0-9]+)$/.test(location))) return null;
  try {
    const entries = JSON.parse(env.ROUTER_LIVE_CATALOG);
    const models = {};
    for (const tier of LIVE_TIER_ORDER) {
      const entry = entries[tier];
      if (!entry || !/^gemini-[a-z0-9][a-z0-9.-]{1,92}$/.test(entry.id)) return null;
      if (![entry.inputRate, entry.outputRate].every(rate => Number.isFinite(rate) && rate > 0)) return null;
      if (entry.cachedInputRate !== undefined && !(Number.isFinite(entry.cachedInputRate) && entry.cachedInputRate >= 0 && entry.cachedInputRate <= entry.inputRate)) return null;
      models[tier] = {
        id: entry.id,
        name: typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim().slice(0, 100) : entry.id,
        tier, inputRate: entry.inputRate, outputRate: entry.outputRate, cachedInputRate: entry.cachedInputRate ?? entry.inputRate,
      };
    }
    if (new Set(LIVE_TIER_ORDER.map(tier => models[tier].id)).size !== LIVE_TIER_ORDER.length) return null;
    if (LIVE_TIER_ORDER.some((tier, index) => index && (models[tier].inputRate < models[LIVE_TIER_ORDER[index - 1]].inputRate || models[tier].outputRate < models[LIVE_TIER_ORDER[index - 1]].outputRate))) return null;
    return { provider, project, location, models };
  } catch {
    return null;
  }
}

export async function readJson(request) {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new ApiError(415, 'JSON_REQUIRED', 'Envía la consulta en formato JSON.');
  }
  const oversize = () => new ApiError(413, 'BODY_LIMIT', 'La solicitud supera el tamaño máximo permitido.');
  if (Number(request.headers.get('content-length')) > BODY_BYTES) throw oversize();
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, 'INVALID_JSON', 'Falta el cuerpo de la solicitud.');
  const parts = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > BODY_BYTES) { void reader.cancel().catch(() => {}); throw oversize(); }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    const body = JSON.parse(await new Blob(parts).text());
    if (isObject(body)) return body;
  } catch {}
  throw new ApiError(400, 'INVALID_JSON', 'El cuerpo debe ser un objeto JSON válido.');
}

function routeInput(body, defaultMode = 'demo') {
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  if (!prompt || prompt.length > MAX_PROMPT_CHARS) throw new ApiError(400, 'INVALID_PROMPT', 'Ingresa una consulta de 1 a 12 000 caracteres.');
  const defaultClassifier = defaultMode === 'auto' ? 'balanced' : 'rules';
  const { mode = defaultMode, strategy = 'adaptive', classifier = defaultClassifier, standardThreshold, premiumThreshold } = body;
  if (!['auto', 'support', 'demo', 'live', 'ollama', 'classify'].includes(mode)) throw new ApiError(400, 'INVALID_MODE', 'El modo solicitado no es válido.');
  if (!STRATEGIES.includes(strategy)) throw new ApiError(400, 'INVALID_STRATEGY', 'La estrategia de selección no es válida.');
  if (!['rules', 'heuristic', 'hybrid', 'semantic', 'balanced'].includes(classifier)) throw new ApiError(400, 'INVALID_CLASSIFIER', 'El clasificador solicitado no es válido.');
  const options = { classifier: classifier === 'heuristic' ? 'rules' : classifier };
  for (const [key, value] of Object.entries({ standardThreshold, premiumThreshold })) {
    if (value !== undefined) {
      if (!Number.isInteger(value) || value <= 0 || value > 100) throw new ApiError(400, 'INVALID_THRESHOLD', 'Los umbrales deben ser enteros entre 1 y 100.');
      options[key] = value;
    }
  }
  if ((standardThreshold ?? DEFAULT_THRESHOLDS.standardThreshold) >= (premiumThreshold ?? DEFAULT_THRESHOLDS.premiumThreshold)) {
    throw new ApiError(400, 'INVALID_THRESHOLD', 'El umbral estándar debe ser inferior al premium.');
  }
  const { expectedTier, cache = false, maxRequestUsd = MAX_REQUEST_USD, decider = 'current' } = body;
  if (!['current', 'jev'].includes(decider)) throw new ApiError(400, 'INVALID_DECIDER', 'El selector de ruta no es válido.');
  if (decider === 'jev' && (strategy !== 'adaptive' || !['live', 'classify'].includes(mode) || cache)) {
    throw new ApiError(400, 'JEV_MODE', 'Jev está disponible en la ruta adaptativa de Bedrock sin caché.');
  }
  if (typeof maxRequestUsd !== 'number' || !Number.isFinite(maxRequestUsd) || maxRequestUsd <= 0 || maxRequestUsd > MAX_REQUEST_USD) {
    throw new ApiError(400, 'INVALID_FEE_CAP', 'El tope por solicitud debe ser positivo y como máximo de USD 0,05.');
  }
  if (expectedTier !== undefined && !LIVE_TIER_ORDER.includes(expectedTier)) throw new ApiError(400, 'INVALID_EXPECTED_TIER', 'La etiqueta esperada debe indicar uno de los tres niveles.');
  if (typeof cache !== 'boolean') throw new ApiError(400, 'INVALID_CACHE', 'La opción de caché admite true o false.');
  return { prompt, mode, strategy, options, expectedTier, cache, maxRequestUsd, decider };
}

const serviceError = () => new ApiError(502, 'PROVIDER_ERROR', 'El proveedor no pudo completar la solicitud. Revisa el catálogo, las credenciales y los permisos del servicio.');

async function upstreamJson(url, init, fetcher) {
  const response = await fetcher(url, { ...init, redirect: 'error' });
  if (response.status === 429) throw new ApiError(429, 'PROVIDER_LIMIT', 'Se alcanzó la cuota del proveedor. Vuelve a intentarlo más tarde.');
  if (!response.ok) throw serviceError();
  const value = await response.json();
  if (!isObject(value)) throw serviceError();
  return value;
}

function modelCost(model, inputTokens, outputTokens, cachedInputTokens = 0) {
  return ((inputTokens - cachedInputTokens) * model.inputRate + cachedInputTokens * model.cachedInputRate + outputTokens * model.outputRate) / 1000000;
}

export function generationPolicy(modelId, queryType) {
  if (modelId.startsWith('openai.gpt-oss-')) {
    const maxOutputTokens = { simple: 640, generation: 1536, reasoning: 3072 };
    return { maxOutputTokens: maxOutputTokens[queryType] ?? 1536, thinkingLevel: 'low' };
  }
  if (modelId.startsWith('amazon.nova-')) {
    return { maxOutputTokens: queryType === 'simple' ? 256 : 768, thinkingLevel: null };
  }
  const supported = ['gemini-3.1-flash-lite', 'gemini-3.5-flash', 'gemini-3.1-pro-preview'];
  if (!supported.includes(modelId) || queryType === 'reasoning') {
    return { maxOutputTokens: MAX_OUTPUT_TOKENS, thinkingLevel: null };
  }
  const simple = queryType === 'simple';
  return { maxOutputTokens: simple ? 384 : 768,
    thinkingLevel: simple && modelId === 'gemini-3.1-flash-lite' ? 'MINIMAL' : 'LOW' };
}

// The classifier sets the minimum acceptable capability. The live selector compares the
// maximum configured completion cost within those eligible tiers. Exact input is counted next.
function priceCandidates(query, decision, config) {
  const estimatedInputTokens = estimateTokens(query.prompt);
  const floor = LIVE_TIER_ORDER.indexOf(decision.tier);
  const candidates = LIVE_TIER_ORDER.map((tier, index) => {
    const model = config.models[tier];
    const { maxOutputTokens } = generationPolicy(model.id, decision.queryType);
    const eligible = query.strategy === 'adaptive' && query.decider !== 'jev' ? index >= floor : tier === decision.tier;
    return { tier, modelId:model.id, eligible, maxOutputTokens,
      quotedMaxUsd:modelCost(model, estimatedInputTokens, maxOutputTokens) };
  });
  const selected = candidates.filter(row => row.eligible)
    .reduce((best, row) => row.quotedMaxUsd < best.quotedMaxUsd ? row : best);
  return { minimumTier:decision.tier, selectedTier:selected.tier, estimatedInputTokens,
    basis:'estimated-input-and-output-limit', candidates };
}

async function liveResult(query, decision, config, env, fetcher, signal, managed) {
  const model = config.models[decision.tier];
  const policy = generationPolicy(model.id, decision.queryType);
  if (managed) {
    const estimatedInputTokenLimit = managed.estimateInput(query.prompt);
    const checkedMaxUsd = modelCost(model, estimatedInputTokenLimit, policy.maxOutputTokens);
    const feeCapUsd = Math.min(query.maxRequestUsd, managed.maxRequestUsd);
    if (checkedMaxUsd > feeCapUsd) {
      throw new ApiError(422, 'COST_LIMIT', 'El costo máximo previsto supera el presupuesto de esta consulta.');
    }
    const { answer, inputTokens, outputTokens, partial } =
      await managed.generate(model.id, query.prompt, policy, signal);
    if (!answer) throw new ApiError(502, 'NO_ANSWER', 'El proveedor terminó sin devolver una respuesta de texto.');
    if (!isCount(inputTokens) || !isCount(outputTokens)) throw serviceError();
    return managedResult(decision, config, model, policy, {
      answer, inputTokens, outputTokens, cachedInputTokens: 0, partial, estimatedInputTokenLimit, checkedMaxUsd, feeCapUsd,
    });
  }
  const headers = { 'content-type': 'application/json' };
  let base;
  if (config.provider === 'vertex') {
    // The identity is scoped by Cloud Run IAM. Tokens never leave the server.
    const credentials = await upstreamJson('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
      { headers: { 'Metadata-Flavor': 'Google' }, signal }, fetcher);
    if (typeof credentials.access_token !== 'string' || !credentials.access_token) throw serviceError();
    headers.authorization = 'Bearer ' + credentials.access_token;
    const origin = config.location === 'global' ? 'aiplatform.googleapis.com' : config.location + '-aiplatform.googleapis.com';
    base = 'https://' + origin + '/v1/projects/' + config.project + '/locations/' + config.location + '/publishers/google/models/' + model.id;
  } else {
    headers['x-goog-api-key'] = env.GEMINI_API_KEY.trim();
    base = 'https://generativelanguage.googleapis.com/v1beta/models/' + model.id;
  }
  const contents = [{ role: 'user', parts: [{ text: query.prompt }] }];
  const send = (method, payload) => upstreamJson(base + ':' + method, { method: 'POST', headers, signal, body: JSON.stringify(payload) }, fetcher);
  const count = await send('countTokens', { contents });
  if (!isCount(count.totalTokens)) throw serviceError();
  const checkedMaxUsd = modelCost(model, count.totalTokens, policy.maxOutputTokens);
  if (checkedMaxUsd > query.maxRequestUsd) {
    throw new ApiError(422, 'COST_LIMIT', 'El costo máximo previsto supera el tope de USD ' + query.maxRequestUsd + ' para esta solicitud. La generación no se inició.');
  }
  const generationConfig = { maxOutputTokens: policy.maxOutputTokens, candidateCount: 1 };
  if (policy.thinkingLevel) generationConfig.thinkingConfig = { thinkingLevel: policy.thinkingLevel };
  const result = await send('generateContent', { contents, generationConfig });
  const candidate = result.candidates?.[0];
  const answer = candidate?.content?.parts?.filter(part => typeof part.text === 'string' && !part.thought).map(part => part.text).join('').trim();
  if (!answer) throw new ApiError(502, 'NO_ANSWER', 'El proveedor terminó sin devolver una respuesta de texto.');
  const usage = result.usageMetadata || {};
  if (!isCount(usage.promptTokenCount) || (!isCount(usage.candidatesTokenCount) && !isCount(usage.totalTokenCount))) {
    throw new ApiError(502, 'MISSING_USAGE', 'El proveedor respondió sin el conteo de tokens necesario para calcular el costo.');
  }
  const inputTokens = usage.promptTokenCount;
  // Explicit thinking tokens are billed as output. Some models return only totalTokenCount.
  const outputTokens = isCount(usage.candidatesTokenCount)
    ? usage.candidatesTokenCount + (isCount(usage.thoughtsTokenCount) ? usage.thoughtsTokenCount : 0)
    : Math.max(0, usage.totalTokenCount - inputTokens);
  const cachedInputTokens = usage.cachedContentTokenCount ?? 0;
  if (!isCount(cachedInputTokens) || cachedInputTokens > inputTokens) throw serviceError();
  return managedResult(decision, config, model, policy, {
    answer, inputTokens, outputTokens, cachedInputTokens, partial: candidate.finishReason === 'MAX_TOKENS',
    countedInputTokens: count.totalTokens, checkedMaxUsd, feeCapUsd: query.maxRequestUsd,
  });
}

function managedResult(decision, config, model, policy, usage) {
  const { answer, inputTokens, outputTokens, cachedInputTokens, partial, countedInputTokens, estimatedInputTokenLimit, checkedMaxUsd, feeCapUsd } = usage;
  const costUsd = modelCost(model, inputTokens, outputTokens, cachedInputTokens);
  const baselineUsd = modelCost(config.models.premium, inputTokens, outputTokens, cachedInputTokens);
  const savingsUsd = baselineUsd - costUsd;
  return {
    ...decision, mode: 'live', provider: config.provider, model: model.name, modelId: model.id,
    answer, inputTokens, outputTokens, cachedInputTokens, tokenSource: 'provider', costUsd, baselineUsd, savingsUsd,
    savingsPct: baselineUsd ? 100 * savingsUsd / baselineUsd : 0,
    partial, generationPolicy: policy,
    costDecision:{...decision.costDecision, countedInputTokens, estimatedInputTokenLimit, checkedMaxUsd, feeCapUsd},
  };
}

export async function handleApi(request, env = {}, dependencies = {}) {
  const path = new URL(request.url).pathname;
  const requestId = crypto.randomUUID();
  const managed = dependencies.managed;
  const config = managed?.config ?? liveConfig(env);
  const allowed = path === '/api/status' ? 'GET' : ['/api/route', '/api/ask'].includes(path) ? 'POST' : null;
  if (!allowed) return respond({ error: { code: 'NOT_FOUND', message: 'Ruta no encontrada.' }, requestId }, 404);
  if (request.method !== allowed) return respond({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Método no permitido.' }, requestId }, 405, { allow: allowed });
  if (path === '/api/status') {
    return respond({
      demo: true, localSupport: true, privateCacheTtlSeconds: 300, liveAvailable: Boolean(config), provider: config?.provider || null,
      liveModels: config ? Object.values(config.models) : [],
      ollama: dependencies.ollama ? await dependencies.ollama.status(request.signal)
        : { enabled: false, reachable: false, available: false, models: [], reason: 'disabled' },
      maxPromptChars: MAX_PROMPT_CHARS, maxOutputTokens: MAX_OUTPUT_TOKENS,
      maxRequestUsd: managed?.maxRequestUsd ?? MAX_REQUEST_USD, requestBudgetEnforced:true,
    });
  }
  const started = performance.now();
  const duration = () => Math.round((performance.now() - started) * 100) / 100;
  const log = dependencies.log || (record => console.info(JSON.stringify(record)));
  let mode, expectedTier, decision;
  let timer;
  let controller;
  let cancelProvider;
  try {
    if (request.headers.get('sec-fetch-site') === 'cross-site') {
      throw new ApiError(403, 'CROSS_SITE_REQUEST', 'Abre el laboratorio para enviar la consulta.');
    }
    const query = routeInput(await readJson(request), path === '/api/ask' ? 'auto' : 'demo');
    mode = query.mode;
    expectedTier = query.expectedTier;
    if (query.decider === 'jev') {
      const selected = dependencies.jevDecision;
      if (!config || !selected || !LIVE_TIER_ORDER.includes(selected.tier) ||
          !Number.isFinite(selected.confidence) || selected.confidence < 0 || selected.confidence > 1 ||
          typeof selected.model !== 'string' || !/^jev-[a-z0-9.-]+$/i.test(selected.model) ||
          !isCount(selected.inputTokens)) {
        throw new ApiError(503, 'JEV_UNAVAILABLE', 'Jev no está disponible para decidir la ruta.');
      }
      const categories = { economy:'simple', standard:'generation', premium:'reasoning' };
      decision = { tier:selected.tier, queryType:categories[selected.tier], score:null,
        strategy:query.strategy, classifier:'jev',
        reasons:['Jev seleccionó el nivel y Nexo lo vinculó al catálogo de Bedrock.'],
        routingDecision:{ provider:'typesafe', ...selected } };
    } else {
      decision = classify(query.prompt, query.strategy, query.options);
    }
    if (mode === 'classify') {
      const costDecision = config ? priceCandidates(query, decision, config) : undefined;
      const recommendation = config?.models[costDecision?.selectedTier];
      log({ severity:'INFO', event:'classification', timestamp:new Date().toISOString(),
        requestId, classifier:decision.classifier, queryType:decision.queryType,
        tier:costDecision?.selectedTier ?? decision.tier, recommendedModelId:recommendation?.id,
        latencyMs:duration(), generationCalls:0, routingDecision:decision.routingDecision });
      return respond({ ...decision, mode, tier:costDecision?.selectedTier ?? decision.tier,
        minimumTier:decision.tier, model:null, modelId:null, answer:null,
        recommendedModel:recommendation?.name ?? null, recommendedModelId:recommendation?.id ?? null,
        requestId, latencyMs:duration(), providerCalls:0 });
    }
    const arithmetic = resolveArithmetic(query.prompt);
    let result, key, ollamaState;
    if (mode === 'auto' || mode === 'support') {
      const candidate = arithmetic ? null : runDemo(query.prompt, query.strategy, query.options);
      if (arithmetic) {
        result = { ...decision, mode:'calculation', method:'arithmetic', provider:'local', model:null, modelId:null,
          answer:arithmetic.answer, answerKind:arithmetic.errorCode ? 'missing-input' : 'calculation',
          calculation:{type:'arithmetic',expression:arithmetic.expression,result:arithmetic.result,errorCode:arithmetic.errorCode} };
      } else if (['calculation','missing-input'].includes(candidate.answerKind)) {
        result = { ...decision, mode: 'calculation', provider: 'local', model: null, modelId: null,
          answer: candidate.answer, answerKind: candidate.answerKind, calculation: candidate.calculation };
      } else {
        const support = resolveSupport(query.prompt);
        if (support) result = { ...decision, ...support, provider: 'local' };
      }
      if (result) {
        mode = result.mode;
        Object.assign(result, { inputTokens: null, outputTokens: null, tokenSource: null,
          costUsd: null, baselineUsd: null, savingsUsd: null, savingsPct: null, providerCalls: 0 });
      } else if (mode === 'support') {
        throw new ApiError(422, 'OUTSIDE_SUPPORT', 'La herramienta local no cubre esta petición. Selecciona un modelo generativo.');
      } else if (config) mode = 'live';
      else {
        ollamaState = await dependencies.ollama?.status(request.signal);
        if (!ollamaState?.models?.some(item => item.tier === decision.tier && item.installed)) {
          throw new ApiError(409, 'DEVICE_REQUIRED', 'Abre Dispositivo en el sitio para generar esta respuesta con un modelo local.');
        }
        mode = 'ollama';
      }
    }

    if (mode === 'live' && config) {
      const costDecision = priceCandidates(query, decision, config);
      const tier = costDecision.selectedTier;
      decision = { ...decision, tier, model:config.models[tier].name, costDecision };
    }
    if (query.cache && ['live','ollama'].includes(mode)) {
      const scope = request.headers.get('x-nexo-cache-scope');
      if (!scope || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(scope)) {
        throw new ApiError(400, 'INVALID_CACHE_SCOPE', 'Usa un UUID de sesión aleatorio en x-nexo-cache-scope para activar la caché.');
      }
      let signature = config && mode === 'live' ? [config, env.GEMINI_API_KEY || ''] : null;
      if (mode === 'ollama' && dependencies.ollama) {
        const state = ollamaState ?? await dependencies.ollama.status(request.signal);
        const entry = state.models.find(item => item.tier === decision.tier && item.installed);
        if (entry?.digest) signature = [entry.id, entry.digest];
      }
      if (signature) {
        key = await responseCacheKey([scope, mode, signature, request.headers.get('authorization'),
          query.prompt, query.strategy, query.options, decision.tier, query.maxRequestUsd]);
        const stored = responseCache.read(key);
        if (stored) result = reuseResponse(stored);
      }
    }
    if (!result && mode === 'demo') {
      result = { ...runDemo(query.prompt, query.strategy, query.options), provider: 'demo', providerCalls: 0 };
    } else if (!result && mode === 'ollama') {
      if (!dependencies.ollama) throw new ApiError(503, 'OLLAMA_DISABLED', 'El modo Ollama requiere ejecutar Nexo Router en un equipo con Ollama local habilitado.');
      const local = await dependencies.ollama.generate(decision, query.prompt, request.signal, MAX_OUTPUT_TOKENS);
      if (!local.ok) throw new ApiError(local.status, local.code, local.message);
      result = { ...local.data, providerCalls: 1 };
    } else if (!result) {
      if (!config) throw new ApiError(503, 'LIVE_UNAVAILABLE', 'La inferencia en vivo requiere un proveedor y tres modelos configurados. Puedes usar un modelo en Dispositivo.');
      const timeoutMs = Math.min(TIMEOUT_MS, dependencies.getProviderTimeBudgetMs?.() ?? TIMEOUT_MS);
      if (timeoutMs <= 0) throw providerTimeoutError();
      controller = new AbortController();
      cancelProvider = () => controller.abort();
      if (request.signal?.aborted) throw new ApiError(499, 'REQUEST_CANCELLED', 'La consulta fue cancelada.');
      request.signal?.addEventListener('abort', cancelProvider, { once: true });
      if (request.signal?.aborted) cancelProvider();
      timer = setTimeout(cancelProvider, timeoutMs);
      result = { ...await liveResult(query, decision, config, env, dependencies.fetch || fetch, controller.signal, managed), providerCalls: 1 };
    }
    const latencyMs = duration();
    const costBasis = mode === 'live' ? 'catalog-estimate' : mode === 'demo' ? 'simulation' : 'unmeasured';
    result = { ...result, requestId, latencyMs, expectedTier, costBasis,
      cacheStatus: result.cacheStatus ?? (key ? 'miss' : 'off'), billedUsd: null };
    if (arithmetic && (mode === 'live' || mode === 'ollama') && result.cacheStatus !== 'hit') {
      result.validation = validateArithmeticOutput(arithmetic, result.answer);
      if (key && result.validation.status !== 'confirmed') {
        result.cacheStatus = 'bypass';
        result.cacheReason = 'unverified-arithmetic';
      }
    }
    if (key && result.cacheStatus === 'miss') responseCache.save(key, result);
    log({ severity: 'INFO', event: 'route', timestamp: new Date().toISOString(), requestId, mode, expectedTier,
      tier: result.tier, classifier:result.classifier, minimumTier:result.costDecision?.minimumTier, checkedMaxUsd:result.costDecision?.checkedMaxUsd, model: result.model, modelId: result.modelId, provider: result.provider, queryType: result.queryType,
      latencyMs, inputTokens: result.inputTokens, outputTokens: result.outputTokens, costUsd: result.costUsd,
      baselineUsd: result.baselineUsd, costBasis, billedUsd: null, cacheStatus: result.cacheStatus, validationStatus: result.validation?.status,
      partial:result.partial, providerCalls: result.providerCalls, routingDecision:result.routingDecision });
    return respond(result);
  } catch (error) {
    const failure = request.signal?.aborted
      ? new ApiError(499, 'REQUEST_CANCELLED', 'La consulta fue cancelada.')
      : controller?.signal.aborted ? providerTimeoutError()
      : error instanceof ApiError ? error : (mode === 'live' ? serviceError() : new ApiError(500, 'INTERNAL_ERROR', 'El router no pudo procesar la consulta.'));
    log({ severity: failure.status >= 500 ? 'ERROR' : 'WARNING', event: 'route_error', timestamp: new Date().toISOString(), requestId, mode, expectedTier, tier: decision?.tier, status: failure.status, code: failure.code, latencyMs: duration() });
    return respond({ error: { code: failure.code, message: failure.message }, requestId }, failure.status);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (cancelProvider) request.signal?.removeEventListener('abort', cancelProvider);
  }
}
