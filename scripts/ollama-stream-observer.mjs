import { createServer } from 'node:http';
import { once } from 'node:events';

// The router expects Ollama's non-streaming contract. Reassemble the real upstream
// stream and retain fragment timestamps without changing prompts or sampling.
export async function watchGeneration(response, onFragment) {
  if (!response.ok || !response.body) throw Error('Ollama HTTP ' + response.status);
  const decoder = new TextDecoder();
  let pending = '', answer = '', final;
  function line(raw) {
    if (!raw.trim()) return;
    const data = JSON.parse(raw);
    if (data.error) throw Error('Ollama interrumpió la generación.');
    if (typeof data.response === 'string' && data.response) {
      onFragment(); answer += data.response;
    }
    if (data.done === true) final = data;
  }
  for await (const bytes of response.body) {
    pending += decoder.decode(bytes,{stream:true});
    let end;
    while ((end=pending.indexOf('\n'))>=0) { line(pending.slice(0,end)); pending=pending.slice(end+1); }
  }
  line(pending+decoder.decode());
  if (!final) throw Error('Flujo Ollama incompleto.');
  return {...final,response:answer};
}

export async function createObserver(acceptTrace, clock, tuning = {}) {
  const upstream='http://127.0.0.1:11435';
  const server=createServer(async(request,reply)=>{
    const allowed={'/api/tags':'GET','/api/show':'POST','/api/generate':'POST'};
    if (!Object.hasOwn(allowed,request.url) || allowed[request.url]!==request.method) { reply.writeHead(404).end();return; }
    const abort=new AbortController();
    reply.on('close',()=>{if (!reply.writableFinished) abort.abort();});
    try {
      const chunks=[];
      for await(const data of request) chunks.push(data);
      const payload=chunks.length?JSON.parse(Buffer.concat(chunks)):null;
      const generating=request.url==='/api/generate';
      const trace=generating?acceptTrace(payload):null;
      if (generating && !trace) {reply.writeHead(409).end();return;}
      if (generating) {
        if (tuning.options) payload.options={...payload.options,...tuning.options};
        payload.stream=true;trace.upstreamStartMs=clock();
      }
      const response=await fetch(upstream+request.url,{method:request.method,redirect:'error',signal:abort.signal,
        ...(payload ? {headers:{'content-type':'application/json'},body:JSON.stringify(payload)} : {})});
      reply.writeHead(response.status,{'content-type':'application/json'});
      if (!response.ok || !generating) {reply.end(Buffer.from(await response.arrayBuffer()));return;}
      const value=await watchGeneration(response,()=>trace.fragmentTimesMs.push(clock()));
      trace.upstreamEndMs=clock();
      if(tuning.after) tuning.after(payload,value,trace);
      reply.end(JSON.stringify(value));
    } catch {
      if (!reply.headersSent) reply.writeHead(502,{'content-type':'application/json'});
      reply.end(JSON.stringify({error:'El observador no pudo completar la solicitud.'}));
    }
  });
  server.listen(11434,'127.0.0.1'); await once(server,'listening');
  return ()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
}
