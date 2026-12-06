import { icon, paintIcons } from './icons.mjs';
import { classify } from '../core/engine.mjs';
import { localAnswer, validationMessage } from './lab-router.mjs';
import { renderObservability, recordRouteSuccess, recordRouteError } from './observabilidad.mjs';
import { renderBatch } from './lote.mjs';
import { renderSelection } from './selection.mjs';
import { renderFinops } from './finops.mjs';
import { renderExperiments, renderDeliverables } from './evidence.mjs';
import { renderLoad } from './load.mjs';
import { DEFAULT_CLASSIFIER,deviceOptions, deviceHistoryReceiver } from './device-link.mjs';

const cases = [
 ['Comparar dos SLA', 'Compara la indisponibilidad de dos enlaces con SLA de 99,5 % y 99,9 % de disponibilidad durante 30 días.'],
 ['Calcular 7 más 4', 'Escribe solamente el resultado en cifras: 7 más 4.'],
 ['Consultar jitter', '¿Qué es el jitter en una red?'],
 ['Redactar un aviso', 'Redacta un aviso breve de mantenimiento para usuarios: el jueves de 10 a 11 se interrumpirá el acceso a Internet.'],
 ['Consulta libre', '']
];
const pages = {
 lotes:['Evaluar mi lote','Evaluar mi lote','Compara el router adaptativo con premium fijo sobre tus propias consultas.'],
 'laboratorio/seleccion':['Laboratorio','Selección de modelo','Prueba el router con una consulta simple, una tarea generativa o una decisión compleja.'],
 laboratorio:['Laboratorio','Laboratorio de routing','Envía una consulta y revisa qué ruta la resolvió, qué modelo intervino y cómo se estimó su costo.'],
 dispositivo:['Dispositivo','Inferencia local','Prepara un modelo en tu equipo y genera una respuesta sin enviar el texto a un proveedor de inferencia.'],
 experimentos:['Experimentos','Experimentos de routing','Compara estrategias con consultas etiquetadas y mide el rendimiento HTTP del router.'],
 observabilidad:['Observabilidad','Observabilidad del router','Revisa decisiones, latencia y errores de las consultas registradas en este navegador.'],
 finops:['FinOps','Costos y evaluación','Proyecta el gasto mensual y contrasta las decisiones medidas de ambas versiones.'],
 entregables:['Entregables','Entregables del proyecto','Consulta la evidencia de los 12 componentes y descarga los documentos para la evaluación.']
};
const strategyList = [['adaptive','Adaptativa'],['economy','Económica fija'],['standard','Estándar fija'],['premium','Premium fija']];
const typeNames = {simple:'Simple',generation:'Generación',reasoning:'Razonamiento'};
const tierNames = {economy:'Económico',standard:'Estándar',premium:'Premium'};
const answerNames = {reference:'Respuesta de referencia',template:'Plantilla de muestra',extract:'Extracto del texto', 'routing-only':'Resultado de la demostración',calculation:'Cálculo determinista','missing-input':'Datos necesarios','verified-definition':'Respuesta documentada','verified-notice':'Aviso generado con tus datos'};
const executionNames = {live:'Proveedor en vivo',ollama:'Ollama',demo:'Demostración',calculation:'Cálculo local',support:'Soporte local',cpu:'Dispositivo · CPU',gpu:'Dispositivo · GPU'};
const calculationNames = {arithmetic:'Cálculo aritmético local','sla-downtime':'Indisponibilidad por SLA','observed-availability':'Disponibilidad observada','transfer-time':'Tiempo de transferencia','free-space-loss':'Pérdida de espacio libre','link-budget':'Presupuesto de enlace'};
const dollar = n => Number.isFinite(n)?'US$ '+n.toLocaleString('es-PE',{minimumFractionDigits:6,maximumFractionDigits:6}):'Sin medición';
const decimal = (n,max=1) => Number(n).toLocaleString('es-PE',{maximumFractionDigits:max});
const state = {prompt:cases[0][1],strategy:'adaptive',mode:'auto',classifier:DEFAULT_CLASSIFIER,standardThreshold:35,premiumThreshold:70,
 decider:'current',result:null,history:[],busy:false,error:'',page:null,status:null,statusError:false,deviceTransfer:null};
let statusRequest;
const cacheScope=crypto.randomUUID();
state.cache=false;state.expectedTier='';
const $ = (q,root=document) => root.querySelector(q);
function element(tag,attr,text){const n=document.createElement(tag);if(attr)n.className=attr;if(text!=null)n.textContent=text;return n;}
function selectMarkup(id, label, items){
 return '<div class="form-row"><label for="'+id+'">'+label+'</label><span class="select-wrap"><select id="'+id+'">'+items.map(([value,name])=>'<option value="'+value+'">'+name+'</option>').join('')+'</select>'+icon('chev')+'</span></div>';
}
function metricRow(name,label,id){return '<div><dt>'+icon(name)+label+'</dt><dd id="'+id+'"></dd></div>';}
function lab(){
 const chooser='<fieldset class="decider-choice"><legend>Quién elige el modelo</legend><div class="examples"><button type="button" id="deciderCurrent" aria-pressed="true">Clasificador actual</button><button type="button" id="deciderJev" aria-pressed="false" aria-describedby="deciderStatus">Jev</button></div><p id="deciderStatus" class="policy-help" role="status"></p></fieldset>';
 $('#view').innerHTML='<div class="lab-grid"><section class="panel"><div class="panel-head">'+icon('comment')+'<h2>Nueva consulta</h2></div><form id="queryForm"><div class="prompt-head"><label class="field-label" for="prompt">Consulta</label><small id="chars"></small></div><textarea class="ask" id="prompt" rows="3" maxlength="12000" required></textarea><div class="options">'+selectMarkup('strategy','Estrategia',strategyList)+selectMarkup('mode','Ejecución',[['auto','Automática'],['support','Herramienta de soporte'],['live','Proveedor en vivo'],['ollama','Ollama local'],['device','Modelo en dispositivo'],['demo','Demostración']])+'</div>'+chooser+'<label class="cache-option" id="cacheLabel" title="Caché privada para esta pestaña y la instancia que atiende la consulta."><input id="cacheOpt" type="checkbox">Reutilizar respuestas idénticas durante 5 min</label><span class="examples-label">Probar con un ejemplo</span><div class="examples" id="examples"></div><details class="advanced"><summary>Ajustes del clasificador</summary><div class="classifier">'+selectMarkup('classifier','Método',[['rules','Reglas explicables'],['hybrid','Híbrido · reglas y TF-IDF'],['semantic','Embeddings semánticos'],['balanced','Semántico calibrado']])+selectMarkup('expectedTier','Nivel esperado para evaluación',[['','Sin etiqueta'],['economy','Económico'],['standard','Estándar'],['premium','Premium']])+'</div><p class="policy-help" id="policyHint"></p><a class="policy-link" href="#experimentos">Comparar los métodos con casos etiquetados</a><div class="options"><div class="form-row"><label for="standardThreshold">Umbral estándar</label><input id="standardThreshold" type="number" min="1" max="98" required></div><div class="form-row"><label for="premiumThreshold">Umbral premium</label><input id="premiumThreshold" type="number" min="2" max="99" required></div></div></details><div id="error" role="alert" class="form-error submit-error"></div><button type="submit" class="primary execute" id="execute">'+icon('play')+'<span>Ejecutar consulta</span></button></form></section>'+
 '<section class="panel" aria-live="polite" aria-atomic="false"><div class="panel-head">'+icon('route')+'<h2>Resultado de routing</h2><span class="kind" id="kind"></span></div><p class="initial-result" id="initialResult">Ejecuta la consulta para ver la respuesta y la decisión del router.</p><div id="resultContent" hidden><div class="decision"><span class="model-sign">'+icon('chip')+'</span><div><small id="selectedTier"></small><strong id="selectedModel"></strong></div></div><p class="policy-result" id="policyResult" hidden></p><dl class="stats">'+metricRow('graph','Complejidad','score')+metricRow('coins','Costo estimado','cost')+metricRow('layers','Ahorro frente a premium','savings')+metricRow('clock','Tiempo de procesamiento','elapsed')+'</dl><details class="response" open><summary id="answerTitle"></summary><p class="answer-text" id="answer"></p><p class="validation-note" role="status" id="validation" hidden></p><div class="answer-sources" id="sources" hidden></div></details><details class="reason" id="liveCost" hidden><summary>Comparar costos máximos por modelo</summary><p id="liveFloor"></p><ul id="liveCandidates"></ul><p id="liveCap"></p></details><details class="reason"><summary>Ver decisión y tokens</summary><ul id="reasons"></ul></details></div></section></div>'+
 '<section class="panel table-panel"><div class="history-head"><div class="panel-head">'+icon('history')+'<h2>Historial de consultas</h2></div><span class="table-count" id="historyCount"></span></div><div class="table-scroll"><table class="history-table"><thead><tr><th>Hora local</th><th>Consulta</th><th>Modelo</th><th>Modo</th><th>Costo estimado</th></tr></thead><tbody id="history"></tbody></table></div></section><p class="lab-foot" id="runtime"></p>';
 for(const key of ['prompt','strategy','mode','classifier','standardThreshold','premiumThreshold','expectedTier']) {
   const field=$('#'+key); field.value=state[key];
   field.addEventListener('input',()=>{state[key]=key.endsWith('Threshold')?Number(field.value):field.value;if(key==='prompt'){state.expectedTier='';$('#expectedTier').value='';}if((key==='strategy'&&state.strategy!=='adaptive')||(key==='mode'&&state.mode!=='live'))state.decider='current';updateForm();});
 }
 $('#deciderCurrent').addEventListener('click',()=>{state.decider='current';state.error='';updateForm();});
 $('#deciderJev').addEventListener('click',()=>{
   if(!state.status?.jevAvailable)return;
   state.decider='jev';state.mode='live';state.strategy='adaptive';state.cache=false;state.error='';
   $('#mode').value='live';$('#strategy').value='adaptive';$('#cacheOpt').checked=false;
   updateForm();
 });
 for(const [name,text] of cases){
   const button=element('button','',name);button.type='button';
   button.onclick=()=>{state.prompt=text;state.expectedTier='';$('#expectedTier').value='';$('#prompt').value=text;state.error='';updateForm();$('#prompt').focus();};
   $('#examples').append(button);
 }
 $('#cacheOpt').checked=state.cache;$('#cacheOpt').addEventListener('change',()=>{state.cache=$('#cacheOpt').checked;});
 $('#queryForm').addEventListener('submit',submit);
 drawResult();drawHistory();updateForm();
}
function updateForm(){
 if(state.page!=='laboratorio')return;
 const hints={rules:'Las reglas usan señales explícitas del texto para calcular la complejidad.',hybrid:'El método híbrido combina las reglas con similitud léxica TF-IDF.',semantic:'Los embeddings comparan el significado de la consulta con tres clases de referencia.',balanced:'El método calibrado pondera dos riesgos: asignar un modelo insuficiente y elegir premium cuando basta otro nivel.'};
 $('#policyHint').textContent=hints[state.classifier]+' En estrategia adaptativa, los umbrales separan los niveles económico, estándar y premium. Una estrategia fija conserva el nivel elegido.';
 $('#chars').textContent=state.prompt.length.toLocaleString('es-PE')+' / 12.000';
 $('#mode option[value="live"]').disabled=!state.status?.liveAvailable;
 $('#mode option[value="live"]').textContent=state.status?.provider==='bedrock'?'Amazon Bedrock':'Proveedor en vivo';
 $('#mode option[value="ollama"]').disabled=!state.status?.ollama?.reachable;
 const jev=state.decider==='jev';
 $('#deciderCurrent').setAttribute('aria-pressed',String(!jev));
 $('#deciderJev').setAttribute('aria-pressed',String(jev));
 $('#deciderCurrent').disabled=state.busy;
 $('#deciderJev').disabled=state.busy||!state.status?.jevAvailable;
 $('#deciderStatus').textContent=!state.status?.jevAvailable?'Jev requiere una credencial de TypeSafe configurada.':jev?'TypeSafe clasifica la consulta antes de la generación en Bedrock.':'El clasificador de Nexo decide la ruta.';
 $('#execute').disabled=state.busy||!state.prompt.trim()||(jev&&!state.status?.jevAvailable);
 $('#execute span').textContent=state.busy?'Procesando…':'Ejecutar consulta';
 $('#error').textContent=state.error;
 $('#cacheLabel').hidden=jev||!['auto','live','ollama'].includes(state.mode);
 const notes={
  auto:'Automática resuelve cálculos, definiciones y avisos compatibles con herramientas locales. Para el texto libre utiliza un proveedor disponible o te permite generar en tu dispositivo.'+(state.status?.liveAvailable?' Las consultas enviadas al proveedor pueden generar consumo.':''),
  support:'La herramienta usa un glosario con fuentes y los datos que escribes para preparar un aviso de mantenimiento. También resuelve cálculos compatibles.',
  live:'El texto se envía al proveedor configurado para generar la respuesta. La ejecución puede generar consumo.',
  ollama:'El servidor local envía la consulta al modelo Ollama instalado para el nivel elegido.',
  device:'El texto pasa a la sección Dispositivo. Puedes elegir CPU o GPU y autorizar la descarga del modelo.',
  demo:'La demostración usa cálculos y respuestas de muestra. Los importes simulan el costo de los mismos tokens en el catálogo histórico.'
 };
 const foot=$('#runtime');foot.textContent=(state.statusError?'El estado del servidor no está disponible. ':'')+notes[state.mode];
}
function drawResult(){
 const r=state.result;
 $('#initialResult').hidden=Boolean(r);$('#resultContent').hidden=!r;$('#kind').hidden=!r;
 if(!r)return;
 const local=r.mode==='calculation',support=r.mode==='support',demo=r.mode==='demo',estimate=Number.isFinite(r.costUsd);
 $('#kind').textContent=(r.provider==='bedrock'?'Amazon Bedrock':executionNames[r.mode]||r.mode)+(r.cacheStatus==='hit'?' · caché':'');
 $('#selectedTier').textContent=(local||support?'Nivel sugerido por el clasificador':'Nivel seleccionado')+' · '+(tierNames[r.tier]||'—');
 $('#selectedModel').textContent=local?(calculationNames[r.calculation?.type]||'Validación de parámetros'):r.model;
 $('#score').textContent=r.routingDecision
   ? decimal(100*r.routingDecision.confidence)+' % de confianza · '+(typeNames[r.queryType]||'—')
   : decimal(r.score)+' / 100 · '+(typeNames[r.queryType]||'—');
 $('#cost').textContent=local&&r.method==='arithmetic'?'US$ 0 · inferencia externa':estimate?dollar(r.costUsd)+(demo?' · referencia':''):'Sin medición';
 $('#savings').textContent=Number.isFinite(r.savingsPct)?decimal(r.savingsPct)+' %'+(demo?' · referencia':''):'Sin base comparable';
 $('#elapsed').textContent=Number.isFinite(r.latencyMs)?decimal(r.latencyMs,3)+' ms':'Sin medición';
 $('#answerTitle').textContent=demo||local||support?(answerNames[r.answerKind]||'Respuesta de muestra'):'Respuesta del modelo';
 const verdict=validationMessage(r.validation);
 const validation=$('#validation');
 const bypass=r.cacheStatus==='bypass'&&r.cacheReason==='unverified-arithmetic';
 validation.hidden=!verdict&&!bypass;
 validation.className='validation-note '+(r.validation?.status==='confirmed'?'checked':'review');
 validation.textContent=[verdict,bypass?'Respuesta excluida de la caché por la comprobación aritmética.':''].filter(Boolean).join(' ');
 const calibrated=r.balancedEvidence;
 const policy=$('#policyResult');
 policy.hidden=!calibrated&&!r.routingDecision;
 if(r.routingDecision)policy.textContent='Jev eligió el nivel '+(tierNames[r.tier]||'—')+'. Bedrock generó la respuesta.';
 const liveCost=r.mode==='live'&&r.costDecision;
 $('#liveCost').hidden=!liveCost;
 if(liveCost){
   const d=liveCost;
   $('#liveFloor').textContent='Capacidad mínima: '+(tierNames[d.minimumTier]||'—')+'. Nivel elegido: '+(tierNames[d.selectedTier]||'—')+'. Los presupuestos por candidato usan '+(d.estimatedInputTokens??'—')+' tokens de entrada estimados y el límite de salida de cada modelo.';
   $('#liveCandidates').replaceChildren(...(d.candidates||[]).map(c=>element('li','',(tierNames[c.tier]||'—')+' · '+c.modelId+' · '+(c.eligible?'elegible':'fuera de la selección')+' · hasta '+(c.maxOutputTokens??'—')+' tokens de salida · máximo '+dollar(c.quotedMaxUsd))));
   const input = Number.isFinite(d.estimatedInputTokenLimit)
     ? d.estimatedInputTokenLimit+' tokens de entrada reservados de forma conservadora'
     : (d.countedInputTokens??'—')+' tokens de entrada contados';
   $('#liveCap').textContent=(r.cacheStatus==='hit'?'En la generación original, ':'Antes de generar, ')+input+' dieron un máximo de '+dollar(d.checkedMaxUsd)+' frente al tope por consulta de '+dollar(d.feeCapUsd)+'. El costo estimado del resultado usa los tokens consumidos.';
 }
 if(calibrated){
   const className=typeNames[calibrated.candidate]||'Sin clasificar';
   const tier=tierNames[r.tier]||'Sin identificar';
   policy.textContent='Semántico calibrado · '+className+'. '+(local||support?'Nivel sugerido si se usara un modelo: '+tier+'.':liveCost?'La capacidad mínima es '+(tierNames[liveCost.minimumTier]||'—')+' y el selector de costo eligió '+tier+'.':r.strategy==='adaptive'?'Tus umbrales seleccionaron el nivel '+tier+'.':'La estrategia fija usa el nivel '+tier+'.');
 }
 $('#answer').textContent=r.answer+(r.partial?'\n\nLa respuesta alcanzó el límite de salida.':'');
 const sourceNode=$('#sources');sourceNode.replaceChildren();
 for(const src of r.sources||[]) {
  try {
   const url=new URL(src.url);if(url.protocol!=='https:')continue;
   const anchor=element('a','',src.label);anchor.href=url.href;anchor.target='_blank';anchor.rel='noopener noreferrer';sourceNode.append(anchor);
  } catch {}
 }
 sourceNode.hidden=!sourceNode.childElementCount;
 if(!sourceNode.hidden)sourceNode.prepend(element('strong','','Fuentes'));
 const rows=[...(r.reasons||[])];
 if(r.routingDecision)rows.push('Decisión de '+r.routingDecision.model+' · '+r.routingDecision.inputTokens+' tokens de entrada en TypeSafe.');
 if(calibrated){
   const probs=Object.entries(tierNames).filter(([k])=>Number.isFinite(calibrated.probabilities?.[k]));
   if(probs.length)rows.push('Probabilidad estimada por nivel: '+probs.map(([key,label])=>label+' '+decimal(calibrated.probabilities[key]*100)+' %').join(' · ')+'.');
   const losses=Object.entries(tierNames).filter(([k])=>Number.isFinite(calibrated.expectedLoss?.[k]));
   if(losses.length)rows.push('Penalización esperada de elegir cada nivel (unidades de la política): '+losses.map(([key,label])=>label+' '+decimal(calibrated.expectedLoss[key],2)).join(' · ')+'.');
 }
 if(r.semanticEvidence && !calibrated){
  const e=r.semanticEvidence;
  rows.push('Embeddings · '+e.model+' · '+(e.applied?'se aplicó la señal semántica.':'se conservaron las reglas.'));
  if(e.candidate && [e.similarity,e.margin,e.coverage].every(Number.isFinite))rows.push('Clase semántica sugerida: '+(typeNames[e.candidate]||e.candidate)+' · similitud coseno '+decimal(e.similarity,3)+' · diferencia con la segunda clase '+decimal(e.margin,3)+' · cobertura del vocabulario '+decimal(e.coverage*100)+' %.');
 }
 if(support && r.method==='notice-template')rows.push('Los hechos del aviso proceden de los datos que ingresaste en la consulta.');
 if(support && r.method==='source-lookup')rows.push('La definición procede del glosario documentado.');
 if(['hit','miss'].includes(r.cacheStatus))rows.push(r.cacheStatus==='hit'?'Se reutilizó una respuesta dentro de la caché privada de esta instancia. Llamadas al proveedor: 0.':'La respuesta no estaba en la caché de esta instancia. Llamadas al proveedor: '+(r.providerCalls??1)+'.');
 if(bypass)rows.push('La inferencia se ejecutó una vez. Los tiempos y los tokens corresponden a esta respuesta.');
 if(r.cacheStatus==='hit' && r.originalUsage)rows.push('La generación original utilizó '+r.originalUsage.inputTokens+' tokens de entrada y '+r.originalUsage.outputTokens+' de salida.');
 if(r.generationPolicy){
   const g=r.generationPolicy;if(Number.isFinite(g.maxOutputTokens))rows.push('Límite de generación: '+g.maxOutputTokens+' tokens de salida'+(g.thinkingLevel?' · razonamiento '+g.thinkingLevel:'')+'.');
 }
 if(r.cacheStatus==='hit')rows.push('Consumo de esta repetición: 0 tokens de entrada y 0 de salida.');
 else if(local) rows.push('El navegador aplicó una fórmula o validó sus parámetros. Ningún modelo procesó esta operación.');
 else if(r.mode==='cpu'||r.mode==='gpu') {
  const tokens=v=>Number.isFinite(v)?String(v):'sin medición';
  rows.push('Tokens medidos por el motor local. Entrada: '+tokens(r.inputTokens)+' · salida: '+tokens(r.outputTokens)+'.');
  if(r.mode==='gpu')rows.push('El tiempo corresponde a la generación y excluye la preparación inicial del modelo.');
 } else if(Number.isFinite(r.inputTokens)&&Number.isFinite(r.outputTokens)) rows.push('Tokens de entrada: '+r.inputTokens+' · salida: '+r.outputTokens+' ('+(demo?'estimación':'conteo del proveedor')+').');
 if(demo) rows.push('El catálogo histórico valora un escenario hipotético. Esta demostración no genera cargos de inferencia.');
 if(Number.isFinite(r.baselineUsd))rows.push('Referencia premium para los mismos tokens: '+dollar(r.baselineUsd)+'.');
 if(r.mode==='ollama')rows.push('Ollama ejecutó el modelo local. El costo de energía y equipo no se midió.');
 if(r.requestId)rows.push('ID de la solicitud: '+r.requestId);
 $('#reasons').replaceChildren(...rows.map(str=>element('li','',str)));
}
function drawHistory(){
 $('#historyCount').textContent=state.history.length+' en esta sesión';
 const body=$('#history');body.replaceChildren();
 if(!state.history.length){const cell=body.insertRow().insertCell();cell.colSpan=5;cell.className='history-empty';cell.textContent='Las consultas que ejecutes aparecerán aquí.';return;}
 for(const entry of state.history){const row=body.insertRow();row.insertCell().textContent=new Date(entry.timestamp).toLocaleTimeString('es-PE');const b=element('button','history-prompt',entry.prompt.length>85?entry.prompt.slice(0,85)+'…':entry.prompt);b.title=entry.prompt;b.type='button';b.onclick=()=>{state.result=entry.result;drawResult();$('#selectedModel').scrollIntoView({block:'nearest'});};row.insertCell().append(b);row.insertCell().textContent=entry.result.mode==='calculation'?'Calculadora local':entry.result.model;row.insertCell().textContent=executionNames[entry.result.mode];row.insertCell().textContent=entry.result.method==='arithmetic'&&entry.result.mode==='calculation'?'US$ 0 · inferencia externa':dollar(entry.result.costUsd);}
}
async function readStatus(){
 if(statusRequest)return statusRequest;
 statusRequest=(async()=>{
  try{const res=await fetch('/api/status',{signal:AbortSignal.timeout(8000)});if(!res.ok)throw Error();
   state.status=await res.json();state.statusError=false;
  }catch{state.status=null;state.statusError=true;}
  finally{statusRequest=null;updateForm();}
  return state.status;
 })();
 return statusRequest;
}
function sendToDevice(prompt,options){
 if(prompt.length>4000){state.error='La consulta tiene '+decimal(prompt.length,0)+' caracteres. CPU admite 4.000 y GPU 2.000. El texto sigue completo en el editor. Acórtalo o utiliza un proveedor con mayor capacidad.';updateForm();return;}
 state.deviceTransfer={prompt,options:deviceOptions(options),expectedTier:options.expectedTier};location.hash='dispositivo';
}
async function submit(event){
 event.preventDefault();if(state.busy)return;
 const {prompt,strategy,mode,classifier,standardThreshold,premiumThreshold,expectedTier,decider}=state;
 if(!prompt.trim()){state.error='Escribe una consulta.';updateForm();return;}
 if(!Number.isInteger(standardThreshold)||!Number.isInteger(premiumThreshold)||standardThreshold<1||premiumThreshold>99||standardThreshold>=premiumThreshold){state.error='El umbral estándar debe ser menor que el premium. Usa enteros entre 1 y 99.';updateForm();return;}
 state.busy=true;state.error='';updateForm();
 const started=performance.now();let selected=mode,requestId,statusCode,errCode,failedTier,failedModel;
 try{
  const opts={classifier,standardThreshold,premiumThreshold};
  let result;
  if(mode==='device'){sendToDevice(prompt,{...opts,strategy,expectedTier});return;}
  if(mode==='auto'||mode==='support'){
   result=localAnswer(prompt,strategy,opts);
   if(mode==='support'&&!result){
    errCode='UNSUPPORTED_SUPPORT_QUERY';
    throw Error('La herramienta local admite cálculos, definiciones del glosario y avisos de mantenimiento. Para otra tarea, selecciona ejecución automática.');
   }
  }
  if(mode==='auto'&&!result){
   const status=state.status||await readStatus();
   const {tier}=classify(prompt,strategy,opts);
   const installed=status?.ollama?.reachable && (status.ollama.available||status.ollama.models?.some(m=>m.tier===tier&&m.installed));
   if(status?.liveAvailable)selected='live';
   else if(installed)selected='ollama';
   else {
    if(state.page==='laboratorio')sendToDevice(prompt,{...opts,strategy,expectedTier});return;
   }
  }
  if(!result){
   if(['ollama','live'].includes(selected)){
    failedTier=classify(prompt,strategy,opts).tier;
    const models=selected==='live'?state.status?.liveModels:state.status?.ollama?.models;
    failedModel=models?.find(m=>m.tier===failedTier)?.id;
   }
   const cache=state.cache&&['live','ollama'].includes(selected);
   const headers={'content-type':'application/json'};
   if(cache) headers['x-nexo-cache-scope']=cacheScope;
   const response=await fetch('/api/route',{method:'POST',headers,body:JSON.stringify({prompt,strategy,mode:selected,decider,...opts,...(expectedTier?{expectedTier}:{}),...(cache?{cache:true}:{})}),signal:AbortSignal.timeout(selected==='ollama'?130000:40000)});
   statusCode=response.status;
   result=await response.json();requestId=result.requestId;
   if(!response.ok){errCode=result.error?.code||'HTTP_ERROR';throw new Error(result.error?.message||'No se pudo procesar la consulta.');}
  }
  recordResult(prompt,result,{expectedTier:expectedTier||null,durationMs:performance.now()-started});
 }catch(error){
  recordRouteError({requestId,mode:selected,code:errCode||(error.name==='TimeoutError'?'TIMEOUT':'ROUTE_ERROR'),status:statusCode,tier:failedTier,modelId:failedModel,expectedTier:expectedTier||null,classifier,strategy,source:['live','ollama','demo'].includes(selected)?'server':'browser',durationMs:performance.now()-started});
  state.error=error.name==='TimeoutError'?'La solicitud superó el tiempo de espera.':error.message||'Error al contactar con el servidor.';}
 finally{state.busy=false;updateForm();}
}
function recordResult(prompt,result,measurement={}){
 const keys=['requestId','mode','tier','queryType','model','modelId','classifier','strategy','method','provider','costUsd','baselineUsd','savingsUsd','savingsPct','inputTokens','outputTokens','latencyMs','cacheStatus','providerCalls','tokenSource'];
 const event=Object.fromEntries(keys.filter(key=>result[key]!==undefined).map(key=>[key,result[key]]));
 if(result.validation?.status)event.validationStatus=result.validation.status;
 recordRouteSuccess(event,{...measurement,source:['live','ollama','demo'].includes(result.mode)?'server':'browser'});
 state.result=result;state.history.unshift({prompt,result,timestamp:Date.now()});state.history=state.history.slice(0,50);
 if(state.page==='laboratorio'){drawResult();drawHistory();}
}
let deviceHost = null;
let removeDeviceListener;
function device(view){
 if(deviceHost && state.deviceTransfer===null) {deviceHost.hidden=false;return;}
 if(deviceHost){removeDeviceListener?.();deviceHost.remove();}
 deviceHost=element('div','device-host');view.after(deviceHost);
 const {prompt,options,expectedTier}=state.deviceTransfer??{prompt:state.prompt,options:deviceOptions(state),expectedTier:state.expectedTier};state.deviceTransfer=null;
 const note=element('p','device-notice');note.setAttribute('role','status');
 note.textContent=prompt.length>4000?'Tu consulta supera el límite de CPU (4.000) y GPU (2.000). El original queda en el laboratorio para que puedas editarlo.':prompt.length>2000?'Esta consulta supera 2.000 caracteres. El modo CPU admite el texto completo hasta 4.000.':'Elige el motor y confirma la descarga del modelo para comenzar.';
 const frame=document.createElement('iframe');frame.id='deviceFrame';frame.title='Inferencia local';frame.src='/ui/device.html';frame.allow='webgpu';frame.height='780';
 const receive=deviceHistoryReceiver((executed,result)=>recordResult(executed,result,{expectedTier:executed.trim()===prompt.trim()?expectedTier||null:null}));const errorIds=new Set();
 const send=(e)=>{
  if(e.origin!==location.origin||e.source!==frame.contentWindow||!frame.isConnected||!e.data||typeof e.data!=='object')return;
  if(e.data.type==='nexo:record')receive(e.data);
  if(e.data.type==='nexo:failure'&&typeof e.data.recordId==='string'&&!errorIds.has(e.data.recordId)){
   const failure=e.data.failure;
   if(failure&&['cpu','gpu'].includes(failure.mode)){
    errorIds.add(e.data.recordId);
    recordRouteError({requestId:e.data.recordId,mode:failure.mode,source:'browser',code:failure.code,durationMs:failure.durationMs,
      tier:failure.tier,modelId:failure.modelId,classifier:failure.classifier,strategy:failure.strategy,method:failure.method});
   }
  }
  if(e.data.type==='nexo:resize'&&Number.isFinite(e.data.height))frame.height=String(Math.max(250,Math.min(5000,Math.ceil(e.data.height))));
  if(e.data.type==='nexo:ready'&&!frame.dataset.sent){frame.dataset.sent='1';frame.contentWindow.postMessage({type:'nexo:prompt',prompt,options},location.origin);}
 };
 window.addEventListener('message',send);removeDeviceListener=()=>window.removeEventListener('message',send);
 deviceHost.append(note,frame);
}
function renderPage(){
 const requested=location.hash.slice(1)||'laboratorio';if(requested==='workspace'&&state.page)return;
 const page=Object.hasOwn(pages,requested)?requested:'laboratorio';state.page=page;
 if(deviceHost)deviceHost.hidden=page!=='dispositivo';
 const [short,title,subtitle]=pages[page];document.title=short+' · Nexo Router';$('#title').textContent=title;$('#subtitle').textContent=subtitle;$('#crumb').textContent=short;
 for(const link of document.querySelectorAll('[data-page]')){if(link.dataset.page===page.split('/')[0])link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}
 const view=$('#view');view.replaceChildren();
 if(page==='laboratorio/seleccion')renderSelection(view,prompt=>{state.prompt=prompt;state.expectedTier='';state.mode='auto';state.error='';location.hash='laboratorio';});
 else if(page==='lotes')renderBatch(view,{onDevice:(prompt,expectedTier)=>sendToDevice(prompt,{strategy:'adaptive',classifier:DEFAULT_CLASSIFIER,standardThreshold:35,premiumThreshold:70,expectedTier})});else if(page==='laboratorio')lab();else if(page==='entregables')renderDeliverables(view);else if(page==='finops')renderFinops(view);else if(page==='observabilidad')renderObservability(view);else if(page==='dispositivo')device(view);else {renderExperiments(view);renderLoad(view);}
 if(page!=='laboratorio'||location.hash)window.scrollTo(0,0);
}
paintIcons();renderPage();window.addEventListener('hashchange',renderPage);void readStatus();
