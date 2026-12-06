import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createResponseCache } from '../server/request-cache.mjs';
import { handleApi } from '../server/api.mjs';

const catalog = await readFile(new URL('../infra/catalogo-vertex-global.json', import.meta.url), 'utf8');
const env = { GEMINI_API_KEY: 'test-only', ROUTER_LIVE_CATALOG: catalog };
const req = (path, body, scope) => new Request('https://nexo.test' + path, { method: 'POST',
  headers: { 'content-type': 'application/json', ...(scope ? {'x-nexo-cache-scope':scope} : {}) }, body: JSON.stringify(body) });

test('el servicio resuelve los dos defectos de V2 y reconoce cuándo necesita un modelo', async () => {
  const logs = [];
  const ask = body => handleApi(req('/api/ask', body), {}, {log: event => logs.push(event)});
  const definition = await (await ask({prompt:'¿Qué es el jitter en una red?',expectedTier:'economy'})).json();
  assert.equal(definition.answerKind, 'verified-definition');
  assert.ok(definition.sources.some(item => item.url.includes('/rfc3393')));
  const notice = await (await ask({prompt:'Redacta un aviso breve de mantenimiento para usuarios: el jueves de 10 a 11 se interrumpirá el acceso a Internet.'})).json();
  assert.equal(notice.answerKind, 'verified-notice');
  assert.match(notice.answer,/jueves de 10 a 11/);
  assert.equal(notice.providerCalls,0);
  assert.equal(logs[0].expectedTier,'economy');
  assert.equal(logs[0].billedUsd,null);
  assert.equal(logs[0].costBasis,'unmeasured');
  assert.ok(!JSON.stringify(logs).includes('jueves de 10'));
  assert.equal((await ask({prompt:'Inventa una historia sobre un colibrí.'})).status,409);
  assert.equal((await ask({prompt:'consulta',expectedTier:'invalid'})).status,400);
});

test('la caché de sesión ahorra una generación sin duplicar uso; scopes distintos ejecutan por separado', async () => {
  const calls = [];
  const deps = { log(){}, fetch: async (url, init) => {
    const action = url.endsWith(':countTokens') ? 'count' : 'generate';
    calls.push({action, body:JSON.parse(init.body)});
    return Response.json(action === 'count' ? {totalTokens:100} : { candidates:[{content:{parts:[{text:'Respuesta verificada.'}]},finishReason:'STOP'}],
      usageMetadata:{promptTokenCount:100,cachedContentTokenCount:20,candidatesTokenCount:8,thoughtsTokenCount:2}});
  }};
  const body = {prompt:'¿Qué es el jitter en una red?',mode:'live',strategy:'economy',cache:true};
  const run = scope => handleApi(req('/api/route',body,scope),env,deps);
  assert.equal((await run()).status,400);
  const scope = crypto.randomUUID();
  const first = await (await run(scope)).json();
  const next = await (await run(scope)).json();
  assert.equal(first.cacheStatus,'miss');
  assert.equal(next.cacheStatus,'hit');
  assert.notEqual(first.requestId,next.requestId);
  assert.equal(next.originalUsage.requestId,first.requestId);
  assert.equal(next.providerCalls,0);
  assert.equal(next.inputTokens+next.outputTokens,0);
  assert.equal(next.costUsd,0);
  assert.equal(next.billedUsd,null);
  assert.equal(first.costUsd,(80*0.25+20*0.025+10*1.5)/1e6);
  assert.deepEqual(calls.map(x=>x.action),['count','generate']);
  assert.equal(calls[1].body.generationConfig.thinkingConfig.thinkingLevel,'MINIMAL');
  assert.equal(calls[1].body.generationConfig.maxOutputTokens,384);
  assert.equal((await (await run(crypto.randomUUID())).json()).cacheStatus,'miss');
  assert.equal(calls.length,4);
});

test('caducidad, límite por instancia y respuestas parciales de la caché privada', () => {
  let now=100;
  const c=createResponseCache({ttlMs:10,capacity:2,clock:()=>now});
  c.save('bad',{answer:'incompleta',partial:true});
  assert.equal(c.read('bad'),undefined);
  for (const k of ['a','b','c']) c.save(k,{answer:k});
  assert.equal(c.read('a'),undefined);
  assert.equal(c.read('c').answer,'c');
  now+=11;
  assert.equal(c.read('b'),undefined);
});
