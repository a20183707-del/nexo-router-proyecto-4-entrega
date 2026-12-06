import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';

import { handleApi } from './api.mjs';
import { createOllamaTransport } from './ollama-node.mjs';

export function createNodeServer(worker, env = process.env, options = {}) {
  const probeId = env.NEXO_SCALING_PROBE === '1' ? randomUUID() : null;
  let observedProbeRequests = 0;
  const ollama = createOllamaTransport(env, options.ollamaFetch);
  if (typeof worker?.fetch !== 'function') throw new TypeError('El Worker debe exponer fetch().');
  return createServer(async (incoming, outgoing) => {
    const controller = new AbortController();
    outgoing.on('close', () => { if (!outgoing.writableFinished) controller.abort(); });
    try {
      const target = incoming.url || '/';
      if (!target.startsWith('/') || target.startsWith('//')) {
        outgoing.writeHead(400).end();
        return;
      }
      if (ollama) {
        const host = incoming.headers.host || '';
        const localHost = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::[0-9]{1,5})?$/i.test(host);
        if (!localHost || (incoming.headers.origin && incoming.headers.origin !== 'http://' + host)) {
          outgoing.writeHead(403).end();
          return;
        }
      }
      const isProbe = probeId && incoming.method === 'GET' && (target === '/api/status' || target === '/api/status?probe=scaling');
      if (isProbe) {
        const delay = target.includes('?') ? 400 : 0;
        outgoing.setHeader('x-nexo-probe-revision', env.K_REVISION || 'local');
        outgoing.setHeader('x-nexo-probe-process', probeId);
        outgoing.setHeader('x-nexo-probe-sequence', String(++observedProbeRequests));
        outgoing.setHeader('x-nexo-probe-delay-ms', String(delay));
        if (delay) await pause(delay, undefined, {signal:controller.signal});
      }
      const headers = new Headers();
      for (let i = 0; i < incoming.rawHeaders.length; i += 2) headers.append(incoming.rawHeaders[i], incoming.rawHeaders[i + 1]);
      const init = { method: incoming.method, headers, signal: controller.signal };
      if (incoming.method !== 'GET' && incoming.method !== 'HEAD') {
        init.body = Readable.toWeb(incoming);
        init.duplex = 'half';
      }
      const request = new Request(new URL(target, 'http://localhost'), init);
      const response = ollama && new URL(request.url).pathname.startsWith('/api/')
        ? await handleApi(request, env, { ollama })
        : await worker.fetch(request, env);
      const responseHeaders = Object.fromEntries(response.headers);
      const cookies = response.headers.getSetCookie();
      if (cookies.length) responseHeaders['set-cookie'] = cookies;
      outgoing.writeHead(response.status, responseHeaders);
      if (!response.body || incoming.method === 'HEAD') {
        outgoing.end();
      } else {
        await pipeline(Readable.fromWeb(response.body), outgoing);
      }
    } catch {
      if (controller.signal.aborted) return;
      if (!outgoing.headersSent) {
        outgoing.writeHead(500, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        outgoing.end(JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'No se pudo procesar la solicitud.' } }));
      } else {
        outgoing.destroy();
      }
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { default: worker } = await import('../dist/server/index.js');
  const server = createNodeServer(worker);
  const readFlag = name => {
    const index = process.argv.indexOf(name, 2);
    return index >= 0 ? process.argv[index + 1] : undefined;
  };
  const port = Number(readFlag('--port') ?? process.env.PORT ?? 8080);
  const localMode = process.env.ROUTER_OLLAMA_ENABLED === '1';
  const host = readFlag('--host') ?? (localMode ? '127.0.0.1' : '0.0.0.0');
  if (localMode && !['127.0.0.1', '::1', 'localhost'].includes(host)) throw new Error('El modo Ollama requiere que el servidor escuche en loopback.');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new RangeError('Puerto inválido.');
  server.listen(port, host, () => console.info(JSON.stringify({ severity: 'INFO', event: 'server_ready', port })));
  process.once('SIGTERM', () => server.close());
}
