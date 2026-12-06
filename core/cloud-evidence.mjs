const expected = { A01:'economy', A02:'standard', A03:'premium' };
const types = { A01:'simple', A02:'generation', A03:'reasoning' };
const finite = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const near = (a,b) => finite(a) && finite(b) && Math.abs(a-b) <= 1e-10;
function requireValue(ok, message) {
  if (!ok) throw Error(message);
}

// Validate the two exported files against one another. Neither file authenticates its origin.
export function inspectCloudEvidence(report, logs) {
  requireValue(report?.schema === 'nexo-vertex-acceptance-1' && ['passed','route-mismatch'].includes(report.state),
    'Selecciona una aceptación finalizada con las dos rondas completas.');
  requireValue(report.provider === 'vertex' && /^https:\/\/[a-z0-9.-]+\.run\.app$/.test(report.origin) &&
    report.inferenceCallsAttempted === 6, 'Se requieren seis generaciones declaradas en Vertex y la URL de Cloud Run.');
  const start = Date.parse(report.startedAt), end = Date.parse(report.finishedAt);
  requireValue(Number.isFinite(start) && Number.isFinite(end) && end >= start, 'El intervalo del ensayo es inválido.');
  requireValue(Array.isArray(report.rounds) && report.rounds.length === 2 && Array.isArray(logs),
    'Se requieren dos estrategias y el arreglo de trazas exportadas.');
  const catalog = report.catalog;
  requireValue(catalog && Object.values(expected).every(t => {
    const m = catalog[t];
    return m && typeof m.id === 'string' && m.id.startsWith('gemini-') && finite(m.inputRate) && m.inputRate > 0 &&
      finite(m.outputRate) && m.outputRate > 0 && (m.cachedInputRate == null || (finite(m.cachedInputRate) && m.cachedInputRate <= m.inputRate));
  }) && new Set(Object.values(expected).map(t=>catalog[t].id)).size===3, 'El catálogo debe identificar tres modelos y sus tarifas.');
  const ids = new Set(), revisions = new Set(), rows = [];
  let correct = 0;
  for (const strategy of ['adaptive','premium']) {
    const round = report.rounds.find(r => r.strategy === strategy);
    requireValue(round && round.attempted === 3 && round.rows?.length === 3 && round.errors?.length === 0 &&
      finite(round.elapsedMs) && round.elapsedMs > 0, 'Faltan resultados completos de una estrategia.');
    const distinct = new Set(), latencyByType = {};
    let total = 0;
    for (const r of round.rows) {
      requireValue(Object.hasOwn(expected,r.caseId) && !distinct.has(r.caseId) && r.type === types[r.caseId] &&
        r.expectedTier === expected[r.caseId] && r.strategy === strategy, 'Caso, tipo o etiqueta incoherente.');
      distinct.add(r.caseId);
      requireValue(typeof r.requestId === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(r.requestId) &&
        !ids.has(r.requestId), 'ID de solicitud inválido o duplicado.');
      ids.add(r.requestId);
      requireValue(Object.values(expected).includes(r.selectedTier), 'Nivel seleccionado inválido.');
      const model = catalog[r.selectedTier];
      requireValue(r.modelId === model.id && (strategy !== 'premium' || r.selectedTier === 'premium') &&
        r.tokenSource === 'provider' && Number.isSafeInteger(r.inputTokens) && r.inputTokens > 0 &&
        Number.isSafeInteger(r.outputTokens) && r.outputTokens > 0 && finite(r.clientMs) && finite(r.serverMs),
        'La fila no identifica una generación completa del modelo esperado.');
      const cached = r.cachedInputTokens ?? 0;
      requireValue(Number.isSafeInteger(cached) && cached >= 0 && cached <= r.inputTokens, 'Uso de caché inválido.');
      const cost = ((r.inputTokens-cached)*model.inputRate + cached*(model.cachedInputRate ?? model.inputRate) + r.outputTokens*model.outputRate)/1e6;
      requireValue(near(cost,r.costUsd), 'El precio de una solicitud no concuerda con los tokens y el catálogo.');
      const entries = logs.filter(log => log?.requestId === r.requestId);
      requireValue(entries.length === 1, 'Falta una traza o hay una duplicada para la misma solicitud.');
      const log = entries[0], time = Date.parse(log.timestamp);
      requireValue(log.event === 'route' && log.mode === 'live' && log.provider === 'vertex' && log.model === r.modelId &&
        log.tier === r.selectedTier && log.inputTokens === r.inputTokens && log.outputTokens === r.outputTokens &&
        near(log.costUsd,cost) && near(log.latencyMs,r.serverMs) && typeof log.revision === 'string' && log.revision.trim() &&
        time >= start-60000 && time <= end+60000, 'Una traza difiere del registro de aceptación en identidad, uso, tiempo o costo.');
      if (report.classifier !== undefined) {
        requireValue(report.classifier === 'balanced' && r.classifier === report.classifier && log.classifier === r.classifier,
          'El clasificador de la solicitud difiere del ensayo o de la traza.');
      }
      revisions.add(log.revision);
      if (strategy === 'adaptive' && r.selectedTier === expected[r.caseId]) correct++;
      total += cost;
      latencyByType[r.type] = r.clientMs;
    }
    rows.push({strategy, count:distinct.size, totalUsd:total, costPer1kUsd:1000*total/distinct.size,
      rps:1000*distinct.size/round.elapsedMs, latencyByType});
  }
  requireValue((report.state==='passed') === (correct===3), 'El estado declarado contradice las rutas observadas.');
  return { matchedTraces:ids.size, revisions:[...revisions], correct, accuracyPct:100*correct/3, rows,
    savingsPct:100*(1-rows[0].totalUsd/rows[1].totalUsd) };
}
