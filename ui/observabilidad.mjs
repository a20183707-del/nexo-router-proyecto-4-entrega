import { aggregateEvents, EVENT_SCHEMA, mergeEvents, normalizeEvent, SESSION_LIMIT, TIERS } from '../core/observability.mjs';
const key='nexo.observabilidad.v1';
const labels={economy:'Económico',standard:'Estándar',premium:'Premium'};
const modeNames={live:'Proveedor',demo:'Demostración',ollama:'Ollama',calculation:'Cálculo local',support:'Soporte local',device:'Dispositivo',cpu:'CPU',gpu:'GPU',auto:'Automático',unknown:'Sin identificar'};
const formatter=(n,digits=1)=>n===null || n===undefined?'—':n.toLocaleString('es-PE',{maximumFractionDigits:digits});
const money=n=>n===null?'—':'US$ '+n.toLocaleString('es-PE',{maximumFractionDigits:8});
let memory=null;
let refreshPanel=null;
function read(){
  if(memory)return memory;
  try { const raw=JSON.parse(sessionStorage.getItem(key)??'[]');memory=Array.isArray(raw)?raw.slice(-SESSION_LIMIT).map(normalizeEvent).filter(Boolean):[]; }
  catch {memory=[];} return memory;
}
function store(rows){
  memory=rows.slice(-SESSION_LIMIT);
  try{ sessionStorage.setItem(key,JSON.stringify(memory)); }catch{}
  if(refreshPanel)refreshPanel();
}
const fallbackId=()=>globalThis.crypto.randomUUID();
function record(r,meta,ok) {
  const external=['demo','live','ollama'].includes(r.mode??meta.mode);
  const e=normalizeEvent({schema:EVENT_SCHEMA,...r,
    event:ok?'route':'route_error',timestamp:new Date().toISOString(),source:meta.source??'browser',
    requestId:r.requestId??meta.requestId??fallbackId(),expectedTier:meta.expectedTier??r.expectedTier,
    clientLatencyMs:meta.durationMs??r.durationMs??(!external?r.latencyMs:null),
    serverLatencyMs:r.serverLatencyMs??(external?r.latencyMs:null),code:r.code??r.error?.code,
    provider:r.provider??meta.provider, model:r.model??meta.model,modelId:r.modelId??meta.modelId,
    classifier:r.classifier??meta.classifier,strategy:r.strategy??meta.strategy,method:r.method??meta.method,
    tier:r.tier??meta.tier});
  store(mergeEvents([...read(),e]).events);return e.requestId;
}
export const recordRouteSuccess=(result,meta={})=>record(result,meta,true);
export const recordRouteError=(meta={})=>record(meta,meta,false);
export function setExpectedTier(id,value){
  if(!id || (value!==null && !TIERS.includes(value)))return;
  store(read().map(r=>r.requestId===id?{...r,expectedTier:value,labelConflict:false}:r));
}
function el(tag,text,cls){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;}
function table(cols,rows){
  const wrap=el('div',undefined,'ob-table-wrap'),t=el('table');
  const h=t.createTHead().insertRow();for(const c of cols){const th=el('th',c);th.scope='col';h.append(th);}
  const b=t.createTBody();
  for(const row of rows){const tr=b.insertRow();for(const item of row){const td=tr.insertCell();if(item instanceof Node)td.append(item);else td.textContent=item;}}
  wrap.append(t);return wrap;
}
function jsonl(rows){
  const u=URL.createObjectURL(new Blob([rows.map(r=>JSON.stringify(r)).join('\n')+'\n'],{type:'application/x-ndjson'}));
  const a=el('a');a.href=u;a.download='nexo-eventos-sesion.jsonl';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);
}
export function renderObservability(container){
  const root=el('section',undefined,'ob-stack');container.replaceChildren(root);
  const title=(txt)=>el('h2',txt);
  const card=(heading,...items)=>{const c=el('section',undefined,'ob-card');c.append(title(heading),...items);return c;};
  function render(){
    if(!root.isConnected && typeof window!=='undefined' && root.parentNode!==container)return;
    const rows=read(),stats=aggregateEvents(rows);
    const exportBtn=el('button','Exportar JSONL','ev-btn');exportBtn.type='button';exportBtn.disabled=!rows.length;exportBtn.onclick=()=>jsonl(rows);
    const top=el('div',undefined,'ob-head');
    top.append(el('p','Últimas '+SESSION_LIMIT+' ejecuciones registradas en esta pestaña. La exportación contiene metadatos de ruta.','ob-note'),exportBtn);
    const metrics=el('div',undefined,'ob-metrics');
    function metric(name,value,n){const box=el('div');box.append(el('small',name),el('strong',value),el('span',n));metrics.append(box);}
    metric('Solicitudes',String(stats.requests),stats.successes+' completadas');
    metric('Errores',String(stats.errors),stats.requests?formatter(stats.errorPct)+' % de solicitudes':'Sin muestras');
    metric('Latencia de cliente',stats.clientLatency.n?formatter(stats.clientLatency.meanMs,2)+' ms':'—','Media · n = '+stats.clientLatency.n);
    metric('Acierto etiquetado',stats.labeledN?formatter(stats.accuracyPct)+' %':'—',stats.correct+' aciertos de '+stats.labeledN+' evaluables');
    const blocks=[top,metrics];
    if(!rows.length){
      const a=el('a','Abrir laboratorio','ev-btn ev-primary');a.href='#laboratorio';
      blocks.push(card('Sin solicitudes registradas',el('p','Ejecuta una consulta en el laboratorio para iniciar la medición.'),a));
    } else {
      const cost=stats.costs;
      blocks.push(card('Uso por modo y modelo',table(['Modo','Modelo','Solicitudes','Errores','Cliente medio','Servidor medio','Costo medio conocido'],stats.byModel.map(g=>[
        modeNames[g.mode]??g.mode,g.model??'Sin modelo identificado',g.requests,g.errors,
        formatter(g.clientLatency.meanMs,2)+(g.clientLatency.n?' ms':'')+' · n='+g.clientLatency.n,
        formatter(g.serverLatency.meanMs,2)+(g.serverLatency.n?' ms':'')+' · n='+g.serverLatency.n,
        money((g.mode==='live'?g.costs.catalog:g.costs.simulation).meanUsd)+' · n='+(g.mode==='live'?g.costs.catalog:g.costs.simulation).knownN
      ])),el('p','Costo estimado con tokens del proveedor: '+money(cost.catalog.totalUsd)+' (n='+cost.catalog.knownN+'). Costo simulado: '+money(cost.simulation.totalUsd)+' (n='+cost.simulation.knownN+'). Solicitudes sin costo conocido: '+stats.unknownCostN+'.','ob-note')));
      if(stats.errors) blocks.push(card('Errores por código',table(['Código','Incidencias'],stats.byError.map(e=>[e.code,e.n]))));
      const detail=[...rows].reverse().map(r=>{
        let editor=el('span','—');
        if(r.event==='route' && r.tier && r.requestId){
          editor=el('select');editor.setAttribute('aria-label','Nivel esperado para '+r.requestId);
          for(const [v,name] of [['','Sin etiqueta'],...TIERS.map(t=>[t,labels[t]])]){const o=el('option',name);o.value=v;editor.append(o);}
          editor.value=r.expectedTier??'';editor.onchange=()=>{const id=r.requestId;setExpectedTier(id,editor.value||null);
            for(const s of root.querySelectorAll('select'))if(s.getAttribute('aria-label')==='Nivel esperado para '+id)s.focus();};
        }
        const id=el('span',r.requestId?r.requestId.slice(0,8):'—');if(r.requestId)id.title=r.requestId;
        return [id,r.timestamp?new Date(r.timestamp).toLocaleTimeString('es-PE'):'—',modeNames[r.mode]??r.mode,r.event==='route'?'Completada':r.code??'Error',labels[r.tier]??'—',editor];
      });
      blocks.push(card('Etiquetas de evaluación',el('p','Asigna el nivel esperado según la tarea. Solo se evalúan las solicitudes completadas con nivel elegido y etiqueta explícita.','ob-note'),
        table(['ID','Hora','Modo','Estado','Nivel elegido','Nivel esperado'],detail)));
    }
    root.replaceChildren(...blocks);
  }
  render();
  // Navigation replaces the page DOM. Refresh this view if a device event arrives in the meantime.
  refreshPanel=()=>{if(!root.isConnected){refreshPanel=null;return;}render();};
}
