import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { CORPUS } from '../core/benchmark.mjs';

export const PROTOTYPES = [
  ['economy', 'Indica la capital de una nación.'],
  ['economy', '¿Qué significa el término inventario?'],
  ['economy', 'Define una unidad de medida con una frase.'],
  ['standard', 'Prepara un mensaje breve de felicitación para un cliente.'],
  ['standard', 'Convierte los apuntes del taller en un párrafo para el boletín.'],
  ['standard', 'Reformula la invitación con un tono formal.'],
  ['premium', 'Contrasta dos métodos de transporte, considera los costos y recomienda uno.'],
  ['premium', 'Explica las causas alternativas de una avería y cómo discriminar entre ellas.'],
  ['premium', 'Diseña una política de asignación de recursos bajo restricciones y justifica las prioridades.'],
];
const tiers = ['economy', 'standard', 'premium'];
const totalRequests = PROTOTYPES.length + CORPUS.length;
const maxModelTokens = 2048;
const maxBudgetUsd = 0.05;

export function readSettings(env) {
  const project = env.VERTEX_PROJECT_ID || '';
  const location = env.VERTEX_LOCATION || 'us-central1';
  const model = env.ROUTER_EMBEDDING_MODEL;
  if (!/^[a-z0-9][a-z0-9-]{2,62}$/.test(project) || !/^(global|[a-z]+-[a-z]+[0-9]+)$/.test(location)) throw new Error('Indica un VERTEX_PROJECT_ID y una VERTEX_LOCATION válidos.');
  if (model !== 'gemini-embedding-001') throw new Error('Este experimento implementa gemini-embedding-001 mediante Vertex predict.');
  const tokenRate = env.ROUTER_EMBEDDING_USD_PER_M_TOKENS;
  const charRate = env.ROUTER_EMBEDDING_USD_PER_M_CHARS;
  if (Boolean(tokenRate) === Boolean(charRate)) throw new Error('Define exactamente una tarifa: por millón de tokens o por millón de caracteres facturables.');
  const rateUsd = Number(tokenRate || charRate);
  if (!Number.isFinite(rateUsd) || rateUsd <= 0) throw new Error('La tarifa por millón debe ser positiva.');
  const unit = tokenRate ? 'tokens' : 'billable_characters';
  const inputChars = [...PROTOTYPES.map(p => p[1]), ...CORPUS.map(p => p.prompt)].reduce((sum, text) => sum + text.length, 0);
  const maxUnits = tokenRate ? totalRequests * maxModelTokens : inputChars;
  if (maxUnits * rateUsd / 1e6 > maxBudgetUsd) throw new Error('El costo máximo con la tarifa configurada supera USD 0,05 por experimento.');
  return { project, location, model, rateUsd, unit };
}

function normalized(vector) {
  if (!Array.isArray(vector) || !vector.length || vector.length > 3072 || vector.some(v => !Number.isFinite(v))) throw new Error('Vector inválido.');
  const norm = Math.hypot(...vector);
  if (!Number.isFinite(norm) || !norm) throw new Error('El vector debe tener norma positiva.');
  return vector.map(v => v / norm);
}

export function nearestTier(vector, prototypes) {
  const item = normalized(vector);
  const scores = Object.fromEntries(tiers.map(tier => [tier, -Infinity]));
  for (const { tier, unitVector } of prototypes) {
    if (item.length !== unitVector.length) throw new Error('Los vectores tienen dimensiones distintas.');
    const similarity = item.reduce((sum, value, i) => sum + value * unitVector[i], 0);
    scores[tier] = Math.max(scores[tier], similarity);
  }
  const ranked = [...tiers].sort((left, right) => scores[right] - scores[left]);
  return { tier: ranked[0], score: scores[ranked[0]], margin: scores[ranked[0]] - scores[ranked[1]] };
}

export function vertexEmbedder(settings, accessToken, fetcher = fetch) {
  const host = settings.location === 'global' ? 'aiplatform.googleapis.com' : settings.location + '-aiplatform.googleapis.com';
  const url = 'https://' + host + '/v1/projects/' + settings.project + '/locations/' + settings.location + '/publishers/google/models/' + settings.model + ':predict';
  return async (text, overallSignal) => {
    const signal = AbortSignal.any([overallSignal, AbortSignal.timeout(15000)]);
    const response = await fetcher(url, {
      method: 'POST', signal, redirect: 'error', headers: {
        authorization: 'Bearer ' + accessToken, 'content-type': 'application/json', 'x-goog-user-project': settings.project,
      },
      body: JSON.stringify({ instances: [{ content: text, task_type: 'CLASSIFICATION' }], parameters: { autoTruncate: false } }),
    });
    if (!response.ok) throw new Error('Vertex respondió HTTP ' + response.status + '. Comprueba ubicación, cuota, permisos y disponibilidad del modelo.');
    const data = await response.json();
    const emb = data.predictions?.[0]?.embeddings;
    const tokens = emb?.statistics?.token_count;
    if (!Number.isSafeInteger(tokens) || tokens < 1 || tokens > maxModelTokens || emb.statistics.truncated !== false) throw new Error('Vertex no devolvió el conteo íntegro de tokens.');
    const billableChars = data.metadata?.billableCharacterCount ?? data.metadata?.billable_character_count;
    if (settings.unit === 'billable_characters' && (!Number.isSafeInteger(billableChars) || billableChars < 1)) throw new Error('El proveedor no devolvió el conteo de caracteres facturables necesario para esta tarifa.');
    return { vector: emb.values, tokens, billableUnits: settings.unit === 'tokens' ? tokens : billableChars };
  };
}

export async function evaluateEmbeddings(settings, embed, clock = () => performance.now()) {
  const signal = AbortSignal.timeout(180000);
  const start = clock();
  const prototypes = [];
  const results = [];
  const usage = () => ({ requests: 0, tokens: 0, billableUnits: 0, estimatedCostUsd: 0 });
  const preparation = usage();
  const evaluation = usage();
  let attempted = 0;
  async function encode(text, account) {
    signal.throwIfAborted();
    attempted++;
    const result = await embed(text, signal);
    account.tokens += result.tokens;
    account.billableUnits += result.billableUnits;
    account.requests++;
    account.estimatedCostUsd = account.billableUnits * settings.rateUsd / 1e6;
    return result.vector;
  }
  try {
    for (const [tier, text] of PROTOTYPES) {
      prototypes.push({ tier, unitVector: normalized(await encode(text, preparation)) });
    }
    for (const item of CORPUS) {
      const before = clock();
      const selection = nearestTier(await encode(item.prompt, evaluation), prototypes);
      results.push({ id: item.id, expectedTier: item.expectedTier, predictedTier: selection.tier,
        cosine: selection.score, margin: selection.margin, latencyMs: clock() - before });
    }
  } catch (cause) {
    const completed = preparation.requests + evaluation.requests;
    const knownUsd = preparation.estimatedCostUsd + evaluation.estimatedCostUsd;
    throw new Error(cause.message + ' Intentos: ' + attempted + '; respuestas contabilizadas: ' + completed + '; costo contabilizado estimado: USD ' + knownUsd.toFixed(8) + '. Las llamadas sin respuesta pueden generar cargos.');
  }
  const correct = results.filter(item => item.expectedTier === item.predictedTier).length;
  return {
    experiment: 'vertex-semantic-embeddings', model: settings.model, location: settings.location, taskType: 'CLASSIFICATION',
    classes: tiers, method: 'Máxima similitud coseno con nueve prototipos. En un empate se elige el nivel de menor costo.',
    accuracyPct: 100 * correct / results.length, correct, caseCount: results.length,
    wallTimeMs: clock() - start, meanQueryLatencyMs: results.reduce((sum, item) => sum + item.latencyMs, 0) / results.length,
    price: { unit: settings.unit, usdPerMillionInputUnits: settings.rateUsd }, preparation, evaluation,
    totalEmbeddingCostUsd: preparation.estimatedCostUsd + evaluation.estimatedCostUsd, generationRequests: 0, results,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv.includes('--run')) {
    console.log('Evalúa 24 consultas con 9 prototipos y hasta 33 predicciones de Vertex AI. Para ejecutar con ADC y costos de embeddings: node scripts/eval-embeddings.mjs --run. Consulta docs/embeddings.md.');
  } else {
    try {
      const settings = readSettings(process.env);
      let token;
      try {
        const result = await promisify(execFile)('gcloud', ['auth', 'application-default', 'print-access-token', '--quiet'], { timeout: 12000, maxBuffer: 16384 });
        token = result.stdout.trim();
      } catch { throw new Error('No se pudo obtener un token mediante gcloud y Application Default Credentials.'); }
      if (!token) throw new Error('ADC devolvió una credencial vacía.');
      console.log(JSON.stringify(await evaluateEmbeddings(settings, vertexEmbedder(settings, token)), null, 2));
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}
