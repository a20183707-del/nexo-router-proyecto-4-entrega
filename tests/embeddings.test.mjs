import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CORPUS } from '../core/benchmark.mjs';
import { PROTOTYPES, readSettings, nearestTier, vertexEmbedder, evaluateEmbeddings } from '../scripts/eval-embeddings.mjs';

const env = { VERTEX_PROJECT_ID: 'nexo-fixture', ROUTER_EMBEDDING_MODEL: 'gemini-embedding-001', ROUTER_EMBEDDING_USD_PER_M_TOKENS: '0.1' };
const settings = readSettings(env);
const vectors = { economy: [3, 0, 0], standard: [0, 2, 0], premium: [0, 0, 4] };

test('semántico: configuración, estimación previa y tarifa de embeddings obligatoria', () => {
  assert.equal(settings.unit, 'tokens');
  assert.equal(settings.location, 'us-central1');
  assert.throws(() => readSettings({ ...env, ROUTER_EMBEDDING_USD_PER_M_TOKENS: '' }), /tarifa/);
  assert.throws(() => readSettings({ ...env, ROUTER_EMBEDDING_USD_PER_M_TOKENS: '2' }), /0,05/);
  assert.throws(() => readSettings({ ...env, ROUTER_EMBEDDING_MODEL: 'other' }), /predict/);
  assert.throws(() => readSettings({ ...env, ROUTER_EMBEDDING_USD_PER_M_CHARS: '0.4' }), /exactamente una/);
  assert.equal(readSettings({ ...env, ROUTER_EMBEDDING_USD_PER_M_TOKENS: '', ROUTER_EMBEDDING_USD_PER_M_CHARS: '0.4' }).unit, 'billable_characters');
});

test('semántico: 33 llamadas con vectores controlados, una por prototipo, evaluación y costos separados', async () => {
  const expected = new Map([...PROTOTYPES.map(([tier, text]) => [text, tier]), ...CORPUS.map(item => [item.prompt, item.expectedTier])]);
  assert.equal(expected.size, 33); // No prompt de evaluación se usa como prototipo.
  const calls = [];
  const embed = async text => {
    calls.push(text);
    return { vector: vectors[expected.get(text)], tokens: 5, billableUnits: 5 };
  };
  let now = 0;
  const result = await evaluateEmbeddings(settings, embed, () => ++now);
  assert.equal(calls.length, 33);
  assert.equal(new Set(calls).size, 33);
  assert.equal(result.preparation.requests, 9);
  assert.equal(result.evaluation.requests, 24);
  assert.equal(result.accuracyPct, 100);
  assert.equal(result.meanQueryLatencyMs, 1);
  assert.equal(result.wallTimeMs, 49);
  assert.equal(result.generationRequests, 0);
  assert.equal(result.preparation.tokens, 45);
  assert.equal(result.evaluation.tokens, 120);
  assert.ok(Math.abs(result.totalEmbeddingCostUsd - 165 * 0.1 / 1e6) < 1e-15);
  assert.equal(result.results[0].margin, 1);
});

test('semántico: coseno con escalas distintas, empates y entradas inválidas', () => {
  const prep = [
    { tier: 'economy', unitVector: [1,0] },
    { tier: 'standard', unitVector: [0,1] },
    { tier: 'premium', unitVector: [-1,0] },
  ];
  assert.equal(nearestTier([-10,1], prep).tier, 'premium');
  assert.equal(nearestTier([1,1], prep).tier, 'economy');
  assert.equal(nearestTier([1,1], prep).margin, 0);
  assert.throws(() => nearestTier([0,0], prep), /norma/);
  assert.throws(() => nearestTier([1,0,0], prep), /dimensiones/);
});

test('semántico: Vertex usa un texto por petición, CLASSIFICATION y estadísticas verificadas', async () => {
  let call;
  const fixture = { predictions: [{ embeddings: { values: [1,0], statistics: { truncated: false, token_count: 3 } } }],
    metadata: { billableCharacterCount: 9 } };
  const fake = async (url, options) => { call = { url, options }; return Response.json(fixture); };
  const signal = new AbortController().signal;
  const embed = vertexEmbedder({ ...settings, unit: 'billable_characters' }, 'fixture', fake);
  assert.deepEqual(await embed('Una prueba', signal), { vector: [1,0], tokens: 3, billableUnits: 9 });
  assert.match(call.url, /us-central1-aiplatform\.googleapis\.com.*gemini-embedding-001:predict$/);
  assert.equal(call.options.headers.authorization, 'Bearer fixture');
  assert.deepEqual(JSON.parse(call.options.body), {
    instances: [{ content: 'Una prueba', task_type: 'CLASSIFICATION' }], parameters: { autoTruncate: false },
  });
  delete fixture.metadata;
  await assert.rejects(embed('dato', signal), /caracteres facturables/);
  fixture.predictions[0].embeddings.statistics.truncated = true;
  await assert.rejects(embed('dato', signal), /conteo íntegro/);
});

test('semántico: los fallos detienen cargos adicionales y reportan el consumo que ya se conoce', async () => {
  let attempts = 0;
  await assert.rejects(evaluateEmbeddings(settings, async () => {
    if (++attempts === 4) throw new Error('HTTP 429');
    return { vector: [1,0], tokens: 2, billableUnits: 2 };
  }), /HTTP 429.*Intentos: 4.*respuestas contabilizadas: 3/);
  assert.equal(attempts, 4);
});
