import {checkDeviceAnswer,validationMessage} from './lab-router.mjs';
import {classify} from '../core/engine.mjs';
import {DEVICE_MODELS,INPUT_LIMIT,OUTPUT_LIMIT} from './device-worker.mjs';

const labels = {economy:'Económico',standard:'Intermedio',premium:'Premium'};
const number = value => value.toLocaleString('es-PE', {maximumFractionDigits:1});
export async function deviceSupport({secure = globalThis.isSecureContext, gpu = globalThis.navigator?.gpu, worker = globalThis.Worker} = {}) {
  if (!secure) return {ok:false,message:'WebGPU requiere abrir el sitio mediante HTTPS o localhost.'};
  if (!gpu || !worker) return {ok:false,message:'Este navegador no expone WebGPU con Web Workers. Abre el sitio en un navegador compatible con aceleración gráfica.'};
  try {
    const adapter = await gpu.requestAdapter();
    if (!adapter) return {ok:false, message:'El navegador no encontró un adaptador WebGPU. Revisa la aceleración gráfica y los controladores de tu equipo.'};
    if (!adapter.features?.has('shader-f16')) return {ok:false,message:'Este adaptador no expone shader-f16, que requieren los tres modelos cuantizados del catálogo.'};
    return {ok:true,message:'WebGPU y shader-f16 disponibles.'};
  } catch { return {ok:false,message:'La política del navegador o el controlador impide acceder al adaptador WebGPU.'}; }
}

export function renderDevice(container,{initialPrompt='',options={},onRecord,onError}={}) {
  if (!document.querySelector('link[data-device-style]')) {
    const style = document.createElement('link');
    style.rel='stylesheet'; style.href=new URL('./browser-llm.css',import.meta.url).href; style.dataset.deviceStyle=''; document.head.append(style);
  }
  const root=document.createElement('section');root.className='device-lab';
  root.innerHTML='<div class="device-compose"><h2>Consulta en tu dispositivo</h2><p>El router selecciona un modelo Qwen. La descarga usa tu conexión y la generación utiliza la GPU de este equipo. La consulta se procesa en tu navegador.</p><label>Consulta<textarea rows="3" aria-describedby="gpu-length" placeholder="¿Qué es el jitter en una videollamada?"></textarea></label><p id="gpu-length" role="status" aria-live="polite"></p><label>Selección de modelo<select><option value="adaptive">Automática por complejidad</option><option value="economy">Económico · 0.5B</option><option value="standard">Intermedio · 1.5B</option><option value="premium">Premium · 3B</option></select></label><div class="device-route" data-route></div><p data-support role="status">Comprobando WebGPU…</p><div class="device-actions"><button type="button" data-load disabled>Descargar y preparar modelo</button><button type="button" data-generate disabled>Generar respuesta</button><button type="button" data-stop hidden>Cancelar y liberar GPU</button></div><div data-busy role="status" aria-live="polite"></div><progress hidden aria-label="Avance de preparación"></progress><div data-answer hidden><h3>Respuesta generada</h3><p data-result></p><p data-metrics></p></div></div><section class="device-catalog"><h2>Modelos locales</h2><p>Tamaños aproximados de sus repositorios y memoria GPU estimada por el catálogo de WebLLM. Se carga un modelo a la vez.</p><div class="device-scroll"><table><thead><tr><th>Nivel</th><th>Modelo</th><th>Datos</th><th>Memoria GPU</th></tr></thead><tbody></tbody></table></div><p>Los archivos pueden conservarse en la caché del navegador. Liberar la GPU detiene el motor y mantiene la caché. Puedes borrarla desde los datos del sitio en tu navegador.</p></section>';
  container.append(root);
  const $=s=>root.querySelector(s), text=$('textarea'), select=$('select'), load=$('[data-load]'), generate=$('[data-generate]'), stop=$('[data-stop]'), state=$('[data-busy]'), bar=$('progress');
  text.value=String(initialPrompt || '');select.value=options.strategy||'adaptive';
  const body=$('tbody');
  for (const [key,m] of Object.entries(DEVICE_MODELS)) {
    const row=body.insertRow();
    for(const value of [labels[key],m.name,number(m.downloadMB)+' MB',number(m.vramMB)+' MB'])row.insertCell().textContent=value;
  }
  let runtime=null, readyTier=null, mode='idle', support=false, timer=null, closed=false, activeRequest=null, attempt=null;
  const route=()=>text.value.length<=INPUT_LIMIT && text.value.trim()?classify(text.value,select.value,options):null;
  function refresh() {
    const decision=route(), m=decision && DEVICE_MODELS[decision.tier];
    const running=['loading','generating'].includes(mode);
    const tooLong = text.value.length > INPUT_LIMIT;
    text.setAttribute('aria-invalid',String(tooLong));
    $('#gpu-length').textContent = tooLong ? 'Tu consulta conserva sus '+number(text.value.length)+' caracteres. Acórtala a '+number(INPUT_LIMIT)+' para generar con GPU o cambia al modo CPU (hasta 4.000).' : '';
    text.disabled=select.disabled=running;
    $('[data-route]').textContent=m ? labels[decision.tier]+' · '+m.name+' · Complejidad '+decision.score+'/100. '+decision.reasons[0] : tooLong ? 'La selección de modelo queda pendiente de ajustar la longitud.' : 'Escribe una consulta para conocer la ruta.';
    if(decision?.balancedEvidence)$('[data-route]').textContent+=' Se aplicó el clasificador semántico calibrado.';
    load.disabled=!support||running||!m||readyTier===decision?.tier;
    load.textContent=m ? 'Autorizar descarga o lectura de caché · ≈ '+number(m.downloadMB)+' MB' : 'Autorizar carga del modelo';
    load.title='Incluye archivos adicionales del motor y del programa WebAssembly.';
    generate.disabled=!support||running||!m||readyTier!==decision?.tier;
    stop.hidden=!runtime;
    stop.textContent=running?'Cancelar y liberar GPU':'Liberar memoria GPU';
  }
  function closeWorker(message='') {
    clearTimeout(timer);timer=null;activeRequest=null;attempt=null;runtime?.terminate();runtime=null;readyTier=null;mode='idle';bar.hidden=true;
    state.textContent=message;refresh();
  }
  function failure(message,code='GPU_RUNTIME_ERROR') {
    if(!attempt)return;
    const operation=attempt;
    if(typeof onError==='function')onError({mode:'gpu',code,tier:operation.decision.tier,modelId:DEVICE_MODELS[operation.decision.tier].id,
      classifier:operation.decision.classifier,strategy:operation.decision.strategy,method:operation.method,durationMs:performance.now()-operation.started});
    closeWorker('No se completó la operación. '+message+' Revisa la conexión, el espacio disponible y la memoria GPU. Puedes reintentar la carga.');
  }
  function listen(event) {
    if(closed||event.target && event.target!==runtime)return;
    const data=event.data;
    if(data.kind==='progress'){
      if(data.progress===null)bar.removeAttribute('value'); else bar.value=data.progress;
      state.textContent='Preparando el modelo. '+data.text;return;
    }
    clearTimeout(timer);
    if(data.kind==='error'){failure(data.message);return;}
    if(data.kind==='ready'){
      readyTier=data.tier;mode='ready';attempt=null;bar.hidden=true;state.textContent='Modelo listo. Pulsa Generar respuesta.';
    }
    if(data.kind==='answer'){
      if(mode!=='generating'||!activeRequest||data.tier!==activeRequest.decision.tier)return;
      const {prompt,decision}=activeRequest;activeRequest=null;attempt=null;
      mode='ready';state.textContent='Generación terminada.';$('[data-answer]').hidden=false;
      $('[data-result]').textContent=data.answer+(data.partial?'\n\nSe alcanzó el límite de salida.':'');
      const details=[DEVICE_MODELS[data.tier].name,'Generación '+number(data.durationMs/1000)+' s'];
      if(data.inputTokens!==null)details.push(data.inputTokens+' tokens de entrada');
      if(data.outputTokens!==null)details.push(data.outputTokens+' tokens de salida');
      if(data.outputTokens>0 && data.durationMs>0)details.push(number(1000*data.outputTokens/data.durationMs)+' tokens de salida/s');
      $('[data-metrics]').textContent=details.join(' · ');
      const validation=checkDeviceAnswer(prompt,data.answer);
      if(validation)state.textContent+=' '+validationMessage(validation);
      if(typeof onRecord==='function') onRecord({prompt,result:{...decision,mode:'gpu',model:DEVICE_MODELS[data.tier].name,
        modelId:DEVICE_MODELS[data.tier].id,answer:data.answer,inputTokens:data.inputTokens,outputTokens:data.outputTokens,
        ...(validation?{validation}:{}),partial:data.partial,latencyMs:data.durationMs,costUsd:null,baselineUsd:null,savingsPct:null}});
    }
    refresh();
  }
  text.oninput=select.onchange=()=>{
    const selected=route();
    if(readyTier && selected?.tier !== readyTier)closeWorker('Ruta modificada. Se liberó el modelo anterior.');
    $('[data-answer]').hidden=true;refresh();
  };
  load.onclick=()=>{
    const selected=route();
    if(!support||!selected||load.disabled)return;
    closeWorker();attempt={decision:selected,method:'model-load',started:performance.now()};mode='loading';bar.hidden=false;bar.max=1;bar.removeAttribute('value');
    state.textContent='Preparando el motor y el modelo que autorizaste…';$('[data-answer]').hidden=true;
    try {
      runtime=new Worker(new URL('./device-worker.mjs',import.meta.url),{type:'module'});
      runtime.onmessage=listen;runtime.onerror=()=>failure('El motor local no pudo iniciarse.');
      timer=setTimeout(()=>failure('Se agotó el plazo de descarga de 15 minutos.','GPU_LOAD_TIMEOUT'),15*60*1000);
      runtime.postMessage({kind:'load',tier:selected.tier,consent:true});
    }catch(error){failure(String(error?.message||error));}
    refresh();
  };
  generate.onclick=()=>{
    if(generate.disabled||!runtime)return;
    activeRequest={prompt:text.value.trim(),decision:route()};attempt={decision:activeRequest.decision,method:'generation',started:performance.now()};
    mode='generating';state.textContent='Generando en la GPU de este dispositivo…';$('[data-answer]').hidden=true;
    timer=setTimeout(()=>failure('Se agotó el plazo de generación de 3 minutos.','GPU_GENERATION_TIMEOUT'),3*60*1000);
    runtime.postMessage({kind:'generate',tier:readyTier,prompt:text.value.trim()});refresh();
  };
  stop.onclick=()=>closeWorker('Motor detenido. Se liberó la sesión de GPU.');
  function dispose(){closed=true;closeWorker();window.removeEventListener('pagehide',dispose);}
  window.addEventListener('pagehide',dispose,{once:true});
  refresh();
  deviceSupport().then(value=>{
    if(closed)return;
    support=value.ok;$('[data-support]').textContent=value.message+(value.ok?' Elige cuándo autorizar la descarga.':' Puedes seleccionar CPU para generar en este equipo.');refresh();
  });
  return dispose;
}
