import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const prompt = 'Escribe solamente el resultado en cifras: 7 más 4.';

// Validate the observed sequence without presuming a particular stochastic model answer.
export function verifyCacheRows(rows, expected) {
  assert.deepEqual(rows.map(row=>row.scope), ['A','A','A','B']);
  const confirmed = new Map();
  for (const row of rows) {
    assert.equal(row.mode,'ollama');
    assert.equal(row.validation?.expected,expected);
    if (row.cacheStatus === 'hit') {
      const saved = confirmed.get(row.scope);
      assert.ok(saved,'Un hit requiere una generación confirmada en la misma sesión.');
      assert.equal(row.validation.status,'confirmed');
      assert.equal(row.answer,saved.answer);
      assert.equal(row.originalUsage?.requestId,saved.requestId);
      assert.equal(row.originalUsage?.inputTokens,saved.inputTokens);
      assert.equal(row.originalUsage?.outputTokens,saved.outputTokens);
      assert.deepEqual([row.providerCalls,row.inputTokens,row.outputTokens],[0,0,0]);
    } else {
      assert.equal(confirmed.has(row.scope),false,'La respuesta confirmada previa debió reutilizarse.');
      assert.equal(row.providerCalls,1);
      assert.ok(Number.isInteger(row.inputTokens) && row.inputTokens>0);
      assert.ok(Number.isInteger(row.outputTokens) && row.outputTokens>0);
      if (row.validation.status === 'confirmed') {
        assert.equal(row.validation.observed,expected);
        assert.equal(row.cacheStatus,'miss');
        if (!row.partial && row.answer.length<=20000) confirmed.set(row.scope,row);
      } else {
        assert.ok(['incorrect','unverified'].includes(row.validation.status));
        assert.equal(row.cacheStatus,'bypass');
        assert.equal(row.cacheReason,'unverified-arithmetic');
      }
    }
  }
  assert.equal(rows.at(-1).providerCalls,1,'B debe generar aunque A conserve una respuesta correcta.');
  return {
    requests:rows.length,generations:rows.reduce((sum,row)=>sum+row.providerCalls,0),
    hits:rows.filter(r=>r.cacheStatus==='hit').length,misses:rows.filter(r=>r.cacheStatus==='miss').length,
    bypasses:rows.filter(r=>r.cacheStatus==='bypass').length,
    wrongBypasses:rows.filter(r=>r.cacheStatus==='bypass'&&r.validation.status==='incorrect').length,
    ambiguousBypasses:rows.filter(r=>r.cacheStatus==='bypass'&&r.validation.status==='unverified').length,
    scopeBGenerated:true
  };
}

async function checkCache(address) {
  const url = new URL(address);
  assert.ok(url.protocol==='http:' && url.hostname==='127.0.0.1' && !url.username && !url.password);
  function fetchLocal(path,init={}) {
    return fetch(url.origin+path,{...init,redirect:'error',signal:AbortSignal.timeout(130000)});
  }
  const status = await (await fetchLocal('/api/status')).json();
  const model=status.ollama?.models.find(m=>m.tier==='standard' && m.installed && m.digest);
  assert.ok(model,'La prueba requiere un modelo estándar de Ollama instalado en loopback y su digest.');
  const timestamp=new Date().toISOString();
  async function call(body,scope) {
    const start=performance.now();
    const response=await fetchLocal('/api/ask',{method:'POST',headers:{'content-type':'application/json',...(scope?{'x-nexo-cache-scope':scope}:{})},body:JSON.stringify(body)});
    assert.equal(response.status,200);
    const data=await response.json();
    return {data,clientMs:+(performance.now()-start).toFixed(2)};
  }
  const {data:local,clientMs}=await call({prompt});
  assert.equal(local.mode,'calculation');
  assert.equal(local.method,'arithmetic');
  assert.equal(local.calculation.result,'11');
  assert.equal(local.providerCalls,0);
  const deterministic={path:'/api/ask',mode:local.mode,method:local.method,answer:local.answer,calculation:local.calculation,providerCalls:local.providerCalls,
    requestId:local.requestId,inputTokens:local.inputTokens,outputTokens:local.outputTokens,clientMs};
  const scopes={A:crypto.randomUUID(),B:crypto.randomUUID()}, rows=[];
  for(const scope of ['A','A','A','B']){
    const {data,clientMs}=await call({mode:'ollama',strategy:'standard',cache:true,prompt},scopes[scope]);
    rows.push({requestId:data.requestId,scope,mode:data.mode,modelId:data.modelId,cacheStatus:data.cacheStatus,
      cacheReason:data.cacheReason??null,providerCalls:data.providerCalls,inputTokens:data.inputTokens,outputTokens:data.outputTokens,
      originalUsage:data.originalUsage??null,answer:data.answer,partial:data.partial??false,validation:data.validation,
      clientMs,costUsd:data.costUsd,billedUsd:data.billedUsd??null});
  }
  const summary=verifyCacheRows(rows,local.calculation.result);
  return {version:4,timestamp,completedAtUtc:new Date().toISOString(),provider:'ollama',model:model.id,digest:model.digest,prompt,deterministic,summary,rows,
    scope:'Una resolución aritmética automática y cuatro peticiones Ollama explícitas (A, A, A, B). Ámbitos independientes en el mismo proceso. Se presentan todas las salidas observadas; la mezcla de aciertos y errores puede variar al repetir.'};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [flag,address,output]=process.argv.slice(2);
  if(flag!=='--execute')console.log('Prueba local: node scripts/check-cache.mjs --execute http://127.0.0.1:8080 evidencia.json');
  else{
    const report=await checkCache(address);
    if(output)await writeFile(output,JSON.stringify(report,null,2)+'\n');
    else console.log(JSON.stringify(report,null,2));
  }
}
