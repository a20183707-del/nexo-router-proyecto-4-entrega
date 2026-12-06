import { deviceSupport, renderDevice } from './browser-llm.mjs';
import { renderCPU } from './cpu-llm.mjs';
import { deviceOptions } from './device-link.mjs';

const picker = document.querySelector('#compute');
const classifier = document.querySelector('#deviceClassifier');
const compat = document.querySelector('#compat');
const mount = document.querySelector('#deviceMount');
let dispose;
let prompt = '';
let hasRendered = false;
let options = deviceOptions();
const standalone = window.parent === window;

function draw() {
  const previous = mount.querySelector('textarea');
  if (previous) prompt = previous.value;
  const selection=mount.querySelector('select');
  if(selection) options={...options,strategy:selection.value};
  if (dispose) dispose();
  mount.replaceChildren();
  const render = picker.value === 'gpu' ? renderDevice : renderCPU;
  const mounted = render(mount, {initialPrompt: prompt,options,onRecord:entry=>{
    if(!standalone)window.parent.postMessage({type:'nexo:record',recordId:crypto.randomUUID(),prompt:entry.prompt,result:entry.result},location.origin);
  },onError:failure=>{
    if(!standalone)window.parent.postMessage({type:'nexo:failure',recordId:crypto.randomUUID(),failure},location.origin);
  }});
  dispose = typeof mounted === 'function' ? mounted : () => mounted?.destroy?.();
  hasRendered = true;
}
const waitForPrompt = new Promise(resolve => {
  if (standalone) resolve();
  else {
    window.addEventListener('message', event => {
      if (event.source !== window.parent || event.origin !== location.origin || event.data?.type !== 'nexo:prompt') return;
      if (!hasRendered && typeof event.data.prompt === 'string') {prompt=event.data.prompt;options=deviceOptions(event.data.options);}
      resolve();
    });
    window.parent.postMessage({type:'nexo:ready'}, location.origin);
    setTimeout(resolve, 1200);
  }
});
const gpu = await Promise.race([deviceSupport(), new Promise(resolve => setTimeout(() => resolve({ok:false}), 2200))]);
await waitForPrompt;
picker.value = gpu.ok && prompt.length <= 2000 ? 'gpu' : 'cpu';
classifier.value=options.classifier;
classifier.addEventListener('change',()=>{options={...options,classifier:classifier.value};draw();});
picker.options[1].disabled = !gpu.ok;
compat.textContent = gpu.ok ? 'Tu navegador admite aceleración por GPU. También puedes usar CPU.' : 'El equipo puede utilizar la ruta CPU sin una GPU compatible. La generación requiere descargar los pesos del modelo elegido.';
picker.addEventListener('change', draw);
draw();
if (!standalone) {
  let last = 0;
  const resized = () => {
    const height = Math.ceil(document.body.getBoundingClientRect().height + 6);
    if (height === last || !height) return;
    last = height;
    window.parent.postMessage({type:'nexo:resize', height}, location.origin);
  };
  new ResizeObserver(resized).observe(document.body);
  resized();
}
window.addEventListener('pagehide', () => dispose?.(), {once:true});
