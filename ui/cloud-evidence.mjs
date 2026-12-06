import { inspectCloudEvidence } from '../core/cloud-evidence.mjs';

const number = (v, digits=2) => new Intl.NumberFormat('es-PE',{maximumFractionDigits:digits}).format(v);
function element(tag,text) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  return e;
}
export function renderCloudEvidence() {
  const panel = element('section'); panel.className = 'ev-panel';
  const summary = element('summary','Verificar mi ensayo de Google Cloud');
  const details = element('details'); details.append(summary);
  const help = element('p','Selecciona los dos JSON del paquete generado por Cloud Shell. Se procesan en este navegador.');
  const controls = element('div'); controls.className = 'ev-controls';
  const inputs = ['acceptance.json','logs.json'].map(name => {
    const label = element('label',name); label.className = 'ev-input-label';
    const input = element('input'); input.type = 'file'; input.accept = '.json,application/json'; label.append(input); controls.append(label);
    return input;
  });
  const button = element('button','Cruzar las seis solicitudes'); button.type = 'button'; button.className = 'ev-btn'; button.disabled = true;
  const result = element('div'); result.setAttribute('role','status');
  let selection = 0;
  for (const input of inputs) input.addEventListener('change',() => {
    selection++; result.replaceChildren(); button.disabled = inputs.some(el => !el.files.length);
  });
  button.addEventListener('click',async () => {
    const version = selection; button.disabled = true;
    try {
      const files = inputs.map(el => el.files[0]);
      if (files.some(file => !file || file.size > 2*1024*1024)) throw Error('Elige dos archivos de hasta 2 MiB cada uno.');
      const [report,logs] = await Promise.all(files.map(async file => JSON.parse(await file.text())));
      const data = inspectCloudEvidence(report,logs);
      if (version !== selection) return;
      result.replaceChildren(element('p',data.matchedTraces+' solicitudes coinciden con las trazas. Acierto adaptativo: '+data.correct+'/3. Diferencia de costo estimado frente a premium: '+number(data.savingsPct)+' %.'));
      const t = element('table'); t.className='ev-table';
      const head=t.createTHead().insertRow();
      for (const txt of ['Estrategia','USD / mil','Solicitudes/s','Latencia por tipo (ms)']) head.append(element('th',txt));
      const body=t.createTBody();
      for(const r of data.rows) {
        const row=body.insertRow();
        for(const txt of [r.strategy==='adaptive'?'Adaptativa':'Premium fija',number(r.costPer1kUsd,5),number(r.rps),
          'Simple '+number(r.latencyByType.simple)+' · Generación '+number(r.latencyByType.generation)+' · Razonamiento '+number(r.latencyByType.reasoning)]) row.insertCell().textContent=txt;
      }
      result.append(t,element('p','Revisión registrada: '+data.revisions.join(', ')+'. La verificación comprueba la coherencia de los archivos. La factura y la procedencia se verifican en la cuenta de Google Cloud.'));
    } catch (error) {
      if (selection === version) result.textContent = error instanceof SyntaxError ? 'Uno de los archivos contiene JSON inválido.' : error.message;
    } finally {
      if (selection === version) button.disabled = false;
    }
  });
  details.append(help,controls,button,result); panel.append(details); return panel;
}
