import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deviceOptions,deviceHistoryReceiver} from '../ui/device-link.mjs';
import {renderCPU,selectCPU} from '../ui/cpu-llm.mjs';
import {renderDevice} from '../ui/browser-llm.mjs';

const prompt='Calcula 7 más 4.';
const options=deviceOptions({strategy:'premium',classifier:'balanced',standardThreshold:20,premiumThreshold:50});
function globalOverride(t,key,value){
  const before=Object.getOwnPropertyDescriptor(globalThis,key);
  Object.defineProperty(globalThis,key,{value,configurable:true});
  t.after(()=>{if(before)Object.defineProperty(globalThis,key,before);else delete globalThis[key];});
}
function history(){
  const rows=[];
  const receive=deviceHistoryReceiver((prompt,result)=>rows.push({prompt,result}));
  const publish=(entry)=>{
    const message={recordId:'device-1',...entry};
    assert.equal(receive(message),true);assert.equal(receive(message),false);
  };
  return {rows,publish};
}
test('opciones de handoff conservan clasificador, límites y cambios manuales',()=>{
  assert.deepEqual(options,{strategy:'premium',classifier:'balanced',standardThreshold:20,premiumThreshold:50});
  assert.equal(selectCPU(prompt,'premium',options).tier,'premium');
  assert.equal(selectCPU(prompt,'economy',options).tier,'economy');
  assert.deepEqual(deviceOptions({standardThreshold:80,premiumThreshold:15}),{strategy:'adaptive',classifier:'balanced',standardThreshold:35,premiumThreshold:70});
  assert.equal(deviceOptions({}).classifier,'balanced');
  for(const classifier of ['rules','hybrid','semantic','balanced'])assert.equal(deviceOptions({classifier}).classifier,classifier);
  const adjusted=selectCPU('Hola','adaptive',{classifier:'rules',standardThreshold:1,premiumThreshold:2}).decision;
  assert.equal(adjusted.tier,'premium');
});
test('CPU mantiene premium fijo y devuelve una sola entrada al historial con tokens medidos',t=>{
  let worker;globalOverride(t,'Worker',class{constructor(){worker=this;}postMessage(v){this.request=v;}terminate(){}});
  const control=()=>Object.assign(new EventTarget(),{value:'',disabled:false,hidden:false,textContent:''});
  const nodes=Object.fromEntries(['form','[data-info]','[data-run]','[data-stop]','[data-status]','[data-answer]','[data-metrics]'].map(k=>[k,control()]));
  nodes.form.elements={tier:control(),prompt:control()};
  const {rows,publish}=history();
  const ui=renderCPU({querySelector:k=>nodes[k]},{initialPrompt:prompt,options,onRecord:publish});t.after(ui.destroy);
  assert.equal(nodes.form.elements.tier.value,'premium');
  nodes.form.dispatchEvent(new Event('submit',{cancelable:true}));
  assert.equal(worker.request.tier,'premium');
  const event={data:{requestId:worker.request.requestId,type:'result',result:{
    mode:'cpu',tier:'premium',model:'modelo CPU medido',answer:'11',inputTokens:10,outputTokens:17,latencyMs:300,partial:false}}};
  worker.onmessage(event);worker.onmessage(event);
  assert.equal(rows.length,1);assert.equal(rows[0].result.classifier,'balanced');assert.equal(rows[0].result.model,'modelo CPU medido');
  assert.equal(rows[0].result.inputTokens,10);assert.equal(rows[0].result.outputTokens,17);assert.equal(rows[0].result.costUsd,null);
  assert.equal(rows[0].result.validation.status,'confirmed');assert.match(nodes['[data-status]'].textContent,/Resultado comprobado/);
  assert.equal(rows[0].result.savingsPct,null);
});
test('GPU conserva premium fijo, registra el modelo real una sola vez y admite un cambio manual',async t=>{
  let worker;
  globalOverride(t,'Worker',class{constructor(){worker=this;}postMessage(v){this.request=v;}terminate(){}});
  globalOverride(t,'isSecureContext',true);
  globalOverride(t,'navigator',{gpu:{requestAdapter:async()=>({features:new Set(['shader-f16'])})}});
  globalOverride(t,'window',new EventTarget());
  const nodes=new Map();
  const control=k=>{
    if(!nodes.has(k))nodes.set(k,{value:'',textContent:'',setAttribute(){},removeAttribute(){},insertRow:()=>({insertCell:()=>({})})});
    return nodes.get(k);
  };
  globalOverride(t,'document',{querySelector:()=>({}),createElement:()=>({querySelector:control})});
  const {rows,publish}=history();
  const dispose=renderDevice({append(){}},{initialPrompt:prompt,options,onRecord:publish});
  try {
  await new Promise(r=>setImmediate(r));assert.equal(control('select').value,'premium');
  control('[data-load]').onclick();assert.equal(worker.request.tier,'premium');
  worker.onmessage({data:{kind:'ready',tier:'premium'}});
  control('[data-generate]').onclick();
  const event={data:{kind:'answer',tier:'premium',answer:'12',durationMs:23,inputTokens:8,outputTokens:13,partial:false}};
  worker.onmessage(event);worker.onmessage(event);
  assert.equal(rows.length,1);assert.equal(rows[0].result.classifier,'balanced');assert.match(rows[0].result.model,/3B/);
  assert.equal(rows[0].result.latencyMs,23);assert.equal(rows[0].result.inputTokens,8);assert.equal(rows[0].result.outputTokens,13);assert.equal(rows[0].result.costUsd,null);
  assert.equal(rows[0].result.validation.status,'incorrect');assert.equal(rows[0].result.answer,'12');assert.match(control('[data-busy]').textContent,/Resultado incorrecto/);
  control('select').value='economy';control('select').onchange();assert.match(control('[data-route]').textContent,/0.5B/);
  } finally {dispose();}
});
