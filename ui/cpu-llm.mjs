import { checkDeviceAnswer, validationMessage } from './lab-router.mjs';
import { classify } from '../core/engine.mjs';
import { CPU_MODELS } from './cpu-worker.mjs';

const labels = { economy:'Económico', standard:'Intermedio', premium:'Premium' };
const loadedKey = tier => 'nexo.cpu.loaded.' + CPU_MODELS[tier].revision;
const formatSize = model => model.sizeMB >= 1000 ? (model.sizeMB / 1000).toLocaleString('es-PE') + ' GB' : model.sizeMB + ' MB';
export function selectCPU(prompt, strategy='adaptive', options={}) {
  const decision = classify(prompt.trim() || 'hola',strategy,options);
  return {decision,tier:decision.tier};
}
export function explainCPUError(message) {
  const text = String(message || '');
  if (/out.of.memory|allocation|memory access|allocate|Array buffer|bad_alloc|memory limit|session constructor|RangeError/i.test(text))
    return 'El navegador no pudo reservar memoria. Elige el nivel económico, cierra otras pestañas y vuelve a intentarlo.';
  if (/fetch|http|network|module|dynamically imported|404|403|content security|failed to load/i.test(text))
    return 'No se pudo cargar el motor o los pesos desde la red. Comprueba tu conexión y vuelve a intentarlo.';
  if (/Wasm|WebAssembly|SIMD|backend|kernel/i.test(text))
    return 'El navegador no pudo ejecutar el modelo con WebAssembly. Actualiza el navegador o prueba otro modelo.';
  if (/768 tokens|sin generar texto|hasta 4 000/.test(text)) return text;
  return 'El motor de inferencia se interrumpió. Puedes reintentarlo con el nivel económico.';
}

export function renderCPU(container, { initialPrompt = '', options = {}, onRecord, onError } = {}) {
  container.innerHTML = `<section class="panel cpu-panel" aria-label="Inferencia en CPU">
    <div class="panel-head"><h2>Generar con el procesador</h2></div>
    <p>El navegador ejecuta el modelo. Tu consulta permanece en este equipo.</p>
    <form><label class="field-head">Consulta</label><textarea class="ask" name="prompt" maxlength="4000" rows="4" required aria-label="Consulta para el modelo CPU" placeholder="Escribe una pregunta para el modelo"></textarea>
    <label class="field-head">Selección del modelo<select name="tier"><option value="adaptive">Automática según la consulta</option><option value="economy">Económico · SmolLM2 135M</option><option value="standard">Intermedio · Qwen2.5 0.5B</option><option value="premium">Premium · Qwen2.5 1.5B</option></select></label>
    <p data-info></p><div class="options"><button class="primary" type="submit" data-run>Descargar y responder</button><button type="button" data-stop hidden>Cancelar</button></div></form>
    <p role="status" aria-live="polite" data-status></p><div class="answer-text" data-answer></div><p data-metrics></p></section>`;
  const $ = selector => container.querySelector(selector);
  const form = $('form'), input = form.elements.prompt, strategy = form.elements.tier, info = $('[data-info]'), run = $('[data-run]'), stop = $('[data-stop]'), status = $('[data-status]'), answer = $('[data-answer]'), metrics = $('[data-metrics]');
  input.value = typeof initialPrompt === 'string' ? initialPrompt : '';
  const limited = Number(globalThis.navigator?.deviceMemory) > 0 && globalThis.navigator.deviceMemory <= 4;
  strategy.value = options.strategy || (limited ? 'economy' : 'adaptive');
  let worker, active = false, requestId = 0, loadedTier, lastPct = '', disposed = false, timer, attempt;
  const supported = typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined';
  function describe() {
    const {tier,decision} = selectCPU(input.value,strategy.value,options);
    const model = CPU_MODELS[tier];
    let previouslyLoaded = false;
    try { previouslyLoaded = localStorage.getItem(loadedKey(tier)) === '1'; } catch {}
    info.textContent = labels[tier] + ' · ' + model.name + '. Pesos de ' + formatSize(model) + ', más motor y tokenizador. ' +
      (limited && tier!=='economy' ? 'Este dispositivo informa poca memoria. El nivel económico requiere menos recursos.' :
       previouslyLoaded ? 'El navegador intentará reutilizar los archivos que conserve en caché.' : 'Al continuar autorizas la descarga de este modelo.');
    if(decision.balancedEvidence)info.textContent+=' Se aplicó el clasificador semántico calibrado.';
    run.textContent = (loadedTier === tier ? 'Responder' : previouslyLoaded ? 'Cargar y responder' : 'Descargar y responder') + ' con CPU';
    run.disabled = active || !supported || !input.value.trim();
  }
  function end() {
    clearTimeout(timer);
    active = false; stop.hidden = true; input.disabled = false; strategy.disabled = false;
    describe();
  }
  function release() { if (worker) worker.terminate(); worker = undefined; loadedTier = undefined; }
  function finishError(text,code='CPU_INFERENCE_ERROR') {
    if (!active) return;
    const operation=attempt;attempt=null;
    release();status.textContent=text;end();
    if(operation && typeof onError==='function')onError({mode:'cpu',code,tier:operation.tier,modelId:CPU_MODELS[operation.tier].repo,
      classifier:operation.decision.classifier,strategy:operation.decision.strategy,method:'generation',durationMs:performance.now()-operation.started});
  }
  function deadline() {
    clearTimeout(timer);
    // Long downloads can continue while progress events arrive. A stalled worker can be restarted.
    timer = setTimeout(() => finishError('El motor dejó de responder. Prueba nuevamente con el nivel económico.','CPU_TIMEOUT'), 240000);
  }
  const submit = event => {
    event.preventDefault();
    if (active || !supported || !input.value.trim()) return;
    const prompt = input.value.trim(), { tier, decision } = selectCPU(prompt,strategy.value,options);
    attempt={tier,decision,started:performance.now()};
    active = true; run.disabled = true; stop.hidden = false; input.disabled = true; strategy.disabled = true;
    answer.textContent = ''; metrics.textContent = ''; status.textContent = 'Iniciando el motor de inferencia…'; lastPct = ''; deadline();
    const id = ++requestId;
    if (worker && loadedTier !== tier) release();
    try {
      if (!worker) worker = new Worker(new URL('./cpu-worker.mjs',import.meta.url),{type:'module'});
      worker.onmessage = ({data}) => {
        if (disposed || !active || data.requestId !== id) return;
        deadline();
        if (data.type === 'phase') {
          status.textContent = {runtime:'Cargando Transformers.js y WebAssembly…',loading:'Abriendo el modelo y su tokenizador…',generating:'Generando en la CPU de este equipo…'}[data.phase];
        } else if (data.type === 'download') {
          const pct = data.total ? Math.min(100,Math.floor(data.loaded * 100 / data.total)) : null;
          const label = (data.file || 'Modelo') + ' · ' + (pct === null ? 'descargando' : pct + ' %');
          if (label !== lastPct) status.textContent = label;
          lastPct = label;
        } else if (data.type === 'ready') {
          loadedTier = tier;
          try { localStorage.setItem(loadedKey(tier),'1'); } catch {}
        } else if (data.type === 'partial') answer.textContent += data.text;
        else if (data.type === 'result') {
          const r = data.result;attempt=null;
          answer.textContent = r.answer;
          metrics.textContent = r.model + ' · ' + r.inputTokens + ' tokens de entrada · ' + r.outputTokens + ' tokens generados · ' + (r.generationMs / 1000).toLocaleString('es-PE',{maximumFractionDigits:1}) + ' s de generación.';
          status.textContent = r.partial ? 'Respuesta finalizada en el límite de 96 tokens.' : 'Respuesta generada en este equipo.';
          const validation=checkDeviceAnswer(prompt,r.answer);
          if(validation)status.textContent+=' '+validationMessage(validation);
          end();
          if (typeof onRecord === 'function') onRecord({ prompt, result:{...decision,...r,...(validation?{validation}:{}),strategy:strategy.value} });
        } else if (data.type === 'error') finishError(explainCPUError(data.message));
      };
      worker.onerror = () => { if (!disposed && active) finishError('El proceso del modelo se cerró. Elige el nivel económico y vuelve a intentarlo.'); };
      worker.postMessage({requestId:id,tier,prompt});
    } catch(error) { finishError(explainCPUError(error.message)); }
  };
  function cancel() { attempt=null;++requestId; release(); answer.textContent = ''; metrics.textContent = ''; status.textContent = 'Ejecución cancelada.'; end(); }
  form.addEventListener('submit',submit); stop.addEventListener('click',cancel); input.addEventListener('input',describe); strategy.addEventListener('change',describe);
  if (!supported) status.textContent = 'Este navegador necesita WebAssembly y Web Workers para ejecutar un modelo en CPU.';
  describe();
  return {destroy() { disposed = true; clearTimeout(timer); release(); form.removeEventListener('submit',submit); stop.removeEventListener('click',cancel); input.removeEventListener('input',describe); strategy.removeEventListener('change',describe); }};
}
