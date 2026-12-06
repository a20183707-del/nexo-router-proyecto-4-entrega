import { createReadStream } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { aggregateEvents, normalizeEvent } from '../core/observability.mjs';

const MAX_BYTES=8*1024*1024,MAX_ROWS=10000;
export function summarizeLogText(text){
  if(Buffer.byteLength(text)>MAX_BYTES)throw Error('La entrada supera 8 MiB. Reduce la ventana de lectura.');
  const source=text.trim();
  let records=[],malformed=0;
  if(source.startsWith('[')){
    try{ records=JSON.parse(source); }catch{ throw Error('El array de Cloud Logging no es JSON válido.'); }
  } else{
    for(const line of source.split(/\r?\n/)){
      if(!line.trim())continue;
      try{records.push(JSON.parse(line));}catch{malformed++;}
      if(records.length+malformed>MAX_ROWS)throw Error('El límite es de 10 000 registros por informe.');
    }
  }
  if(records.length+malformed>MAX_ROWS)throw Error('El límite es de 10 000 registros por informe.');
  const events=records.map(normalizeEvent).filter(Boolean);
  return {schema:'nexo-observabilidad-1',inputRecords:records.length+malformed,malformed,
    ignored:records.length-events.length,stats:aggregateEvents(events)};
}

async function readBounded(stream){
  const chunks=[];let size=0;
  for await(const chunk of stream){
    const bytes=Buffer.from(chunk);size+=bytes.length;
    if(size>MAX_BYTES)throw Error('La entrada supera 8 MiB. Reduce la ventana de lectura.');
    chunks.push(bytes);
  }
  return Buffer.concat(chunks).toString('utf8');
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    if(process.argv.length>3)throw Error('Uso: node scripts/observabilidad.mjs [archivo.jsonl | archivo.json | -]');
    const path=process.argv[2];
    const report=summarizeLogText(await readBounded(path && path!=='-'?createReadStream(path):process.stdin));
    console.log(JSON.stringify(report,null,2));
  }catch(e){console.error(e.code?'No se pudo leer la fuente de trazas.':e.message);process.exitCode=1;}
}
