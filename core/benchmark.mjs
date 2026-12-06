import { makeEstimate, runDemo } from './engine.mjs';

export const STRATEGIES = Object.freeze(['adaptive', 'economy', 'standard', 'premium']);
const typeToTier = Object.freeze({ simple: 'economy', generation: 'standard', reasoning: 'premium' });

// Labels are judgments about the least adequate tier for the exercise, not outputs from the router.
const cases = [
  ['S01', 'simple', '¿Qué es la latencia en una red?', 'La latencia es el tiempo que demora un paquete en llegar desde el origen hasta su destino. Suele medirse en milisegundos.'],
  ['S02', 'simple', '¿Para qué sirve el DNS?', 'El DNS traduce nombres de dominio en direcciones IP para localizar servicios en la red.'],
  ['S03', 'simple', '¿Qué es una VLAN?', 'Una VLAN es una red de área local virtual que separa de forma lógica grupos de dispositivos dentro de una misma infraestructura física.'],
  ['S04', 'simple', '¿Qué significa jitter en telefonía IP?', 'El jitter es la variación del retardo entre paquetes sucesivos. Si es elevado puede generar cortes en una llamada de voz.'],
  ['S05', 'simple', 'Dime qué significa la sigla LTE.'],
  ['S06', 'simple', '¿Cuántos minutos tiene una hora?'],
  ['S07', 'simple', '¿En qué continente se encuentra Perú?'],
  ['S08', 'simple', '¿Cuál es el propósito de una copia de seguridad?'],
  ['G01', 'generation', 'Redacta un aviso de mantenimiento de la red para los usuarios.'],
  ['G02', 'generation', 'Escribe un correo de bienvenida para los nuevos estudiantes del curso de redes.'],
  ['G03', 'generation', 'Resume en dos frases este mensaje: la antena fue instalada el lunes y la prueba de aceptación se realizará el viernes.'],
  ['G04', 'generation', 'Prepara una agenda de treinta minutos para la reunión semanal del equipo de soporte.'],
  ['G05', 'generation', 'Convierte en una lista de tareas esta instrucción: revisar el cable, reiniciar el equipo y registrar el resultado.'],
  ['G06', 'generation', 'Genera tres títulos para un taller universitario de comunicaciones satelitales.'],
  ['G07', 'generation', 'Traduce al inglés este texto: el enlace de respaldo ya está operativo.'],
  ['G08', 'generation', 'Reescribe con un tono más cordial esta frase: envíe el reporte antes del mediodía.'],
  ['R01', 'reasoning', 'Compara fibra y radioenlace para conectar dos sedes rurales y justifica la elección.'],
  ['R02', 'reasoning', 'Analiza por qué aumentan el jitter y las pérdidas solo durante las horas punta. Plantea hipótesis y una prueba para distinguirlas.'],
  ['R03', 'reasoning', 'Diseña una arquitectura resiliente para dos centros de datos y justifica cómo cambia el riesgo si comparten alimentación eléctrica.'],
  ['R04', 'reasoning', 'Determina si conviene migrar a nube una aplicación con carga variable. Compara tres escenarios de demanda y explicita tus supuestos.'],
  ['R05', 'reasoning', 'Un proveedor ofrece 99,5 % de disponibilidad y otro 99,9 %. Calcula la indisponibilidad mensual esperada y recomienda uno para una clínica.'],
  ['R06', 'reasoning', 'Tenemos dos rutas de respaldo con distinta latencia y capacidad. Propón una política de conmutación, evalúa los trade-offs y justifica tus umbrales.'],
  ['R07', 'reasoning', 'Una institución debe priorizar tres proyectos con presupuesto limitado. Diseña un criterio de selección y evalúa cómo cambiaría al duplicar la demanda.'],
  ['R08', 'reasoning', 'Dos informes atribuyen una caída de ventas a causas distintas. Formula una estrategia para comprobar las hipótesis y descartar factores de confusión.']
];

export const CORPUS = Object.freeze(cases.map(([id, queryType, prompt, reference]) =>
  Object.freeze({ id, queryType, expectedTier: typeToTier[queryType], prompt, ...(reference ? { reference } : {}) })
));

const method = Object.freeze({
  labels: '24 consultas fijas en español. El nivel esperado se asignó a mano según la tarea: dato directo, transformación de texto o razonamiento con decisiones. La etiqueta representa un criterio del ejercicio.',
  accuracy: 'Porcentaje de consultas en las que el nivel seleccionado coincide con el nivel esperado. No mide si la respuesta es correcta.',
  savings: '100 × (1 − costo seleccionado / costo premium equivalente). El escenario premium usa los mismos tokens de entrada y salida que la respuesta evaluada.',
  costPer1k: '1 000 × costo estimado total / solicitudes. Usa precios de referencia y tokens estimados. Los casos sin respuesta preparada tienen cero tokens de salida. El total caracteriza esta demostración, en USD.',
  sensitivity: 'Dos escenarios asignan a todas las consultas 128 o 512 tokens hipotéticos de salida. Se mantienen las rutas observadas, la entrada estimada y las tarifas de referencia. Permiten comparar longitudes de respuesta sin llamar a un modelo.',
  latency: 'Tiempo medio de runDemo con un reloj monotónico, tras una pasada de calentamiento. Los grupos se forman con la etiqueta manual. No incluye red ni inferencia de un proveedor.',
  throughput: 'Solicitudes en pasadas cronometradas / segundos transcurridos en ejecución secuencial. Incluye la instrumentación del banco. No mide concurrencia ni capacidad del servicio en nube.',
  efficiency: 'Media armónica entre precisión y ahorro, ambos en porcentaje. Un ahorro negativo cuenta como cero solo para este índice experimental. Da cero si cualquiera de sus dos componentes es cero.',
  quality: 'ROUGE-L F1 compara el orden de las palabras de la respuesta con una referencia independiente por consulta. Se promedia sobre cuatro definiciones. La métrica mide coincidencia léxica de la demostración; no evalúa la calidad del modelo comercial.'
});

function tokens(text) {
  return String(text).toLocaleLowerCase('es').normalize('NFC').match(/[\p{L}\p{N}]+/gu) || [];
}

// Longest common subsequence, with memory bounded by the length of the reference.
export function rougeLF1(candidate, reference) {
  const left = tokens(candidate);
  const right = tokens(reference);
  if (!left.length || !right.length) return 0;
  const row = new Uint32Array(right.length + 1);
  for (const token of left) {
    let diagonal = 0;
    for (let j = 1; j <= right.length; j++) {
      const previous = row[j];
      row[j] = token === right[j - 1] ? diagonal + 1 : Math.max(row[j], row[j - 1]);
      diagonal = previous;
    }
  }
  return 2 * row[right.length] / (left.length + right.length);
}

const tierCounts = () => ({ economy: 0, standard: 0, premium: 0 });
const groups = () => ({
  simple: { count: 0, latencyMs: 0 },
  generation: { count: 0, latencyMs: 0 },
  reasoning: { count: 0, latencyMs: 0 }
});

function evaluate(strategy, repetitions, options) {
  // Exclude module initialization and one warm-up sweep from timings.
  for (const item of CORPUS) runDemo(item.prompt, strategy, options);
  const outcomes = Array(CORPUS.length);
  const durations = new Float64Array(CORPUS.length);
  const started = performance.now();
  let sweeps = 0;
  let elapsedMs;
  // Very short operations can round to zero on privacy-preserving browser clocks.
  do {
    for (let i = 0; i < CORPUS.length; i++) {
      const before = performance.now();
      const outcome = runDemo(CORPUS[i].prompt, strategy, options);
      durations[i] += performance.now() - before;
      if (sweeps === 0) outcomes[i] = outcome;
    }
    sweeps++;
    elapsedMs = performance.now() - started;
  } while (sweeps < repetitions || (elapsedMs < 12 && sweeps < 160));

  const byType = groups();
  const counts = tierCounts();
  let correct = 0;
  let totalCostUsd = 0;
  let baselineUsd = 0;
  let totalLatency = 0;
  let routingOnlyRequests = 0;
  let qualitySum = 0;
  let referenceCount = 0;
  const results = CORPUS.map((item, i) => {
    const outcome = outcomes[i];
    const latencyMs = durations[i] / sweeps;
    const matches = item.expectedTier === outcome.tier;
    if (outcome.answerKind === 'routing-only') routingOnlyRequests += repetitions;
    const group = byType[item.queryType];
    group.count += repetitions;
    group.latencyMs += latencyMs * repetitions;
    counts[outcome.tier] += repetitions;
    correct += matches ? repetitions : 0;
    totalCostUsd += outcome.costUsd * repetitions;
    baselineUsd += outcome.baselineUsd * repetitions;
    totalLatency += latencyMs * repetitions;
    let rougeLF1Pct = null;
    if (item.reference) {
      referenceCount++;
      rougeLF1Pct = 100 * rougeLF1(outcome.answer, item.reference);
      qualitySum += rougeLF1Pct;
    }
    return {
      id: item.id, prompt: item.prompt, expectedTier: item.expectedTier,
      selectedTier: outcome.tier, correct: matches, queryType: item.queryType,
      classifiedType: outcome.queryType, answerKind: outcome.answerKind, inputTokens: outcome.inputTokens,
      outputTokens: outcome.outputTokens, costUsd: outcome.costUsd, baselineUsd: outcome.baselineUsd,
      latencyMs, repetitions, rougeLF1Pct
    };
  });
  for (const group of Object.values(byType)) group.latencyMs /= group.count;
  const requests = CORPUS.length * repetitions;
  const accuracyPct = 100 * correct / requests;
  const savingsPct = baselineUsd ? 100 * (1 - totalCostUsd / baselineUsd) : 0;
  const scoreSavings = Math.max(0, savingsPct);
  const efficiencyScore = accuracyPct && scoreSavings
    ? 2 * accuracyPct * scoreSavings / (accuracyPct + scoreSavings) : 0;
  return {
    strategy, requests, correct, accuracyPct, totalCostUsd, baselineUsd, savingsPct,
    costPer1kUsd: 1000 * totalCostUsd / requests, latencyMs: totalLatency / requests,
    throughputRps: elapsedMs > 0 ? 1000 * sweeps * CORPUS.length / elapsedMs : null,
    timedRequests: sweeps * CORPUS.length, elapsedMs, byType, tierCounts: counts,
    sampleAnswerRequests: requests - routingOnlyRequests, routingOnlyRequests,
    efficiencyScore, rougeLF1Pct: qualitySum / referenceCount, results
  };
}

function costSensitivity(strategies, outputTokensPerRequest) {
  return {
    outputTokensPerRequest,
    strategies: strategies.map(({ strategy, requests, results }) => {
      let totalCostUsd = 0;
      let baselineUsd = 0;
      for (const row of results) {
        const cost = makeEstimate(row.selectedTier, row.inputTokens, outputTokensPerRequest);
        totalCostUsd += cost.costUsd * row.repetitions;
        baselineUsd += cost.baselineUsd * row.repetitions;
      }
      return {
        strategy, costPer1kUsd: 1000 * totalCostUsd / requests,
        premiumPer1kUsd: 1000 * baselineUsd / requests,
        savingsPct: 100 * (1 - totalCostUsd / baselineUsd)
      };
    })
  };
}

export function runBenchmark({ repetitions = 1, options = {} } = {}) {
  if (!Number.isInteger(repetitions) || repetitions < 1 || repetitions > 100) {
    throw new RangeError('repetitions debe ser un entero entre 1 y 100.');
  }
  const strategies = STRATEGIES.map(strategy => evaluate(strategy, repetitions, options));
  const recommendedTierCounts = tierCounts();
  for (const item of CORPUS) recommendedTierCounts[item.expectedTier]++;
  return {
    corpusVersion: 'telecom-es-v1', caseCount: CORPUS.length, repetitions,
    mode: 'demo', recommendedTierCounts, strategies,
    sensitivity: [128, 512].map(outputTokens => costSensitivity(strategies, outputTokens)),
    quality: {
      metric: 'ROUGE-L F1', referenceCount: CORPUS.filter(item => item.reference).length,
      scope: method.quality,
      byStrategy: Object.fromEntries(strategies.map(s => [s.strategy, s.rougeLF1Pct]))
    }, method
  };
}

const csvCell = value => '"' + String(value ?? '').replaceAll('"', '""') + '"';

export function benchmarkCsv(report) {
  const header = ['corpus', 'modo', 'estrategia', 'caso', 'consulta', 'tipo_esperado', 'nivel_esperado',
    'nivel_seleccionado', 'acierto', 'repeticiones', 'tipo_respuesta_demo', 'tokens_entrada_estimados',
    'tokens_salida_estimados', 'costo_estimado_usd_por_solicitud',
    'costo_premium_equivalente_usd_por_solicitud', 'latencia_local_media_ms', 'rouge_l_f1_pct'];
  const records = [header];
  for (const strategy of report.strategies) {
    for (const entry of strategy.results) {
      records.push([report.corpusVersion, report.mode, strategy.strategy, entry.id, entry.prompt,
        entry.queryType, entry.expectedTier, entry.selectedTier, Number(entry.correct), entry.repetitions,
        entry.answerKind, entry.inputTokens, entry.outputTokens, entry.costUsd, entry.baselineUsd, entry.latencyMs, entry.rougeLF1Pct]);
    }
  }
  return records.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
