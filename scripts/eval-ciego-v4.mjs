import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {classify} from '../core/engine.mjs';
import {classify as classifyHistorical} from '../core/engine-v3.mjs';
import {CORPUS} from '../core/benchmark.mjs';
import {HOLDOUT} from '../core/holdout.mjs';

const project=path=>new URL('../'+path,import.meta.url);
const read=path=>readFile(project(path));
const digest=b=>createHash('sha256').update(b).digest('hex');
const V3_COMMIT='88c9bb6816a7327b5d78536c95d9422b74050d11';
const V3_SHA='ca26ef504ae79c394d772ef3bdf81453da9c7740f1ca6cd9efcb5faece7f2f2a';
const V4_SHA='8672bac10e0a80dc7c0d785a38903ecce61abecdc37c4ae544df9b6792559d0a';
const CORPUS_SHA='7b062b5bf748c7e9a70c5599ac7313d43780762ea420e0599056a3cb1dfe64f3';
const TIERS=['economy','standard','premium'];
const names={semantic:'V3 semántico',balanced:'V4 equilibrado',economy:'Económico',standard:'Intermedio',premium:'Premium'};
const assert=(condition,message)=>{if(!condition)throw Error(message);};
const norm=s=>s.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
const format=n=>n===null?'—':n.toFixed(2).replace('.',',')+' %';
const ratio=(n,denominator)=>({n,denominator,pct:denominator?100*n/denominator:null});
const sourceFiles=[
  'core/engine.mjs','core/semantic/router.mjs','core/semantic/prototypes.mjs','core/semantic/weights.mjs',
  'core/balanced/features.mjs','core/balanced/router.mjs','core/balanced/policy.mjs','core/balanced/coefficients.mjs'
];

async function loadVersions(){
  const frozen=JSON.parse(await read('core/balanced/congelacion.json'));
  const files=Object.fromEntries(await Promise.all(sourceFiles.map(async name=>[name,digest(await read(name))])));
  for(const name of sourceFiles)assert(files[name]===frozen.files[name],'Cambió un archivo del motor V4 congelado: '+name);
  const signature=Object.keys(files).sort().map(name=>files[name]+'  '+name+'\n').join('');
  assert(digest(signature)===V4_SHA && frozen.aggregateSha256===V4_SHA,'Huella agregada V4 incorrecta.');
  assert(digest(await read('core/engine-v3.mjs'))===V3_SHA,'El motor semántico V3 no coincide con el publicado.');
  return {frozen,files};
}

const bands=row=>row.prompt.length<=90?'hasta-90':row.prompt.length<250?'91-a-249':'250-o-mas';
function sliceStats(rows,policy,select){
  const groups=new Map();
  for(const row of rows){
    const key=select(row),q=groups.get(key)??{count:0,correct:0};
    q.count++;if(row.predictions[policy]===row.expectedTier)q.correct++;groups.set(key,q);
  }
  return Object.fromEntries([...groups].map(([key,v])=>[key,{...v,accuracyPct:100*v.correct/v.count}]));
}
function metrics(rows,policy){
  const confusion=TIERS.map(expected=>TIERS.map(pred=>rows.filter(r=>r.expectedTier===expected&&r.predictions[policy]===pred).length));
  const perClass=TIERS.map((tier,i)=>{
    const support=confusion[i].reduce((a,n)=>a+n,0), predicted=confusion.reduce((a,r)=>a+r[i],0), hit=confusion[i][i];
    return {tier,support,precisionPct:predicted?100*hit/predicted:0,recallPct:support?100*hit/support:0,f1Pct:support+predicted?200*hit/(support+predicted):0};
  });
  const errors=rows.filter(r=>r.expectedTier!==r.predictions[policy]).map(({predictions,...row})=>({...row,selectedTier:predictions[policy]}));
  const correct=rows.length-errors.length;
  return {classifier:policy,correct,accuracyPct:100*correct/rows.length,macroF1Pct:perClass.reduce((sum,r)=>sum+r.f1Pct,0)/TIERS.length,
    confusion,perClass,errors,asymmetric:{premiumRecallPct:perClass[2].recallPct,premiumToEconomy:ratio(confusion[2][0],perClass[2].support),
      economyToPremium:ratio(confusion[0][2],perClass[0].support)},byDomain:sliceStats(rows,policy,r=>r.domain),
    byChallenge:sliceStats(rows,policy,r=>r.challenge),byLength:sliceStats(rows,policy,bands)};
}
export async function evaluateV4(){
  const corpus=await read('core/corpus-ciego-v4.json');
  assert(digest(corpus)===CORPUS_SHA,'El corpus V4 cambió tras su fijación.');
  const {cases,frozenAt,authorship}=JSON.parse(corpus);
  const oldV3=JSON.parse(await read('core/corpus-ciego-v3.json')).cases;
  const prompts=new Set([...CORPUS,...HOLDOUT,...oldV3].map(r=>norm(r.prompt)));
  for(const c of cases){const q=norm(c.prompt);assert(!prompts.has(q),'Consulta repetida: '+c.id);prompts.add(q);}
  const {frozen,files}=await loadVersions();
  const rows=cases.map(c=>{
    // Neither expected tier, rationale, domain, challenge nor a previous prediction enters the router.
    const s=classifyHistorical(c.prompt,'adaptive',{classifier:'semantic'});
    const v=classify(c.prompt,'adaptive',{classifier:'balanced'});
    assert(s.classifier==='semantic'&&v.classifier==='balanced'&&TIERS.includes(s.tier)&&TIERS.includes(v.tier),'Resultado de motor inválido.');
    return {...c,predictions:{semantic:s.tier,balanced:v.tier}};
  });
  const classifiers=['semantic','balanced'].map(k=>metrics(rows,k));
  const changes=rows.filter(r=>r.predictions.semantic!==r.predictions.balanced);
  const g=classifiers[0];
  const expectedCounts=Object.fromEntries(g.perClass.map(s=>[s.tier,s.support]));
  const domainCounts=Object.fromEntries(Object.entries(g.byDomain).map(([k,v])=>[k,v.count]));
  const changeCounts={changed:changes.length,corrected:changes.filter(r=>r.predictions.balanced===r.expectedTier).length,
    regressed:changes.filter(r=>r.predictions.semantic===r.expectedTier).length,
    wrongBoth:changes.filter(r=>!Object.values(r.predictions).includes(r.expectedTier)).length};
  return {schema:'nexo-evaluacion-ciega-v4-1',frozenAt,classifierFrozenAt:frozen.frozenAt,measuredAt:new Date().toISOString(),
    corpusSha256:CORPUS_SHA,v3Commit:V3_COMMIT,v3EngineSha256:V3_SHA,v4AggregateSha256:V4_SHA,engineFilesSha256:files,
    count:rows.length,tierOrder:TIERS,expectedCounts,domainCounts,authorship,mode:'local-classification-only',
    classifiers,changeCounts,changes,cases:rows};
}
export function reportMarkdown(r){
  const [s,b]=r.classifiers;
  const lines=['# V4: evaluación ciega y errores de asignación','',
    'En las mismas '+r.count+' consultas, el semántico de V3 acertó '+s.correct+' y la política equilibrada de V4 acertó '+b.correct+'. Las dos versiones eligieron niveles distintos en '+r.changeCounts.changed+' casos: V4 corrigió '+r.changeCounts.corrected+', perdió '+r.changeCounts.regressed+' aciertos de V3 y cambió entre dos niveles incorrectos en '+r.changeCounts.wrongBoth+'.','',
    '| Métrica | V3 semántico | V4 equilibrado |','| --- | ---: | ---: |',
    '| Exactitud | '+format(s.accuracyPct)+' | '+format(b.accuracyPct)+' |',
    '| Macro-F1 | '+format(s.macroF1Pct)+' | '+format(b.macroF1Pct)+' |',
    '| Cobertura de premium (recall) | '+format(s.asymmetric.premiumRecallPct)+' | '+format(b.asymmetric.premiumRecallPct)+' |'];
  for(const [key,caption] of [['premiumToEconomy','Premium enviado al económico'],['economyToPremium','Económico enviado al premium']]){
    const show=q=>q.n+'/'+q.denominator+' ('+format(q.pct)+')';
    lines.push('| '+caption+' | '+show(s.asymmetric[key])+' | '+show(b.asymmetric[key])+' |');
  }
  lines.push('','Las tasas de desvío usan como denominador los 25 casos de la clase esperada correspondiente. Las direcciones tienen consecuencias distintas: enviar razonamiento al nivel económico puede reducir la capacidad disponible, y escalar preguntas simples puede aumentar el costo. Este ensayo mide decisiones de ruta; su efecto real sobre calidad o gasto requiere respuestas y consumo observados.','',
    '## Diseño del banco','',
    'Se fijaron cinco consultas por combinación de dominio y nivel en telecomunicaciones, educación, logística, gestión y software. Cada caso tiene una justificación y un desafío editorial preasignado. Se incluyeron 12 consultas ambiguas, 8 razonamientos breves y 5 extracciones directas de 376 a 390 caracteres. Las etiquetas se elaboraron con asistencia de IA, sin revisión humana independiente. Se descartaron duplicados textuales normalizados frente a los bancos de 24, 48 y 54 casos. La distribución balanceada no representa la mezcla de tráfico de un cliente concreto.','',
    'Las consultas se redactaron sin consultar el calibrador V4, se fijaron fuera del proyecto el '+r.frozenAt+' (UTC) y se incorporaron después de que se congelara el motor, el '+r.classifierFrozenAt+'. Los clasificadores recibieron únicamente el texto. La muestra es pequeña; una diferencia puntual no demuestra superioridad estadística.','',
    '## Matrices y desgloses','',
    'Filas: nivel esperado. Columnas: nivel elegido.','',
    '| Clasificador y nivel esperado | Económico | Intermedio | Premium |','| --- | ---: | ---: | ---: |');
  for(const m of r.classifiers)m.confusion.forEach((row,i)=>lines.push('| '+[names[m.classifier]+' · '+names[TIERS[i]],...row].join(' | ')+' |'));
  for(const [group,title] of [['byDomain','Dominio'],['byChallenge','Desafío preasignado'],['byLength','Longitud en caracteres']]){
    lines.push('','| '+title+' | N | Aciertos V3 | Aciertos V4 |','| --- | ---: | ---: | ---: |');
    for(const [key,val] of Object.entries(s[group]))lines.push('| '+[key,val.count,val.correct,b[group][key].correct].join(' | ')+' |');
  }
  const breakdown=(label,challenge)=>label+': '+s.byChallenge[challenge].correct+'/'+s.byChallenge[challenge].count+' en V3 y '+b.byChallenge[challenge].correct+'/'+b.byChallenge[challenge].count+' en V4';
  lines.push('',breakdown('Razonamiento breve','razonamiento breve')+'. '+breakdown('Extracción literal en textos largos','extracción extensa')+'. '+breakdown('Formulaciones ambiguas','ambigua')+'. Estas celdas tienen tamaños pequeños y permiten ubicar fallos concretos para una revisión posterior.');
  lines.push('','## Discrepancias','',
    'Todos los casos en que al menos una versión difiere de la etiqueta se listan abajo. El JSON también incluye la consulta, justificación, predicción de ambos enfoques y detalle de cada fallo.','',
    '| Caso | Esperado | V3 | V4 |','| --- | --- | --- | --- |');
  for(const c of r.cases.filter(c=>Object.values(c.predictions).some(t=>t!==c.expectedTier))){
    lines.push('| '+[c.id,names[c.expectedTier],names[c.predictions.semantic],names[c.predictions.balanced]].join(' | ')+' |');
  }
  lines.push('','## Reproducibilidad','',
    'La corrida se registró a las '+r.measuredAt+' (UTC). El corpus tiene SHA-256 `'+r.corpusSha256+'`. El CLI verifica las huellas de V4 y usa una copia exacta del motor V3 del commit `'+r.v3Commit+'`. Las dependencias semánticas idénticas de ambas versiones se comparten sin copiar pesos adicionales. El navegador no necesita cargar el corpus ni el motor histórico para usar el laboratorio.','',
    '```sh','node scripts/eval-ciego-v4.mjs > comparacion-local-v4.json','node --test tests/eval-ciego-v4.test.mjs','```','',
    '[Resultados y justificaciones](evidencia/evaluacion-ciega-v4.json) · [Corpus congelado](../core/corpus-ciego-v4.json)','');
  return lines.join('\n');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const r=await evaluateV4(),json=JSON.stringify(r,null,2)+'\n';
  if(process.argv.length===3&&process.argv[2]==='--save'){
    await writeFile(project('docs/evidencia/evaluacion-ciega-v4.json'),json);await writeFile(project('docs/evaluacion-ciega-v4.md'),reportMarkdown(r));
  }else if(process.argv.length===2)process.stdout.write(json);
  else{console.error('Uso: node scripts/eval-ciego-v4.mjs [--save]');process.exitCode=1;}
}
