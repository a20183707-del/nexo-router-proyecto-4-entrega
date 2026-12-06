import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {runLoad} from '../ui/load.mjs';
import {classify} from '../core/engine.mjs';

test('24 solicitudes de demostración, concurrencia verificable y tres niveles', async () => {
  let active = 0, peak = 0, completed = 0;
  const fetcher = async (url, init) => {
    assert.equal(url, '/api/route');
    const payload = JSON.parse(init.body);
    assert.equal(init.method, 'POST');
    assert.equal(payload.mode, 'demo');
    assert.equal(payload.strategy, 'adaptive');
    peak = Math.max(peak, ++active);
    await delay(2);
    active--;
    return Response.json({...classify(payload.prompt),mode:'demo',requestId: 'request'});
  };
  const summary = await runLoad({concurrency: 6, fetcher, onProgress(count,total) { assert.equal(total,24); completed = count; }});
  assert.equal(peak, 6);
  assert.equal(summary.peakInFlight, peak);
  assert.equal(completed, 24);
  assert.equal(summary.successful, 24);
  assert.equal(summary.errors, 0);
  assert.equal(summary.samples.length, 24);
  assert.equal(summary.throughputRps, 24000 / summary.elapsedMs);
  assert.ok(summary.p95RttMs >= summary.p50RttMs);
  assert.deepEqual(Object.values(summary.byTier).map(x=>x.count), [8,8,8]);
});

test('fallos HTTP registrados por separado sin fabricar latencia de éxito', async () => {
  const summary = await runLoad({concurrency: 1, fetcher: async () => Response.json({}, {status:503})});
  assert.equal(summary.successful, 0);
  assert.equal(summary.errors, 24);
  assert.equal(summary.throughputRps, 0);
  assert.equal(summary.p95RttMs, null);
  assert.ok(summary.samples.every(x=> x.status === 503 && x.error === 'HTTP_503'));
  assert.ok(Object.values(summary.byTier).every(x=> x.count === 0 && x.meanRttMs === null));
  await assert.rejects(runLoad({concurrency: 12}), RangeError);
});
