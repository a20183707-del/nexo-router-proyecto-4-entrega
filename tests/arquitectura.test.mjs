import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {renderArchitectureSvg} from '../ui/arquitectura.mjs';
import worker from '../dist/server/index.js';

test('Entregables entrega el Markdown canónico y el gráfico conserva todos sus nodos y flechas',async()=>{
  const source=await readFile(new URL('../docs/arquitectura.md',import.meta.url),'utf8');
  const get=path=>worker.fetch(new Request('https://local.test'+path),{});
  const doc=await get('/files/docs/arquitectura.md');
  assert.equal(doc.status,200);assert.equal(await doc.text(),source,'Recompila después de cambiar la arquitectura.');
  const code=source.match(/^```mermaid\r?\n([\s\S]*?)\r?\n```$/m)?.[1];assert.ok(code);
  const svg=renderArchitectureSvg(code);
  assert.match(svg,/<svg[^>]*role="img"/);
  const ids=[...code.matchAll(/^\s*(\w+)\["([^"]+)"\]\s*$/gm)].map(m=>m[1]).sort();
  const links=[...code.matchAll(/^\s*(\w+)\s*-->\s*(?:\|[^|]+\|\s*)?(\w+)\s*$/gm)].map(m=>m[1]+'>'+m[2]).sort();
  assert.deepEqual([...svg.matchAll(/data-node="(\w+)"/g)].map(m=>m[1]).sort(),ids);
  assert.deepEqual([...svg.matchAll(/data-from="(\w+)" data-to="(\w+)"/g)].map(m=>m[1]+'>'+m[2]).sort(),links);
  for(const relevant of ['API>CL','CL>TOOLS','CL>SELECT','SELECT>ECO','SELECT>MED','SELECT>PRE','CACHE>HIT','CACHE>EXEC','EXEC>VERTEX','EXEC>OLLAMA','CHECK>STORE','STORE>OUT','OUT>LOG'])assert.ok(links.includes(relevant),relevant);
  assert.match(source,/Cloud Run,?[^\n]*|Cloud Run/i);assert.match(source,/Cloud Logging/);assert.match(source,/Vertex AI/);
  const ui=await get('/ui/evidence.mjs');assert.equal(ui.status,200);
  const module=await ui.text();assert.match(module,/import\s*\{\s*architectureFigure\s*\}\s*from\s*['"]\.\/arquitectura\.mjs/);
  assert.match(module,/architectureFigure\(code\)/);
  const renderer=await get('/ui/arquitectura.mjs');assert.equal(renderer.status,200);
  assert.match(renderer.headers.get('content-type'),/javascript/);
  assert.equal(renderArchitectureSvg(code),svg,'El SVG debe ser determinista para usarlo en el informe.');
});
test('un nodo o una referencia no declarados no producen un gráfico parcial',()=>{
  const graph='flowchart TD\nA["Inicio"]\nB["Fin"]\nA --> B\n%% canvas 300 200\n%% pos A 100 40 100 entry\n%% pos B 100 140 100 logic';
  assert.ok(renderArchitectureSvg(graph));
  assert.equal(renderArchitectureSvg(graph+'\nB --> FANTASMA'),null);
  assert.equal(renderArchitectureSvg(graph.replace('%% pos B 100 140 100 logic','')),null);
});
