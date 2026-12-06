export const RUNTIME_URL = 'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/lib/index.js';
const binaryBase = 'https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/146ed9cd4b4062e967b017fd2291f7106b50599f/web-llm-models/v0_2_87/base/';
function record(size, displaySize, downloadMB, vramMB, revision, wasmName) {
  const id = 'Qwen2.5-' + size + '-Instruct-q4f16_1-MLC';
  return Object.freeze({id, name: 'Qwen2.5 Instruct · ' + displaySize, downloadMB, vramMB, revision,
    model: 'https://huggingface.co/mlc-ai/' + id + '/resolve/' + revision + '/', model_lib: binaryBase + wasmName + '_cs1k-webgpu.wasm'});
}
export const DEVICE_MODELS = Object.freeze({
  economy: record('0.5B','0.5B',290,945,'32ff081fe7e4dfe4ffb167b94c66fdf11e02b8ad','Qwen2-0.5B-Instruct-q4f16_1'),
  standard: record('1.5B','1.5B',880,1630,'9bd564b064631febf14deadcac492efb761d60c3','Qwen2-1.5B-Instruct-q4f16_1'),
  premium: record('3B','3B',1750,2505,'7690aaaa46df36b1be0fe93b9c9abac0497eff6c','Qwen2.5-3B-Instruct-q4f16_1'),
});
export const INPUT_LIMIT = 2000;
export const OUTPUT_LIMIT = 256;

export function createDeviceRunner({loadRuntime = () => import(RUNTIME_URL), send = value => self.postMessage(value)} = {}) {
  let engine = null;
  let activeTier = null;
  let busy = false;
  return async function handle(data) {
    if (busy) { send({kind: 'error', message:'Una operación ya está en curso.'}); return; }
    busy = true;
    try {
      if (data?.kind === 'load') {
        if (!Object.hasOwn(DEVICE_MODELS, data.tier) || data.consent !== true) throw Error('Se requiere confirmar la descarga del modelo seleccionado.');
        const model = DEVICE_MODELS[data.tier];
        if (engine) await engine.unload();
        engine = null;
        activeTier = null;
        const {MLCEngine} = await loadRuntime();
        const progress = ({progress, text}) => send({kind:'progress', progress: Number.isFinite(progress) ? Math.max(0,Math.min(1,progress)) : null, text: String(text || '').slice(0,240)});
        engine = new MLCEngine({logLevel:'WARN', initProgressCallback:progress, appConfig:{model_list:[
          {model_id:model.id, model:model.model, model_lib:model.model_lib, overrides:{context_window_size:4096}}
        ]}});
        await engine.reload(model.id);
        activeTier = data.tier;
        send({kind:'ready', tier:activeTier});
      } else if (data?.kind === 'generate') {
        const prompt = typeof data.prompt === 'string' ? data.prompt.trim() : '';
        if (!engine || data.tier !== activeTier) throw Error('Primero prepara el modelo correspondiente a la consulta.');
        if (!prompt || prompt.length > INPUT_LIMIT) throw Error('La consulta admite entre 1 y 2.000 caracteres.');
        const start = performance.now();
        const result = await engine.chat.completions.create({messages:[
          {role:'system',content:'Responde en español, directamente a la consulta. Si faltan datos, indícalo.'},
          {role:'user',content:prompt}
        ], model: DEVICE_MODELS[activeTier].id, max_tokens:OUTPUT_LIMIT, temperature:0.3});
        const answer = result.choices?.[0]?.message?.content?.trim();
        if (!answer) throw Error('El motor terminó sin devolver texto.');
        const tokenCount = key => Number.isSafeInteger(result.usage?.[key]) && result.usage[key]>=0 ? result.usage[key] : null;
        send({kind:'answer', tier:activeTier, answer, durationMs:performance.now()-start,
          inputTokens:tokenCount('prompt_tokens'), outputTokens:tokenCount('completion_tokens'), partial:result.choices[0].finish_reason==='length'});
      } else throw Error('Operación de inferencia desconocida.');
    } catch (error) {
      send({kind:'error',message:String(error?.message || error).slice(0,330)});
    } finally { busy=false; }
  };
}
if (typeof DedicatedWorkerGlobalScope !== 'undefined' && globalThis instanceof DedicatedWorkerGlobalScope) {
  const handle = createDeviceRunner();
  self.onmessage = event => { void handle(event.data); };
}
