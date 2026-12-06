import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { classify } from '../core/engine-v3.mjs';
import { CORPUS } from '../core/benchmark.mjs';
import { HOLDOUT } from '../core/holdout.mjs';
import { summarize } from './compare-versions.mjs';

const file = path => new URL('../'+path,import.meta.url);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const FROZEN_HASH='cbad51774dcfd525f3ad08f8ac7f6e74a09d2202762980a7a278f5a996051a33';
const MANIFEST=['core/engine.mjs','core/semantic/router.mjs','core/semantic/prototypes.mjs','core/semantic/weights.mjs'];
const CLASSIFIERS=['rules','hybrid','semantic'];
const tierOrder=['economy','standard','premium'];
const labels={rules:'Reglas',hybrid:'Híbrido',semantic:'Semántico',economy:'Económico',standard:'Estándar',premium:'Premium'};
const normalize=s=>s.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
const pct=n=>n.toFixed(2).replace('.',',');
const tableCell=s=>String(s).replaceAll('|','&#124;').replaceAll('\n',' ');

export async function blindEvaluation(){
  const bytes=await readFile(file('core/corpus-ciego-v3.json'));
  if(hash(bytes)!==FROZEN_HASH)throw Error('Falla de integridad del corpus ciego v3.');
  const {cases,frozenAt,authorship}=JSON.parse(bytes);
  const prompts=new Set([...CORPUS,...HOLDOUT].map(c=>normalize(c.prompt)));
  const ids=new Set(),domainCounts={},expectedCounts=Object.fromEntries(tierOrder.map(k=>[k,0]));
  for(const c of cases){
    const p=normalize(c.prompt);
    if(prompts.has(p)||ids.has(c.id)||!c.rationale?.trim()||!tierOrder.includes(c.expectedTier))throw Error('Caso repetido o incompleto: '+c.id);
    ids.add(c.id);prompts.add(p);
    domainCounts[c.domain]=(domainCounts[c.domain]??0)+1;
    expectedCounts[c.expectedTier]++;
  }
  const predictions=cases.map(c=>({...c,predictions:Object.fromEntries(CLASSIFIERS.map(classifier=>{
    const result=classify(c.prompt,'adaptive',{classifier});
    if(result.classifier!==classifier || !tierOrder.includes(result.tier))throw Error('El motor no ejecutó el clasificador solicitado en '+c.id);
    return [classifier,result.tier];
  }))}));
  const classifiers=CLASSIFIERS.map(classifier=>{
    const records=predictions.map(c=>({...c,chosen:c.predictions[classifier]}));
    const summary=summarize(records,'chosen');
    const byDomain={};
    for(const [domain,count] of Object.entries(domainCounts)){
      const correct=records.filter(c=>c.domain===domain && c.chosen===c.expectedTier).length;
      byDomain[domain]={count,correct,accuracyPct:100*correct/count};
    }
    const errors=records.filter(c=>c.chosen!==c.expectedTier).map(({id,domain,prompt,expectedTier,rationale,chosen})=>({id,domain,prompt,expectedTier,rationale,selectedTier:chosen}));
    return {classifier,...summary,errors,byDomain};
  });
  const engineFilesSha256=Object.fromEntries(await Promise.all(MANIFEST.map(async path=>[path,hash(await readFile(file(path === 'core/engine.mjs' ? 'core/engine-v3.mjs' : path)))])));
  return {schema:'nexo-evaluacion-ciega-v3-1',frozenAt, measuredAt:new Date().toISOString(),
    corpusSha256:FROZEN_HASH,engineFilesSha256, count:cases.length, expectedCounts,domainCounts, tierOrder,
    strategy:'adaptive',authorship,mode:'local-classification-only',classifiers,cases:predictions};
}

export function markdown(report){
  const lines=['# Evaluación ciega del enrutador v3','',
    'Se compararon tres clasificadores sobre las mismas '+report.count+' consultas nuevas en castellano. Solo se pasó el texto de la consulta al motor. Cada etiqueta y justificación se fijó antes de obtener las predicciones. Quien preparó el banco no consultó las reglas modificadas, los pesos ni los prototipos para escribirlo. El responsable del clasificador confirmó la congelación del código sin inspeccionar el nuevo corpus. Las etiquetas fueron elaboradas con asistencia de IA y están pendientes de revisión humana.','',
    '| Clasificador | Aciertos | Exactitud | Macro-F1 | Fallos |','| --- | ---: | ---: | ---: | ---: |',
    ...report.classifiers.map(s=>'| '+[labels[s.classifier],s.correct+'/'+report.count,pct(s.accuracyPct)+' %',pct(s.macroF1Pct)+' %',s.errors.length].join(' | ')+' |'),'',
    'Cada nivel aporta 18 casos. Hay 9 consultas de cada dominio: redes, educación, logística, administración, comercio y sistemas. Cada combinación de dominio y nivel aporta tres ejemplos. Hay instrucciones con negaciones, verbos al final, textos citados y tareas con varios pasos. Una verificación automática descarta coincidencias textuales exactas normalizadas con los dos bancos anteriores. Los dominios y el castellano de esta muestra acotan el alcance de las conclusiones.','',
    'La exactitud es el porcentaje de niveles elegidos que coincide con la etiqueta predefinida. Macro-F1 promedia F1 de los tres niveles con el mismo peso. En cada matriz las filas son los niveles esperados y las columnas los seleccionados.','',
    '| Método y nivel esperado | Económico | Estándar | Premium |','| --- | ---: | ---: | ---: |'];
  for(const s of report.classifiers){
    s.confusion.forEach((row,i)=>lines.push('| '+[labels[s.classifier]+' · '+labels[tierOrder[i]],...row].join(' | ')+' |'));
  }
  const p=report.classifiers.find(s=>s.classifier==='semantic').confusion;
  const rule=report.classifiers.find(s=>s.classifier==='rules');
  const semantic=report.classifiers.find(s=>s.classifier==='semantic');
  const net=semantic.correct-rule.correct;
  lines.push('', 'El método semántico tuvo '+semantic.correct+' aciertos y el de reglas '+rule.correct+' en las mismas consultas (diferencia neta de '+net+' casos). En el semántico, '+p[2][0]+' de las 18 tareas etiquetadas como premium se derivaron al nivel económico. Con esta muestra no se establece superioridad estadística ni se estima el rendimiento en tráfico real.');
  lines.push('','## Desacuerdos','',
    'La siguiente tabla recoge todos los casos en que al menos un método difiere de la etiqueta. El JSON contiene el texto completo y la justificación de los 54 casos, las predicciones de cada método, precisión y exhaustividad por clase, y los resultados por dominio.','',
    '| Caso | Esperado | Reglas | Híbrido | Semántico |','| --- | --- | --- | --- | --- |');
  for(const c of report.cases.filter(c=>Object.values(c.predictions).some(t=>t!==c.expectedTier))){
    lines.push('| '+[c.id,labels[c.expectedTier],...CLASSIFIERS.map(k=>labels[c.predictions[k]])].map(tableCell).join(' | ')+' |');
  }
  lines.push('','## Reproducción','',
    'Corpus fijado en UTC el '+report.frozenAt+' con SHA-256 `'+report.corpusSha256+'`. Corrida de referencia: '+report.measuredAt+'. Las huellas de los archivos del clasificador y los pesos quedan registradas en el JSON.','',
    '```sh','node scripts/eval-ciego-v3.mjs > informe-local.json','```','',
    '[Resultados, justificaciones y predicciones](evidencia/evaluacion-ciega-v3.json) · [Corpus congelado](../core/corpus-ciego-v3.json)','');
  return lines.join('\n');
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const r=await blindEvaluation();const json=JSON.stringify(r,null,2)+'\n';
  if(process.argv.length===3 && process.argv[2]==='--save'){
    await writeFile(file('docs/evidencia/evaluacion-ciega-v3.json'),json);
    await writeFile(file('docs/evaluacion-ciega-v3.md'),markdown(r));
  }else if(process.argv.length===2)process.stdout.write(json);
  else{console.error('Uso: node scripts/eval-ciego-v3.mjs [--save]');process.exitCode=1;}
}
