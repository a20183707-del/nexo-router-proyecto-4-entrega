import { DEFAULT_THRESHOLDS } from '../core/engine.mjs';
import { DEFAULT_CLASSIFIER } from './device-link.mjs';

const examples = [
  ['Definir DNS', '¿Qué significa DNS?'],
  ['Redactar un aviso', 'Redacta un aviso breve a los usuarios por el mantenimiento de un enlace.'],
  ['Comparar enlaces', 'Compara fibra y radio para dos sedes con latencia máxima de 25 ms y presupuesto de 2000 soles. Evalúa los riesgos y justifica una recomendación.'],
];
const tierNames = { economy:'Económico', standard:'Estándar', premium:'Premium' };
const queryNames = { simple:'Consulta simple', generation:'Tarea generativa', reasoning:'Razonamiento' };

export function renderSelection(container, openLab) {
  container.innerHTML = '<div class="ev ev-stack"><section class="ev-panel"><form><label class="field-label" for="selectionPrompt">Consulta para clasificar</label><textarea class="ask" id="selectionPrompt" rows="3" maxlength="12000" required></textarea><div class="examples" aria-label="Ejemplos de consultas"></div><button class="primary" type="submit">Seleccionar nivel de modelo</button></form></section><section class="ev-panel" aria-live="polite"><h2>Ruta recomendada</h2><p class="selection-status"></p><div class="selection-result" hidden><h3 class="selection-tier"></h3><p class="selection-score"></p><p class="selection-model"></p><ul class="selection-reasons"></ul><div class="ev-actions"><button type="button" class="ev-btn" data-lab>Usar esta consulta en el laboratorio</button></div></div></section></div>';
  const get = selector => container.querySelector(selector);
  const form = get('form');
  const prompt = get('textarea');
  const submit = get('button[type="submit"]');
  const status = get('.selection-status');
  const result = get('.selection-result');
  const route = get('.selection-tier');
  const score = get('.selection-score');
  const model = get('.selection-model');
  const reasons = get('.selection-reasons');
  const initialMessage = 'El clasificador semántico asigna la ruta sin pedir una respuesta a Bedrock.';
  let pending;

  function resetResult() {
    pending?.abort();
    pending = undefined;
    result.hidden = true;
    submit.disabled = false;
    status.textContent = initialMessage;
  }

  async function classifyInput() {
    if (!prompt.value.trim()) return;
    resetResult();
    const request = new AbortController();
    pending = request;
    submit.disabled = true;
    status.textContent = 'Clasificando la consulta…';
    try {
      const response = await fetch('/api/route', {
        method:'POST', headers:{'content-type':'application/json'},
        body:JSON.stringify({ mode:'classify', prompt:prompt.value, classifier:DEFAULT_CLASSIFIER, ...DEFAULT_THRESHOLDS }),
        signal:AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
      });
      const decision = await response.json();
      if (!response.ok) throw Error(decision.error?.message || 'La clasificación no está disponible.');
      if (pending !== request || !form.isConnected) return;
      route.textContent = tierNames[decision.tier] + ' · ' + queryNames[decision.queryType];
      score.textContent = 'Complejidad ' + decision.score + '/100.';
      model.textContent = decision.recommendedModel ? 'Modelo recomendado · ' + decision.recommendedModel : '';
      reasons.replaceChildren(...decision.reasons.map(reason => {
        const item = document.createElement('li');
        item.textContent = reason;
        return item;
      }));
      status.textContent = 'Clasificación completada · ' + decision.providerCalls + ' llamadas de generación.';
      result.hidden = false;
    } catch {
      if (pending === request && form.isConnected) {
        status.textContent = 'No se pudo clasificar la consulta. Vuelve a intentarlo.';
      }
    } finally {
      if (pending === request) {
        pending = undefined;
        submit.disabled = false;
      }
    }
  }

  for (const [label, text] of examples) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.onclick = () => { prompt.value = text; void classifyInput(); };
    get('.examples').append(button);
  }
  prompt.addEventListener('input', resetResult);
  form.addEventListener('submit', event => { event.preventDefault(); void classifyInput(); });
  get('[data-lab]').onclick = () => openLab(prompt.value);
  prompt.value = examples[0][1];
  status.textContent = initialMessage;
}
