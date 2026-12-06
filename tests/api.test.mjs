import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { handleApi, MAX_REQUEST_USD, MAX_OUTPUT_TOKENS } from '../server/api.mjs';
import { createNodeServer } from '../server/node.mjs';

const catalog = {
  economy: { id: 'gemini-test-lite', name: 'Modelo de prueba económico', inputRate: 0.1, outputRate: 0.4 },
  standard: { id: 'gemini-test-flash', name: 'Modelo de prueba intermedio', inputRate: 0.3, outputRate: 2.5 },
  premium: { id: 'gemini-test-pro', name: 'Modelo de prueba premium', inputRate: 1.25, outputRate: 10 },
};
const env = { GEMINI_API_KEY: 'fixture-key', ROUTER_LIVE_CATALOG: JSON.stringify(catalog) };
const post = (data, headers = {}) => new Request('https://example.org/api/route', {
  method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(data),
});
const deps = { log() {} };
const parse = async response => ({ status: response.status, data: await response.json(), headers: response.headers });
const fixtures = {
  metadata: { access_token: 'fixture-token' },
  count: { totalTokens: 12 },
  response: { candidates: [{ content: { parts: [{ thought: true, text: 'private' }, { text: 'Una definición breve.' }] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 9, thoughtsTokenCount: 3 } },
};
function mockProvider(overrides = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    const method = url.includes('metadata.') ? 'metadata' : url.endsWith('countTokens') ? 'count' : 'response';
    calls.push({ operation: method, url, ...init });
    const value = overrides[method] || fixtures[method];
    return value instanceof Response ? value : Response.json(value);
  };
  return { calls, fetch };
}

test('la clasificación AWS elige las tres rutas sin generar y el modo en vivo llama solo al modelo elegido', async () => {
  const models = {
    economy: { ...catalog.economy, id:'amazon.nova-lite-v1:0', cachedInputRate:0.06, inputRate:0.06, outputRate:0.24 },
    standard: { ...catalog.standard, id:'openai.gpt-oss-20b-1:0', cachedInputRate:0.07, inputRate:0.07, outputRate:0.30 },
    premium: { ...catalog.premium, id:'openai.gpt-oss-120b-1:0', cachedInputRate:0.15, inputRate:0.15, outputRate:0.60 },
  };
  const calls = [];
  const records = [];
  const managed = {
    config:{ provider:'bedrock', models },
    maxRequestUsd:0.004,
    estimateInput:() => 700,
    async generate(modelId, prompt, policy) {
      calls.push({modelId, prompt, policy});
      return { answer:'Respuesta simulada completa.', inputTokens:120, outputTokens:400, partial:false };
    },
  };
  const samples = [
    ['¿Qué es la latencia de un enlace?', 'economy'],
    ['Redacta un aviso breve a los usuarios por el mantenimiento de un enlace.', 'standard'],
    ['Compara fibra y satélite para conectar una posta rural con presupuesto limitado y tres días de autonomía eléctrica. Justifica la decisión y propone un respaldo.', 'premium'],
  ];
  const dependencies = { managed, log:row => records.push(row) };
  for (const [prompt, tier] of samples) {
    const response = await parse(await handleApi(post({ prompt, mode:'classify', classifier:'balanced' }), {}, dependencies));
    assert.equal(response.status, 200);
    assert.equal(response.data.tier, tier);
    assert.equal(response.data.recommendedModelId, models[tier].id);
    assert.equal(response.data.providerCalls, 0);
    assert.equal(response.data.answer, null);
    assert.equal(response.data.modelId, null);
  }
  assert.equal(calls.length, 0);
  assert.ok(records.every(row => row.event === 'classification' && row.generationCalls === 0));
  const [prompt] = samples[2];
  const lowBudget = await parse(await handleApi(post({ prompt, mode:'live', classifier:'balanced', maxRequestUsd:0.001 }), {}, dependencies));
  assert.equal(lowBudget.data.error.code, 'COST_LIMIT');
  assert.equal(calls.length, 0);
  const live = await parse(await handleApi(post({ prompt, mode:'live', classifier:'balanced', maxRequestUsd:0.0025 }), {}, dependencies));
  assert.equal(live.status, 200);
  assert.equal(live.data.tier, 'premium');
  assert.equal(live.data.partial, false);
  assert.equal(live.data.providerCalls, 1);
  assert.deepEqual(calls, [{ modelId:models.premium.id, prompt, policy:{ maxOutputTokens:3072, thinkingLevel:'low' } }]);
});

test('status is read-only, omits credentials and disables live until catalog and identity are available', async () => {
  const status = new Request('https://lab.org/api/status');
  for (const config of [{}, { GEMINI_API_KEY: 'fixture' }, { ROUTER_LIVE_CATALOG: env.ROUTER_LIVE_CATALOG }]) {
    const { data } = await parse(await handleApi(status, config));
    assert.equal(data.liveAvailable, false);
    assert.equal(data.demo, true);
  }
  const { data } = await parse(await handleApi(status, env));
  assert.equal(data.provider, 'gemini');
  assert.equal(data.liveAvailable, true);
  assert.equal(data.liveModels.length, 3);
  assert.equal(data.maxRequestUsd, MAX_REQUEST_USD);
  assert.equal(JSON.stringify(data).includes('fixture-key'), false);
});

test('catalog rejects duplicate models, bad identifiers and inverted tariffs', async () => {
  for (const catalogOverride of [
    { ...catalog, premium: catalog.economy },
    { ...catalog, economy: { ...catalog.economy, id: 'https://example.org/' } },
    { ...catalog, economy: { ...catalog.economy, inputRate: 5 } },
  ]) {
    const result = await handleApi(new Request('https://lab.org/api/status'), { ...env, ROUTER_LIVE_CATALOG: JSON.stringify(catalogOverride) });
    assert.equal((await result.json()).liveAvailable, false);
  }
});

test('demonstration is explicit, defaults to free local routing even when credentials exist and logs no prompt', async () => {
  const logs = [];
  const prompt = '¿Qué es la latencia?';
  const result = await handleApi(post({ prompt }), env, {
    log(row) { logs.push(row); }, fetch() { assert.fail('demo must not call an upstream provider'); },
  });
  const body = await result.json();
  assert.equal(result.status, 200);
  assert.equal(body.mode, 'demo');
  assert.equal(body.tier, 'economy');
  assert.equal(body.tokenSource, 'estimated');
  assert.equal(body.provider, 'demo');
  assert.match(body.answer, /latencia/i);
  assert.match(body.requestId, /^[a-f0-9-]{36}$/);
  assert.equal(logs.length, 1);
  assert.equal(JSON.stringify(logs).includes(prompt), false);
});

test('JSON, payload size, prompt, strategy, classifier, thresholds and methods are validated', async () => {
  for (const [body, code] of [
    [{ prompt: '  ' }, 'INVALID_PROMPT'], [{ prompt: 'a'.repeat(12001) }, 'INVALID_PROMPT'],
    [{ prompt: 'hello', mode: 'invalid' }, 'INVALID_MODE'], [{ prompt: 'hello', strategy: 'other' }, 'INVALID_STRATEGY'],
    [{ prompt: 'hola', classifier: 'other' }, 'INVALID_CLASSIFIER'],
    [{ prompt: 'hola', standardThreshold: 90 }, 'INVALID_THRESHOLD'], [{ prompt: 'hola', premiumThreshold: -4 }, 'INVALID_THRESHOLD'],
    [[], 'INVALID_JSON'],
  ]) {
    const { status, data } = await parse(await handleApi(post(body), {}, deps));
    assert.equal(status, 400);
    assert.equal(data.error.code, code);
  }
  const { data: fixed } = await parse(await handleApi(post({ prompt: 'hola', strategy: 'standard', classifier: 'hybrid', standardThreshold: 20, premiumThreshold: 100 }), {}, deps));
  assert.equal(fixed.tier, 'standard');
  const { headers } = await parse(await handleApi(new Request('https://lab.org/api/route')));
  assert.equal(headers.get('allow'), 'POST');
  assert.equal((await handleApi(post({ prompt: 'hello' }, { 'content-type': 'text/plain' }), {}, deps)).status, 415);
  assert.equal((await handleApi(post({ prompt: 'a'.repeat(65537) }), {}, deps)).status, 413);
  assert.equal((await handleApi(post({ prompt: 'hola' }, { 'sec-fetch-site': 'cross-site' }), {}, deps)).status, 403);
  assert.equal((await handleApi(new Request('https://example.org/api/unknown'))).status, 404);
});

test('requesting live without configured provider yields 503 without simulated answers', async () => {
  const { status, data } = await parse(await handleApi(post({ prompt: 'hello', mode: 'live' }), {}, deps));
  assert.equal(status, 503);
  assert.equal(data.error.code, 'LIVE_UNAVAILABLE');
  assert.equal(Object.hasOwn(data, 'answer'), false);
});

test('Gemini adapter counts before generation, caps output, accounts for reasoning and excludes thoughts and credential from response', async () => {
  const provider = mockProvider();
  const { status, data } = await parse(await handleApi(post({ prompt: '¿Qué es BGP?', mode: 'live' }), env, { ...deps, fetch: provider.fetch }));
  assert.equal(status, 200);
  assert.deepEqual(provider.calls.map(call => call.operation), ['count', 'response']);
  assert.equal(provider.calls[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-test-lite:countTokens');
  assert.equal(provider.calls[1].headers['x-goog-api-key'], env.GEMINI_API_KEY);
  assert.equal(JSON.parse(provider.calls[1].body).generationConfig.maxOutputTokens, MAX_OUTPUT_TOKENS);
  assert.equal(data.answer, 'Una definición breve.');
  assert.equal(data.outputTokens, 12);
  assert.equal(data.tokenSource, 'provider');
  assert.equal(data.model, catalog.economy.name);
  assert.equal(data.modelId, catalog.economy.id);
  assert.equal(data.costUsd, (12 * 0.1 + 12 * 0.4) / 1000000);
  assert.equal(JSON.stringify(data).includes(env.GEMINI_API_KEY), false);
});

test('Vertex adapter uses service identity, the requested location and provider-reported total fallback', async () => {
  const mock = mockProvider({ response: { ...fixtures.response, usageMetadata: { promptTokenCount: 15, totalTokenCount: 30 } } });
  const environment = { ROUTER_LIVE_CATALOG: env.ROUTER_LIVE_CATALOG, VERTEX_PROJECT_ID: 'project-test', VERTEX_LOCATION: 'us-central1' };
  const { status, data } = await parse(await handleApi(post({ prompt: 'hola', mode: 'live', strategy: 'premium' }), environment, { ...deps, fetch: mock.fetch }));
  assert.equal(status, 200);
  assert.deepEqual(mock.calls.map(call => call.operation), ['metadata', 'count', 'response']);
  assert.equal(mock.calls[0].headers['Metadata-Flavor'], 'Google');
  assert.equal(mock.calls[1].headers.authorization, 'Bearer fixture-token');
  assert.match(mock.calls[1].url, /^https:\/\/us-central1-aiplatform\.googleapis\.com\/v1\/projects\/project-test\/locations\/us-central1\/publishers\/google\/models\/gemini-test-pro:/);
  assert.equal(data.provider, 'vertex');
  assert.equal(data.outputTokens, 15);
  assert.equal(data.savingsPct, 0);
});

test('fee cap is checked before inference, provider errors are sanitized and empty/missing-usage answers are reported', async () => {
  const run = async provider => parse(await handleApi(post({ prompt: 'hello', mode: 'live', strategy: 'premium' }), env, { ...deps, fetch: provider.fetch }));
  const oversized = mockProvider({ count: { totalTokens: 50000 } });
  assert.equal((await run(oversized)).data.error.code, 'COST_LIMIT');
  assert.deepEqual(oversized.calls.map(call => call.operation), ['count']);
  const limited = await run(mockProvider({ response: new Response('sensitive details', { status: 429 }) }));
  assert.equal(limited.status, 429);
  assert.equal(JSON.stringify(limited.data).includes('sensitive'), false);
  assert.equal((await run(mockProvider({ response: { candidates: [] } }))).data.error.code, 'NO_ANSWER');
  assert.equal((await run(mockProvider({ response: { candidates: fixtures.response.candidates } }))).data.error.code, 'MISSING_USAGE');
});

test('Cloud Run HTTP adapter serves GET and POST through one worker, passing its environment', async t => {
  const worker = { fetch: (request, bindings) => handleApi(request, bindings, deps) };
  const server = createNodeServer(worker, env);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const info = await (await fetch(origin + '/api/status')).json();
  assert.equal(info.liveAvailable, true);
  const result = await fetch(origin + '/api/route', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: 'Define BGP.' }) });
  assert.equal(result.status, 200);
  assert.equal((await result.json()).tier, 'economy');
});

test('provider call is aborted at the overall deadline without falling back to an invented answer', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const started = Promise.withResolvers();
  const waitForAbort = (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('network aborted')), { once: true });
    started.resolve();
  });
  const result = handleApi(post({ prompt: 'hola', mode: 'live' }), env, { ...deps, fetch: waitForAbort });
  await started.promise;
  t.mock.timers.tick(30000);
  const { status, data } = await parse(await result);
  assert.equal(status, 504);
  assert.equal(data.error.code, 'PROVIDER_TIMEOUT');
  assert.equal(Object.hasOwn(data, 'answer'), false);
});

test('Bedrock uses the execution time left by Lambda and skips generation if the budget is exhausted', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const started = Promise.withResolvers();
  const aborted = Promise.withResolvers();
  let calls = 0;
  const managed = {
    config: { provider: 'bedrock', models: catalog },
    maxRequestUsd: 0.004,
    estimateInput: () => 100,
    generate: (_model, _prompt, _policy, signal) => new Promise((_resolve, reject) => {
      calls++;
      signal.addEventListener('abort', () => {
        aborted.resolve();
        reject(new Error('Bedrock aborted'));
      }, { once: true });
      started.resolve(signal);
    }),
  };
  const run = budget => handleApi(post({ prompt: 'Define BGP.', mode: 'live' }), {}, {
    ...deps, managed, getProviderTimeBudgetMs: () => budget,
  });
  const exhausted = await parse(await run(0));
  assert.equal(exhausted.status, 504);
  assert.equal(exhausted.data.error.code, 'PROVIDER_TIMEOUT');
  assert.equal(calls, 0);

  const pending = run(25000);
  const signal = await started.promise;
  t.mock.timers.tick(24999);
  assert.equal(signal.aborted, false);
  t.mock.timers.tick(1);
  await aborted.promise;
  const result = await parse(await pending);
  assert.equal(result.status, 504);
  assert.equal(result.data.error.code, 'PROVIDER_TIMEOUT');
  assert.equal(Object.hasOwn(result.data, 'answer'), false);
  assert.equal(calls, 1);
});

test('el selector compara techos de costo entre modelos elegibles y respeta una estrategia fija', async () => {
  const models = structuredClone(catalog);
  models.standard = { id:'gemini-3.5-flash', name:'Estándar', inputRate:0.11, outputRate:0.5 };
  const config = { ...env, ROUTER_LIVE_CATALOG:JSON.stringify(models) };
  const call = async (strategy) => {
    const provider = mockProvider();
    const {status,data} = await parse(await handleApi(post({prompt:'¿Qué es BGP?', mode:'live', strategy}),config,{...deps,fetch:provider.fetch}));
    assert.equal(status,200);
    assert.equal(data.costDecision.countedInputTokens,12);
    assert.equal(data.costDecision.checkedMaxUsd,(12*models[data.tier].inputRate+data.generationPolicy.maxOutputTokens*models[data.tier].outputRate)/1e6);
    assert.equal(data.costDecision.feeCapUsd,MAX_REQUEST_USD);
    assert.equal(data.costDecision.candidates.length,3);
    return data;
  };
  const adaptive = await call('adaptive');
  assert.equal(adaptive.costDecision.minimumTier,'economy');
  assert.equal(adaptive.tier,'standard');
  assert.equal(adaptive.modelId,models.standard.id);
  assert.equal((await call('economy')).tier,'economy');
  const premium = await call('premium');
  assert.deepEqual(premium.costDecision.candidates.filter(row=>row.eligible).map(row=>row.tier),['premium']);
});

test('la API automática deriva al dispositivo cuando Ollama sólo tiene otro nivel instalado', async () => {
  const request = new Request('https://example.org/api/ask', {
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({prompt:'Escribe un poema sobre dos gaviotas.',strategy:'economy'})
  });
  const ollama = { status:async () => ({models:[{tier:'standard',installed:true}]}),
    generate:async () => assert.fail('No se debe invocar un modelo ausente') };
  const {status,data} = await parse(await handleApi(request,{}, {...deps,ollama}));
  assert.equal(status,409); assert.equal(data.error.code,'DEVICE_REQUIRED');
});

test('un lote puede reducir el tope por solicitud sin ampliar el tope del servicio', async () => {
  const status = await (await handleApi(new Request('https://example.org/api/status'),env,deps)).json();
  assert.equal(status.requestBudgetEnforced,true);
  const prompt = '¿Qué es BGP?';
  for (const maxRequestUsd of [null,0,-0.00001,0.050001,'0.02']) {
    const provider=mockProvider();
    const {status,data}=await parse(await handleApi(post({prompt,mode:'live',maxRequestUsd}),env,{...deps,fetch:provider.fetch}));
    assert.equal(status,400);assert.equal(data.error.code,'INVALID_FEE_CAP');
    assert.equal(provider.calls.length,0);
  }
  const provider = mockProvider();
  const denied = await parse(await handleApi(post({prompt,mode:'live',maxRequestUsd:0.0001}),env,{...deps,fetch:provider.fetch}));
  assert.equal(denied.status,422);assert.equal(denied.data.error.code,'COST_LIMIT');
  assert.deepEqual(provider.calls.map(req=>req.operation),['count']);
  const accepted = await parse(await handleApi(post({prompt,mode:'live',maxRequestUsd:0.0005}),env,{...deps,fetch:provider.fetch}));
  assert.equal(accepted.status,200);
  assert.equal(accepted.data.costDecision.feeCapUsd,0.0005);
  assert.ok(accepted.data.costDecision.checkedMaxUsd<=0.0005);
});
