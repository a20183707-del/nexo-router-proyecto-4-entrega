import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

class Element extends EventTarget {
  constructor(tag){super();this.tag=tag;this.children=[];this.attrs={};this.textContent='';this.value='';this.isConnected=true;}
  setAttribute(k,v){this.attrs[k]=v;}
  append(...c){for(const n of c){n.parentElement=this;this.children.push(n);}}
  prepend(...c){this.children.unshift(...c);}
  replaceChildren(...c){this.children=[];this.append(...c);}
  child(tag){const n=new Element(tag);this.append(n);return n;}
  createTHead(){return this.child('thead');}createTBody(){return this.child('tbody');}
  insertRow(){return this.child('tr');}insertCell(){return this.child('td');}
  walk(){return [this,...this.children.flatMap(c=>c.walk())];}
  click(){if(!this.disabled){this.dispatchEvent(new Event('click'));this.onclick?.();}}
  remove(){this.isConnected=false;this.parentElement.children=this.parentElement.children.filter(n=>n!==this);}
}
const source=(file)=>readFile(new URL('../'+file,import.meta.url),'utf8');
const realFetch=globalThis.fetch;
function override(t,key,value){
  const prev=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{value,configurable:true});
  t.after(()=>prev?Object.defineProperty(globalThis,key,prev):delete globalThis[key]);
}
async function setup(t,request,id){
  const host=new Element('main'),downloads=[];
  override(t,'Node',Element);
  override(t,'document',{body:new Element('body'),createElement:tag=>{
    const n=new Element(tag);if(tag==='a')n.onclick=()=>downloads.push({file:n.download,contents:realFetch(n.href).then(r=>r.text())});return n;
  }});
  override(t,'fetch',request);
  const {renderBatch}=await import('../ui/lote.mjs?test='+id);
  const node=(predicate)=>host.walk().find(predicate);
  const find=(s)=>node(n=>n.textContent===s);
  const button=(s)=>node(n=>n.tag==='button'&&(n.textContent===s||n.attrs['aria-label']===s));
  const control=(s)=>node(n=>n.attrs['aria-label']===s);
  const text=()=>host.walk().map(n=>n.textContent).join('\n');
  const render=cb=>renderBatch(host,{onDevice:cb});
  return {host,node,find,button,control,text,downloads,render};
}
async function until(condition,timeout=5000){
  const start=Date.now();
  while(!condition()){if(Date.now()-start>timeout)throw Error('No se observó el estado esperado de la interfaz.');await new Promise(r=>setTimeout(r,10));}
}
function fill(n,value,type='input'){n.value=value;n.dispatchEvent(new Event(type));}
const postCount=(calls)=>calls.filter(s=>s.endsWith('/api/route')).length;

test('el lote estático conserva texto y etiqueta al pasar al dispositivo, clasifica, importa y descarga',async t=>{
  const calls=[];const f=async path=>{calls.push(path);
    if(path==='/api/status')return Response.json({liveAvailable:false,ollama:{}});
    if(path.startsWith('/files/'))return new Response(await source(path.slice(7)));
    throw Error('Ruta inesperada '+path);
  };
  const v=await setup(t,f,'static');
  let transfer;const device=(prompt,expectedTier)=>{transfer={prompt,expectedTier};};
  v.render(device);await until(()=>v.text().includes('Este servidor no tiene un motor'));
  v.button('Usar lote de ejemplo').click();
  const prompt='Primera línea.\n  La segunda conserva su sangría.';
  fill(v.control('Consulta de la fila 2'),prompt);fill(v.control('Nivel esperado de la fila 2'),'premium','change');
  v.button('Generar esta consulta en mi dispositivo, fila 2').click();assert.deepEqual(transfer,{prompt,expectedTier:'premium'});
  v.render(device);assert.equal(v.control('Consulta de la fila 2').value,prompt);assert.equal(v.control('Nivel esperado de la fila 2').value,'premium');
  v.button('Clasificar sin costo').click();await until(()=>!!v.find('Resultado de la clasificación'));
  v.button('Descargar CSV').click();assert.match(await v.downloads[0].contents,/modo.*clasificador/);
  v.button('Abrir ejemplo medido').click();await until(()=>!!v.find('Informe de inferencia'));
  assert.match(v.text(),/Solicitudes enviadas: 6/);assert.match(v.text(),/3 pares con ambos costos/);assert.equal(postCount(calls),0);
  fill(v.control('ID de la fila 2'),v.control('ID de la fila 1').value);v.button('Clasificar sin costo').click();
  assert.match(v.text(),/ID repetido/);assert.equal(postCount(calls),0);
});

const backend=process.env.NEXO_BATCH_QA_BASE;
test('recorrido optativo con el DOM de la interfaz y un servidor real Ollama', {skip:!backend},async t=>{
  const requests=[];const f=(path,init)=>{requests.push(path);return realFetch(new URL(path,backend),init);};
  const v=await setup(t,f,'real');
  v.render();
  const ta=v.node(n=>n.tag==='textarea');
  fill(ta,'id,consulta,nivel,referencia\nqa01,¿Qué significa DNS?,económico,Sistema de nombres de dominio.');
  v.button('Revisar CSV').click();
  await until(()=>!!v.button('Preparar plan de inferencia'),12000);
  v.button('Preparar plan de inferencia').click();await until(()=>!!v.button('Confirmar y ejecutar 2 solicitudes'));
  assert.equal(postCount(requests),0);assert.match(v.text(),/US\$ 0/);
  v.button('Confirmar y ejecutar 2 solicitudes').click();
  await until(()=>!!v.find('Informe de inferencia'),160000);
  assert.equal(postCount(requests),2);
  v.button('Descargar CSV').click();v.button('Descargar JSON').click();
  const csv=await v.downloads[0].contents,r=JSON.parse(await v.downloads[1].contents);
  assert.equal(r.status,'completed');assert.equal(r.dispatchedCalls,2);
  for(const rr of Object.values(r.cases[0].runs)){
    assert.equal(rr.status,'success');assert.ok(rr.inputTokens>0&&rr.outputTokens>0&&rr.answer);
    assert.ok(csv.includes(rr.requestId));
  }
  t.diagnostic(JSON.stringify({pairs:r.summary.completedPairs,strategies:Object.entries(r.cases[0].runs).map(([strategy,x])=>({strategy,model:x.modelId,input:x.inputTokens,output:x.outputTokens})),csvBytes:Buffer.byteLength(csv)}));
  v.button('Preparar plan de inferencia').click();await until(()=>!!v.button('Confirmar y ejecutar 2 solicitudes'));
  v.button('Confirmar y ejecutar 2 solicitudes').click();await until(()=>!!v.button('Cancelar ejecución'));
  v.button('Cancelar ejecución').click();await until(()=>v.text().includes('Estado: Cancelado.'),15000);
});
