import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CPU_MODELS, createCPUSession, RUNTIME_URL } from '../ui/cpu-worker.mjs';
import { explainCPUError, renderCPU, selectCPU } from '../ui/cpu-llm.mjs';

function runtimeFixture({ inputTokens = 2, output = [99n,3n] }={}) {
  const calls = [];
  const tokenizer = Object.assign(async () => ({ input_ids:{dims:[1,inputTokens]} }), {
    apply_chat_template(chat,options){ calls.push({chat,options}); return 'input'; }, decode(ids){return ids.map(String).join(' ');}, eos_token_id:3,
  });
  const rt = {
    env:{backends:{onnx:{wasm:{}}}},
    AutoTokenizer:{async from_pretrained(repo,opts) {calls.push({repo,opts,type:'tokenizer'});return tokenizer;}},
    AutoModelForCausalLM:{async from_pretrained(repo,opts){calls.push({repo,opts,type:'model'});opts.progress_callback({status:'progress',file:'onnx/model_q4.onnx',loaded:3,total:3});
      return {async dispose(){calls.push({type:'dispose'});}, async generate(params){calls.push({params});params.streamer.options.callback_function('texto parcial');return {tolist:()=>[[...Array(inputTokens).fill(1n),...output]]};}};}},
    TextStreamer:class {constructor(_tokenizer,options){this.options=options;}},
  };
  return {calls,rt,run:createCPUSession(async()=>rt)};
}
test('CPU usa tres pesos q4 fijados por revisión y selección manual o adaptativa',()=>{
  assert.match(RUNTIME_URL,/@3\.7\.6/);
  const models=Object.values(CPU_MODELS);assert.equal(new Set(models.map(m=>m.repo)).size,3);
  for(const m of models) assert.match(m.revision,/^[a-f0-9]{40}$/);
  assert.equal(selectCPU('Define DNS.','adaptive').tier,'economy');
  assert.equal(selectCPU('Redacta un comunicado.','adaptive').tier,'standard');
  assert.equal(selectCPU('Compara dos alternativas y justifica la decisión.','adaptive').tier,'premium');
  assert.equal(selectCPU('Compara costos y justifica.','economy').tier,'economy');
});

test('CPU usa el tokenizer de chat, la salida generada y las opciones reales de WebAssembly',async()=>{
  const {rt,run,calls}=runtimeFixture(), messages=[];
  const result=await run({tier:'economy',prompt:'Hola'},data=>messages.push(data));
  assert.equal(result.answer,'99 3');
  assert.equal(result.inputTokens,2);assert.equal(result.outputTokens,2);assert.equal(result.costUsd,null);
  assert.equal(rt.env.backends.onnx.wasm.numThreads,1);
  assert.equal(rt.env.useBrowserCache,true);
  const model=calls.find(c=>c.type==='model');
  assert.equal(model.opts.dtype,'q4');assert.equal(model.opts.device,'wasm');
  assert.equal(model.opts.revision,CPU_MODELS.economy.revision);
  assert.equal(calls.find(c=>c.params).params.max_new_tokens,96);
  assert.deepEqual(calls.find(c=>c.chat).chat,[{role:'user',content:'Hola'}]);
  assert.equal(messages.some(m=>m.type==='partial'),true);
});
test('CPU reutiliza pesos y libera el modelo anterior al pasar a otro nivel',async()=>{
  const {run,calls}=runtimeFixture();const emit=()=>{};
  for(const tier of ['economy','economy','standard']) await run({tier,prompt:'Hola'},emit);
  assert.equal(calls.filter(c=>c.type==='model').length,2);
  assert.equal(calls.filter(c=>c.type==='dispose').length,1);
});
test('CPU detiene entradas demasiado largas y explica fallos de memoria o red',async()=>{
  const {run,calls}=runtimeFixture({inputTokens:769});
  await assert.rejects(run({tier:'economy',prompt:'hola'},()=>{}),/768 tokens/);
  assert.equal(calls.some(c=>c.params),false);
  await assert.rejects(run({tier:'no',prompt:'hola'},()=>{}),/modelo disponible/);
  assert.match(explainCPUError('out of memory'),/reservar memoria/);
  assert.match(explainCPUError('Failed to fetch'),/red/);
});

test('CPU requiere un clic, permite cancelar y descarta notificaciones tardías tras liberar la sesión', t => {
  const priorWorker = globalThis.Worker;
  let worker;
  globalThis.Worker = class {
    constructor() { worker = this; this.ended = false; }
    postMessage(value) { this.request = value; }
    terminate() { this.ended = true; }
  };
  t.after(() => { if (priorWorker) globalThis.Worker = priorWorker; else delete globalThis.Worker; });
  const element = () => Object.assign(new EventTarget(),{value:'',textContent:'',disabled:false,hidden:false});
  const selectors = ['form','[data-info]','[data-run]','[data-stop]','[data-status]','[data-answer]','[data-metrics]'];
  const controls = Object.fromEntries(selectors.map(name=>[name,element()]));
  controls.form.elements = {prompt:element(),tier:element()};
  const container = {querySelector: name=>controls[name]};
  const ui = renderCPU(container,{initialPrompt:'Define DNS.'});
  t.after(ui.destroy);
  assert.equal(worker,undefined);
  assert.match(controls['[data-run]'].textContent,/Descargar/);
  controls.form.dispatchEvent(new Event('submit',{cancelable:true}));
  assert.equal(worker.request.tier,'economy');
  assert.equal(controls['[data-stop]'].hidden,false);
  const requestId=worker.request.requestId;
  worker.onmessage({data:{requestId,type:'partial',text:'ejemplo'}});
  assert.equal(controls['[data-answer]'].textContent,'ejemplo');
  controls['[data-stop]'].dispatchEvent(new Event('click'));
  assert.equal(worker.ended,true);
  assert.equal(controls['[data-answer]'].textContent,'');
  worker.onmessage({data:{requestId,type:'partial',text:'tardío'}});
  assert.equal(controls['[data-answer]'].textContent,'');
});
