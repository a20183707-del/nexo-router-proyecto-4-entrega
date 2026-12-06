import {test} from "node:test";
import assert from "node:assert/strict";
import {classify} from "../core/engine.mjs";
import {embedSemanticText,semanticMatch} from "../core/semantic/router.mjs";
import {handleApi} from "../server/api.mjs";

test("El encoder preentrenado genera vectores normalizados y recupera una petición implícita",() => {
  const requested = "Un relato de ficción con una protagonista curiosa.";
  const embedded = embedSemanticText(requested);
  assert.equal(embedded.vector.length,48);
  assert.ok(Math.abs(Math.hypot(...embedded.vector)-1)<1e-6);
  const match = semanticMatch(requested);
  assert.equal(match.candidate,"generation");
  assert.ok(match.margin>0.1);
  assert.deepEqual(match,semanticMatch(requested));
  assert.equal(classify(requested).tier,"economy");
  const route=classify(requested,"adaptive",{classifier:"semantic"});
  assert.equal(route.semanticEvidence.applied,true);
  assert.equal(route.tier,"standard");
});

test("Vocabulario desconocido mantiene las reglas y la estrategia fija conserva su efecto",() => {
  const gibberish = "🚦 qzxqrpt nmfgwz";
  const result=classify(gibberish,"adaptive",{classifier:"semantic"});
  assert.equal(result.semanticEvidence.applied,false);
  assert.equal(result.semanticEvidence.coverage,0);
  assert.equal(result.semanticEvidence.candidate,null);
  assert.equal(result.tier,classify(gibberish).tier);
  const fixed = classify("Un relato de ficción con una protagonista curiosa.","premium",{classifier:"semantic"});
  assert.equal(fixed.queryType,"generation");
  assert.equal(fixed.tier,"premium");
});

test("La ruta HTTP admite embeddings en demo offline sin llamar a un proveedor",async () => {
  const request=new Request("https://local.test/api/route",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({mode:"demo", classifier:"semantic",prompt:"¿Qué quiere decir la palabra interfaz?"})});
  const response=await handleApi(request,{}, {log:()=>{},fetch:()=>{throw Error("Ningún acceso a red esperado");}});
  assert.equal(response.status,200);
  const result=await response.json();
  assert.equal(result.classifier,"semantic");
  assert.equal(result.tier,"economy");
  assert.equal(result.semanticEvidence.applied,true);
  assert.ok(result.semanticEvidence.model.includes("potion-multilingual"));
});
