import { test } from 'node:test';
import assert from 'node:assert/strict';
import { benchmarkCsv, CORPUS, rougeLF1, runBenchmark, STRATEGIES } from '../core/benchmark.mjs';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' ≠ ' + b);

test('el corpus conserva etiquetas manuales equilibradas y referencias limitadas', () => {
  assert.equal(CORPUS.length, 24);
  assert.equal(new Set(CORPUS.map(item => item.id)).size, 24);
  for (const tier of ['economy', 'standard', 'premium']) {
    assert.equal(CORPUS.filter(item => item.expectedTier === tier).length, 8);
  }
  assert.equal(CORPUS.filter(item => item.reference).length, 4);
});

test('ROUGE-L usa orden y normaliza mayúsculas y signos', () => {
  assert.equal(rougeLF1('¿Fibra óptica?', 'FIBRA ÓPTICA'), 1);
  assert.equal(rougeLF1('fibra', ''), 0);
  close(rougeLF1('c d a b', 'a b c d'), 0.5);
  close(rougeLF1('voz sobre IP', 'voz IP'), 0.8);
});

test('mismos casos, costos por clase, indicadores y CSV verificables', () => {
  const report = runBenchmark({ repetitions: 2 });
  assert.deepEqual(report.strategies.map(s => s.strategy), STRATEGIES);
  assert.equal(report.quality.referenceCount, 4);
  assert.deepEqual(report.sensitivity.map(s => s.outputTokensPerRequest), [128, 512]);
  for (const scenario of report.sensitivity) {
    const premiumRate = scenario.strategies.find(s => s.strategy === 'premium').costPer1kUsd;
    for (const s of scenario.strategies) {
      close(s.premiumPer1kUsd, premiumRate);
      close(s.savingsPct, 100 * (1 - s.costPer1kUsd / premiumRate));
      assert.ok(s.costPer1kUsd >= 0);
    }
  }
  for (let i = 0; i < STRATEGIES.length; i++) {
    assert.ok(report.sensitivity[1].strategies[i].costPer1kUsd > report.sensitivity[0].strategies[i].costPer1kUsd);
  }
  const caseIds = CORPUS.map(item => item.id);
  for (const s of report.strategies) {
    assert.deepEqual(s.results.map(entry => entry.id), caseIds);
    assert.equal(s.requests, 48);
    assert.equal(s.requests, s.sampleAnswerRequests + s.routingOnlyRequests);
    for (const row of s.results.filter(row => row.answerKind === 'routing-only')) {
      assert.equal(row.outputTokens, 0);
    }
    assert.equal(s.correct, s.results.filter(entry => entry.correct).length * 2);
    assert.equal(Object.values(s.tierCounts).reduce((a, b) => a + b), s.requests);
    close(s.totalCostUsd, s.results.reduce((sum, entry) => sum + entry.costUsd * 2, 0));
    close(s.baselineUsd, s.results.reduce((sum, entry) => sum + entry.baselineUsd * 2, 0));
    close(s.savingsPct, 100 * (1 - s.totalCostUsd / s.baselineUsd));
    close(s.costPer1kUsd, 1000 * s.totalCostUsd / s.requests);
    close(s.accuracyPct, 100 * s.correct / s.requests);
    assert.ok(s.timedRequests >= s.requests);
    assert.ok(s.throughputRps > 0 && Number.isFinite(s.throughputRps));
    assert.ok(s.efficiencyScore >= 0 && s.efficiencyScore <= 100);
    assert.ok(s.rougeLF1Pct >= 0 && s.rougeLF1Pct <= 100);
    for (const type of Object.values(s.byType)) {
      assert.equal(type.count, 16);
      assert.ok(type.latencyMs >= 0);
    }
    close(s.latencyMs, Object.values(s.byType).reduce((n, g) => n + g.latencyMs * g.count, 0) / s.requests);
    if (s.strategy !== 'adaptive') {
      assert.equal(s.tierCounts[s.strategy], s.requests);
      close(s.accuracyPct, 100 / 3);
    }
  }
  const premium = report.strategies.find(s => s.strategy === 'premium');
  close(premium.savingsPct, 0);
  close(premium.efficiencyScore, 0);
  const csv = benchmarkCsv(report);
  assert.equal(csv.trimEnd().split('\r\n').length, 1 + 24 * 4);
  assert.match(csv, /latencia_local_media_ms/);
});

test('rechaza repeticiones inválidas', () => {
  for (const repetitions of [0, -1, 1.5, 101, NaN, '3']) {
    assert.throws(() => runBenchmark({ repetitions }), RangeError);
  }
});
