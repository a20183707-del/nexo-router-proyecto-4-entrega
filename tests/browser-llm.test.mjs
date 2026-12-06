import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDeviceRunner, DEVICE_MODELS, OUTPUT_LIMIT} from '../ui/device-worker.mjs';
import {deviceSupport,renderDevice} from '../ui/browser-llm.mjs';

test('WebGPU precisa contexto seguro, adaptador y precisión fp16', async ()=>{
  const fakeWorker=class {};
  const opts=has=>({secure:true,worker:fakeWorker,gpu:{requestAdapter:async()=>({features:new Set(has?['shader-f16']:[])})}});
  assert.equal((await deviceSupport(opts(true))).ok,true);
  assert.equal((await deviceSupport(opts(false))).ok,false);
  assert.equal((await deviceSupport({...opts(true),secure:false})).ok,false);
  assert.equal((await deviceSupport({...opts(true),gpu:{requestAdapter:async()=>null}})).ok,false);
});

test('se carga únicamente con confirmación y genera con el modelo autorizado',async()=>{
  const sent=[], loaded=[], completions=[];
  let imports=0, unloads=0;
  class Engine {
    constructor(options) { this.options=options; this.chat={completions:{create:async payload=>{
      completions.push(payload);return {choices:[{message:{content:'Respuesta de prueba'},finish_reason:'stop'}],usage:{prompt_tokens:12,completion_tokens:5}};
    }}};}
    async reload(id){loaded.push(id);assert.equal(this.options.appConfig.model_list.length,1); this.options.initProgressCallback({progress:.5,text:'Descargando'});}
    async unload(){unloads++;}
  }
  const run=createDeviceRunner({loadRuntime:async()=>{imports++;return {MLCEngine:Engine};},send:x=>sent.push(x)});
  await run({kind:'load',tier:'economy'});
  assert.equal(imports,0);assert.equal(sent.at(-1).kind,'error');
  await run({kind:'load',tier:'economy',consent:true});
  assert.equal(loaded[0],DEVICE_MODELS.economy.id);assert.equal(sent.at(-1).kind,'ready');
  await run({kind:'generate',tier:'premium',prompt:'Hola.'});assert.equal(sent.at(-1).kind,'error');
  await run({kind:'generate',tier:'economy',prompt:'Mensaje de prueba.'});
  assert.equal(completions[0].max_tokens,OUTPUT_LIMIT);
  assert.equal(completions[0].messages.at(-1).content,'Mensaje de prueba.');
  assert.equal(sent.at(-1).answer,'Respuesta de prueba');assert.equal(sent.at(-1).outputTokens,5);
  await run({kind:'load',tier:'standard',consent:true});assert.equal(unloads,1);
  await run({kind:'generate',tier:'standard',prompt:'a'.repeat(2001)});assert.equal(sent.at(-1).kind,'error');
});

test('reporta fallo de descarga y no simula una respuesta',async()=>{
  const sent=[];const run=createDeviceRunner({loadRuntime:async()=>{throw Error('Red inaccesible');},send:x=>sent.push(x)});
  await run({kind:'load',tier:'premium',consent:true});assert.equal(sent[0].message,'Red inaccesible');
  await run({kind:'generate',tier:'premium',prompt:'Hola'});assert.equal(sent[1].kind,'error');
  assert.ok(sent.every(x=>x.answer===undefined));
});

test('fallo en generación o conteos ausentes preservan evidencia real',async()=>{
  let pass=false;const sent=[];
  class Engine {constructor(){this.chat={completions:{create:async()=>{if(!pass)throw Error('GPU perdida');return {choices:[{message:{content:'OK'},finish_reason:'length'}]};}}};}async reload(){}}
  const run=createDeviceRunner({loadRuntime:async()=>({MLCEngine:Engine}),send:x=>sent.push(x)});
  await run({kind:'load',tier:'premium',consent:true});await run({kind:'generate',tier:'premium',prompt:'Hola'});
  assert.equal(sent.at(-1).message,'GPU perdida');pass=true;await run({kind:'generate',tier:'premium',prompt:'Hola'});
  assert.equal(sent.at(-1).partial,true);assert.equal(sent.at(-1).outputTokens,null);assert.equal(sent.at(-1).inputTokens,null);
});

test('GPU conserva íntegra una consulta recibida de CPU e impide ejecutarla hasta acortarla', async t=>{
  const originalDocument=globalThis.document, originalWindow=globalThis.window;
  t.after(()=>{
    if(originalDocument)globalThis.document=originalDocument;else delete globalThis.document;
    if(originalWindow)globalThis.window=originalWindow;else delete globalThis.window;
  });
  const controls=new Map();
  function control(key){
    if(!controls.has(key)){
      const node={value:key==='select'?'adaptive':'',textContent:'',attrs:{},setAttribute(k,v){this.attrs[k]=v;}};
      if(key==='tbody')node.insertRow=()=>({insertCell:()=>({})});
      controls.set(key,node);
    }
    return controls.get(key);
  }
  const root={querySelector:control};
  globalThis.document={querySelector:()=>({}),createElement:()=>root};
  globalThis.window=new EventTarget();
  const prompt='x'.repeat(2500)+' FIN';
  const dispose=renderDevice({append(){}},{initialPrompt:prompt});
  try{
    await Promise.resolve();
    assert.equal(control('textarea').value,prompt);
    assert.match(control('#gpu-length').textContent,/Acórtala/);
    assert.equal(control('textarea').attrs['aria-invalid'],'true');
    assert.equal(control('[data-generate]').disabled,true);
    assert.equal(control('[data-load]').disabled,true);
    control('textarea').value='Define DNS.';
    control('textarea').oninput();
    assert.equal(control('#gpu-length').textContent,'');
    assert.equal(control('textarea').attrs['aria-invalid'],'false');
    assert.match(control('[data-route]').textContent,/Qwen/);
  }finally{dispose();}
});
