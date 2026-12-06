import { createHash, timingSafeEqual } from 'node:crypto';
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { handleApi } from '../../server/api.mjs';

const bedrock = new BedrockRuntimeClient({ maxAttempts: 1 });
const RESPONSE_BUFFER_MS = 2000;
const model = (id, tier, name, inputRate, outputRate) => ({
  id, tier, name, inputRate, outputRate, cachedInputRate: inputRate,
});
const models = {
  economy: model('amazon.nova-lite-v1:0', 'economy', 'Amazon Nova Lite', 0.06, 0.24),
  standard: model('openai.gpt-oss-20b-1:0', 'standard', 'OpenAI gpt-oss-20b', 0.07, 0.30),
  premium: model('openai.gpt-oss-120b-1:0', 'premium', 'OpenAI gpt-oss-120b', 0.15, 0.60),
};
const converse = prompt => ({ messages: [{ role: 'user', content: [{ text: prompt }] }] });
const answerInstructions = 'Responde en el idioma de la consulta. Presenta primero la respuesta o recomendación y, si se solicita, el respaldo. Luego justifica de forma concisa. Identifica los supuestos y los datos que faltan. Evita inventar cifras, requisitos o hechos.';
const managed = {
  config: { provider: 'bedrock', models },
  maxRequestUsd: 0.004,
  estimateInput(prompt) {
    // Use a consistent allowance across the catalog. Reserve one token per
    // UTF-8 byte plus room for the service's message framing.
    return Buffer.byteLength(prompt, 'utf8') + Buffer.byteLength(answerInstructions, 'utf8') + 256;
  },
  async generate(modelId, prompt, policy, abortSignal) {
    let result;
    try {
      result = await bedrock.send(new ConverseCommand({
        modelId, ...converse(prompt), system: [{ text:answerInstructions }],
        inferenceConfig: { maxTokens:policy.maxOutputTokens },
        ...(policy.thinkingLevel ? { additionalModelRequestFields: { reasoning_effort:policy.thinkingLevel } } : {}),
      }), { abortSignal });
    } catch (error) {
      console.warn(JSON.stringify({ event:'bedrock_error', modelId, name:error.name,
        ...(error.name === 'AccessDeniedException' ? { detail:error.message } : {}),
        status:error.$metadata?.httpStatusCode, providerRequestId:error.$metadata?.requestId }));
      throw error;
    }
    return {
      answer: result.output?.message?.content?.map(part => part.text ?? '').join('').trim(),
      inputTokens: result.usage?.inputTokens,
      outputTokens: result.usage?.outputTokens,
      partial: result.stopReason === 'max_tokens',
    };
  },
};

const denied = {
  statusCode: 401,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  body: JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Acceso restringido al Site de Nexo.' } }),
};

export async function handler(event, context) {
  const dependencies = {
    managed,
    getProviderTimeBudgetMs: () => context.getRemainingTimeInMillis() - RESPONSE_BUFFER_MS,
  };
  // A direct Lambda invocation authenticates through IAM. API Gateway wraps
  // the caller's JSON in event.body and always supplies event.requestContext.
  if (event?.evaluation === 'nexo-project4' && !event.requestContext) {
    const { mode, prompt, strategy, expectedTier } = event;
    if (!['classify', 'live'].includes(mode) || Buffer.byteLength(typeof prompt === 'string' ? prompt : '', 'utf8') > 1024) {
      return { statusCode:400, body:JSON.stringify({ error:{ code:'INVALID_EVALUATION' } }) };
    }
    const request = new Request('https://nexo.internal/api/route', {
      method:'POST', headers:{ 'content-type':'application/json' },
      body:JSON.stringify({ mode, prompt, strategy, expectedTier, classifier:'balanced', maxRequestUsd:0.0025 }),
    });
    const response = await handleApi(request, {}, dependencies);
    return { statusCode:response.status, body:await response.text(),
      execution:{ version:context.functionVersion, stream:context.logStreamName } };
  }
  const headers = new Headers(event.headers);
  const expected = Buffer.from(process.env.NEXO_BRIDGE_SHA256 ?? '', 'hex');
  const received = createHash('sha256').update(headers.get('x-nexo-bridge') ?? '').digest();
  if (expected.length !== received.length || !timingSafeEqual(received, expected)) return denied;
  headers.delete('x-nexo-bridge');
  let jevDecision;
  try { jevDecision = JSON.parse(headers.get('x-nexo-jev-decision') ?? 'null'); }
  catch { jevDecision = null; }
  headers.delete('x-nexo-jev-decision');
  const body = event.isBase64Encoded ? Buffer.from(event.body, 'base64') : event.body;
  const request = new Request('https://nexo.internal' + event.rawPath, {
    method: event.requestContext.http.method, headers, body,
  });
  const response = await handleApi(request, {}, { ...dependencies, jevDecision });
  return { statusCode: response.status, headers: Object.fromEntries(response.headers), body: await response.text() };
}
