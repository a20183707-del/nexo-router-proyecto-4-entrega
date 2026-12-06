import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {verifyCacheRows} from '../scripts/check-cache.mjs';

const answer=(requestId,scope,text,classification,cacheStatus)=>({
  requestId,scope,mode:'ollama',answer:text,validation:{status:classification,expected:'11',observed:classification==='unverified'?null:text},
  cacheStatus,partial:false,providerCalls:1,inputTokens:21,outputTokens:2,...(cacheStatus==='bypass'?{cacheReason:'unverified-arithmetic'}:{})
});
test('El protocolo admite una respuesta incorrecta, una confirmada, su hit y un bypass ambiguo de otra sesión',()=>{
  const wrong=answer('1','A','9','incorrect','bypass'), good=answer('2','A','11','confirmed','miss');
  const hit={...good,requestId:'3',cacheStatus:'hit',providerCalls:0,inputTokens:0,outputTokens:0,originalUsage:{requestId:'2',inputTokens:21,outputTokens:2}};
  const ambiguous=answer('4','B','11 o 12','unverified','bypass');
  assert.deepEqual(verifyCacheRows([wrong,good,hit,ambiguous],'11'),{requests:4,generations:3,hits:1,misses:1,bypasses:2,wrongBypasses:1,ambiguousBypasses:1,scopeBGenerated:true});
  assert.throws(()=>verifyCacheRows([wrong,good,{...hit,originalUsage:{...hit.originalUsage,requestId:'1'}},ambiguous],'11'));
});
test('El plan mantiene la ayuda histórica sin acceso de red',()=>{
  const output=execFileSync(process.execPath,['scripts/check-cache.mjs','--plan'],{encoding:'utf8'});
  assert.equal(output.trim(),'Prueba local: node scripts/check-cache.mjs --execute http://127.0.0.1:8080 evidencia.json');
});
