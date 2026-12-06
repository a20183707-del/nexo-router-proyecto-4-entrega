// Models and revisions correspond to published ONNX q4 weights.
export const CPU_MODELS = Object.freeze({
  economy: {name:'SmolLM2 135M Instruct',repo:'HuggingFaceTB/SmolLM2-135M-Instruct',revision:'a91318be21aeaf0879874faa161dcb40c68847e9',sizeMB:182},
  standard: {name:'Qwen2.5 0.5B Instruct',repo:'onnx-community/Qwen2.5-0.5B-Instruct',revision:'516c8d04add8a80c5228f32102b57953b8d421a9',sizeMB:786},
  premium: {name:'Qwen2.5 1.5B Instruct',repo:'onnx-community/Qwen2.5-1.5B-Instruct',revision:'9f9c976052bfb08a20793f0c3013563dc095c966',sizeMB:1790},
});
export const RUNTIME_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.6/dist/transformers.min.js';
const MAX_INPUT_TOKENS = 768;
const MAX_OUTPUT_TOKENS = 96;

export function createCPUSession(loadRuntime = () => import(RUNTIME_URL)) {
  let runtime, tokenizer, model, activeTier, busy = false;
  return async function run({tier,prompt}, emit) {
    if (busy) throw new Error('Hay otra generación en curso.');
    if (!Object.hasOwn(CPU_MODELS,tier) || typeof prompt !== 'string' || !prompt.trim() || prompt.length > 4000) {
      throw new Error('Escribe una consulta de hasta 4 000 caracteres y elige un modelo disponible.');
    }
    busy = true;
    try {
      if (!runtime) {
        emit({type:'phase',phase:'runtime'});
        runtime = await loadRuntime();
        runtime.env.allowLocalModels = false;
        runtime.env.allowRemoteModels = true;
        runtime.env.useBrowserCache = true;
        runtime.env.backends.onnx.wasm.numThreads = 1;
        runtime.env.backends.onnx.wasm.proxy = false;
      }
      const info = CPU_MODELS[tier];
      const start = performance.now();
      if (activeTier !== tier) {
        activeTier = undefined;
        const old = model;
        model = undefined;
        await old?.dispose();
        emit({type:'phase',phase:'loading'});
        const options = { revision:info.revision, progress_callback(event) {
          if (event.status === 'progress') emit({type:'download', file:event.file, loaded:event.loaded, total:event.total});
        } };
        tokenizer = await runtime.AutoTokenizer.from_pretrained(info.repo,options);
        model = await runtime.AutoModelForCausalLM.from_pretrained(info.repo,{...options,device:'wasm',dtype:'q4'});
        activeTier = tier;
      }
      emit({type:'ready',tier});
      const text = tokenizer.apply_chat_template([{role:'user',content:prompt.trim()}],{tokenize:false,add_generation_prompt:true});
      const inputs = await tokenizer(text,{add_special_tokens:false});
      const inputTokens = inputs.input_ids.dims.at(-1);
      if (!Number.isSafeInteger(inputTokens) || inputTokens < 1 || inputTokens > MAX_INPUT_TOKENS) throw new Error('La consulta supera 768 tokens de contexto. Acórtala y vuelve a generar.');
      const generationStart = performance.now();
      emit({type:'phase',phase:'generating'});
      const streamer = new runtime.TextStreamer(tokenizer,{skip_prompt:true,skip_special_tokens:true,callback_function:chunk=>emit({type:'partial',text:chunk})});
      const output = await model.generate({...inputs,max_new_tokens:MAX_OUTPUT_TOKENS,do_sample:false,streamer});
      const sequence = output.tolist()[0];
      const generated = sequence.slice(inputTokens);
      const answer = tokenizer.decode(generated,{skip_special_tokens:true}).trim();
      if (!answer) throw new Error('El modelo terminó sin generar texto visible. Prueba otra consulta.');
      const now = performance.now();
      const eosIds = [model.generation_config?.eos_token_id, model.config?.eos_token_id, tokenizer.eos_token_id].flat(Infinity).filter(v=>v!=null).map(String);
      return {mode:'cpu',provider:'transformers.js',tier,model:info.name,modelId:info.repo,answer,inputTokens,outputTokens:generated.length,
        tokenSource:'tokenizer',costUsd:null,savingsUsd:null,savingsPct:null,baselineUsd:null,
        partial:generated.length>=MAX_OUTPUT_TOKENS && !eosIds.includes(String(generated.at(-1))),
        latencyMs:now-start,generationMs:now-generationStart};
    } finally { busy = false; }
  };
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  const run = createCPUSession();
  self.onmessage = async event => {
    const {requestId,tier,prompt} = event.data;
    const send = data => self.postMessage({requestId,...data});
    try { send({type:'result',result:await run({tier,prompt},send)}); }
    catch(error) { send({type:'error',message:error?.message || 'El motor no pudo completar la generación.'}); }
  };
}
