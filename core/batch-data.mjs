import {classify} from './engine.mjs';
import {rougeLF1} from './benchmark.mjs';

export const MAX_CLASSIFY_ROWS=100;
export const MAX_GENERATE_ROWS=12;
export const MAX_CSV_BYTES=2*1024*1024;
export const MAX_BATCH_REFERENCE=4000;
export const BATCH_TIERS=Object.freeze(['economy','standard','premium']);
const strategies=['adaptive','premium'];
const types={economy:'simple',standard:'generation',premium:'reasoning'};
const tierLabels={economy:'económico',standard:'intermedio',premium:'premium'};
const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
const aliases=new Map([
  ['economy','economy'],['economico','economy'],['economica','economy'],['economic','economy'],
  ['standard','standard'],['estandar','standard'],['intermedio','standard'],['intermedia','standard'],
  ['premium','premium']
]);
export const BATCH_EXAMPLES=Object.freeze([
  {id:'E-01',prompt:'¿Qué significa la sigla DNS?',expectedTier:'economy',reference:'Sistema de nombres de dominio.'},
  {id:'M-02',prompt:'Redacta un aviso breve: el mantenimiento será el miércoles a las 09:00.',expectedTier:'standard',reference:'El mantenimiento se realizará el miércoles a las 09:00.'},
  {id:'P-03',prompt:'Compara enlaces terrestres y satelitales para una escuela aislada. Justifica qué dato pedirías antes de elegir.',expectedTier:'premium',reference:null}
].map(Object.freeze));

export function normalizeBatchTier(value){
  if(value===null||value===undefined||value==='')return null;
  if(typeof value!=='string')return undefined;
  const text=normalize(value);return text===''?null:aliases.get(text);
}

const error=(line,field,message)=>({line,field,message});
export function validateBatchRows(input,{maxRows=MAX_CLASSIFY_ROWS}={}){
  const errors=[],rows=[],seen=new Map();
  if(!Number.isInteger(maxRows)||maxRows<1||maxRows>MAX_CLASSIFY_ROWS)throw new RangeError('El máximo de validación debe estar entre 1 y 100.');
  if(!Array.isArray(input)||input.length<1)return {rows:[],errors:[error(1,'archivo','Incluye al menos una consulta debajo de los encabezados.')]};
  if(input.length>maxRows)return {rows:[],errors:[error(1,'archivo','El lote contiene '+input.length+' consultas. El máximo permitido es '+maxRows+'.')]};
  input.forEach((raw,index)=>{
    const line=index+2;
    if(!raw||typeof raw!=='object'||Array.isArray(raw)){errors.push(error(line,'fila','Cada registro debe contener ID y consulta.'));return;}
    const id=typeof raw.id==='string'?raw.id.trim():'';
    const p=raw.prompt??raw.consulta, query=typeof p==='string'?p:'';
    const label=normalizeBatchTier(raw.expectedTier??raw.nivel);
    const ref=raw.reference??raw.referencia??null;
    if(!id||id.length>64||/[\u0000-\u001f\u007f]/u.test(id))errors.push(error(line,'id','Usa un ID único de 1 a 64 caracteres y sin saltos ni controles.'));
    else if(seen.has(id))errors.push(error(line,'id','ID repetido «'+id+'». Ya aparece en la fila '+seen.get(id)+'.'));
    else seen.set(id,line);
    if(!query.trim()||query.length>12000||query.includes('\u0000'))errors.push(error(line,'consulta','La consulta debe contener entre 1 y 12 000 caracteres y no puede incluir NUL.'));
    if(label===undefined)errors.push(error(line,'nivel','Usa económico, intermedio, premium o deja la celda vacía.'));
    if(ref!==null&&(typeof ref!=='string'||ref.length>MAX_BATCH_REFERENCE||ref.includes('\u0000')))errors.push(error(line,'referencia','La referencia admite hasta 4 000 caracteres y no puede incluir NUL.'));
    rows.push({id,prompt:query,expectedTier:label??null,reference:typeof ref==='string'&&ref.trim()?ref:null});
  });
  return {rows:errors.length?[]:rows,errors};
}

const headerKeys=new Map([
  ['id','id'],['consulta','prompt'],['prompt','prompt'],['nivel','expectedTier'],
  ['nivel esperado','expectedTier'],['expectedtier','expectedTier'],['expected_tier','expectedTier'],
  ['referencia','reference'],['reference','reference']
]);

function scanCsv(s,delimiter){
  const records=[];let row=[],value='',state='start',line=1,rowLine=1;
  const finishCell=()=>{row.push(value);value='';state='start';};
  const finishRow=()=>{finishCell();if(!(row.length===1&&!row[0].trim()))records.push({line:rowLine,values:row});row=[];};
  for(let i=0;i<s.length;i++){
    const c=s[i],newline=c==='\r'||c==='\n';
    if(state==='quoted'){
      if(c==='"'){
        if(s[i+1]==='"'){value+='"';i++;}
        else state='closed';
      }else if(newline){
        if(c==='\r'&&s[i+1]==='\n'){value+='\r\n';i++;}else value+=c;
        line++;
      }else value+=c;
      continue;
    }
    if(c===delimiter){finishCell();continue;}
    if(newline){
      if(c==='\r'&&s[i+1]==='\n')i++;
      finishRow();line++;rowLine=line;
      if(records.length>MAX_CLASSIFY_ROWS+1)return {error:error(line,'archivo','El lote supera las 100 consultas permitidas.')};
      continue;
    }
    if(state==='closed')return {error:error(line,'archivo','Después de las comillas de cierre debe venir un separador o un salto de línea.')};
    if(c==='"'){
      if(state!=='start')return {error:error(line,'archivo','Una comilla dentro de una celda requiere encerrar la celda y duplicar la comilla.')};
      state='quoted';
    }else{value+=c;state='plain';}
  }
  if(state==='quoted')return {error:error(rowLine,'archivo','La celda entrecomillada no tiene comillas de cierre.')};
  finishRow();return {records};
}

function guessDelimiter(s){
  let commas=0,semis=0,quoted=false;
  for(let i=0;i<s.length;i++){
    const c=s[i];
    if(c==='"'){
      if(quoted&&s[i+1]==='"'){i++;continue;}
      quoted=!quoted;
    }else if(!quoted){
      if(c==='\r'||c==='\n'){if(commas||semis)break;}
      if(c===',')commas++;if(c===';')semis++;
    }
  }
  return semis>commas?';':',';
}

export function parseBatchCsv(text,{maxRows=MAX_CLASSIFY_ROWS}={}){
  const fail=(e,delimiter=null)=>({rows:[],errors:[e],delimiter});
  if(text instanceof Uint8Array||text instanceof ArrayBuffer){
    if(text.byteLength>MAX_CSV_BYTES)return fail(error(1,'archivo','El CSV supera el máximo de 2 MiB.'));
    try{text=new TextDecoder('utf-8',{fatal:true}).decode(text);}
    catch{return fail(error(1,'archivo','La codificación no es UTF-8 válida. Guarda el CSV como UTF-8.'));}
  }
  if(typeof text!=='string')return fail(error(1,'archivo','Se requiere un archivo CSV de texto UTF-8.'));
  if(text.length>MAX_CSV_BYTES||new TextEncoder().encode(text).length>MAX_CSV_BYTES)return fail(error(1,'archivo','El CSV supera el máximo de 2 MiB.'));
  const s=text.replace(/^\uFEFF/,'');
  const delimiter=guessDelimiter(s),parsed=scanCsv(s,delimiter);
  if(parsed.error)return fail(parsed.error,delimiter);
  const [header,...records]=parsed.records;
  if(!header)return fail(error(1,'archivo','El archivo está vacío. Usa los encabezados id,consulta,nivel,referencia.'),delimiter);
  const keys=header.values.map(v=>headerKeys.get(normalize(v)));
  const errors=[];
  header.values.forEach((v,i)=>{
    if(!keys[i])errors.push(error(header.line,'encabezado','Columna no reconocida «'+v+'». Usa id, consulta, nivel o referencia.'));
    else if(keys.indexOf(keys[i])!==i)errors.push(error(header.line,'encabezado','La columna «'+v+'» está repetida.'));
  });
  for(const k of ['id','prompt'])if(!keys.includes(k))errors.push(error(header.line,'encabezado','Falta la columna obligatoria «'+(k==='prompt'?'consulta':'id')+'».'));
  if(errors.length)return {rows:[],errors,delimiter};
  for(const rec of records)if(rec.values.length!==keys.length)errors.push(error(rec.line,'fila','Se esperaban '+keys.length+' celdas y se encontraron '+rec.values.length+'. Entrecomilla el texto que contenga el separador.'));
  if(errors.length)return {rows:[],errors,delimiter};
  const v=validateBatchRows(records.map(rec=>Object.fromEntries(keys.map((k,i)=>[k,rec.values[i]]))),{maxRows});
  return {rows:v.rows,errors:v.errors.map(e=>{
    const logical=e.line-2, physical=records[logical]?.line??header.line;
    const msg=e.message.replace(/Ya aparece en la fila (\d+)\./,(_,n)=>'Ya aparece en la línea '+(records[Number(n)-2]?.line??n)+'.');
    return {...e,line:physical,message:msg};
  }),delimiter};
}

function csvCell(value){
  if(value===null||value===undefined)return '""';
  let s=String(value);
  // Quoting alone does not prevent spreadsheet formula evaluation.
  if(typeof value==='string' && (/^[\s\u200b-\u200f\u2060]*[=+@\-＝＋＠－]/u.test(s)||/^[\t\r\n]/u.test(s)))s="'"+s;
  return '"'+s.replaceAll('"','""')+'"';
}
function csv(records,delimiter){
  if(delimiter!==','&&delimiter!==';')throw new RangeError('Separador CSV no admitido.');
  return '\uFEFF'+records.map(row=>row.map(csvCell).join(delimiter)).join('\r\n')+'\r\n';
}
export function batchTemplateCsv({delimiter=','}={}){
  return csv([['id','consulta','nivel','referencia'],...BATCH_EXAMPLES.map(r=>[r.id,r.prompt,tierLabels[r.expectedTier],r.reference])],delimiter);
}

export function classifyBatch(input){
  const {rows,errors}=validateBatchRows(input);
  if(errors.length)throw Error('Fila '+errors[0].line+': '+errors[0].message);
  const started=performance.now();
  const decisions=rows.map(r=>{
    const begin=performance.now();
    const a=classify(r.prompt,'adaptive',{classifier:'balanced'});
    const p=classify(r.prompt,'premium',{classifier:'balanced'});
    return {...r,predictions:{adaptive:a.tier,premium:p.tier},adaptiveDecision:{tier:a.tier,queryType:a.queryType,score:a.score},
      classifierLatencyMs:performance.now()-begin};
  });
  return {mode:'classification-only',classifier:'balanced',rows:decisions,tierOrder:BATCH_TIERS,
    classificationElapsedMs:performance.now()-started,providerCalls:0,
    strategies:strategies.map(strategy=>{
      const confusion=BATCH_TIERS.map(()=>BATCH_TIERS.map(()=>0)),errors=[];let labeledN=0,correct=0;
      for(const r of decisions)if(r.expectedTier){
        const selected=r.predictions[strategy];labeledN++;confusion[BATCH_TIERS.indexOf(r.expectedTier)][BATCH_TIERS.indexOf(selected)]++;
        if(selected===r.expectedTier)correct++;else errors.push({id:r.id,expectedTier:r.expectedTier,selectedTier:selected});
      }
      return {strategy,count:decisions.length,labeledN,correct,accuracyPct:labeledN?100*correct/labeledN:null,confusion,errors};
    })};
}

const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const duration=(begin,end)=>{
  const a=typeof begin==='string'?Date.parse(begin):begin,b=typeof end==='string'?Date.parse(end):end;
  return Number.isFinite(a)&&Number.isFinite(b)&&b>a?b-a:null;
};
const costKnown=(r,basis)=>r?.status==='success'&&r.costBasis===basis&&valid(r.costUsd);
const wasSent=r=>Boolean(r&&(r.dispatchStartedAt || ['success','error','running'].includes(r.status)));
const average=(a,n)=>n?a/n:null;
const emptyType=()=>({n:0,meanMs:null});
function armStats(cases,strategy,basis){
  let successful=0,dispatched=0,errors=0,cancelled=0,labeledN=0,correct=0,latencyN=0,ms=0,qualityN=0,rouge=0,knownCostN=0,knownCostUsd=0,activeMeasuredMs=0,timedCalls=0;
  let partialN=0,inputTokens=0,outputTokens=0,tokenKnownN=0;
  const modelCounts=new Map(),typeMs={simple:0,generation:0,reasoning:0,unlabeled:0};
  const latencyByType={simple:emptyType(),generation:emptyType(),reasoning:emptyType(),unlabeled:emptyType()};
  for(const c of cases){
    const r=c.runs?.[strategy];
    if(!r)continue;
    const sent=wasSent(r);if(sent)dispatched++;
    if(r.status==='error')errors++;
    if(r.status==='cancelled')cancelled++;
    const t=sent?duration(r.dispatchStartedAt,r.completedAt):null;
    if(t!==null){activeMeasuredMs+=t;timedCalls++;}
    if(r.status!=='success')continue;
    successful++;if(r.partial===true)partialN++;
    if(r.tokenSource==='provider' && [r.inputTokens,r.outputTokens].every(n=>Number.isSafeInteger(n)&&n>=0)){
      tokenKnownN++;inputTokens+=r.inputTokens;outputTokens+=r.outputTokens;
    }
    const model=typeof r.modelId==='string'&&r.modelId?r.modelId:'Sin identificar';modelCounts.set(model,(modelCounts.get(model)??0)+1);
    if(BATCH_TIERS.includes(c.expectedTier)&&BATCH_TIERS.includes(r.tier)){labeledN++;if(c.expectedTier===r.tier)correct++;}
    if(valid(r.latencyMs)){latencyN++;ms+=r.latencyMs;const k=Object.hasOwn(types,c.expectedTier)?types[c.expectedTier]:'unlabeled';typeMs[k]+=r.latencyMs;latencyByType[k].n++;}
    if(typeof c.reference==='string'&&c.reference.trim()&&typeof r.answer==='string'&&r.answer.trim()){
      qualityN++;rouge+=100*rougeLF1(r.answer,c.reference);
    }
    if(costKnown(r,basis)){knownCostN++;knownCostUsd+=r.costUsd;}
  }
  for(const [k,g] of Object.entries(latencyByType))g.meanMs=average(typeMs[k],g.n);
  return {strategy,successful,dispatched,errors,cancelled,partialN,tokenKnownN,inputTokens:tokenKnownN?inputTokens:null,outputTokens:tokenKnownN?outputTokens:null,labeledN,correct,accuracyPct:labeledN?100*correct/labeledN:null,
    latencyN,meanLatencyMs:average(ms,latencyN),latencyByType,qualityN,meanRougeLF1Pct:average(rouge,qualityN),knownCostN,
    knownCostUsd:knownCostN?knownCostUsd:null,unknownCostN:dispatched-knownCostN,activeMeasuredMs:timedCalls?activeMeasuredMs:null,
    throughputRps:dispatched&&dispatched===timedCalls&&activeMeasuredMs?1000*successful/activeMeasuredMs:null,
    modelCounts:Object.fromEntries(modelCounts)};
}

export function summarizeGeneratedBatch(report){
  if(!report||!['ollama','live'].includes(report.mode)||!Array.isArray(report.cases)||report.cases.length>MAX_GENERATE_ROWS)throw Error('El informe de generación debe declarar modo real y hasta 12 casos.');
  const basis=report.mode==='ollama'?'ollama-scenario':'provider-estimate';
  const programs=Object.fromEntries(strategies.map(s=>[s,armStats(report.cases,s,basis)]));
  let completedPairs=0,costedPairs=0,adaptiveCostUsd=0,premiumCostUsd=0;
  for(const c of report.cases){
    const a=c.runs?.adaptive,p=c.runs?.premium;
    if(a?.status!=='success'||p?.status!=='success')continue;
    completedPairs++;
    if(!costKnown(a,basis)||!costKnown(p,basis))continue;
    costedPairs++;adaptiveCostUsd+=a.costUsd;premiumCostUsd+=p.costUsd;
  }
  const successfulCalls=programs.adaptive.successful+programs.premium.successful,dispatchedCalls=programs.adaptive.dispatched+programs.premium.dispatched;
  const elapsedMs=duration(report.startedAt,report.endedAt);
  return {plannedCases:report.cases.length,completedPairs,dispatchedCalls,successfulCalls,failedOrUnconfirmedCalls:dispatchedCalls-successfulCalls,
    costBasis:basis,strategies:programs,paired:{n:completedPairs,costedPairs,adaptiveCostUsd:costedPairs?adaptiveCostUsd:null,premiumCostUsd:costedPairs?premiumCostUsd:null,
      savingsPct:costedPairs&&premiumCostUsd>0?100*(1-adaptiveCostUsd/premiumCostUsd):null,
      adaptivePer1kUsd:costedPairs?1000*adaptiveCostUsd/costedPairs:null,premiumPer1kUsd:costedPairs?1000*premiumCostUsd/costedPairs:null},
    elapsedMs,runThroughputRps:elapsedMs!==null&&dispatchedCalls>0?1000*successfulCalls/elapsedMs:null};
}

export function batchJson(report){return JSON.stringify(report,null,2)+'\n';}
export function batchResultsCsv(report,{delimiter=','}={}){
  if(report?.mode==='classification-only'){
    return csv([['id','consulta','nivel_esperado','referencia','modo','clasificador','estrategia','nivel_elegido','acierto','ms_clasificacion_ambas_estrategias'],
      ...report.rows.flatMap(c=>strategies.map(s=>[c.id,c.prompt,c.expectedTier,c.reference,report.mode,report.classifier,s,c.predictions[s],
        c.expectedTier?Number(c.predictions[s]===c.expectedTier):null,c.classifierLatencyMs]))],delimiter);
  }
  if(!report||!['ollama','live'].includes(report.mode)||!Array.isArray(report.cases))throw Error('Formato de informe no reconocido.');
  const lines=[['id','consulta','nivel_esperado','referencia','modo','estrategia','estado','nivel_elegido','acierto','modelo','request_id','tokens_entrada','tokens_salida',
    'base_costo','costo_usd','latencia_ms','rouge_l_f1_pct','salida_truncada','respuesta','codigo_error']];
  for(const c of report.cases)for(const s of strategies){
    const r=c.runs?.[s]??{},ok=r.status==='success',known=costKnown(r,report.mode==='live'?'provider-estimate':'ollama-scenario');
    const quality=ok&&c.reference?.trim()&&r.answer?.trim()?100*rougeLF1(r.answer,c.reference):null;
    lines.push([c.id,c.prompt,c.expectedTier,c.reference,report.mode,s,r.status??'pending',r.tier,ok&&c.expectedTier&&r.tier?Number(r.tier===c.expectedTier):null,
      r.modelId,r.requestId,r.inputTokens,r.outputTokens,r.costBasis??'unmeasured',known?r.costUsd:null,r.latencyMs,quality,ok?Number(r.partial===true):null,r.answer,r.error?.code]);
  }
  return csv(lines,delimiter);
}
