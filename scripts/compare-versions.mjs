import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { CORPUS } from '../core/benchmark.mjs';
import { DEFINED_ON, HOLDOUT, HOLDOUT_VERSION } from '../core/holdout.mjs';
import { classify as baseline } from './fixtures/engine-v1.mjs';
import { classify as candidate } from './fixtures/engine-v2.mjs';

export const BASELINE_COMMIT = '0c45f84922fa93cc57a4cd5cbc2340ae4145a419';
export const TIERS = Object.freeze(['economy', 'standard', 'premium']);
const historicalSha = '0641761538ca66c65c71f9e6ac88e0fe15ffbf6ba64baa4b5e1d697fecf8b960';
const holdoutSha = '76add08d327e7189fa0daadf06f239638dd8977d09d4b9ae67327df2fbbb7e64';
const baselineSha = 'd7ba4d0f90f2a1eca8915f6ada467ae8a4572dde2a0d1bf8e118382c1e3f4155';
const hash = data => createHash('sha256').update(data).digest('hex');
const repoFile = path => new URL('../' + path, import.meta.url);

export function summarize(cases, key) {
  const confusion = TIERS.map(() => TIERS.map(() => 0));
  const errors = [];
  for (const row of cases) {
    const expected = TIERS.indexOf(row.expectedTier);
    const predicted = TIERS.indexOf(row[key]);
    if (expected < 0 || predicted < 0) throw Error('Nivel inválido en ' + row.id);
    confusion[expected][predicted]++;
    if (expected !== predicted) {
      errors.push({ id: row.id, prompt: row.prompt, expectedTier: row.expectedTier, selectedTier: row[key] });
    }
  }
  const perClass = TIERS.map((tier, i) => {
    const support = confusion[i].reduce((acc, n) => acc + n, 0);
    const selected = confusion.reduce((acc, r) => acc + r[i], 0);
    const tp = confusion[i][i];
    return {
      tier, support, precisionPct: selected ? 100 * tp / selected : 0,
      recallPct: support ? 100 * tp / support : 0,
      f1Pct: selected + support ? 200 * tp / (selected + support) : 0
    };
  });
  const correct = cases.length - errors.length;
  return {
    correct, accuracyPct: cases.length ? 100 * correct / cases.length : 0,
    macroF1Pct: perClass.reduce((sum, r) => sum + r.f1Pct, 0) / TIERS.length,
    confusion, perClass, errors
  };
}

function evaluate(id, name, source) {
  const expectedCounts = { economy: 0, standard: 0, premium: 0 };
  const domains = {};
  const cases = source.map(({ id, queryType, domain = 'sin-etiqueta-de-dominio', expectedTier, prompt }) => {
    domains[domain] = (domains[domain] ?? 0) + 1;
    expectedCounts[expectedTier]++;
    return {
      id, prompt, domain, queryType, expectedTier,
      v1Tier: baseline(prompt, 'adaptive', { classifier: 'rules' }).tier,
      v2Tier: candidate(prompt, 'adaptive', { classifier: 'rules' }).tier
    };
  });
  return {
    id, name, count: cases.length, expectedCounts, domains,
    v1: summarize(cases, 'v1Tier'), v2: summarize(cases, 'v2Tier'),
    changed: cases.filter(r => r.v1Tier !== r.v2Tier), cases
  };
}

export async function compareVersions() {
  const v1Bytes = await readFile(new URL('./fixtures/engine-v1.mjs', import.meta.url));
  const v2Bytes = await readFile(new URL('./fixtures/engine-v2.mjs', import.meta.url));
  if (hash(v2Bytes) !== 'f7abe75c2d897b4caa7225788197351bff0dce274a1816bdb376167687d15d16') throw Error('El motor V2 difiere del original.');
  if (hash(v1Bytes) !== baselineSha) throw Error('El motor histórico difiere del original.');
  if (hash(JSON.stringify(CORPUS)) !== historicalSha || hash(JSON.stringify(HOLDOUT)) !== holdoutSha) {
    throw Error('Una de las dos muestras de evaluación ha cambiado.');
  }
  const measuredAt = new Date();
  return {
    schemaVersion: 1, definedOn: DEFINED_ON,
    measuredOn: new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(measuredAt),
    measuredAt: measuredAt.toISOString(), holdoutVersion: HOLDOUT_VERSION,
    holdoutSha256: holdoutSha, historicalCorpusSha256: historicalSha,
    baselineCommit: BASELINE_COMMIT, baselineEngineSha256: baselineSha, candidateEngineSha256: hash(v2Bytes),
    strategy: 'adaptive', classifier: 'rules', tiers: TIERS,
    scope: 'Selección de nivel con reglas y umbrales por defecto. Dos implementaciones de JavaScript, sin inferencia externa. Fila de la matriz = nivel esperado, columna = nivel elegido. Etiquetas predefinidas con asistencia de IA y pendientes de revisión humana.',
    datasets: [
      evaluate('v1-regression', 'Regresión histórica de v1', CORPUS),
      evaluate('v2-holdout', 'Muestra adicional fijada antes de medir v2', HOLDOUT)
    ]
  };
}

const pct = n => n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const level = { economy: 'Económico', standard: 'Estándar', premium: 'Premium' };
const esc = t => t.replaceAll('|', '&#124;').replaceAll('\n', ' ');

export function evaluationMarkdown(report) {
  const lines = [
    '# Evaluación de enrutamiento de v2',
    '',
    'Se ejecutaron los motores histórico y actual con la estrategia adaptativa, el clasificador por reglas y sus umbrales por defecto. Se comparó el nivel seleccionado con la etiqueta de cada consulta. Todas las cifras se refieren al enrutamiento.',
    '',
    '| Muestra | Casos | Aciertos v1 | Aciertos v2 | Macro-F1 v1 | Macro-F1 v2 |',
    '| --- | ---: | ---: | ---: | ---: | ---: |',
    ...report.datasets.map(d => '| ' + [d.name, d.count, d.v1.correct + ' (' + pct(d.v1.accuracyPct) + ' %)', d.v2.correct + ' (' + pct(d.v2.accuracyPct) + ' %)', pct(d.v1.macroF1Pct) + ' %', pct(d.v2.macroF1Pct) + ' %'].join(' | ') + ' |'),
    '',
    'La regresión histórica usa las 24 consultas de v1 y contiene casos considerados al desarrollar v2. Las 48 consultas adicionales se fijaron antes de inspeccionar las reglas modificadas y antes de aplicar ambos motores a esta muestra. Contiene 16 consultas por nivel, con 8 de soporte de telecomunicaciones y 8 generales en cada nivel. Incluye extracción de datos, verbos citados como parte del texto, redacción, cálculos aplicados y decisiones con información incompleta. Las etiquetas son criterios de esta evaluación elaborados con asistencia de IA y pendientes de revisión humana.',
    '',
    'Macro-F1 es la media de las puntuaciones F1 de los tres niveles. Para cada nivel, F1 = 2 × aciertos del nivel / (veces que se esperaba ese nivel + veces que se seleccionó). El detalle JSON incluye precisión y exhaustividad por nivel. La muestra equilibra las clases por diseño y no permite extrapolar los porcentajes a la mezcla de tráfico de una mesa de ayuda.',
    ''
  ];
  for (const d of report.datasets) {
    lines.push('## ' + d.name, '', 'Las filas indican el nivel esperado y las columnas el nivel seleccionado.', '',
      '| Versión y nivel esperado | Económico | Estándar | Premium |', '| --- | ---: | ---: | ---: |');
    for (const version of ['v1', 'v2']) {
      d[version].confusion.forEach((row, i) => lines.push('| ' + [version + ' · ' + level[TIERS[i]], ...row].join(' | ') + ' |'));
    }
    lines.push('', '### Consultas con discrepancias', '');
    const mistakes = d.cases.filter(row => row.v1Tier !== row.expectedTier || row.v2Tier !== row.expectedTier);
    if (mistakes.length) {
      lines.push('| Caso | Consulta | Esperado | v1 | v2 |', '| --- | --- | --- | --- | --- |');
      for (const row of mistakes) {
        lines.push('| ' + [row.id, esc(row.prompt), level[row.expectedTier], level[row.v1Tier], level[row.v2Tier]].join(' | ') + ' |');
      }
    } else lines.push('Ambas versiones coincidieron con la etiqueta en todas las consultas de esta muestra.');
    lines.push('');
  }
  lines.push('## Reproducción', '',
    'Fecha de fijación del banco adicional en Lima: ' + report.definedOn + '. Corrida de referencia (UTC): ' + report.measuredAt + '.',
    '', 'El comando funciona desde el directorio raíz de la descarga ZIP con Node.js 22 o posterior.',
    '', '```sh', 'node scripts/compare-versions.mjs > comparacion-local.json', 'node --test tests/holdout.test.mjs', '```', '',
    'La copia de solo lectura del motor v1 procede del commit ' + report.baselineCommit + '. El programa verifica su contenido y ambos corpus antes de evaluar. El informe JSON contiene los SHA-256, todas las predicciones, cambios de selección y fallos. La hora de ejecución varía en cada corrida.', '',
    '[Resultados desagregados](evidencia/comparacion-v2.json)');
  return lines.join('\n') + '\n';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = await compareVersions();
  const json = JSON.stringify(report, null, 2) + '\n';
  if (process.argv[2] === '--save' && process.argv.length === 3) {
    await writeFile(repoFile('docs/evidencia/comparacion-v2.json'), json);
    await writeFile(repoFile('docs/evaluacion-v2.md'), evaluationMarkdown(report));
  } else if (process.argv.length === 2) {
    process.stdout.write(json);
  } else {
    console.error('Uso: node scripts/compare-versions.mjs [--save]');
    process.exitCode = 1;
  }
}
