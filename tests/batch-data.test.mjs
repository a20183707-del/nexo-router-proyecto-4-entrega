import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {batchTemplateCsv,parseBatchCsv,validateBatchRows,classifyBatch,summarizeGeneratedBatch,batchResultsCsv,batchJson,BATCH_EXAMPLES} from '../core/batch-data.mjs';

test('lee plantilla como archivo UTF-8 descargado; los dos delimitadores reimportan las tres etiquetas',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'nexo-lote-'));
  try{
    for(const delimiter of [',',';']){
      const path=join(dir,'plantilla.csv');await writeFile(path,batchTemplateCsv({delimiter}));
      const parsed=parseBatchCsv(await readFile(path));
      assert.deepEqual(parsed.errors,[]);assert.equal(parsed.delimiter,delimiter);assert.deepEqual(parsed.rows,BATCH_EXAMPLES);
    }
    const classified=classifyBatch(parseBatchCsv(await readFile(join(dir,'plantilla.csv'))).rows);
    await writeFile(join(dir,'resultado.json'),batchJson(classified));
    assert.deepEqual(JSON.parse(await readFile(join(dir,'resultado.json'),'utf8')),classified);
    await writeFile(join(dir,'detalle.csv'),batchResultsCsv(classified));
    const output=await readFile(join(dir,'detalle.csv'),'utf8');
    assert.equal(output.charCodeAt(0),0xfeff);assert.equal(output.trimEnd().split('\r\n').length,7);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('interpreta BOM, encabezados reordenados, comillas dobles, separadores internos y consulta multilínea',()=>{
  const data='\uFEFFreferencia;NIVEL;consulta;id\r\n"uno;dos";ESTÁNDAR;"Texto ""literal"", punto;coma\r\ny otra línea";"a,1"\r\n';
  assert.deepEqual(parseBatchCsv(data),{delimiter:';',rows:[{id:'a,1',expectedTier:'standard',reference:'uno;dos',prompt:'Texto "literal", punto;coma\r\ny otra línea'}],errors:[]});
  const optional=parseBatchCsv('id,consulta\nx,Dato\n');assert.equal(optional.rows[0].expectedTier,null);
  assert.equal(optional.rows[0].reference,null);
  assert.match(parseBatchCsv(Uint8Array.of(105,100,44,0xff)).errors[0].message,/UTF-8/);
});

test('rechaza duplicados, cabeceras inválidas, exceso de capacidad y citas incompletas con líneas físicas',()=>{
  const dupe=parseBatchCsv('id,consulta\nx,"texto\ncontinuado"\ny,otra\nx,última');
  assert.equal(dupe.rows.length,0);assert.equal(dupe.errors[0].line,5);assert.match(dupe.errors[0].message,/línea 2/);
  for(const invalid of ['id,consulta,extra\nx,a,b','id,consulta,prompt\nx,a,b','nivel,consulta\npremium,a','id,consulta\nx,"sin cierre','id,consulta\nx,"a"b','id,consulta\nx,ab"c','id,consulta\nx,a,b','id,consulta,nivel\nx,a,experto','id,consulta\nx, ']){
    const p=parseBatchCsv(invalid);assert.equal(p.rows.length,0,invalid);assert.ok(p.errors.length,invalid);
  }
  const sample=Array.from({length:101},(_,i)=>({id:String(i),prompt:'Texto'}));
  assert.ok(validateBatchRows(sample).errors.length);
  assert.ok(validateBatchRows(sample.slice(0,13),{maxRows:12}).errors.length);
  assert.equal(validateBatchRows(sample.slice(0,100)).rows.length,100);
  assert.ok(validateBatchRows([{id:'a'.repeat(65),prompt:'x'}]).errors.length);
  assert.ok(validateBatchRows([{id:'a',prompt:'x'.repeat(12001)}]).errors.length);
  assert.ok(validateBatchRows([{id:'a',prompt:'x',reference:'c'.repeat(4001)}]).errors.length);
  assert.ok(parseBatchCsv('é'.repeat(1048577)).errors.length);
});

test('las dos políticas clasifican offline y el acierto usa solo etiquetas explícitas',()=>{
  const result=classifyBatch([...BATCH_EXAMPLES,{id:'sin',prompt:'Consulta sin etiqueta',expectedTier:null}]);
  assert.equal(result.rows.length,4);assert.equal(result.providerCalls,0);assert.equal(result.mode,'classification-only');
  for(const s of result.strategies){
    assert.equal(s.labeledN,3);assert.equal(s.confusion.flat().reduce((a,n)=>a+n,0),3);
    assert.equal(s.correct+s.errors.length,3);
  }
  assert.deepEqual(result.strategies[1].confusion,[[0,0,1],[0,0,1],[0,0,1]]);
  const empty=classifyBatch([{id:'ab',prompt:'Solo clasificar'}]);
  assert.equal(empty.strategies[0].accuracyPct,null);
  assert.ok(!Object.hasOwn(empty.rows[0],'inputTokens'));
});

const time=n=>new Date(Date.UTC(2026,1,25,12,0,0)+n).toISOString();
const run=(tier,costUsd,change={})=>({status:'success',inputTokens:10,outputTokens:3,tokenSource:'provider',tier,modelId:tier,answer:'Datos de prueba',costUsd,
  costBasis:'ollama-scenario',latencyMs:12,dispatchStartedAt:time(0),completedAt:time(100),...change});
function fixture(){
  return {version:1,id:'ensayo',status:'partial',mode:'ollama',provider:'ollama',startedAt:time(0),endedAt:time(2000),cases:[
    {id:'1',prompt:'Una consulta',expectedTier:'economy',reference:'Datos de prueba',runs:{adaptive:run('economy',0.02),premium:run('premium',0.05,{partial:true})}},
    {id:'2',prompt:'Otra',expectedTier:null,reference:null,runs:{adaptive:run('standard',100),premium:{status:'error',error:{code:'HTTP'},dispatchStartedAt:time(700),completedAt:time(1000)}}},
    {id:'3',prompt:'Sin costo',expectedTier:'premium',reference:'Sin medida',runs:{adaptive:run('premium',null,{costBasis:'unmeasured',tokenSource:'unmeasured'}),premium:run('premium',2)}},
    {id:'4',prompt:'Sin ejecutar',expectedTier:null,reference:null,runs:{adaptive:{status:'skipped'},premium:{status:'pending'}}}
  ]};
}
test('pares incompletos o con costo desconocido no sesgan ahorro y USD/1000; distingue truncados/etiquetas/referencias',()=>{
  const r=fixture(),s=summarizeGeneratedBatch(r);
  assert.equal(s.plannedCases,4);assert.equal(s.dispatchedCalls,6);assert.equal(s.successfulCalls,5);assert.equal(s.completedPairs,2);
  assert.equal(s.runThroughputRps,2.5);assert.equal(s.paired.costedPairs,1);
  assert.equal(s.paired.adaptiveCostUsd,0.02);assert.equal(s.paired.premiumCostUsd,0.05);
  assert.ok(Math.abs(s.paired.savingsPct-60)<1e-8);assert.equal(s.paired.adaptivePer1kUsd,20);assert.equal(s.paired.premiumPer1kUsd,50);
  assert.equal(s.strategies.adaptive.labeledN,2);assert.equal(s.strategies.adaptive.correct,2);assert.equal(s.strategies.adaptive.qualityN,2);
  assert.equal(s.strategies.adaptive.latencyByType.unlabeled.n,1);assert.equal(s.strategies.premium.unknownCostN,1);assert.equal(s.strategies.premium.partialN,1);
  assert.equal(s.strategies.adaptive.inputTokens,20);assert.equal(s.strategies.adaptive.tokenKnownN,2);
  assert.ok(s.strategies.adaptive.meanRougeLF1Pct>=50);assert.equal(s.strategies.premium.errors,1);
  const onlyMissing={...r,cases:[r.cases[2]]};
  assert.equal(summarizeGeneratedBatch(onlyMissing).paired.adaptivePer1kUsd,null);
  const mismatch={...r,cases:[r.cases[0]]};
  mismatch.cases[0].runs.premium.costBasis='provider-estimate';
  assert.equal(summarizeGeneratedBatch(mismatch).paired.savingsPct,null);
});

test('los valores de exportación CSV neutralizan fórmulas y mantienen texto original en el JSON',async()=>{
  const r=fixture();r.cases[0].prompt='\t=1+2';r.cases[0].reference=' @SUM(1,2)';r.cases[0].runs.adaptive.answer='-2+4';r.cases[0].id='+ID';
  const output=batchResultsCsv(r);
  for(const item of ['\t=1+2',' @SUM(1,2)','-2+4','+ID'])assert.ok(output.includes('"\''+item+'"'));
  assert.equal(JSON.parse(batchJson(r)).cases[0].prompt,'\t=1+2');
  const first=classifyBatch([{id:'+abc',prompt:'=2+3',reference:'=formula'}]);
  assert.ok(batchResultsCsv(first).includes('"\'=2+3"'));assert.equal(first.rows[0].prompt,'=2+3');
});
