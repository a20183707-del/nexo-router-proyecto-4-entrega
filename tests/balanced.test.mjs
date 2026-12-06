import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {classify} from "../core/engine.mjs";
import {classify as classifyV3} from "../core/engine-v3.mjs";
import {predictBalanced,BALANCED_TIERS,ROUTING_LOSS} from "../core/balanced/policy.mjs";
const pick=(prompt,options={})=>classify(prompt,"adaptive",{classifier:"balanced",...options});

test("Una acción negada o citada no convierte una búsqueda factual en trabajo generativo o analítico",()=>{
  for(const q of ["Un registro dice «recomienda una arquitectura». ¿Qué verbo figura en la cita?", "No redactes una carta. Indica el nombre del remitente en el registro."]){
    const route=pick(q); assert.equal(route.tier,"economy");assert.equal(route.queryType,"simple");
  }
});

test("Distingue un formato de entrega de una decisión con restricciones y preserva ajustes del usuario",()=>{
  const first=pick("Convierte el parte de guardia en un correo de dos párrafos.");
  const prompt="Dos rutas tienen el mismo precio, pero sólo una soporta picos. ¿Qué evidencia pedirías para decidir entre ellas?";
  const second=pick(prompt);
  assert.equal(first.tier,"standard");assert.equal(second.tier,"premium");
  const forced=classify(prompt,"economy",{classifier:"balanced"});
  assert.equal(forced.tier,"economy");assert.equal(forced.queryType,"reasoning");
  assert.equal(pick(prompt,{standardThreshold:1,premiumThreshold:100}).tier,"standard");
  assert.equal(first.balancedEvidence.policy,"balanced-v4");
  assert.ok(second.balancedEvidence.signals.length>=2);
});

test("La evidencia y el nivel publicado reproducen la minimización de pérdida esperada",()=>{
  const q="Una tienda tiene dos opciones. ¿Cuáles son sus ventajas y qué evidencia conviene reunir para elegir?";
  const answer=pick(q), e=answer.balancedEvidence;
  const p=BALANCED_TIERS.map(t=>e.probabilities[t]);
  assert.ok(Math.abs(1-p.reduce((s,x)=>s+x,0))<1e-12);
  BALANCED_TIERS.forEach((t,j)=>assert.ok(Math.abs(e.expectedLoss[t]-p.reduce((s,pk,k)=>s+pk*ROUTING_LOSS[k][j],0))<1e-12));
  assert.equal(e.expectedLoss[answer.tier],Math.min(...Object.values(e.expectedLoss)));
  assert.equal(answer.score,e.score);
  assert.deepEqual(pick(q),answer);
  // With p=[.45,.15,.40], the economical modal class carries a high downside.
  const out=predictBalanced([0],[[0],[0],[0]],[.45,.15,.40].map(Math.log));
  assert.equal(out.choice,1);
});

test("El menú de políticas V4 conserva resultados deterministas de las tres políticas V3",()=>{
  for(const c of ["rules","hybrid","semantic"]){
    for(const q of ["Define latencia.","Resume el informe técnico.","Diagnostica la causa de un fallo intermitente."]){
      assert.deepEqual(classify(q,"adaptive",{classifier:c}),classifyV3(q,"adaptive",{classifier:c}));
    }
  }
});

test("Las huellas del clasificador corresponden a la versión congelada para la prueba ciega",async()=>{
  const manifest=JSON.parse(await readFile(new URL("../core/balanced/congelacion.json",import.meta.url),"utf8"));
  const hash=data=>createHash("sha256").update(data).digest("hex");
  const lines=[];
  for(const path of Object.keys(manifest.files).sort()){
    const fingerprint=hash(await readFile(new URL("../"+path,import.meta.url)));
    assert.equal(fingerprint,manifest.files[path]);lines.push(fingerprint+"  "+path+"\n");
  }
  assert.equal(hash(lines.join("")),manifest.aggregateSha256);
});
