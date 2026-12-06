// Review a previously exported generation report without a provider connection.
import {open} from 'node:fs/promises';
import {MAX_BATCH_REPORT_BYTES, reviewBatchReport} from '../core/batch-review.mjs';

const [file, ...extra] = process.argv.slice(2);
if (!file || extra.length) {
  console.error('Uso: node scripts/review-batch.mjs INFORME.json');
  process.exitCode = 2;
} else {
  let handle;
  try {
    handle = await open(file, 'r');
    const info = await handle.stat();
    if (!info.isFile() || info.size > MAX_BATCH_REPORT_BYTES) throw Error('Selecciona un archivo JSON de hasta 8 MiB.');
    const buffer = Buffer.alloc(info.size + 1);
    let length = 0;
    while (length < buffer.length) {
      const {bytesRead} = await handle.read(buffer, length, buffer.length - length);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length > info.size) throw Error('El archivo cambió durante la lectura. Vuelve a abrirlo.');
    const contents = new TextDecoder('utf-8', {fatal:true}).decode(buffer.subarray(0, length));
    const {origin, caseCount, status, summary, notes} = reviewBatchReport(contents);
    console.log(JSON.stringify({origin, caseCount, status, summary, notes}, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    await handle?.close();
  }
}
