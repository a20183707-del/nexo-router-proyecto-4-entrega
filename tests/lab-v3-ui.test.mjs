import {test} from 'node:test';
import assert from 'node:assert/strict';
import {localAnswer,checkDeviceAnswer,validationMessage} from '../ui/lab-router.mjs';
import {deviceOptions} from '../ui/device-link.mjs';

test('el flujo local resuelve cálculo, definición con fuente, aviso con hechos y tarea no cubierta',()=>{
  const numeric=localAnswer('Compara la indisponibilidad de dos enlaces con SLA de 99,5 % y 99,9 % de disponibilidad durante 30 días.','adaptive',{});
  assert.equal(numeric.mode,'calculation');assert.match(numeric.answer,/216 minutos/);assert.equal(numeric.costUsd,null);
  const glossary=localAnswer('¿Qué es el jitter en una red?','adaptive',{});
  assert.equal(glossary.method,'source-lookup');assert.match(glossary.sources[0].url,/rfc3393/);
  assert.equal(glossary.inputTokens,null);assert.equal(glossary.costUsd,null);
  const notice=localAnswer('Redacta un aviso breve de mantenimiento para usuarios: el jueves de 10 a 11 se interrumpirá el acceso a Internet.','adaptive',{});
  assert.equal(notice.answerKind,'verified-notice');assert.match(notice.answer,/jueves de 10 a 11/);assert.equal(notice.outputTokens,null);
  assert.equal(localAnswer('Escribe un poema sobre una mariposa.','adaptive',{}),null);
  assert.equal(deviceOptions({classifier:'semantic'}).classifier,'semantic');
});

class UIElement extends EventTarget {
  constructor(controls){super();this.controls=controls;this.children=[];this.value='';this.textContent='';this.attrs=new Map();}
  set innerHTML(markup){this.markup=markup;for(const found of markup.matchAll(/\bid="([^"]+)"/g))this.controls.set('#'+found[1],new UIElement(this.controls));}
  get childElementCount(){return this.children.length;}
  append(...nodes){this.children.push(...nodes);}
  prepend(...nodes){this.children.unshift(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  insertRow(){const n=new UIElement(this.controls);this.append(n);return n;}
  insertCell(){return this.insertRow();}
  setAttribute(key,v){this.attrs.set(key,v);}
  removeAttribute(key){this.attrs.delete(key);}
  after(){}
}
function setGlobal(t,name,value){
  const old=Object.getOwnPropertyDescriptor(globalThis,name);
  Object.defineProperty(globalThis,name,{value,configurable:true});
  t.after(()=>old?Object.defineProperty(globalThis,name,old):delete globalThis[name]);
}
test('la pantalla resuelve en un clic, conserva procedencia, envía caché solo al proveedor y registra sin el texto',async t=>{
  const controls=new Map();
  const get=(key)=>{if(!controls.has(key))controls.set(key,new UIElement(controls));return controls.get(key);};
  const doc={querySelector:get,querySelectorAll:()=>[],createElement:()=>new UIElement(controls),createTextNode:s=>({textContent:s})};
  const win=Object.assign(new EventTarget(),{scrollTo(){}});
  const session=new Map();
  setGlobal(t,'document',doc);setGlobal(t,'window',win);setGlobal(t,'location',{origin:'https://nexo.example',hash:''});
  setGlobal(t,'sessionStorage',{getItem:key=>session.get(key),setItem:(key,x)=>session.set(key,x)});
  const calls=[];
  setGlobal(t,'fetch',async (path,opts)=>{
    if(path==='/api/status')return Response.json({liveAvailable:true,ollama:{}});
    assert.equal(path,'/api/route');const sent=JSON.parse(opts.body);calls.push({sent,headers:opts.headers});
    if(sent.prompt==='fallo de prueba')return Response.json({error:{code:'UPSTREAM_UNAVAILABLE',message:'Proveedor no disponible'},requestId:crypto.randomUUID()},{status:503});
    if(sent.prompt.includes('7 más 4'))return Response.json({mode:'live',tier:'economy',model:'modelo de prueba',score:12,
      queryType:'simple',answer:'12',reasons:[],inputTokens:15,outputTokens:1,costUsd:.001,providerCalls:1,cacheStatus:'bypass',
      cacheReason:'unverified-arithmetic',costDecision:{minimumTier:'economy',selectedTier:'economy',estimatedInputTokens:13,countedInputTokens:15,
      checkedMaxUsd:.0011,feeCapUsd:.02,candidates:[{tier:'economy',modelId:'modelo económico',eligible:true,maxOutputTokens:96,quotedMaxUsd:.001}]},validation:{status:'incorrect',expected:'11',observed:'12'}});
    return Response.json({mode:'live',tier:'standard',model:'modelo de prueba',provider:'gemini',strategy:'adaptive',classifier:'rules',score:50,
      queryType:'generation',answer:'Texto del proveedor',reasons:[],inputTokens:0,outputTokens:0,costUsd:0,savingsPct:null,baselineUsd:null,
      requestId:crypto.randomUUID(),cacheStatus:'hit',providerCalls:0,originalUsage:{inputTokens:15,outputTokens:8}});
  });
  await import('../ui/main.mjs');await new Promise(resolve=>setImmediate(resolve));
  function input(k,value){const ctrl=get('#'+k);ctrl.value=value;ctrl.dispatchEvent(new Event('input'));}
  async function run(){get('#queryForm').dispatchEvent(new Event('submit',{cancelable:true}));await new Promise(resolve=>setImmediate(resolve));}
  assert.equal(get('#classifier').value,'balanced');
  input('prompt','¿Qué es el jitter en una red?');input('expectedTier','economy');await run();
  assert.equal(calls.length,0);assert.equal(get('#kind').textContent,'Soporte local');
  assert.match(get('#sources').children.at(-1).href,/rfc3393/);assert.equal(get('#historyCount').textContent,'1 en esta sesión');
  get('#cacheOpt').checked=true;get('#cacheOpt').dispatchEvent(new Event('change'));
  input('prompt','Escribe un poema sobre mi jardín.');input('expectedTier','standard');await run();
  assert.equal(calls[0].sent.expectedTier,'standard');assert.equal(calls[0].sent.mode,'live');assert.equal(calls[0].sent.cache,true);assert.match(calls[0].headers['x-nexo-cache-scope'],/^[a-f\d-]{36}$/i);
  assert.equal(get('#kind').textContent,'Proveedor en vivo · caché');assert.ok(get('#reasons').children.some(n=>n.textContent.includes('0 tokens de entrada y 0 de salida')));
  input('mode','demo');await run();assert.equal(calls[1].sent.cache,undefined);assert.equal(calls[1].headers['x-nexo-cache-scope'],undefined);
  input('mode','live');input('prompt','fallo de prueba');await run();
  assert.equal(calls[2].headers['x-nexo-cache-scope'],calls[0].headers['x-nexo-cache-scope']);assert.match(get('#error').textContent,/Proveedor no disponible/);
  input('classifier','balanced');input('mode','auto');input('prompt','Escribe solamente el resultado en cifras: 7 más 4.');await run();
  assert.equal(calls.length,3);assert.equal(get('#selectedModel').textContent,'Cálculo aritmético local');
  assert.match(get('#answer').textContent,/7 \+ 4 = 11/);assert.match(get('#policyResult').textContent,/Semántico calibrado/);
  assert.match(get('#cost').textContent,/0 · inferencia externa/);assert.equal(get('#history').children[0].children[4].textContent,get('#cost').textContent);
  input('mode','live');await run();assert.equal(calls[3].sent.classifier,'balanced');assert.equal(get('#answer').textContent,'12');
  assert.equal(get('#liveCost').hidden,false);assert.match(get('#liveCap').textContent,/15 tokens.+0[,.]001100.+0[,.]020000/);
  assert.match(get('#liveCandidates').children[0].textContent,/modelo económico.+elegible.+96 tokens/);
  assert.equal(get('#validation').hidden,false);assert.match(get('#validation').textContent,/Resultado incorrecto.+11.+excluida de la caché/);
  const saved=Array.from(session.values()).join('');assert.ok(saved.includes('UPSTREAM_UNAVAILABLE'));assert.ok(saved.includes('source-lookup')||saved.includes('"mode":"support"'));
  assert.ok(!saved.includes('jardín')&&!saved.includes('Texto del proveedor')&&!saved.includes('fallo de prueba'));
});

test('Experimentos muestra las dos políticas medidas, el alcance económico y el enlace al JSON correspondiente',async t=>{
  const {readFile}=await import('node:fs/promises');
  const {renderExperiments,renderDeliverables}=await import('../ui/evidence.mjs');
  class Element {
    constructor(tag){this.tag=tag;this.children=[];}
    append(...nodes){this.children.push(...nodes);}
    replaceChildren(...nodes){this.children=nodes;}
    setAttribute(){} addEventListener(){}
    child(tag){const item=new Element(tag);this.append(item);return item;}
    createTHead(){return this.child('thead');}createTBody(){return this.child('tbody');}insertRow(){return this.child('tr');}
    flat(){return [this,...this.children.flatMap(n=>n.flat())];}
  }
  setGlobal(t,'Node',Element);setGlobal(t,'document',{createElement:s=>new Element(s),createTextNode:s=>Object.assign(new Element('text'),{textContent:s})});
  const evidence='docs/evidencia/experimento-paralelo-v3.json',files=Object.fromEntries(await Promise.all([evidence,'docs/evidencia/inferencia-ollama-real.json','docs/evidencia/evaluacion-ciega-v3.json'].map(async p=>[p,JSON.parse(await readFile(new URL('../'+p,import.meta.url)))])));
  const blindPath='docs/evidencia/evaluacion-ciega-v4.json', costPath='docs/evidencia/experimento-politicas-v4.json';
  const premiumPath='docs/evidencia/finops-premium-v4.json';
  for(const path of [blindPath,costPath,premiumPath])files[path]=JSON.parse(await readFile(new URL('../'+path,import.meta.url)));
  setGlobal(t,'fetch',async path=>Response.json(files[path.slice('/files/'.length)]));
  const host=new Element('div');renderExperiments(host);await new Promise(r=>setImmediate(r));
  const cardFor=path=>host.children[0].children.find(card=>card.flat().some(n=>n.href==='/files/'+path));
  const baseline=cardFor(premiumPath);
  assert.equal(host.children[0].children[0],baseline);
  const premium=files[premiumPath],cells=baseline.flat().map(n=>String(n.textContent));
  for(const policy of premium.policies){
    assert.ok(cells.includes(policy.checks.passed+' / '+policy.checks.total));assert.ok(cells.includes(policy.successes+' / '+policy.requests));
  }
  assert.ok(cells.some(x=>x.includes('El costo aplica tarifas de referencia a tokens medidos')));
  const nodes=cardFor(evidence).flat();
  assert.equal(nodes.filter(n=>n.tag==='tr').length,3);
  assert.ok(nodes.some(n=>n.href==='/files/'+evidence));
  assert.ok(nodes.some(n=>n.textContent?.includes('tarifas de referencia de Vertex AI')));
  const blind=cardFor('docs/evidencia/evaluacion-ciega-v3.json').flat();
  assert.ok(blind.some(n=>n.textContent==='Embeddings semánticos'));
  assert.equal(blind.filter(n=>n.tag==='tr').length,4);
  const blindV4=cardFor(blindPath).flat().map(n=>n.textContent);
  assert.ok(files[blindPath].changes.some(c=>blindV4.includes(c.prompt)));assert.ok(blindV4.includes('Premium → económico'));assert.ok(blindV4.includes('Económico → premium'));
  for(const c of files[blindPath].classifiers){const m=c.asymmetric.premiumToEconomy;assert.ok(blindV4.some(t=>String(t).startsWith(m.n+' / '+m.denominator+' · ')));}
  assert.ok(blindV4.some(t=>String(t).includes(files[blindPath].changes.length+' de '+files[blindPath].count+' consultas')));
  const pairV4=cardFor(costPath).flat().map(n=>n.textContent);
  for(const p of files[costPath].policies)assert.ok(pairV4.includes(p.checks.passed+' / '+p.checks.total));
  assert.ok(pairV4.some(t=>String(t).includes(files[costPath].comparison.scenarioSavingsPct<0?'subió':'bajó')));
assert.ok(pairV4.some(t=>String(t).includes('monetario de la inferencia local quedó sin medir')));
  const guide=new Element('div');renderDeliverables(guide);
  const opening=guide.children[0].children[0].flat();
  assert.ok(opening.some(n=>n.textContent?.includes('seleccionar el nivel de modelo según costo, tipo y complejidad')));
  for(const href of ['#laboratorio/seleccion','#experimentos'])assert.ok(opening.some(n=>n.href===href));
  assert.ok(opening.some(n=>n.href?.includes('Proyecto4_Cost_Optimized_LLM_Router.md')));
  const rubric=guide.children[0].children.find(card=>card.flat().some(n=>n.textContent==='Los 12 pasos del Proyecto 4')).flat();
  assert.equal(rubric.filter(n=>n.tag==='tr').length,13);
  assert.ok(rubric.some(n=>n.textContent?.includes('multinube es opcional')));assert.ok(rubric.some(n=>n.textContent==='Parcial · falta Cloud Logging'));
  const texts=nodes.map(n=>n.textContent);for(const p of files[evidence].policies){
    assert.ok(texts.includes((p.wallMs/1000).toLocaleString('es-PE',{minimumFractionDigits:3,maximumFractionDigits:3})+' s'));
  }
});

test('la validación aritmética del dispositivo conserva formato ambiguo, error y resultado comprobado',()=>{
  const prompt='Calcula 7 más 4';
  assert.equal(checkDeviceAnswer('¿Qué es el jitter?', '11'),null);
  assert.match(validationMessage(checkDeviceAnswer(prompt,'11')), /Resultado comprobado.+11/);
  assert.match(validationMessage(checkDeviceAnswer(prompt,'12')), /Resultado incorrecto.+11/);
  assert.match(validationMessage(checkDeviceAnswer(prompt,'entre 10 y 15')), /Formato sin verificar.+11/);
  assert.equal(localAnswer('Calcula 9 dividido entre 0','adaptive',{}).calculation.errorCode,'DIVISION_BY_ZERO');
});

test('la selección usa la API de clasificación sin generar y permite pasar la consulta al laboratorio',async t=>{
  const {renderSelection}=await import('../ui/selection.mjs');
  const {handleApi}=await import('../server/api.mjs');
  const nodes=new Map();
  const element=()=>Object.assign(new EventTarget(),{children:[],isConnected:true,append(...children){this.children.push(...children);},replaceChildren(...children){this.children=children;}});
  const node=key=>{if(!nodes.has(key))nodes.set(key,element());return nodes.get(key);};
  setGlobal(t,'document',{createElement:element});
  const modes=[];
  setGlobal(t,'fetch',async (path,options)=>{
    modes.push(JSON.parse(options.body).mode);
    return handleApi(new Request('https://nexo.test'+path,options),{},{log() {}});
  });
  const settled=()=>new Promise(resolve=>setImmediate(resolve));
  let submitted;
  renderSelection({querySelector:node},prompt=>{submitted=prompt;});
  const controls=node('.examples').children;
  for(const [idx,expected] of [[0,'Económico'],[1,'Estándar'],[2,'Premium']]){
    controls[idx].onclick();await settled();assert.match(node('.selection-tier').textContent,new RegExp(expected));
    assert.ok(node('.selection-reasons').children.length>0);
  }
  node('textarea').value='¿Qué es DNS?';node('textarea').dispatchEvent(new Event('input'));
  assert.equal(node('.selection-result').hidden,true);
  node('form').dispatchEvent(new Event('submit',{cancelable:true}));
  await settled();
  node('[data-lab]').onclick();assert.equal(submitted,'¿Qué es DNS?');
  assert.equal(node('.selection-result').hidden,false);
  assert.deepEqual(modes,['classify','classify','classify','classify']);
  assert.match(node('.selection-status').textContent,/0 llamadas de generación/);
});
