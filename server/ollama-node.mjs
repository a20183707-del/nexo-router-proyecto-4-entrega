// Node-only transport. This module is never imported by the Worker.
const base = 'http://127.0.0.1:11434';
const tiers = ['economy', 'standard', 'premium'];
const defaults = ['qwen2.5:0.5b', 'qwen2.5:1.5b', 'qwen2.5:3b'];
const failure = (status, code, message) => ({ ok: false, status, code, message });
const count = value => Number.isSafeInteger(value) && value >= 0;
const millis = value => count(value) ? value / 1e6 : null;
const remote = entry => Boolean(entry?.remote_model || entry?.remote_host || entry?.details?.remote_model || entry?.details?.remote_host);

export function createOllamaTransport(env, fetcher = fetch) {
  if (env.ROUTER_OLLAMA_ENABLED !== '1') return null;
  const configured = tiers.map((tier, i) => {
    const id = (env['ROUTER_OLLAMA_' + tier.toUpperCase() + '_MODEL'] ?? defaults[i]).trim();
    return { tier, id, name: id };
  });
  const valid = new Set(configured.map(model => model.id)).size === 3 && configured.every(({ id }) =>
    /^[a-z0-9][a-z0-9._-]{0,75}:[a-z0-9][a-z0-9._-]{0,60}$/i.test(id) && !/(?:^|[-:._])cloud(?:[-:._]|$)/i.test(id));
  const unavailable = reason => ({
    enabled: true, reachable: false, available: false, reason,
    models: configured.map(model => ({ ...model, installed: null })),
  });
  async function call(path, data, signal, timeoutMs) {
    const deadline = AbortSignal.timeout(timeoutMs);
    let response;
    try {
      response = await fetcher(base + path, {
        method: data ? 'POST' : 'GET', redirect: 'error',
        signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
        ...(data ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) } : {}),
      });
      if (!response.ok) {
        void response.body?.cancel().catch(() => {});
        if (response.status === 404) return failure(409, 'OLLAMA_MODEL_MISSING', 'El modelo seleccionado ya no está instalado en Ollama.');
        return failure(502, 'OLLAMA_UPSTREAM', 'El servicio local de Ollama no pudo atender la solicitud.');
      }
      return { ok: true, data: await response.json() };
    } catch {
      if (deadline.aborted) return failure(504, 'OLLAMA_TIMEOUT', 'Ollama superó el tiempo máximo de la operación.');
      if (signal?.aborted) return failure(499, 'REQUEST_CANCELLED', 'La consulta fue cancelada.');
      return failure(503, 'OLLAMA_UNREACHABLE', 'No se pudo consultar Ollama en 127.0.0.1:11434.');
    }
  }
  async function status(signal) {
    if (!valid) return unavailable('invalid-config');
    const result = await call('/api/tags', null, signal, 1500);
    if (!result.ok || !Array.isArray(result.data?.models)) return unavailable('unreachable');
    const local = new Map(result.data.models.filter(entry => entry && typeof entry === 'object' && !remote(entry)).map(entry => [entry.model || entry.name, entry.digest]));
    const models = configured.map(model => ({ ...model, installed: local.has(model.id), digest: local.get(model.id) || null }));
    const available = models.every(model => model.installed);
    return { enabled: true, reachable: true, available, reason: available ? 'ready' : 'missing-models', models };
  }
  async function generate(decision, prompt, signal, maxOutputTokens) {
    const state = await status(signal);
    if (signal?.aborted) return failure(499, 'REQUEST_CANCELLED', 'La consulta fue cancelada.');
    if (state.reason === 'invalid-config') return failure(503, 'OLLAMA_INVALID_CONFIG', 'Configura tres identificadores distintos de modelos locales con etiqueta explícita.');
    if (!state.reachable) return failure(503, 'OLLAMA_UNREACHABLE', 'No se pudo consultar Ollama en 127.0.0.1:11434.');
    const model = state.models.find(entry => entry.tier === decision.tier);
    if (!model?.installed) return failure(409, 'OLLAMA_MODEL_MISSING', 'Instala en Ollama el modelo asignado al nivel seleccionado: ' + model.id + '.');
    const info = await call('/api/show', { model: model.id }, signal, 3000);
    if (!info.ok) return info;
    if (!info.data || typeof info.data !== 'object' || remote(info.data) || !info.data.details?.format) {
      return failure(409, 'OLLAMA_MODEL_NOT_LOCAL', 'Ollama debe identificar el modelo como un archivo local para ejecutar esta consulta.');
    }
    const result = await call('/api/generate', { model: model.id, prompt, stream: false,
      options: { num_predict: maxOutputTokens }, keep_alive: '2m' }, signal, 120000);
    if (!result.ok) return result;
    const data = result.data;
    if (!data || data.model !== model.id || data.done !== true || typeof data.response !== 'string' || !data.response.trim()) {
      return failure(502, 'OLLAMA_NO_ANSWER', 'Ollama no devolvió una respuesta de texto completa para el modelo solicitado.');
    }
    if (!count(data.prompt_eval_count) || !count(data.eval_count) || !count(data.total_duration)) {
      return failure(502, 'OLLAMA_MISSING_USAGE', 'Ollama devolvió una respuesta sin los conteos de tokens o la duración necesarios.');
    }
    return { ok: true, data: {
      ...decision, mode: 'ollama', provider: 'ollama', model: model.name, modelId: model.id, answer: data.response.trim(),
      inputTokens: data.prompt_eval_count, outputTokens: data.eval_count, tokenSource: 'provider',
      costUsd: null, baselineUsd: null, savingsUsd: null, savingsPct: null,
      providerLatencyMs: millis(data.total_duration), loadDurationMs: millis(data.load_duration), evalDurationMs: millis(data.eval_duration),
      partial: data.done_reason === 'length',
    } };
  }
  return { status, generate };
}
