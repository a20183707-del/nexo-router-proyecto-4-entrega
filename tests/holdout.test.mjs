import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { CORPUS } from '../core/benchmark.mjs';
import { HOLDOUT } from '../core/holdout.mjs';
import { compareVersions, summarize, TIERS } from '../scripts/compare-versions.mjs';

test('holdout congelado con 48 casos inéditos y equilibrio de clase y dominio', () => {
  assert.equal(HOLDOUT.length, 48);
  assert.equal(createHash('sha256').update(JSON.stringify(HOLDOUT)).digest('hex'),
    '76add08d327e7189fa0daadf06f239638dd8977d09d4b9ae67327df2fbbb7e64');
  assert.equal(new Set([...CORPUS, ...HOLDOUT].map(row => row.prompt)).size, 72);
  assert.equal(new Set([...CORPUS, ...HOLDOUT].map(row => row.id)).size, 72);
  for (const tier of TIERS) for (const domain of ['telecom', 'general']) {
    assert.equal(HOLDOUT.filter(row => row.expectedTier === tier && row.domain === domain).length, 8);
  }
});

test('matriz orientada por etiqueta y F1 por clase con soporte no uniforme', () => {
  const r = summarize([
    { id: 'a', expectedTier: 'economy', picked: 'economy' }, { id: 'b', expectedTier: 'economy', picked: 'standard' },
    { id: 'c', expectedTier: 'standard', picked: 'standard' }, { id: 'd', expectedTier: 'premium', picked: 'standard' }
  ], 'picked');
  assert.deepEqual(r.confusion, [[1,1,0],[0,1,0],[0,1,0]]);
  assert.equal(r.correct, 2);
  assert.equal(r.accuracyPct, 50);
  assert.ok(Math.abs(r.macroF1Pct - (200 / 3 + 50) / 3) < 1e-9);
  assert.deepEqual(r.errors.map(item => item.id), ['b','d']);
});

test('la comparación recalcula ambos motores y reporta todos los cambios y fallos', async () => {
  const report = await compareVersions();
  assert.deepEqual(report.datasets.map(d => d.count), [24, 48]);
  assert.equal(report.datasets[0].v1.correct, 23);
  assert.deepEqual(report.datasets[0].v1.errors.map(row => row.id), ['R05']);
  for (const dataset of report.datasets) {
    for (const version of ['v1','v2']) {
      const metrics = dataset[version];
      assert.equal(metrics.correct + metrics.errors.length, dataset.count);
      assert.equal(metrics.confusion.flat().reduce((a,n) => a+n, 0), dataset.count);
      assert.equal(metrics.correct, metrics.confusion.reduce((a,row,i) => a+row[i], 0));
      assert.equal(metrics.perClass.reduce((sum,row) => sum+row.support, 0), dataset.count);
      assert.deepEqual(metrics.errors.map(r => r.id),
        dataset.cases.filter(row => row.expectedTier !== row[version + 'Tier']).map(row => row.id));
    }
    assert.deepEqual(dataset.changed, dataset.cases.filter(row => row.v1Tier !== row.v2Tier));
  }
});

test('el informe distribuido reproduce la misma matriz, fallos y huella del motor', async () => {
  const url = new URL('../docs/evidencia/comparacion-v2.json', import.meta.url);
  const archived = JSON.parse(await readFile(url, 'utf8'));
  const fresh = await compareVersions();
  assert.equal(archived.candidateEngineSha256, fresh.candidateEngineSha256);
  assert.equal(archived.baselineEngineSha256, fresh.baselineEngineSha256);
  assert.equal(archived.holdoutSha256, fresh.holdoutSha256);
  assert.deepEqual(archived.datasets, fresh.datasets);
});
