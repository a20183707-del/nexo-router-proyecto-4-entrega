// Process-local cache of finished answers. Session scopes never appear in logs or map keys.
export function createResponseCache({ ttlMs = 300000, capacity = 128, clock = Date.now } = {}) {
  const entries = new Map();
  function prune(now) {
    for (const [key, item] of entries) {
      if (item.until <= now) entries.delete(key);
    }
  }
  return {
    read(key) {
      prune(clock());
      return entries.get(key)?.result;
    },
    save(key, result) {
      if (!key || !result.answer || result.partial || result.answer.length > 20000) return;
      const now = clock();
      prune(now);
      entries.delete(key);
      if (entries.size >= capacity) entries.delete(entries.keys().next().value);
      entries.set(key, { until: now + ttlMs, result });
    },
  };
}

export async function responseCacheKey(parts) {
  const bytes = new TextEncoder().encode(JSON.stringify(parts));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function reuseResponse(result) {
  return {
    ...result,
    originalUsage: { inputTokens: result.inputTokens, outputTokens: result.outputTokens,
      cachedInputTokens: result.cachedInputTokens ?? 0, costUsd: result.costUsd, requestId: result.requestId },
    inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, tokenSource: 'cache',
    costUsd: result.mode === 'live' ? 0 : null, baselineUsd: null, savingsUsd: null, savingsPct: null,
    providerLatencyMs: null, evalDurationMs: null, loadDurationMs: null,
    cacheStatus: 'hit', providerCalls: 0,
  };
}
