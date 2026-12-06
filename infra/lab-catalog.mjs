import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {handleApi} from '../server/api.mjs';

// This helper only calls the provider when explicitly asked to preflight.
const [action, file, project, location] = process.argv.slice(2);
if (!['check','preflight'].includes(action) || !file || !project || !location) {
  throw new Error('Uso: node infra/lab-catalog.mjs check|preflight archivo proyecto ubicación');
}
const raw = await readFile(file,'utf8');
const catalog = JSON.parse(raw);
const status = await (await handleApi(new Request('https://router.invalid/api/status'), {
  VERTEX_PROJECT_ID:project,VERTEX_LOCATION:location,ROUTER_LIVE_CATALOG:raw,
})).json();
if (!status.liveAvailable) throw new Error('Se requieren tres modelos Gemini distintos y tarifas positivas crecientes por nivel.');
for (const {tier} of status.liveModels) {
  const row = catalog[tier];
  if (row.priceLocation !== location) throw new Error("La ubicación del precio no coincide con la ubicación de Vertex.");
  const source = new URL(row.priceSource);
  if (source.protocol !== 'https:' || !['cloud.google.com','docs.cloud.google.com'].includes(source.hostname) ||
      !source.pathname.includes('pricing') || source.username || source.password) throw new Error('Se requiere una URL oficial de precios de Google Cloud por nivel.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(row.priceCheckedOn) || !Number.isFinite(Date.parse(row.priceCheckedOn)) ||
      new Date(row.priceCheckedOn).toISOString().slice(0,10) !== row.priceCheckedOn ||
      row.priceCheckedOn > new Date().toISOString().slice(0,10)) throw new Error('Fecha de consulta de la tarifa inválida.');
}
if (action === 'check') {
  console.log(JSON.stringify({state:'locally-validated',provider:'vertex',location,modelCount:3}));
} else {
  const token = execFileSync('gcloud',['auth','print-access-token'],{encoding:'utf8',stdio:['ignore','pipe','inherit']}).trim();
  const host = location === 'global' ? 'aiplatform.googleapis.com' : location+'-aiplatform.googleapis.com';
  const models = [];
  for (const model of status.liveModels) {
    const path = '/v1/projects/'+project+'/locations/'+location+'/publishers/google/models/'+model.id+':countTokens';
    const response = await fetch('https://'+host+path, {
      method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{'Content-Type':'application/json',authorization:'Bearer '+token},
      body:JSON.stringify({contents:[{role:'user',parts:[{text:'Hola'}]}]})
    });
    if (!response.ok) throw new Error('Vertex '+model.id+' en '+location+' devolvió HTTP '+response.status+' en countTokens. Compruebe acceso y catálogo; no se generó texto.');
    const usage = await response.json();
    if (!Number.isSafeInteger(usage.totalTokens) || usage.totalTokens < 1) throw new Error('Conteo inválido para '+model.id);
    models.push({...model,priceSource:catalog[model.tier].priceSource,priceCheckedOn:catalog[model.tier].priceCheckedOn,totalTokens:usage.totalTokens});
  }
  console.log(JSON.stringify({state:'count-tokens-verified',timestamp:new Date().toISOString(),project,location,models},null,2));
}
