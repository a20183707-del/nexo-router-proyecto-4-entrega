import { runLoad } from '../ui/load.mjs';

const ownSite = 'https://nexo-router-lab.renzo-1234.chatgpt.site';
async function main(args) {
  if (args.includes('--help')) {
    console.log('node scripts/load.mjs [--url http://127.0.0.1:8080] [--concurrency 1|3|6]');
    return;
  }
  const options = {url: 'http://127.0.0.1:8080', concurrency: 3};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i];
    const value = args[i + 1];
    if (!['--url', '--concurrency'].includes(key) || value === undefined) throw new Error('Argumentos inválidos. Consulta --help.');
    options[key.slice(2)] = key === '--concurrency' ? Number(value) : value;
  }
  const url = new URL(options.url);
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      !(local && ['http:', 'https:'].includes(url.protocol) || url.origin === ownSite)) {
    throw new Error('El destino debe ser loopback o el origen de Nexo Router.');
  }
  if (![1, 3, 6].includes(options.concurrency)) throw new Error('La concurrencia debe ser 1, 3 o 6.');
  const status = await fetch(new URL('/api/status', url), {redirect: 'error', signal: AbortSignal.timeout(10000)});
  const data = await status.json().catch(() => null);
  if (!status.ok || !data?.demo || !Number.isInteger(data.maxPromptChars)) {
    throw new Error('El destino no respondió como API de Nexo Router. En Sites privados ejecuta la prueba desde el sitio con tu sesión.');
  }
  const report = await runLoad({concurrency: options.concurrency, endpoint: new URL('/api/route', url)});
  console.log(JSON.stringify({...report, origin: url.origin}, null, 2));
  if (report.errors) process.exitCode = 1;
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
