import {parseBatchCsv,validateBatchRows,batchTemplateCsv,classifyBatch,summarizeGeneratedBatch,batchResultsCsv,batchJson,MAX_CLASSIFY_ROWS,MAX_GENERATE_ROWS,MAX_CSV_BYTES} from '../core/batch-data.mjs';
import {createBatchRunner} from '../core/batch-runner.mjs';
import {reviewBatchReport,MAX_BATCH_REPORT_BYTES} from '../core/batch-review.mjs';

const names={economy:'Económico',standard:'Estándar',premium:'Premium'};
const strategies={adaptive:'Adaptativa',premium:'Premium fija'};
const statuses={success:'Completada',error:'Error',cancelled:'Cancelada',skipped:'Omitida',pending:'Pendiente',running:'En curso'};
const modes={live:'Proveedor en vivo',ollama:'Ollama local'};

const measuredPath='/files/docs/evidencia/lote-usuario-v41.json';
const num=(n,d=2)=>Number.isFinite(n)?n.toLocaleString('es-PE',{maximumFractionDigits:d}):'Sin dato';
const usd=n=>Number.isFinite(n)?'US$ '+n.toLocaleString('es-PE',{minimumFractionDigits:2,maximumFractionDigits:8}):'Sin medición';
const pct=n=>Number.isFinite(n)?num(n)+' %':'Sin etiquetas';
const empty=()=>({id:'',prompt:'',expectedTier:null,reference:null});
const makeState=()=>({rows:[],source:'',errors:[],notice:'',classification:null,plan:null,report:null,reportOrigin:'',review:null,
  providers:null,providerError:'',mode:'',budget:'0.10',phase:'idle',progress:null,operationError:'',fileBusy:false});
const state=makeState();
let active=null, runner=null,checking=false,cancelController=null;

function el(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;}
function button(name,onClick,primary=false){const b=el('button',name,'ev-btn'+(primary?' ev-primary':''));b.type='button';b.addEventListener('click',onClick);return b;}
function field(name,input){const label=el('label',name,'batch-field');label.append(input);return label;}
function section(title,description){const node=el('section',null,'ev-panel');node.append(el('h2',title));if(description)node.append(el('p',description,'ev-muted'));return node;}
function table(headers,rows,caption){
  const wrap=el('div',null,'ev-table-wrap'),t=el('table',null,'ev-table');
  t.append(el('caption',caption,'ev-sr'));const tr=t.createTHead().insertRow();
  for(const h of headers){const th=el('th',h);th.scope='col';tr.append(th);}
  const body=t.createTBody();
  for(const cells of rows){const row=body.insertRow();for(const cell of cells){const td=row.insertCell();if(cell instanceof Node)td.append(cell);else td.textContent=String(cell);}}
  wrap.append(t);return wrap;
}
function download(content,name,type){
  const url=URL.createObjectURL(new Blob([content],{type})),a=el('a');a.href=url;a.download=name;
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000);
}
function exportsFor(report,name){
  const controls=el('div',null,'ev-actions');controls.append(
    button('Descargar CSV',()=>download(batchResultsCsv(report),name+'.csv','text/csv;charset=utf-8')),
    button('Descargar JSON',()=>download(batchJson(report),name+'.json','application/json')));
  return controls;
}
async function textFile(file,limit){
  if(!file||!file.size)throw Error('El archivo está vacío.');
  if(file.size>limit)throw Error('El archivo supera el límite de '+num(limit/1048576,1)+' MiB.');
  try{return new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());}
  catch{throw Error('No se pudo leer el archivo como UTF-8.');}
}
function clearDerived(){state.classification=null;state.plan=null;state.progress=null;state.operationError='';state.errors=[];state.notice='';}
function refresh(){if(active?.root.isConnected)active.draw();}
function busy(){return state.phase!=='idle'||state.fileBusy;}
function showErrors(host){
  host.replaceChildren();host.hidden=!state.errors.length;
  if(!state.errors.length)return;
  host.append(el('strong','Revisa los datos del lote'));
  const ul=el('ul');for(const issue of state.errors){const line=Number.isInteger(issue.line)?'Fila '+issue.line+' · ':'';ul.append(el('li',line+issue.message));}host.append(ul);
}
async function runnerReady(){
  if(runner)return runner;
  let catalog;
  try{const res=await fetch('/files/infra/catalogo-vertex-global.json');if(res.ok)catalog=await res.json();}catch{}
  runner??=createBatchRunner({scenarioCatalog:catalog});return runner;
}
async function checkProviders(){
  if(checking)return;
  checking=true;state.providerError='';refresh();
  try{const r=await runnerReady();state.providers=await r.providers();
    if(!state.providers[state.mode]?.available)state.mode=['ollama','live'].find(k=>state.providers[k]?.available)||'';
  }catch(e){state.providers=null;state.mode='';state.providerError=e.message||'No se pudo consultar el estado de los proveedores.';}
  finally{checking=false;refresh();}
}

function editGrid(host,drawSections,onDevice){
  host.replaceChildren();
  if(!state.rows.length)return;
  const rows=state.rows.map((row,i)=>{
    const input=(key,label,multi=false)=>{
      const n=el(multi?'textarea':'input');if(multi)n.rows=2;
      n.value=row[key]||'';n.setAttribute('aria-label',label+' de la fila '+(i+1));n.disabled=busy();
      n.addEventListener('input',()=>{row[key]=n.value;clearDerived();drawSections();});return n;
    };
    const select=el('select');select.disabled=busy();select.setAttribute('aria-label','Nivel esperado de la fila '+(i+1));
    for(const [v,label] of [['','Sin etiqueta'],...Object.entries(names)]){const opt=el('option',label);opt.value=v;select.append(opt);}
    select.value=row.expectedTier||'';select.addEventListener('change',()=>{row.expectedTier=select.value||null;clearDerived();drawSections();});
    const remove=button('Quitar',()=>{state.rows.splice(i,1);clearDerived();refresh();});remove.disabled=busy();remove.setAttribute('aria-label','Quitar fila '+(i+1));
    const actions=el('div',null,'batch-row-actions');actions.append(remove);
    if(onDevice){
      const using=button('Probar en dispositivo',()=>{
        if(!row.prompt.trim()||row.prompt.length>4000){state.errors=[{line:i+2,message:'Para generar en el dispositivo escribe una consulta de hasta 4.000 caracteres. Para GPU, el máximo es 2.000. El editor conserva el texto completo.'}];refresh();return;}
        onDevice(row.prompt,row.expectedTier||null);
      });using.setAttribute('aria-label','Generar esta consulta en mi dispositivo, fila '+(i+1));using.disabled=busy();actions.prepend(using);
    }
    return [input('id','ID'),input('prompt','Consulta',true),select,input('reference','Referencia',true),actions];
  });
  host.append(table(['ID','Consulta','Nivel esperado','Referencia de respuesta',''],rows,'Casos editables del lote'));
}
function drawClassification(host){
  host.replaceChildren();const report=state.classification;host.hidden=!report;if(!report)return;
  host.append(el('h2','Resultado de la clasificación'),el('p','El router eligió un nivel para cada consulta. Las coincidencias se calculan solo con etiquetas suministradas. No se generaron respuestas.','ev-muted'));
  const list=el('div',null,'batch-score');
  for(const s of report.strategies){const tile=el('div');tile.append(el('small',strategies[s.strategy]),el('strong',pct(s.accuracyPct)),el('span',s.correct+' aciertos de '+s.labeledN+' casos etiquetados'));list.append(tile);}
  host.append(list,table(['ID','Nivel esperado','Adaptativa','Premium fija','Complejidad'],report.rows.map(r=>[
    r.id,names[r.expectedTier]||'Sin etiqueta',names[r.predictions.adaptive],names[r.predictions.premium],r.adaptiveDecision.score+' / 100'
  ]),'Predicciones del clasificador por consulta'),exportsFor(report,'clasificacion-lote'));
}

function drawProvider(host){
  host.replaceChildren();host.append(el('h2','Generar con modelos reales'),el('p','La comparación envía cada consulta una vez por estrategia: adaptativa y premium fija. Puedes generar hasta '+MAX_GENERATE_ROWS+' casos.','ev-muted'));
  const available=['ollama','live'].filter(k=>state.providers?.[k]?.available);
  if(!available.length){
    host.append(el('p',checking?'Comprobando los motores disponibles…':state.providerError||'Este servidor no tiene un motor habilitado para el lote. Puedes clasificar tus casos o abrir un informe de inferencia real.','ev-callout'));
    const retry=button('Actualizar disponibilidad',checkProviders);retry.disabled=checking||busy();host.append(retry);return;
  }
  const select=el('select');for(const key of available){const provider=state.providers[key].provider;const opt=el('option',key==='ollama'?modes.ollama:provider==='vertex'?'Vertex AI':modes.live);opt.value=key;select.append(opt);}
  select.value=state.mode;select.disabled=busy();select.addEventListener('change',()=>{state.mode=select.value;state.plan=null;state.operationError='';refresh();});
  const fields=el('div',null,'batch-fields');fields.append(field('Motor de inferencia',select));
  if(state.mode==='live'){
    const input=el('input');input.type='number';input.min='0';input.step='any';input.value=state.budget;input.disabled=busy();
    input.addEventListener('input',()=>{state.budget=input.value;state.plan=null;state.operationError='';quotation.replaceChildren();});
    fields.append(field('Presupuesto total del lote (USD)',input));
  }
  host.append(fields);
  const prepare=button('Preparar plan de inferencia',async()=>{
    if(busy())return;const check=validateBatchRows(state.rows);if(check.errors.length){state.errors=check.errors;state.notice='';refresh();return;}
    state.phase='planning';state.plan=null;state.operationError='';refresh();
    try{const r=await runnerReady();state.plan=await r.plan(check.rows,{mode:state.mode,...(state.mode==='live'?{budgetUsd:Number(state.budget)}:{})});}
    catch(e){state.operationError=e.message||'No fue posible preparar el plan.';}
    finally{state.phase='idle';refresh();}
  });
  prepare.disabled=busy()||!state.rows.length||state.rows.length>MAX_GENERATE_ROWS;
  const quotation=el('div');host.append(prepare,quotation);
  if(!state.rows.length||state.rows.length>MAX_GENERATE_ROWS)host.append(el('p',!state.rows.length?'Agrega casos para preparar el plan.':'Este lote supera el máximo de '+MAX_GENERATE_ROWS+' casos de generación. La clasificación admite hasta '+MAX_CLASSIFY_ROWS+'.','ev-muted'));
  if(state.operationError){const error=el('p',state.operationError,'batch-error');error.setAttribute('role','alert');host.append(error);}
  if(!state.plan||state.phase==='running')return;
  const p=state.plan;
  quotation.append(el('h3','Revisa el plan antes de ejecutar'),el('p',p.cases.length+' casos · '+p.plannedCalls+' solicitudes · '+(p.mode==='ollama'?modes.ollama:p.provider)+'.'));
  if(p.mode==='live')quotation.append(el('p','Máximo total autorizado '+usd(p.maximumTotalUsd)+'. Tope por petición '+usd(p.perRequestCapUsd)+'.'));
  else quotation.append(el('p','Máximo facturable por API externa: US$ 0. Ollama usa el equipo del servidor. El costo de energía y hardware no se mide.'));
  const ids=(Array.isArray(p.models)?p.models:Object.values(p.models||{})).map(m=>typeof m==='string'?m:m.id||m.modelId).filter(Boolean);
  if(ids.length)quotation.append(el('p','Modelos disponibles: '+ids.join(' · '),'ev-muted'));
  quotation.append(button('Confirmar y ejecutar '+p.plannedCalls+' solicitudes',()=>runConfirmed(p),true));
}

async function runConfirmed(plan){
  if(busy()||plan!==state.plan)return;
  state.phase='running';state.progress=null;state.report=null;state.review=null;state.operationError='';cancelController=new AbortController();refresh();
  try{const r=await runnerReady();const result=await r.run(plan,{signal:cancelController.signal,confirmLiveBudget:plan.mode==='live',onProgress:snapshot=>{state.progress=snapshot;refresh();}});
    state.report=result;state.reportOrigin='Ejecución en esta pestaña';state.review=result;
  }catch(e){state.operationError=e.message||'La ejecución se interrumpió.';}
  finally{state.phase='idle';state.plan=null;cancelController=null;refresh();}
}
function drawProgress(host){
  host.replaceChildren();host.hidden=state.phase!=='running';if(host.hidden)return;
  const cases=state.progress?.cases||state.plan?.cases||[];
  const rows=cases.map(c=>[c.id,...['adaptive','premium'].map(k=>statuses[c.runs?.[k]?.status]||'Pendiente')]);
  const done=cases.flatMap(c=>Object.values(c.runs||{})).filter(r=>['success','error','cancelled','skipped'].includes(r.status)).length;
  host.append(el('h2','Ejecución en curso'),el('p',done+' / '+(cases.length*2)+' solicitudes finalizadas.'),table(['ID','Adaptativa','Premium fija'],rows,'Avance de cada caso'));
  const stop=button(cancelController?.signal.aborted?'Cancelando…':'Cancelar ejecución',()=>{cancelController?.abort();runner?.cancel();refresh();});stop.disabled=cancelController?.signal.aborted===true;
  host.append(stop,el('p','Cancelar detiene los casos pendientes. Una solicitud ya enviada puede haber consumido recursos.','ev-muted'));
}

function importReport(report,origin){
  const reviewed=reviewBatchReport(report);
  state.review=reviewed;state.report=reviewed;state.reportOrigin=origin;
}
function drawReport(host){
  const r=state.review;host.replaceChildren();host.hidden=!r;if(!r)return;
  const summary=r.summary||summarizeGeneratedBatch(r);
  host.append(el('h2','Informe de inferencia'),el('p',state.reportOrigin+' · '+(r.provider||r.mode)+' · '+r.cases.length+' casos.','ev-muted'));
  if(state.reportOrigin==='Archivo importado')host.append(el('p','El visor comprobó la coherencia interna. Los orígenes, tiempos y respuestas proceden del archivo.','ev-muted'));
  const s=summary;
  const cards=el('div',null,'batch-score');
  const metric=(label,value,desc)=>{const box=el('div');box.append(el('small',label),el('strong',value),el('span',desc));cards.append(box);};
  metric('Pares completos',s.completedPairs+' / '+s.plannedCases,s.successfulCalls+' solicitudes completadas');
  metric('Ahorro del modelo tarifario',Number.isFinite(s.paired.savingsPct)?num(s.paired.savingsPct)+' %':'Sin base comparable',s.paired.costedPairs+' pares con ambos costos');
  metric('Throughput del lote',Number.isFinite(s.runThroughputRps)?num(s.runThroughputRps,3)+' req/s':'Sin medición',num(s.elapsedMs,0)+' ms de ventana total');
  const policyRows=['adaptive','premium'].map(key=>{const m=s.strategies[key];return [
    strategies[key],m.successful+' / '+s.plannedCases,m.correct+' / '+m.labeledN,Number.isFinite(m.meanRougeLF1Pct)?num(m.meanRougeLF1Pct)+' % · n='+m.qualityN:'Sin referencia evaluable',
    Number.isFinite(m.meanLatencyMs)?num(m.meanLatencyMs)+' ms · n='+m.latencyN:'Sin medición',usd(key==='adaptive'?s.paired.adaptivePer1kUsd:s.paired.premiumPer1kUsd)
  ];});
  const usage=el('details',null,'ev-details');usage.append(el('summary','Totales de uso y datos faltantes'),
    table(['Estrategia','Tokens entrada / salida','Solicitudes con tokens','Costo conocido','Sin costo conocido','Salidas truncadas'],['adaptive','premium'].map(k=>{
      const m=s.strategies[k];return [strategies[k],num(m.inputTokens,0)+' / '+num(m.outputTokens,0),m.tokenKnownN+' / '+m.dispatched,usd(m.knownCostUsd),m.unknownCostN,m.partialN];
    }),'Consumo observado por estrategia'));
  const resultStatus={completed:'Completado',cancelled:'Cancelado',partial:'Parcial',running:'En curso'}[r.status]||r.status;
  host.append(cards,el('p','Estado: '+resultStatus+'. Solicitudes enviadas: '+s.dispatchedCalls+'. Errores o envíos sin confirmar: '+s.failedOrUnconfirmedCalls+'.','ev-muted'),
    table(['Estrategia','Completadas','Rutas correctas / etiquetadas','ROUGE-L F1','Latencia media','USD por mil · pares comparables'],policyRows,'Comparación medida de las estrategias'),
    el('p',r.mode==='ollama'?'En Ollama, los costos disponibles valoran tokens observados con tarifas de referencia. La energía y el equipo no se midieron.':'Las estimaciones de proveedor usan tokens y precios configurados. La facturación final se comprueba en la cuenta del proveedor.','ev-muted'));
  const rows=[];
  for(const c of r.cases)for(const k of ['adaptive','premium']){
    const run=c.runs?.[k]||{}, status=statuses[run.status]||'Sin dato';
    const response=el('details');response.append(el('summary','Ver caso'),el('strong','Consulta'),el('p',c.prompt,'answer-text'));
    if(c.reference)response.append(el('strong','Referencia'),el('p',c.reference,'answer-text'));
    if(run.answer)response.append(el('strong','Respuesta'),el('p',run.answer,'answer-text'));
    if(run.error)response.append(el('p',typeof run.error==='string'?run.error:run.error.message||run.error.code||'Fallo de la solicitud.','batch-error'));
    if(run.requestId)response.append(el('small','ID de solicitud: '+run.requestId));
    rows.push([c.id,strategies[k],status,names[run.tier]||'Sin nivel',run.modelId||'Sin modelo',num(run.inputTokens,0)+' / '+num(run.outputTokens,0),usd(run.costUsd),response]);
  }
  const details=el('details',null,'ev-details');details.append(el('summary','Ver respuestas y consumo por caso'),
    table(['ID','Estrategia','Estado','Nivel','Modelo','Tokens entrada / salida','Costo tarifario','Consulta y respuesta'],rows,'Resultados por caso y estrategia'));
  host.append(usage,details,exportsFor(state.report,'informe-inferencia-lote'));
}

export function renderBatch(container,{onDevice}={}){
  const root=el('div',null,'ev ev-stack batch');container.replaceChildren(root);
  const input=section('Preparar los casos','Pega un CSV UTF-8 o selecciona un archivo de hasta 2 MiB. Puedes dejar en blanco el nivel esperado y la referencia cuando los desconozcas.');
  const paste=el('textarea',null,'ask');paste.rows=4;paste.value=state.source;
  const heading=el('label','CSV con id, consulta, nivel y referencia','batch-field');heading.append(paste);
  const csvFile=el('input');csvFile.type='file';csvFile.accept='.csv,text/csv';const selectFile=field('Importar archivo CSV',csvFile);
  const errorBox=el('div',null,'batch-error');errorBox.setAttribute('role','alert');
  const notice=el('p',null,'ev-muted');notice.setAttribute('role','status');
  function acceptCsv(text){
    state.source=text;paste.value=text;
    const parsed=parseBatchCsv(text);
    if(parsed.errors.length){state.errors=parsed.errors;state.notice=state.rows.length?'El editor conserva los casos anteriores.':'';refresh();return;}
    clearDerived();state.rows=parsed.rows.map(row=>({...row}));state.notice='Se importaron '+state.rows.length+' casos.';refresh();
  }
  paste.addEventListener('input',()=>{state.source=paste.value;readCsv.disabled=busy()||!state.source.trim();});
  csvFile.addEventListener('change',async()=>{
    const file=csvFile.files[0];if(!file||busy())return;
    state.fileBusy=true;refresh();
    try{acceptCsv(await textFile(file,MAX_CSV_BYTES));}
    catch(e){state.errors=[{message:e.message}];}
    finally{state.fileBusy=false;csvFile.value='';refresh();}
  });
  const actions=el('div',null,'ev-actions');
  const readCsv=button('Revisar CSV',()=>acceptCsv(paste.value)),sample=button('Usar lote de ejemplo',()=>acceptCsv(batchTemplateCsv()));
  const template=button('Descargar CSV de ejemplo',()=>download(batchTemplateCsv(),'ejemplo-tres-niveles.csv','text/csv;charset=utf-8'));
  actions.append(readCsv,sample,template);input.append(heading,selectFile,actions,notice,errorBox);
  const editor=section('Revisar y clasificar','Revisa los campos y corrige las etiquetas antes de evaluar. La clasificación de hasta '+MAX_CLASSIFY_ROWS+' consultas ocurre en tu navegador.');
  const grid=el('div',null,'batch-editor'),rowCount=el('p',null,'ev-muted'),rowActions=el('div',null,'ev-actions');
  const add=button('Agregar fila',()=>{state.rows.push(empty());clearDerived();refresh();});
  const classify=button('Clasificar sin costo',async()=>{
    if(busy())return;const parsed=validateBatchRows(state.rows);
    if(parsed.errors.length){state.errors=parsed.errors;state.notice='';refresh();return;}
    state.phase='classifying';state.errors=[];refresh();
    try{await new Promise(resolve=>setTimeout(resolve,0));state.classification=classifyBatch(parsed.rows);}
    catch(e){state.errors=[{message:e.message||'No se pudo clasificar el lote.'}];}
    finally{state.phase='idle';refresh();}
  },true);
  rowActions.append(add,classify);editor.append(rowCount,grid,rowActions);
  if(onDevice)editor.append(el('p','«Probar en dispositivo» lleva una consulta a CPU o GPU. Tu lote queda guardado en esta pestaña. La comparación por pares se realiza con los motores del servidor.','ev-muted'));
  const classification=section(''),provider=section(''),progress=section(''),report=section('');
  const imported=section('Abrir un informe real','Revisa el ejemplo medido con Ollama o abre el JSON de otro lote. Los archivos seleccionados se procesan en este navegador.');
  const jsonFile=el('input');jsonFile.type='file';jsonFile.accept='.json,application/json';const importStatus=el('p',null,'batch-error');importStatus.setAttribute('role','alert');
  async function openReport(read,origin){
    if(busy())return;
    state.fileBusy=true;state.importError='';refresh();
    try{importReport(await read(),origin);}
    catch(e){state.importError=e.message||'No se pudo abrir el informe.';}
    finally{state.fileBusy=false;refresh();}
  }
  jsonFile.addEventListener('change',async()=>{const file=jsonFile.files[0];if(file)await openReport(()=>textFile(file,MAX_BATCH_REPORT_BYTES),'Archivo importado');jsonFile.value='';});
  const example=button('Abrir ejemplo medido',()=>openReport(async()=>{
    const res=await fetch(measuredPath);if(!res.ok)throw Error('No se pudo cargar el ejemplo medido.');return res.text();
  },'Ejemplo medido del proyecto'));
  const reviewActions=el('div',null,'batch-fields');reviewActions.append(example,field('Abrir informe JSON',jsonFile));imported.append(reviewActions,importStatus);
  root.append(input,editor,classification,provider,progress,imported,report);
  function drawSections(){
    showErrors(errorBox);notice.textContent=state.notice;drawClassification(classification);drawProvider(provider);drawProgress(progress);drawReport(report);
    rowCount.textContent=state.rows.length?state.rows.length+' casos en revisión.':'Agrega una fila, importa un CSV o usa el lote de ejemplo.';
    importStatus.textContent=state.importError||'';importStatus.hidden=!state.importError;
    for(const c of [sample,csvFile,paste,jsonFile,example])c.disabled=busy();
    readCsv.disabled=busy()||!state.source.trim();add.disabled=busy()||state.rows.length>=MAX_CLASSIFY_ROWS;
    classify.disabled=busy()||!state.rows.length;classify.textContent=state.phase==='classifying'?'Clasificando…':'Clasificar sin costo';
  }
  function draw(){editGrid(grid,drawSections,onDevice);drawSections();}
  active={root,draw};draw();
  if(!state.providers&&!state.providerError)void checkProviders();
}
