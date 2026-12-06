// Local structural verification of a Nexo batch report. No network, storage or credentials.
import {MAX_BATCH_REFERENCE, MAX_GENERATE_ROWS, summarizeGeneratedBatch} from './batch-data.mjs';
import {rougeLF1} from './benchmark.mjs';

export const MAX_BATCH_REPORT_BYTES = 8 * 1024 * 1024;
const tiers = ['economy','standard','premium'];
const strategies = ['adaptive','premium'];
const statuses = ['pending','running','success','error','cancelled','skipped'];
const capPerRequest = 0.05;
// Budget the exact LCS evaluation across an entire offline import.
const maxLexicalComparisons = 64000000;
const words = text => (text.toLocaleLowerCase('es').normalize('NFC').match(/[\p{L}\p{N}]+/gu) || []).length;
const headerFields = ['version','id','mode','provider','status','startedAt','endedAt','plannedCalls','dispatchedCalls',
  'budgetUsd','perRequestCapUsd','maximumTotalUsd','reservedUsd','models','scenarioCatalog','cases'];
const rowFields = ['id', 'prompt', 'expectedTier', 'reference', 'order', 'runs'];
const runFields = ['strategy','status','mode','provider','tier','modelId','answer','inputTokens','outputTokens','cachedInputTokens',
  'tokenSource','costUsd','costBasis','billedUsd','latencyMs','requestId','error','dispatchStartedAt','completedAt',
  'feeCapUsd','reservedUsd','checkedMaxUsd','providerCalls','cacheStatus','partial'];
const hasFields = (obj,fields) => fields.every(key=>Object.hasOwn(obj,key));
const select = (obj,fields) => Object.fromEntries(fields.map(key=>[key,obj[key]]));
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const finite = n => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const integer = n => Number.isSafeInteger(n) && n >= 0;
const near = (a,b) => finite(a) && finite(b) && Math.abs(a-b) <= 1e-11 + 1e-8*Math.max(a,b);
const plainId = (s,max=160) => typeof s === 'string' && s.trim().length>0 && s.length<=max && !/[\u0000-\u001f\u007f]/u.test(s);
const bodyText = (s,max) => typeof s === 'string' && s.trim().length>0 && s.length<=max;
const nil = x => x == null;
const utc = t => typeof t === 'string' && /^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(t) && Number.isFinite(Date.parse(t)) && new Date(t).toISOString().slice(0,19)===t.slice(0,19);
const bytes = new TextEncoder();

function insist(condition,message) {
  if(!condition) throw Error('Informe de lote inválido. '+message);
}

// JSON.parse accepts repeated names. Reject those ambiguities even for escaped key spellings.
function checkMembers(text) {
  const containers=[];
  for(let pos=0;pos<text.length;pos++){
    const char=text[pos];
    if(char==='{' || char==='['){
      containers.push(char==='{' ? new Set() : null);
      insist(containers.length<=32,'Demasiados niveles de anidación en el JSON.');
    } else if(char==='}' || char===']') containers.pop();
    else if(char==='"'){
      const start=pos++;
      while(pos<text.length && text[pos]!=='"'){
        if(text[pos]==='\\')pos++;
        pos++;
      }
      let after=pos+1;
      while(/[\x20\r\n\t]/.test(text[after]??''))after++;
      if(text[after]!==':')continue;
      const siblings=containers.at(-1);
      const name=JSON.parse(text.slice(start,pos+1));
      insist(!siblings.has(name),'Un objeto del JSON contiene un campo duplicado.');
      siblings.add(name);
    }
  }
}

function readInput(input) {
  let text;
  if(typeof input==='string') text=input;
  else {
    insist(record(input),'Se esperaba un informe JSON de Nexo.');
    try {
      text=JSON.stringify(input,(key,value)=>{
        if(typeof value==='number'&&!Number.isFinite(value)) throw Error('nonfinite');
        return value;
      });
    } catch { throw Error('Informe de lote inválido. El documento no es un objeto JSON serializable.'); }
  }
  insist(typeof text==='string' && text.length<=MAX_BATCH_REPORT_BYTES && bytes.encode(text).byteLength<=MAX_BATCH_REPORT_BYTES,'El archivo supera el límite de 8 MiB.');
  let report;
  try { report=JSON.parse(text.replace(/^\uFEFF/,'')); } catch { throw Error('Informe de lote inválido. No se pudo leer el JSON UTF-8.'); }
  checkMembers(text);
  insist(record(report) && report.version===1 && hasFields(report,headerFields),'Versión o estructura no admitida. Selecciona un lote de Nexo exportado por el ejecutor.');
  return report;
}

function checkPrice(model,where) {
  insist(record(model) && plainId(model.id) && finite(model.inputRate) && finite(model.outputRate) &&
    (nil(model.cachedInputRate)||(finite(model.cachedInputRate)&&model.cachedInputRate<=model.inputRate)),where+': catálogo de precios por millón de tokens inválido.');
}

function identity(report) {
  const live=report.mode==='live';
  insist(typeof report.id==='string' && uuid.test(report.id) && ((live && ['vertex','gemini','bedrock'].includes(report.provider)) || (report.mode==='ollama' && report.provider==='ollama')),
    'ID de corrida, modo o proveedor incompatibles.');
  insist(['running','completed','cancelled','partial'].includes(report.status),'Estado de corrida no admitido.');
  insist(utc(report.startedAt) && (report.status==='running' ? nil(report.endedAt) : utc(report.endedAt) && Date.parse(report.endedAt)>=Date.parse(report.startedAt)),'Intervalo UTC de corrida inválido.');
  insist(Array.isArray(report.cases) && report.cases.length>=1 && report.cases.length<=MAX_GENERATE_ROWS && report.plannedCalls===report.cases.length*2,'Se esperan de 1 a 12 casos, con dos llamadas planificadas por caso.');
  insist(Array.isArray(report.models) && report.models.length===3,'Se requieren tres modelos declarados.');
  const models=new Map(),modelIds=new Set();
  for(const m of report.models){
    insist(record(m) && tiers.includes(m.tier) && !models.has(m.tier) && plainId(m.id) && !modelIds.has(m.id),'Nivel o ID de modelo ausente, repetido o inválido.');
    if(live) checkPrice(m,m.tier);
    else insist(m.installed===true,'Modelo Ollama sin instalación declarada.');
    if(m.name!==undefined) insist(plainId(m.name),'Nombre de modelo inválido.');
    models.set(m.tier,m);modelIds.add(m.id);
  }
  if(!nil(report.scenarioCatalog)){
    insist(!live && record(report.scenarioCatalog),'El catálogo de escenario no es válido.');
    for (const tier of tiers) {
      const tariff=report.scenarioCatalog[tier];
      checkPrice(tariff,'Escenario '+tier);
      insist(plainId(tariff.priceSource,2048) && plainId(tariff.priceCheckedOn), 'Falta la fuente o fecha declarada de la tarifa.');
    }
  }
  if(live){
    insist(finite(report.budgetUsd) && report.budgetUsd>0 && report.budgetUsd<=capPerRequest*report.plannedCalls && finite(report.perRequestCapUsd) && report.perRequestCapUsd>=1e-6 && near(Math.round(report.perRequestCapUsd*1e6)/1e6,report.perRequestCapUsd) && report.perRequestCapUsd<=capPerRequest &&
      near(report.maximumTotalUsd,report.plannedCalls*report.perRequestCapUsd) && report.maximumTotalUsd<=report.budgetUsd+1e-10,'El presupuesto declarado no cubre las reservas planificadas.');
  } else {
    for(const name of ['budgetUsd','perRequestCapUsd','maximumTotalUsd','reservedUsd']) insist(nil(report[name])||report[name]===0,'Ollama local no puede declarar un presupuesto facturado o reservado.');
  }
  return {live,models,caseIds:new Set(),prompts:new Set(),requestIds:new Set(),lexicalWork:0,dispatched:0,reserved:0,successes:0,unfinished:0};
}

function withinRun(stamp,report) {
  return utc(stamp) && Date.parse(stamp)>=Date.parse(report.startedAt) &&
    (nil(report.endedAt)||Date.parse(stamp)<=Date.parse(report.endedAt));
}

function checkUsage(run,report,ctx,label) {
  const requireIt=(ok,why)=>insist(ok,label+': '+why);
  requireIt(tiers.includes(run.tier) && (run.strategy!=='premium'||run.tier==='premium') &&
    ctx.models.get(run.tier)?.id===run.modelId,'la ruta o el modelo difieren del catálogo o de la estrategia.');
  requireIt(bodyText(run.answer,120000) && run.tokenSource==='provider' && integer(run.inputTokens) && run.inputTokens>0 &&
    integer(run.outputTokens) && run.outputTokens>0 && finite(run.latencyMs),'se requieren respuesta, tokens de proveedor y latencia válidos.');
  requireIt(run.providerCalls===1 && run.cacheStatus==='off' && typeof run.partial==='boolean','se requiere exactamente una inferencia con la caché de respuestas desactivada.');
  requireIt(ctx.live ? integer(run.cachedInputTokens)&&run.cachedInputTokens<=run.inputTokens : run.cachedInputTokens===null,'tokens de entrada cacheados imposibles.');
  requireIt(ctx.live ? finite(run.checkedMaxUsd)&&run.checkedMaxUsd<=run.feeCapUsd : run.checkedMaxUsd===null,'el tope comprobado no concuerda con la modalidad.');
  requireIt(typeof run.requestId==='string' && uuid.test(run.requestId) && !ctx.requestIds.has(run.requestId),'identificador de solicitud ausente o duplicado.');
  ctx.requestIds.add(run.requestId);
  requireIt(nil(run.error),'el resultado satisfactorio declara un error.');
  const rate=ctx.live?ctx.models.get(run.tier):report.scenarioCatalog?.[run.tier];
  const expectedBasis=ctx.live?'provider-estimate':rate?'ollama-scenario':'unmeasured';
  requireIt(run.costBasis===expectedBasis,'la base económica contradice el modo o el catálogo.');
  if(!rate){requireIt(nil(run.costUsd),'un importe requiere catálogo.');return;}
  const cached=run.cachedInputTokens??0;
  const expected=((run.inputTokens-cached)*rate.inputRate+cached*(rate.cachedInputRate??rate.inputRate)+run.outputTokens*rate.outputRate)/1e6;
  requireIt(near(run.costUsd,expected),'el costo declarado no coincide con tokens y tarifas.');
  if(ctx.live)requireIt(run.costUsd<=run.feeCapUsd+1e-10,'el costo informado excede el tope autorizado.');
}

function checkRun(run,strategy,row,report,ctx) {
  const label=row.id+' / '+strategy;
  const requireIt=(ok,why)=>insist(ok,label+': '+why);
  requireIt(record(run)&&hasFields(run,runFields)&&run.strategy===strategy&&statuses.includes(run.status),'estado o estrategia inválidos.');
  requireIt(run.mode===report.mode && (run.provider===report.provider),'modo o proveedor incompatibles con la corrida.');
  requireIt(run.billedUsd===null,'la aplicación no registra cargos facturados.');
  const dispatched=!nil(run.dispatchStartedAt);
  const terminal=['success','error','cancelled','skipped'].includes(run.status);
  if(dispatched){
    requireIt(withinRun(run.dispatchStartedAt,report),'hora de despacho fuera del intervalo de corrida.');
    ctx.dispatched++;
    requireIt(!['skipped','pending'].includes(run.status),'un estado pendiente u omitido no puede tener despacho.');
  } else requireIt(!['success','error','running'].includes(run.status),'el estado requiere un despacho.');
  if(!nil(run.completedAt))requireIt(withinRun(run.completedAt,report) && terminal && (!dispatched || Date.parse(run.completedAt)>=Date.parse(run.dispatchStartedAt)),'hora final inconsistente.');
  if(dispatched && terminal){
    requireIt(!nil(run.completedAt) && finite(run.latencyMs),'falta la hora de cierre o la latencia de la llamada.');
  }
  if(!dispatched)requireIt(nil(run.completedAt)&&nil(run.latencyMs)&&nil(run.requestId),'hay datos de una solicitud que nunca se despachó.');
  if(ctx.live){
    requireIt((!dispatched&&nil(run.feeCapUsd))||near(run.feeCapUsd,report.perRequestCapUsd),'tope individual incoherente.');
    requireIt(dispatched?near(run.reservedUsd,report.perRequestCapUsd):nil(run.reservedUsd)||run.reservedUsd===0,'la reserva no corresponde a la llamada despachada.');
    ctx.reserved+=dispatched?run.reservedUsd:0;
  } else requireIt((nil(run.feeCapUsd)||run.feeCapUsd===0)&&(nil(run.reservedUsd)||run.reservedUsd===0),'una llamada Ollama local no reserva dinero.');
  if(run.status==='success'){checkUsage(run,report,ctx,label);ctx.successes++;}
  else{
    requireIt(run.costBasis==='unmeasured','una llamada sin resultado medido no tiene base económica.');
    for(const field of ['answer','inputTokens','outputTokens','cachedInputTokens','costUsd','tier','modelId','checkedMaxUsd','providerCalls','cacheStatus','partial','tokenSource']){
      requireIt(nil(run[field])||(field==='answer'&&run.answer===''),'un registro sin generación lograda contiene '+field+'.');
    }
    if(!nil(run.requestId)){
      requireIt(typeof run.requestId==='string' && uuid.test(run.requestId)&&!ctx.requestIds.has(run.requestId),'identificador de solicitud inválido o duplicado.');
      ctx.requestIds.add(run.requestId);
    }
    if(!nil(run.latencyMs))requireIt(dispatched&&finite(run.latencyMs),'latencia sin despacho o inválida.');
    if(!nil(run.error))requireIt(['error','cancelled'].includes(run.status)&&record(run.error)&&plainId(run.error.code)&&bodyText(run.error.message,8192),'detalle de error inválido.');
    if(run.status==='error')requireIt(!nil(run.error),'falta detalle del error.');
    if(!terminal)ctx.unfinished++;
  }
}

export function reviewBatchReport(input) {
  const report=select(readInput(input),headerFields);
  const ctx=identity(report);
  for(const [index,rawRow] of report.cases.entries()){
    insist(record(rawRow)&&hasFields(rawRow,rowFields),'Faltan campos requeridos de caso.');
    const row=select(rawRow,rowFields);
    report.cases[index]=row;
    insist(record(row)&&plainId(row.id,64)&&row.id===row.id.trim()&&!ctx.caseIds.has(row.id),'ID de caso vacío, repetido o inválido.');
    ctx.caseIds.add(row.id);
    insist(bodyText(row.prompt,12000)&&(nil(row.reference)||bodyText(row.reference,MAX_BATCH_REFERENCE))&&(nil(row.expectedTier)||tiers.includes(row.expectedTier)),row.id+': consulta, referencia o nivel esperado inválidos.');
    const question=row.prompt.trim().normalize('NFC');
    insist(!ctx.prompts.has(question),row.id+': la consulta está duplicada.');
    ctx.prompts.add(question);
    insist(Array.isArray(row.order)&&row.order.length===2&&strategies.every(s=>row.order.includes(s))&&record(row.runs)&&Object.keys(row.runs).length===2,row.id+': se requieren exactamente dos estrategias diferentes.');
    for(const strategy of row.order){
      const rawRun=row.runs[strategy];
      checkRun(rawRun,strategy,row,report,ctx);
      const run=select(rawRun,runFields);
      row.runs[strategy]=run;
      const success=run.status==='success';
      run.routeCorrect=success && row.expectedTier!==null ? run.tier===row.expectedTier : null;
      if(success && row.reference){
        ctx.lexicalWork+=words(run.answer)*words(row.reference);
        insist(ctx.lexicalWork<=maxLexicalComparisons,'Las referencias y respuestas exceden el límite de cálculo de ROUGE-L para una revisión local.');
        run.rougeLF1Pct=100*rougeLF1(run.answer,row.reference);
      } else run.rougeLF1Pct=null;
    }
    const first=row.runs[row.order[0]],second=row.runs[row.order[1]];
    if(!nil(second.dispatchStartedAt)) insist(!nil(first.completedAt)&&Date.parse(second.dispatchStartedAt)>=Date.parse(first.completedAt),row.id+': el orden de despacho contradice la secuencia declarada.');
  }
  insist(report.dispatchedCalls===ctx.dispatched && ctx.dispatched<=report.plannedCalls,'El contador de llamadas no coincide con los despachos.');
  if(ctx.live)insist(near(report.reservedUsd,ctx.reserved)&&ctx.reserved<=report.budgetUsd+1e-10,'La reserva total no coincide con las llamadas despachadas o supera el presupuesto.');
  insist(report.status==='running' || ctx.unfinished===0,'Un informe final contiene llamadas pendientes o en curso.');
  insist(report.status!=='completed'||ctx.successes===report.plannedCalls,'Un informe completado requiere todas sus generaciones satisfactorias.');
  insist(report.status!=='partial'||ctx.successes<report.plannedCalls,'Un informe parcial declara todas las generaciones exitosas.');
  // Remove untrusted derived fields. UI and JSON export receive the recomputed summary.
  const notes=['El archivo declara proveedor, modelos, tokens y respuestas. Se comprueba la coherencia interna. Verificar autoría, ejecución externa o facturación requiere evidencia independiente.'];
  if(ctx.successes<report.plannedCalls)notes.push('Hay llamadas incompletas. Los pares comparables se calculan con éxitos en ambas estrategias.');
  const summary=summarizeGeneratedBatch(report);
  return {...report, schema:'nexo-batch-v1',origin:{mode:report.mode,provider:report.provider,id:report.id,declared:true,authenticated:false},
    caseCount:report.cases.length,summary,policies:summary.strategies,comparison:summary.paired,notes};
}
