const QUERIES = Object.freeze([
  '¿Qué es la latencia en una red?',
  'Redacta un aviso de mantenimiento de la red para los usuarios.',
  'Compara fibra y radioenlace para conectar dos sedes rurales y justifica la elección.',
]);
const TIERS = ['economy', 'standard', 'premium'];
const LABELS = {economy: 'Económico', standard: 'Estándar', premium: 'Premium'};
const TOTAL = 24;

function percentile(sorted, proportion) {
  return sorted.length ? sorted[Math.ceil(sorted.length * proportion) - 1] : null;
}

export async function runLoad({concurrency = 3, endpoint = '/api/route', fetcher = fetch, onProgress = () => {}} = {}) {
  if (![1, 3, 6].includes(concurrency)) throw new RangeError('Elige una concurrencia de 1, 3 o 6.');
  const samples = new Array(TOTAL);
  const timestamp = new Date().toISOString();
  const started = performance.now();
  let next = 0;
  let completed = 0;
  let active = 0;
  let peakActive = 0;
  async function worker() {
    while (next < TOTAL) {
      const index = next++;
      const start = performance.now();
      const sample = {request: index + 1, case: index % QUERIES.length + 1, status: null, tier: null, requestId: null, error: null};
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      active++;
      peakActive = Math.max(peakActive, active);
      try {
        const response = await fetcher(endpoint, {
          method: 'POST', headers: {'content-type': 'application/json'},
          body: JSON.stringify({prompt: QUERIES[index % QUERIES.length], mode: 'demo', strategy: 'adaptive'}),
          credentials: 'same-origin', redirect: 'error', signal: controller.signal,
        });
        sample.status = response.status;
        const result = await response.json().catch(() => null);
        if (!response.ok) throw new Error(result?.error?.code || 'HTTP_' + response.status);
        if (result?.mode !== 'demo' || !TIERS.includes(result?.tier)) throw new Error('RESPUESTA_INVALIDA');
        sample.tier = result.tier;
        sample.requestId = result.requestId || null;
      } catch (error) {
        sample.error = controller.signal.aborted ? 'TIMEOUT_15S' : String(error?.message || 'ERROR_DE_RED').slice(0, 140);
      } finally {
        clearTimeout(timer);
        sample.rttMs = performance.now() - start;
        samples[index] = sample;
        active--;
        onProgress(++completed, TOTAL);
      }
    }
  }
  await Promise.all(Array.from({length: concurrency}, worker));
  const elapsedMs = performance.now() - started;
  const successful = samples.filter(sample => !sample.error);
  const durations = successful.map(s => s.rttMs).sort((a,b) => a-b);
  const byTier = Object.fromEntries(TIERS.map(tier => {
    const group = successful.filter(sample => sample.tier === tier);
    return [tier, {count: group.length, meanRttMs: group.length ? group.reduce((sum, item) => sum + item.rttMs, 0) / group.length : null}];
  }));
  return {
    schemaVersion: 1, kind: 'router-http-load', timestamp, mode: 'demo', strategy: 'adaptive',
    requests: TOTAL, concurrency, peakInFlight: peakActive, successful: successful.length, errors: TOTAL - successful.length,
    elapsedMs, throughputRps: elapsedMs > 0 ? successful.length * 1000 / elapsedMs : null,
    p50RttMs: percentile(durations, 0.5), p95RttMs: percentile(durations, 0.95), byTier,
    method: '24 solicitudes HTTP de demostración. RTT desde el envío hasta la lectura de la respuesta. Percentiles por rango más próximo sobre éxitos. Rendimiento = éxitos / duración de la tanda. Sin inferencia ni medición directa de réplicas.',
    queries: QUERIES, samples,
  };
}

const decimal = (number, unit = '') => number === null ? '—' : number.toLocaleString('es-PE', {maximumFractionDigits: 2}) + unit;
let panel = null;
let activeRun = false;
let latest = null;
let progress = 0;
let selected = 3;

function paint() {
  if (!panel?.isConnected) return;
  panel.querySelector('select').disabled = activeRun;
  panel.querySelector('select').value = String(selected);
  panel.querySelector('[data-run]').disabled = activeRun;
  panel.querySelector('[data-download]').hidden = !latest || activeRun;
  panel.querySelector('[data-progress]').textContent = activeRun ? 'Procesadas ' + progress + ' de ' + TOTAL + ' solicitudes.' : '';
  const report = panel.querySelector('[data-report]');
  if (!latest || activeRun) { report.replaceChildren(); return; }
  const summary = document.createElement('p');
  summary.textContent = latest.successful + ' satisfactorias · ' + latest.errors + ' errores · ' + decimal(latest.throughputRps, ' req/s') + ' · P50 ' + decimal(latest.p50RttMs, ' ms') + ' · P95 ' + decimal(latest.p95RttMs, ' ms');
  const table = document.createElement('table');
  table.innerHTML = '<thead><tr><th>Nivel seleccionado</th><th>Respuestas</th><th>RTT medio</th></tr></thead><tbody></tbody>';
  const tbody = table.tBodies[0];
  for (const tier of TIERS) {
    const row = tbody.insertRow();
    for (const value of [LABELS[tier], latest.byTier[tier].count, decimal(latest.byTier[tier].meanRttMs, ' ms')]) row.insertCell().textContent = value;
  }
  report.replaceChildren(summary, table);
}

export function renderLoad(container) {
  const section = document.createElement('section');
  section.className = 'panel load-experiment';
  if (!document.querySelector('link[data-load-styles]')) {
    const sheet = document.createElement('link');
    sheet.rel = 'stylesheet';
    sheet.href = new URL('./load.css', import.meta.url).href;
    sheet.dataset.loadStyles = '';
    document.head.append(sheet);
  }
  section.setAttribute('aria-label', 'Prueba HTTP de concurrencia');
  section.innerHTML = '<h2>Prueba HTTP de concurrencia</h2><p>Envía 24 consultas de demostración al router de este sitio. Elige cuántas pueden estar en curso a la vez. La medición incluye la red y el procesamiento del endpoint.</p><div data-controls><label>Solicitudes simultáneas<select><option>1</option><option selected>3</option><option>6</option></select></label><button class="btn primary" type="button" data-run>Ejecutar prueba HTTP</button><button class="btn" type="button" data-download hidden>Descargar JSON</button></div><p data-progress role="status" aria-live="polite"></p><div data-report aria-live="polite"></div><small>El RTT mide la ida y vuelta de una solicitud. Los percentiles incluyen respuestas satisfactorias. La inferencia y el autoescalado requieren otras pruebas.</small>';
  container.append(section);
  panel = section;
  section.querySelector('select').addEventListener('change', event => { selected = Number(event.target.value); });
  section.querySelector('[data-run]').addEventListener('click', async () => {
    if (activeRun) return;
    activeRun = true;
    progress = 0;
    paint();
    try {
      latest = await runLoad({concurrency: selected, onProgress(count) { progress = count; paint(); }});
    } finally {
      activeRun = false;
      paint();
    }
  });
  section.querySelector('[data-download]').addEventListener('click', () => {
    if (!latest) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(latest, null, 2)], {type: 'application/json'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'nexo-prueba-http-' + latest.timestamp.slice(0,10) + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  });
  paint();
}
