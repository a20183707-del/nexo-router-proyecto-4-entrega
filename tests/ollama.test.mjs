import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createNodeServer } from '../server/node.mjs';
import { createOllamaTransport } from '../server/ollama-node.mjs';
import { handleApi } from '../server/api.mjs';

const enabled = { ROUTER_OLLAMA_ENABLED: '1' };
const ids = ['qwen2.5:0.5b', 'qwen2.5:1.5b', 'qwen2.5:3b'];
const tiers = ['economy', 'standard', 'premium'];
const prompts = ['Define DNS.', 'Redacta un informe de mantenimiento.', 'Compara fibra y radioenlace y justifica la decisión.'];
const worker = { fetch: (request, env) => handleApi(request, env, { log() {} }) };
async function listen(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return 'http://127.0.0.1:' + server.address().port;
}
function post(data) {
  return { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) };
}
async function setup(t) {
  const calls = [];
  const options = { tags: ids, remote: false };
  const fixtureServer = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const payload = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null;
    calls.push({ path: req.url, payload });
    let value;
    if (req.url === '/api/tags') value = { models: options.tags.map(model => ({ model, size: 1000 })) };
    else if (req.url === '/api/show') value = { details: { format: 'gguf' }, ...(options.remote && { remote_host: 'cloud.example' }) };
    else if (req.url === '/api/generate') {
      value = { model: payload.model, response: 'Respuesta de prueba controlada.', done: true, done_reason: 'stop',
        total_duration: 21000000, load_duration: 8000000, eval_duration: 9000000, eval_count: 5, prompt_eval_count: 7, ...options.result };
    } else { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(value));
  });
  const fixture = await listen(t, fixtureServer);
  const transport = (url, init) => {
    const requestUrl = new URL(url);
    assert.equal(requestUrl.origin, 'http://127.0.0.1:11434');
    assert.equal(init.redirect, 'error');
    return fetch(fixture + requestUrl.pathname, init);
  };
  const app = await listen(t, createNodeServer(worker, enabled, { ollamaFetch: transport }));
  return { calls, options, app, fixtureServer };
}

test('Ollama en Node comprueba modelos instalados y enruta tres consultas por HTTP con métricas reales del contrato', async t => {
  const { calls, app } = await setup(t);
  const { ollama } = await (await fetch(app + '/api/status')).json();
  assert.deepEqual(ollama.models.map(m => m.id), ids);
  assert.equal(ollama.available, true);
  for (const [index, prompt] of prompts.entries()) {
    const response = await fetch(app + '/api/route', post({ mode: 'ollama', prompt, url: 'https://invalid.example', model: 'client:override' }));
    assert.equal(response.status, 200);
    const r = await response.json();
    assert.equal(r.tier, tiers[index]);
    assert.equal(r.modelId, ids[index]);
    assert.equal(r.mode, 'ollama');
    assert.equal(r.tokenSource, 'provider');
    assert.equal(r.outputTokens, 5);
    assert.equal(r.inputTokens, 7);
    assert.equal(r.providerLatencyMs, 21);
    assert.equal(r.evalDurationMs, 9);
    assert.equal(r.loadDurationMs, 8);
    for (const field of ['costUsd','baselineUsd','savingsUsd','savingsPct']) assert.equal(r[field], null);
  }
  const generate = calls.filter(call => call.path === '/api/generate');
  assert.deepEqual(generate.map(call => call.payload.model), ids);
  assert.equal(generate[0].payload.stream, false);
  assert.equal(generate[0].payload.options.num_predict, 1024);
  assert.equal(calls.every(call => ['/api/tags','/api/show','/api/generate'].includes(call.path)), true);
  const lastCount = calls.length;
  assert.equal((await fetch(app + '/api/route', post({ mode: 'demo', prompt: 'hola' }))).status, 200);
  assert.equal(calls.length, lastCount);
});

test('Ollama local permite niveles instalados y no descarga modelos ausentes', async t => {
  const { calls, options, app } = await setup(t);
  options.tags = [ids[0]];
  const { ollama } = await (await fetch(app + '/api/status')).json();
  assert.equal(ollama.reachable, true);
  assert.equal(ollama.available, false);
  assert.deepEqual(ollama.models.map(m => m.installed), [true, false, false]);
  const missing = await fetch(app + '/api/route', post({ prompt: 'hola', mode: 'ollama', strategy: 'premium' }));
  assert.equal(missing.status, 409);
  assert.equal((await missing.json()).error.code, 'OLLAMA_MODEL_MISSING');
  assert.equal(calls.some(call => call.path === '/api/generate'), false);
  assert.equal((await fetch(app + '/api/route', post({ mode: 'ollama', prompt: 'hola', strategy: 'economy' }))).status, 200);
});

test('Worker sin transporte local permanece deshabilitado aun con variables Node; rechaza alias remotos y configuraciones ambiguas', async t => {
  const app = await listen(t, createNodeServer(worker, {}));
  assert.equal((await (await fetch(app + '/api/status')).json()).ollama.enabled, false);
  const body = await handleApi(new Request('https://site.test/api/route', post({ mode: 'ollama', prompt:'hola' })), enabled, { log() {} });
  assert.equal(body.status, 503);
  assert.equal((await body.json()).error.code, 'OLLAMA_DISABLED');
  const invalid = await createOllamaTransport({ ...enabled, ROUTER_OLLAMA_PREMIUM_MODEL: 'foo:cloud' }, () => assert.fail()).status();
  assert.equal(invalid.reason, 'invalid-config');
  const original = await setup(t);
  original.options.remote = true;
  const fail = await fetch(original.app + '/api/route', post({ mode: 'ollama', prompt:'hola' }));
  assert.equal((await fail.json()).error.code, 'OLLAMA_MODEL_NOT_LOCAL');
  assert.equal(original.calls.some(c => c.path === '/api/generate'), false);
});

test('Ollama informa datos incompletos, servicio inaccesible y evita peticiones de orígenes ajenos', async t => {
  const { app, options, fixtureServer } = await setup(t);
  options.result = { prompt_eval_count: undefined };
  const missing = await fetch(app + '/api/route', post({ mode:'ollama',prompt:'hola' }));
  assert.equal((await missing.json()).error.code, 'OLLAMA_MISSING_USAGE');
  const origin = await fetch(app + '/api/status', { headers: { origin:'https://other.invalid' } });
  assert.equal(origin.status, 403);
  fixtureServer.close(); fixtureServer.closeAllConnections();
  const { ollama } = await (await fetch(app + '/api/status')).json();
  assert.equal(ollama.reachable, false);
  assert.equal(ollama.models.every(m => m.installed === null), true);
});
