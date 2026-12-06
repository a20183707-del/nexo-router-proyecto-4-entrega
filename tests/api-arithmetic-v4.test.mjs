import test from 'node:test';
import assert from 'node:assert/strict';
import {handleApi} from '../server/api.mjs';
const question='Escribe solamente el resultado en cifras: 7 más 4.';
function ask(body,scope) {
  return new Request('https://lab.example/api/ask',{method:'POST',headers:{'content-type':'application/json',...(scope&&{'x-nexo-cache-scope':scope})},body:JSON.stringify(body)});
}
test('automático calcula 7+4 sin inferencia y registra el método',async()=>{
  const response=await handleApi(ask({prompt:question}),{}, {log(){}});
  const row=await response.json();
  assert.equal(response.status,200);
  assert.equal(row.classifier,'balanced');
  assert.equal(row.method,'arithmetic');assert.equal(row.calculation.result,'11');
  assert.equal(row.providerCalls,0);assert.equal(row.mode,'calculation');
});
test('una salida equivocada o ambigua no se reutiliza; la primera salida correcta sí se puede recuperar',async()=>{
  const scope=crypto.randomUUID();
  const answers=['9','11 o 9','11'];
  const ollama={
    status:async()=>({models:[{tier:'economy',id:'tiny:cpu',installed:true,digest:'a'.repeat(64)}]}),
    generate:async(decision)=>({ok:true,data:{...decision,mode:'ollama',provider:'ollama',modelId:'tiny:cpu',
      answer:answers.shift() ?? assert.fail('Generación innecesaria'),inputTokens:10,outputTokens:2,partial:false,costUsd:null}})
  };
  const call=async()=>{const r=await handleApi(ask({prompt:question,mode:'ollama',strategy:'economy',cache:true},scope),{}, {log(){},ollama});
    assert.equal(r.status,200);return r.json();};
  const wrong=await call(),unknown=await call(),correct=await call(),repeat=await call();
  assert.deepEqual([wrong,unknown,correct,repeat].map(r=>[r.validation.status,r.cacheStatus,r.providerCalls]),
    [['incorrect','bypass',1],['unverified','bypass',1],['confirmed','miss',1],['confirmed','hit',0]]);
  assert.equal(repeat.answer,'11');assert.equal(repeat.originalUsage.requestId,correct.requestId);
  assert.equal(wrong.cacheReason,'unverified-arithmetic');
});
