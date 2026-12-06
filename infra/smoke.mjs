import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

const args = process.argv.slice(2);
const live = args.includes('--live');
const target = new URL(args.find(arg => !arg.startsWith('--')) ?? 'http://127.0.0.1:8080');
if (!['https:', 'http:'].includes(target.protocol) || target.username || target.password) {
  throw new Error('Se requiere una URL HTTP(S) sin credenciales.');
}
if (process.env.ROUTER_ID_TOKEN && target.protocol !== 'https:') {
  throw new Error('El token de invocación requiere HTTPS.');
}
const headers = new Headers();
if (process.env.ROUTER_ID_TOKEN) headers.set('Authorization', `Bearer ${process.env.ROUTER_ID_TOKEN}`);
const request = (path, options = {}) => fetch(new URL(path, target.origin), {
  redirect: 'error', signal: AbortSignal.timeout(40_000), headers, ...options
});

const page = await request('/');
assert.equal(page.status, 200, 'La página principal debe responder.');
assert.match(await page.text(), /Nexo/i);
const statusResponse = await request('/api/status');
assert.equal(statusResponse.status, 200);
const status = await statusResponse.json();
assert.equal(status.demo, true);
if (live || args.includes('--require-live-config')) assert.equal(status.liveAvailable, true, 'El proveedor debe estar configurado.');

const localCases = [
  { prompt: '¿Cuánto es 7 más 4?', kind: 'calculation' },
  { prompt: '¿Qué es el jitter en una red?', kind: 'verified-definition' },
  { prompt: 'Redacta un aviso breve de mantenimiento para usuarios: el jueves de 10 a 11 se interrumpirá el acceso a Internet.', kind: 'verified-notice' },
];
const local = [];
for (const c of localCases) {
  const response = await request('/api/ask', { method: 'POST',
    headers: new Headers([...headers, ['Content-Type', 'application/json']]),
    body: JSON.stringify({ prompt: c.prompt, mode: 'support' }) });
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.answerKind, c.kind);
  assert.equal(result.providerCalls, 0);
  if (c.kind === 'verified-definition') assert.ok(result.sources.some(s => s.url.includes('rfc3393')));
  if (c.kind === 'verified-notice') assert.match(result.answer, /10 a 11/);
  if (c.kind === 'calculation') {
    assert.equal(result.method, 'arithmetic');
    assert.equal(result.calculation.result, '11');
  }
  local.push({ requestId: result.requestId, method: result.method, latencyMs: result.latencyMs });
}

const prompts = [
  ['economy', '¿Qué es la latencia en una red?'],
  ['standard', 'Redacta un correo de mantenimiento para la mesa de ayuda.'],
  ['premium', 'Compara fibra óptica y satélite para una posta rural y justifica la decisión.'],
];
const mode = live ? 'live' : 'demo';
const results = await Promise.all(prompts.map(async ([tier, prompt]) => {
  const started = performance.now();
  const response = await request('/api/route', {
    method: 'POST', headers: new Headers([...headers, ['Content-Type', 'application/json']]),
    body: JSON.stringify({ prompt, mode, strategy: tier }),
  });
  assert.equal(response.status, 200, `Error HTTP para ${tier}: ${response.status}`);
  const body = await response.json();
  assert.equal(body.tier, tier);
  assert.equal(body.mode, mode);
  assert.ok(typeof body.answer === 'string' && body.answer.trim().length > 0);
  assert.ok(Number.isFinite(body.costUsd) && body.costUsd >= 0);
  return {
    tier, mode, model: body.model, requestId: body.requestId, tokenSource: body.tokenSource,
    elapsedMs: +(performance.now() - started).toFixed(3), costUsd: body.costUsd
  };
}));
console.log(JSON.stringify({ mode, concurrentRequests: prompts.length, local, results }, null, 2));
