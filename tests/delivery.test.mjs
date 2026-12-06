import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32, inflateRawSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { batchTemplateCsv } from '../core/batch-data.mjs';
import { default as worker } from '../dist/server/index.js';

const origin = 'https://nexo.example';
const request = (path, init) => worker.fetch(new Request(new URL(path, origin), init), {});
const mime = response => response.headers.get('content-type')?.split(';')[0].trim() ?? '';
const sourceFiles = [
  'docs/guia-usuario.md', 'docs/guia-administrador.md', 'docs/arquitectura.md',
  'docs/informe-finops.md', 'docs/matriz-entregables.md', 'docs/resultados-experimentales.json',
  'docs/guia-usuario.docx', 'docs/guia-administrador.docx', 'docs/informe-proyecto.docx',
  'core/engine.mjs', 'server/api.mjs', 'Dockerfile', 'infra/deploy-cloud-run.sh',
  '.github/workflows/cloud-run.yml'
];

function readZip(buffer) {
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0, 'El ZIP necesita un directorio central.');
  assert.equal(end + 22 + buffer.readUInt16LE(end + 20), buffer.length);
  const count = buffer.readUInt16LE(end + 10);
  let index = buffer.readUInt32LE(end + 16);
  assert.equal(index + buffer.readUInt32LE(end + 12), end);
  const files = new Map();
  for (let i = 0; i < count; i++) {
    assert.equal(buffer.readUInt32LE(index), 0x02014b50);
    const method = buffer.readUInt16LE(index + 10);
    const size = buffer.readUInt32LE(index + 20);
    const nameSize = buffer.readUInt16LE(index + 28);
    const name = buffer.toString('utf8', index + 46, index + 46 + nameSize);
    const local = buffer.readUInt32LE(index + 42);
    assert.equal(buffer.readUInt32LE(local), 0x04034b50);
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const compressed = buffer.subarray(start, start + size);
    assert.ok(method === 0 || method === 8, 'Compresión desconocida en ' + name);
    const content = method === 0 ? compressed : inflateRawSync(compressed);
    assert.equal(content.length, buffer.readUInt32LE(index + 24), name);
    assert.equal(crc32(content), buffer.readUInt32LE(index + 16), name);
    assert.ok(!files.has(name), 'Entrada duplicada ' + name);
    files.set(name, content);
    index += 46 + nameSize + buffer.readUInt16LE(index + 30) + buffer.readUInt16LE(index + 32);
  }
  assert.equal(index, end);
  return files;
}

const localUrls = (text, pattern, base) => [...text.matchAll(pattern)]
  .map(match => new URL(match[1], new URL(base, origin)))
  .filter(url => url.origin === origin)
  .map(url => url.pathname);

async function browserModules() {
  const index = await request('/');
  assert.equal(index.status, 200);
  assert.equal(mime(index), 'text/html');
  const html = await index.text();
  assert.match(html, /<html[^>]*lang=["']es(?:-[a-z]+)?["']/i);
  const queue = localUrls(html, /<script\b[^>]*\bsrc=["']([^"']+)["']/gi, '/');
  const imports = /\b(?:from\s*|import\s*(?:\(\s*)?)["']((?:[./])[^"']+)["']/g;
  queue.push(...localUrls(html, imports, '/'));
  assert.ok(queue.length, 'Debe existir un punto de entrada JavaScript en la página.');
  const modules = new Map();
  for (const path of queue) {
    if (modules.has(path)) continue;
    const response = await request(path);
    assert.equal(response.status, 200, path);
    assert.match(mime(response), /^(application|text)\/javascript$/, path);
    const body = await response.text();
    assert.ok(body.trim(), path);
    modules.set(path, body);
    queue.push(...localUrls(body, imports, path));
  }
  return { html, modules };
}

test('la página publicada carga sus módulos y hojas de estilo con el tipo correcto', async () => {
  const { html, modules } = await browserModules();
  assert.ok(modules.size >= 2);
  const links = [...html.matchAll(/<link\b[^>]*>/gi)].map(match => match[0]);
  for (const link of links.filter(value => /rel=["']stylesheet["']/i.test(value))) {
    for (const path of localUrls(link, /href=["']([^"']+)["']/gi, '/')) {
      const response = await request(path);
      assert.equal(response.status, 200, path);
      assert.equal(mime(response), 'text/css', path);
      assert.ok((await response.text()).trim(), path);
    }
  }
});

test('los enlaces de evidencia ofrecen archivos descargables y coherentes con el ZIP', async () => {
  const { html, modules } = await browserModules();
  const source = [html, ...modules.values()].join('\n');
  const evidenceRefs = [...source.matchAll(/["'](?:\/files\/)?((?:docs\/|infra\/|core\/|server\/|\.github\/)[\w./-]+\.(?:md|docx|json|mjs|sh|ya?ml)|Dockerfile|[\w.-]+\.zip)["']/g)]
    .map(match => match[1]);
  const discovered = new Set(evidenceRefs);
  for (const required of sourceFiles) assert.ok(discovered.has(required), 'La interfaz debe enlazar ' + required);
  const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
  const bundleName = 'nexo-router-v' + version.replace(/(?:\.0)+$/, '') + '.zip';
  assert.ok(discovered.has(bundleName), 'La interfaz debe ofrecer la versión actual.');
  const bundle = await request('/files/' + bundleName);
  assert.equal(bundle.status, 200);
  assert.match(mime(bundle), /^(application\/zip|application\/x-zip-compressed|application\/octet-stream)$/);
  assert.match(bundle.headers.get('content-disposition') ?? '', /^attachment;/);
  assert.equal(bundle.headers.get('x-content-type-options'), 'nosniff');
  const head = await request('/files/' + bundleName, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(mime(head), mime(bundle));
  assert.equal((await head.arrayBuffer()).byteLength, 0);
  const files = readZip(Buffer.from(await bundle.arrayBuffer()));
  assert.equal(JSON.parse(files.get('package.json')).version, version);
  const template=await request('/files/docs/plantilla-consultas.csv');
  assert.equal(template.status,200);
  assert.equal(Buffer.from(await template.arrayBuffer()).toString('utf8'),batchTemplateCsv());
  assert.equal(files.get('docs/plantilla-consultas.csv').toString('utf8'),batchTemplateCsv());
  for (const [name, bytes] of files) {
    if (!name.startsWith('archives/') || !name.endsWith('.zip')) continue;
    const historical = await request('/files/' + name.slice('archives/'.length));
    assert.equal(historical.status, 200, name);
    assert.deepEqual(Buffer.from(await historical.arrayBuffer()), bytes, name);
    for (const [oldName, oldBytes] of readZip(bytes)) {
      if (!oldName.startsWith('archives/') || !oldName.endsWith('.zip')) continue;
      for (const endpoint of ['/files/'+oldName, '/files/'+oldName.slice('archives/'.length)]) {
        const old=await request(endpoint);
        assert.equal(old.status,200,endpoint);
        assert.deepEqual(Buffer.from(await old.arrayBuffer()),oldBytes,endpoint);
      }
    }
  }
  for (const asset of ['scripts/build.mjs', 'tests/engine.test.mjs', 'tests/api.test.mjs', 'tests/delivery.test.mjs', 'package.json']) {
    assert.ok([...files.keys()].some(name => name === asset || name.endsWith('/' + asset)), asset);
  }

  for (const path of discovered) {
    if (path.endsWith('.zip')) continue;
    const response = await request('/files/' + path);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get('content-disposition') ?? '', /^attachment;/, path);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff', path);
    const types = path.endsWith('.docx') ? /^application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document$/
      : path.endsWith('.json') ? /^application\/json$|^text\/plain$/
      : /^(?:text\/(?:plain|markdown|javascript|yaml|x-yaml|x-shellscript)|application\/(?:javascript|yaml|x-yaml|x-sh|octet-stream))$/;
    assert.match(mime(response), types, path);
    const data = Buffer.from(await response.arrayBuffer());
    assert.ok(data.length > 0, path);
    const archivedName = [...files.keys()].find(name => name === path || name.endsWith('/' + path));
    assert.ok(archivedName, 'Falta en el ZIP ' + path);
    assert.deepEqual(files.get(archivedName), data, 'El ZIP y la descarga individual difieren en ' + path);
    if (path.endsWith('.docx')) {
      const document = readZip(data);
      assert.ok(document.has('[Content_Types].xml') && document.has('word/document.xml'), path);
      assert.match(document.get('word/document.xml').toString('utf8'), /<w:body[> ]/);
    }
    if (path.endsWith('resultados-experimentales.json')) {
      const report = JSON.parse(data.toString('utf8'));
      assert.equal(report.mode, 'demo');
      assert.equal(report.strategies.length, 4);
      assert.equal(report.caseCount, 24);
    }
  }
  assert.equal((await request('/files/no-existe-000.md')).status, 404);
});

test('el Worker compilado despacha la API y distingue errores de método y rutas', async () => {
  const status = await request('/api/status');
  assert.equal(status.status, 200);
  assert.equal(mime(status), 'application/json');
  assert.equal(status.headers.get('cache-control'), 'no-store');
  assert.equal((await status.json()).demo, true);
  for (const [path, method, allowed] of [['/api/route', 'GET', 'POST'], ['/api/status', 'PUT', 'GET']]) {
    const response = await request(path, { method });
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), allowed);
  }
  const routed = await request('/api/route', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mode: 'demo', prompt: '¿Qué es la latencia en una red?' })
  });
  assert.equal(routed.status, 200);
  const result = await routed.json();
  assert.equal(result.tier, 'economy');
  assert.equal(result.mode, 'demo');
  assert.ok(result.answer.length > 0);
  assert.equal((await request('/api/inexistente')).status, 404);
});
