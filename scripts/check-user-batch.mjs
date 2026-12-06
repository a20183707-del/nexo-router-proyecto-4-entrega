// A smoke test for the deployed product API using only a local Ollama service.
import { access, readFile, writeFile } from 'node:fs/promises';
import { createBatchRunner } from '../core/batch-runner.mjs';

const cases=[
  {id:'L01',expectedTier:'economy',prompt:'¿Qué significa DNS en inglés? Devuelve solamente las tres palabras.',reference:'Domain Name System'},
  {id:'L02',expectedTier:'standard',prompt:'Traduce al inglés esta frase del equipo de soporte: «El enlace ya está disponible». Devuelve una sola oración.',reference:'The link is available now.'},
  {id:'L03',expectedTier:'premium',prompt:'Compara un enlace de 40 Mbps con otro de 80 Mbps para enviar 80 megabits. Calcula cuánto tarda cada uno y justifica cuál elegirías. Responde en dos oraciones.',reference:'A 40 Mbps tarda 2 segundos. A 80 Mbps tarda 1 segundo, por lo que elegiría ese enlace para terminar antes.'}
];
const [, ,flag,out,portValue='18614']=process.argv;
if(flag!=='--run'||!out) {
  console.log('Uso: node scripts/check-user-batch.mjs --run NUEVO-ARCHIVO.json [PUERTO-LOCAL]');
} else {
  const port=Number(portValue);
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('Puerto local inválido.');
  try { await access(out); throw Error('El archivo ya existe. Selecciona uno nuevo.'); } catch(e) {if(e.code!=='ENOENT')throw e;}
  const catalog=JSON.parse(await readFile(new URL('../infra/catalogo-vertex-global.json',import.meta.url)));
  const runner=createBatchRunner({apiBase:'http://127.0.0.1:'+port,scenarioCatalog:catalog});
  const plan=await runner.plan(cases,{mode:'ollama'});
  const halt=()=>runner.cancel();
  process.once('SIGINT',halt);process.once('SIGTERM',halt);
  try {
    const report=await runner.run(plan);
    await writeFile(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
    console.log(report.status,report.dispatchedCalls,report.id);
    if(report.status!=='completed')process.exitCode=1;
  } finally {process.off('SIGINT',halt);process.off('SIGTERM',halt);}
}
