// The Mermaid block owns topology, labels, and layout hints. Both the browser
// and the printable Word illustration use this same pure SVG renderer.
const colors={
  entry:['#eff3f8','#718398'],logic:['#e8effa','#416493'],tier:['#f2f5fa','#718398'],
  local:['#eef6f2','#4f8070'],cache:['#fff4db','#a7792e'],provider:['#eef0fa','#6573a3'],
  output:['#e7f3ed','#488467'],logs:['#f2f5f8','#758294']
};
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const half=30;
function anchor(n,side){
  if(side==='R')return[n.x+n.width/2,n.y];
  if(side==='L')return[n.x-n.width/2,n.y];
  return[n.x,n.y+(side==='T'?-half:half)];
}
function wrap(s,w){
  const size=Math.floor((w-22)/9.3),lines=[];
  for(const word of s.split(/\s+/)){
    const i=lines.length-1;
    if(i>=0 && (lines[i]+' '+word).length<=size)lines[i]+=' '+word;
    else lines.push(word);
  }
  return lines;
}
export function renderArchitectureSvg(source,prefix='nexo-arch'){
  const nodes=new Map(),layouts=new Map(),edges=[],via=new Map(),captions=new Map();
  let canvas=null;
  for(const raw of (Array.isArray(source)?source:String(source).split(/\r?\n/))){
    const line=raw.trim();
    if(!line||line==='flowchart TD')continue;
    let m;
    if((m=line.match(/^%% canvas (\d+) (\d+)$/))){canvas=[+m[1],+m[2]];continue;}
    if((m=line.match(/^%% pos (\w+) (\d+) (\d+) (\d+) (\w+)$/))){
      if(!colors[m[5]])return null;
      layouts.set(m[1],{x:+m[2],y:+m[3],width:+m[4],style:m[5]});continue;
    }
    if((m=line.match(/^%% via (\w+>\w+) ([TBLR]) ([TBLR]) ((?:\d+,\d+(?: |$))+)$/))){
      via.set(m[1],{start:m[2],end:m[3],points:m[4].trim().split(' ').map(pair=>pair.split(',').map(Number))});continue;
    }
    if((m=line.match(/^%% label (\w+>\w+) (\d+) (\d+)$/))){captions.set(m[1],[+m[2],+m[3]]);continue;}
    if((m=line.match(/^(\w+)\["([^"]+)"\]$/))){if(nodes.has(m[1]))return null;nodes.set(m[1],{id:m[1],name:m[2]});continue;}
    if((m=line.match(/^(\w+)\s*-->\s*(?:\|([^|]+)\|\s*)?(\w+)$/))){edges.push({from:m[1],to:m[3],label:m[2]});continue;}
    return null;
  }
  if(!canvas || !nodes.size || !edges.length || layouts.size!==nodes.size)return null;
  for(const n of nodes.values()){if(!layouts.has(n.id))return null;Object.assign(n,layouts.get(n.id));}
  if(edges.some(e=>!nodes.has(e.from)||!nodes.has(e.to)))return null;
  const id=esc(prefix),[width,height]=canvas;
  const svg=['<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="0 0 '+width+' '+height+'" role="img" aria-labelledby="'+id+'-title '+id+'-desc">',
    '<title id="'+id+'-title">Arquitectura del router multimodelo</title>',
    '<desc id="'+id+'-desc">'+esc(edges.map(e=>nodes.get(e.from).name+' → '+nodes.get(e.to).name+(e.label?' ('+e.label+')':'')).join('. '))+'</desc>',
    '<defs><marker id="'+id+'-arrow" viewBox="0 0 10 10" refX="8.6" refY="5" markerWidth="4.8" markerHeight="4.8" orient="auto"><path d="M0 0L10 5L0 10Z" fill="#587189"/></marker></defs>',
    '<rect width="100%" height="100%" fill="#ffffff"/>'];
  const labels=[];
  for(const edge of edges){
    const key=edge.from+'>'+edge.to, a=nodes.get(edge.from),b=nodes.get(edge.to),custom=via.get(key);
    const start=anchor(a,custom?.start??'B'),end=anchor(b,custom?.end??'T');
    const mid=(start[1]+end[1])/2;
    const path=[start,...(custom?.points??[[start[0],mid],[end[0],mid]]),end].map((p,i)=>(i?'L':'M')+p.join(' ')).join(' ');
    svg.push('<path data-from="'+esc(a.id)+'" data-to="'+esc(b.id)+'" d="'+path+'" fill="none" stroke="#587189" stroke-width="2.2" stroke-linejoin="round" marker-end="url(#'+id+'-arrow)"/>');
    if(edge.label){
      const [x,y]=captions.get(key)??[(a.x+b.x)/2,mid-5],w=edge.label.length*7.6+13;
      labels.push('<rect x="'+(x-w/2)+'" y="'+(y-12)+'" width="'+w+'" height="16" rx="4" fill="#fff"/><text x="'+x+'" y="'+y+'" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#39536c">'+esc(edge.label)+'</text>');
    }
  }
  svg.push(...labels);
  for(const n of nodes.values()){
    const [fill,stroke]=colors[n.style], lines=wrap(n.name,n.width);
    svg.push('<g data-node="'+esc(n.id)+'"><rect x="'+(n.x-n.width/2)+'" y="'+(n.y-half)+'" width="'+n.width+'" height="'+2*half+'" rx="10" fill="'+fill+'" stroke="'+stroke+'" stroke-width="1.6"/>',
      '<text text-anchor="middle" font-family="sans-serif" font-size="17" font-weight="600" fill="#1b324d">');
    lines.forEach((line,i)=>svg.push('<tspan x="'+n.x+'" y="'+(n.y+6+20*(i-(lines.length-1)/2))+'">'+esc(line)+'</tspan>'));
    svg.push('</text></g>');
  }
  return svg.join('')+'</svg>';
}
let views=0;
export function architectureFigure(lines){
  const svg=renderArchitectureSvg(lines,'nexo-arch-'+(++views));if(!svg)return null;
  const figure=document.createElement('figure');figure.className='ev-diagram';
  const frame=document.createElement('div');frame.className='ev-diagram-scroll';
  const xml=new DOMParser().parseFromString(svg,'image/svg+xml');
  frame.append(document.importNode(xml.documentElement,true));figure.append(frame);
  const cap=document.createElement('figcaption');cap.textContent='Cloud Run, Vertex AI y Cloud Logging corresponden al diseño gestionado. La verificación en una cuenta GCP se documenta mediante el paquete de aceptación.';
  figure.append(cap);return figure;
}
