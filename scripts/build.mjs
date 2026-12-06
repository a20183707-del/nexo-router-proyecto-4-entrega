import {readFileSync,writeFileSync,readdirSync,mkdirSync,existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {zipFiles,storedZipMembers} from './zip.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const output=path.join(root,'dist');
const read=relative=>readFileSync(path.join(root,relative));
const dirs=['ui','core','server','worker','scripts','tests','docs','infra','.github/workflows'];
const rootFiles=['README.md','Dockerfile','.dockerignore','.gitattributes','.gitignore','package.json'];
function filesIn(relative){
 return readdirSync(path.join(root,relative),{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name,'en')).flatMap(entry=>{
  if (entry.name === '__pycache__' || entry.name.endsWith('.pyc')) return [];
  const item=relative+'/'+entry.name;
  if(entry.isDirectory())return filesIn(item);
  if(!entry.isFile())throw Error('Entrada no regular: '+item);
  return [item];
 });
}
const previousBundle = 'archives/nexo-router-v4.zip';
const currentBundle = 'nexo-router-v4.1.zip';
const files=[...rootFiles,...dirs.flatMap(filesIn),previousBundle].sort();
const entries=files.map(name=>[name,read(name)]);
const assets=Object.create(null);
const types={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.json':'application/json; charset=utf-8','.md':'text/markdown; charset=utf-8','.csv':'text/csv; charset=utf-8','.zip':'application/zip','.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','.pdf':'application/pdf'};
function add(url,file,bytes,download=false){
 const ext=path.extname(file),binary=['.docx','.pdf','.zip'].includes(ext);
 const type=download && !binary && !['.json','.md','.csv'].includes(ext)?'text/plain; charset=utf-8':(types[ext]||'text/plain; charset=utf-8');
 assets[url]=[type,bytes.toString(binary?'base64':'utf8'),binary];
}
const storedEntries = new Map();
const archive = zipFiles(entries, storedEntries);
for(const [name,bytes] of entries){
 if (storedEntries.has(name)) {
   const entry = storedEntries.get(name);
   assets['/files/'+name] = ['application/zip', entry, 'archive'];
   continue;
 }
 add('/files/'+name,name,bytes,true);
 if(name.startsWith('ui/')||name.startsWith('core/'))add('/'+name,name,bytes);
}
assets['/']=assets['/ui/index.html'];
assets['/favicon.ico']=assets['/ui/favicon.svg'];

const previousBytes = read(previousBundle);
const previousOffset = storedEntries.get(previousBundle).offset;
const historical = storedZipMembers(previousBytes);
for (const [name, entry] of historical) {
 const slice = {offset:previousOffset + entry.offset, length:entry.length};
 assets['/files/'+name] = ['application/zip', slice, 'archive'];
 assets['/files/'+path.basename(name)] = assets['/files/'+name];
}
assets['/files/'+path.basename(previousBundle)] = assets['/files/'+previousBundle];
assets['/files/'+currentBundle] = ['application/zip', {offset:0,length:archive.length}, 'archive'];

// Package the relative ESM dependencies of the HTTP handler in dependency order.
function scopedModule(name,source,dependencies={}){
 const exports=Array.from(source.matchAll(/^export (?:async )?(?:function|const|let|class) (\w+)/gm),m=>m[1]);
 let body=source.replace(/^import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"];?\s*$/gm,(_,symbols,specifier)=>{
  if(!Object.hasOwn(dependencies,specifier))throw Error('Importación de servidor desconocida: '+specifier);
  return 'const {'+symbols+'} = '+dependencies[specifier]+';';
 }).replace(/^export (?=(?:async )?(?:function|const|let|class) )/gm,'');
 if(/^import\s|^export\s/m.test(body))throw Error('Declaración ESM no admitida en '+name);
 return 'const '+name+' = (()=>{\n'+body+'\nreturn {'+exports.join(',')+'};\n})();\n';
}
const moduleNames = new Map();
const sources = [];
function bundleHandler(file, visiting = new Set()) {
  if (visiting.has(file)) throw Error('Dependencia circular en ' + file);
  if (moduleNames.has(file)) return moduleNames.get(file);
  visiting.add(file);
  const source = read(file).toString();
  const deps = {};
  for (const match of source.matchAll(/^import\s*\{[^}]+\}\s*from\s*['"]([^'"]+)['"]/gm)) {
    const specifier = match[1];
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
    if (!specifier.startsWith('.') || !/^(core|server)\/[\w./-]+\.mjs$/.test(target)) {
      throw Error('Importación incompatible con Worker: ' + specifier);
    }
    deps[specifier] = bundleHandler(target, visiting);
  }
  visiting.delete(file);
  const name = file === 'server/api.mjs' ? 'RouterAPI' : 'Part' + moduleNames.size;
  moduleNames.set(file, name);
  sources.push(scopedModule(name, source, deps));
  return name;
}
bundleHandler('server/api.mjs');
const assetRows = [];
const indexes = new Map();
const addresses = {};
for (const [url, asset] of Object.entries(assets)) {
  if (!indexes.has(asset)) {
    indexes.set(asset, assetRows.length);
    assetRows.push(asset);
  }
  addresses[url] = indexes.get(asset);
}
const worker = [...sources,
  'const PROJECT_BASE64 = '+JSON.stringify(archive.toString('base64'))+';',
  'const ASSET_ROWS = ' + JSON.stringify(assetRows) + ';',
  'const ASSETS = ' + JSON.stringify(addresses) + ';',
  read('worker/entry.js').toString()
].join('\n');
mkdirSync(path.join(output,'server'),{recursive:true});
writeFileSync(path.join(output,'server/index.js'),worker);
mkdirSync(path.join(output,'downloads'),{recursive:true});
for (const [name, entry] of historical) {
 writeFileSync(path.join(output,'downloads',path.basename(name)),previousBytes.subarray(entry.offset,entry.offset + entry.length));
}
writeFileSync(path.join(output,'downloads',path.basename(previousBundle)),previousBytes);
writeFileSync(path.join(output,'downloads',currentBundle),archive);
if(existsSync(path.join(root,'.openai/hosting.json'))){
 mkdirSync(path.join(output,'.openai'),{recursive:true});
 writeFileSync(path.join(output,'.openai/hosting.json'),read('.openai/hosting.json'));
}
console.log('Worker y ZIP generados con '+entries.length+' archivos del proyecto (ZIP '+archive.length+' bytes).');
