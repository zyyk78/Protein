#!/usr/bin/env node
/*
 * Render the full-card AlphaFold structures listed in art-manifest.json as self-contained 960x1280 posters.
 *
 * The card is a static WebP once rendered. Chrome loads the local 3Dmol runtime, the cached PDB and a
 * generated recipe page only during this build; the game itself receives an ordinary image.
 */

import fs from 'node:fs/promises';
import {existsSync,statSync} from 'node:fs';
import path from 'node:path';
import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const DATA=path.join(ROOT,'data');
const MANIFEST=path.join(DATA,'structures/manifest.json');
const OUT=path.join(ROOT,'assets/protein-cards');
const STRUCTURE_OUT=path.join(OUT,'structures');
const VARIANTS=path.join(DATA,'structures/variant-map.json');
const VARIANT_MANIFEST=path.join(DATA,'structures/variant-manifest.json');
const RECIPES=path.join(DATA,'protein-recipes');
const RENDER=path.join(ROOT,'.render');
const CHROME=process.env.CHROME_BIN||'/usr/bin/google-chrome';
const RUN=path.join(RENDER,String(process.pid));
const PORT=Number(process.env.PROTEIN_RENDER_PORT||8893);
const SERVER='http://127.0.0.1:'+PORT;
const WIDTH=960,HEIGHT=1280;

const args=new Set(process.argv.slice(2));
const argValue=name=>{
  const i=process.argv.indexOf(name);
  return i<0?null:process.argv[i+1];
};
const only=argValue('--only');
const commonOnly=args.has('--common-only');
const structuresOnly=args.has('--structures');
const shardValue=argValue('--shard');
const shard=shardValue?shardValue.split('/').map(Number):null;
if(shard&&(shard.length!==2||!shard.every(Number.isInteger)||shard[1]<1||shard[0]<0||shard[0]>=shard[1])){
  throw new Error('--shard must look like 0/3');
}
const inspect=process.env.PROTEIN_RENDER_INSPECT==='1';
const keep=process.env.PROTEIN_RENDER_KEEP==='1';

const readJSON=async file=>JSON.parse(await fs.readFile(file,'utf8'));
const workTitle=(cards,cardIndex)=>cards.works.find(([code])=>code===cards.cards.work[cardIndex])?.[1]||'';
function cardModel(structures,cards,id){
  const record=structures.proteins[id];
  if(!record)throw new Error(`No AlphaFold manifest record for card ${id}`);
  const i=cards.cards.id.indexOf(Number(id));
  if(i<0)throw new Error(`No KEGG card ${id}`);
  const c=cards.cards;
  if(c.proteinId[i]!==record.symbol&&c.name[i]!==record.symbol)throw new Error(`Card ${id} symbol mismatch`);
  if(c.length[i]!==record.sequenceEnd-record.sequenceStart+1)throw new Error(`Card ${id} length mismatch`);
  return {
    id:Number(id),
    symbol:c.name[i],
    english:c.ja[i],
    ec:c.ec[i],
    length:c.length[i],
    role:c.gender[i],
    locus:c.proteinId[i],
    kegg:c.keggId[i],
    pathway:workTitle(cards,i),
    uniprot:record.uniprot,
    entry:record.entryId,
    version:record.latestVersion,
    plddt:record.globalPLDDT,
    residueStart:record.residueStart,
    residueEnd:record.residueEnd,
    reel:record.entryUrl,
    pdb:`/pdb/${id}.pdb`,
  };
}

function cardHTML(card){
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><style>
*{box-sizing:border-box}
html,body{margin:0;width:${WIDTH}px;height:${HEIGHT}px;overflow:hidden;background:#03050d}
#card{
  position:relative;width:${WIDTH}px;height:${HEIGHT}px;overflow:hidden;isolation:isolate;
  color:#f8f9ff;font-family:"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",Arial,sans-serif;
  background:
    radial-gradient(ellipse 78% 64% at 50% 42%,#16245f 0%,#0a1238 38%,#040819 73%,#010207 100%);
}
#card:before{
  content:"";position:absolute;inset:0;z-index:0;pointer-events:none;
  background:
    radial-gradient(circle at 22% 22%,#65eeff70 0 .7px,transparent 1.7px),
    radial-gradient(circle at 70% 14%,#ff8bd480 0 .8px,transparent 1.8px),
    radial-gradient(circle at 86% 46%,#a69bff72 0 .6px,transparent 1.5px),
    radial-gradient(circle at 37% 78%,#8edfff63 0 .7px,transparent 1.7px);
  background-size:173px 193px,211px 177px,147px 227px,239px 181px;
  opacity:.7;
}
.nebula{position:absolute;inset:0;z-index:0;background:
  radial-gradient(ellipse 37% 26% at 27% 31%,#1650c433,transparent 75%),
  radial-gradient(ellipse 32% 23% at 72% 68%,#9f4ee32d,transparent 75%);
}
.halo{
  position:absolute;left:50%;top:640px;width:918px;height:760px;z-index:1;
  transform:translate(-50%,-50%);border-radius:50%;opacity:.96;
  background:radial-gradient(ellipse,#5ee6ff00 0 36%,#48dcff12 40%,#5c9dff2f 46%,#a260ff36 51%,#ff6dc12e 56%,#ffd7831d 61%,transparent 70%);
  filter:blur(10px);mix-blend-mode:screen;
}
.halo:before{
  content:"";position:absolute;inset:-3px;border-radius:50%;
  background:conic-gradient(from 18deg,transparent 0 8%,#47efffbf 13%,#5f8fff9a 24%,#b46affbd 38%,#ff70c6aa 51%,#ffd382a4 62%,#69f1d18b 74%,transparent 82%);
  -webkit-mask:radial-gradient(ellipse,#0000 0 41%,#000 45% 54%,#0000 63%);
  mask:radial-gradient(ellipse,#0000 0 41%,#000 45% 54%,#0000 63%);
  filter:blur(9px);
}
.halo:after{
  content:"";position:absolute;inset:112px 70px;border:1px solid #b9d9ff66;border-radius:50%;
  box-shadow:0 0 70px #4cc5ff66,0 0 120px #995dff53,inset 0 0 56px #ee72df2b;
  transform:rotate(-7deg);
}
.rays{
  position:absolute;left:50%;top:620px;width:1040px;height:1040px;z-index:0;
  transform:translate(-50%,-50%);opacity:.42;mix-blend-mode:screen;
  background:conic-gradient(from 8deg,transparent 0 9%,#48eaff5c 10%,transparent 12% 24%,#c269ff4d 26%,transparent 29% 46%,#ff76c258 49%,transparent 52% 71%,#ffe0a146 74%,transparent 77%);
  -webkit-mask:radial-gradient(circle,#0000 0 39%,#000 47%,#0000 73%);
  mask:radial-gradient(circle,#0000 0 39%,#000 47%,#0000 73%);
  filter:blur(4px);
}
.structure{
  position:absolute;z-index:4;left:90px;top:250px;width:780px;height:780px;overflow:visible;
  filter:drop-shadow(0 32px 34px #020514d0) drop-shadow(0 0 40px #7092ff36) saturate(1.12) contrast(1.08);
}
#mol{position:absolute;inset:0;width:780px;height:780px;background:transparent!important}
.motes{position:absolute;inset:0;z-index:3;pointer-events:none}
.motes i{position:absolute;left:var(--x);top:var(--y);width:var(--s);height:var(--s);border-radius:50%;
  background:var(--c);box-shadow:0 0 9px var(--c),0 0 24px var(--c);opacity:var(--o)}
.frame{position:absolute;inset:18px;z-index:8;border:1px solid #ffffff30;border-radius:34px;pointer-events:none;
  box-shadow:inset 0 0 0 1px #6f92ff36,inset 0 0 60px #03050c}
</style></head>
<body><div id="card">
  <span class="nebula"></span><span class="rays"></span><span class="halo"></span>
  <div class="structure"><div id="mol"></div></div>
  <div class="motes" id="motes"></div><span class="frame"></span>
</div>
<script src="/3dmol-min.js"></script>
<script>
window.__card=${JSON.stringify(card)};
window.onerror=(message,source,line,column,error)=>{
  const text=error?.stack||message+' '+source+':'+line+':'+column;
  document.documentElement.dataset.error=text;
  console.error(error||message);
};
const palette=[[77,244,255],[55,140,255],[138,99,255],[255,111,196],[255,210,122]];
function spectrum(atom){
  const residue=Number(atom.resi);
  const t=Math.max(0,Math.min(1,(residue-window.__card.residueStart)/Math.max(1,window.__card.residueEnd-window.__card.residueStart)));
  const scaled=t*(palette.length-1),index=Math.min(palette.length-2,Math.floor(scaled)),local=scaled-index;
  const rgb=palette[index].map((value,channel)=>Math.round(value+(palette[index+1][channel]-value)*local));
  return 'rgb('+rgb.join(',')+')';
}
async function render(){
  const pdb=await fetch(window.__card.pdb).then(response=>{
    if(!response.ok)throw new Error('PDB HTTP '+response.status);
    return response.text();
  });
  const viewer=$3Dmol.createViewer(document.getElementById('mol'),{
    width:780,height:780,backgroundAlpha:0,antialias:true
  });
  viewer.setBackgroundColor(0x000000,0);
  viewer.addModel(pdb,'pdb');
  viewer.setStyle({},{});
  viewer.setStyle({chain:'A'},{cartoon:{
    style:'oval',thickness:1.08,arrows:true,tubes:true,colorfunc:spectrum
  }});
  viewer.setProjection('perspective');
  viewer.zoomTo({chain:'A'});
  viewer.zoom(1.28);
  viewer.rotate(21,'y');
  viewer.rotate(-8,'x');
  viewer.render();
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  viewer.render();

  const motes=document.getElementById('motes');
  let seed=0x51a7;
  const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const colors=['#75efff','#ff87cf','#ffe7a8','#b598ff','#ffffff'];
  for(let i=0;i<48;i++){
    const n=document.createElement('i');
    n.style.setProperty('--x',(rnd()*100).toFixed(2)+'%');
    n.style.setProperty('--y',(rnd()*100).toFixed(2)+'%');
    n.style.setProperty('--s',(1+rnd()*4).toFixed(1)+'px');
    n.style.setProperty('--c',colors[Math.floor(rnd()*colors.length)]);
    n.style.setProperty('--o',(.22+rnd()*.68).toFixed(2));
    motes.appendChild(n);
  }
  document.documentElement.dataset.ready='true';
}
render().catch(error=>{
  document.documentElement.dataset.error=error?.stack||String(error);
  console.error(error);
});
</script></body></html>`;
}

// A transparent ribbon illustration shared by every non-UR card. The protein identity is not shown: the card face
// keeps the actual KEGG symbol and pathway on the painted canvas underneath. GapA supplies the fold only.
function commonHTML(){
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><style>
*{box-sizing:border-box}
html,body{margin:0;width:${WIDTH}px;height:${HEIGHT}px;overflow:hidden;background:transparent!important}
#stage{
  position:relative;width:${WIDTH}px;height:${HEIGHT}px;overflow:hidden;background:transparent!important;
  filter:drop-shadow(0 20px 22px #061134cc) drop-shadow(0 0 26px #59dcff70) saturate(1.24) contrast(1.08);
}
#mol{position:absolute;left:70px;top:90px;width:820px;height:1100px;background:transparent!important}
</style></head>
<body><div id="stage"><div id="mol"></div></div>
<script src="/3dmol-min.js"></script>
<script>
window.onerror=(message,source,line,column,error)=>{
  document.documentElement.dataset.error=error?.stack||message+' '+source+':'+line+':'+column;
  console.error(error||message);
};
const palette=[[80,245,255],[49,148,255],[134,102,255],[255,111,205],[255,218,133]];
function spectrum(atom){
  const residue=Number(atom.resi);
  const t=Math.max(0,Math.min(1,(residue-1)/512));
  const scaled=t*(palette.length-1),index=Math.min(palette.length-2,Math.floor(scaled)),local=scaled-index;
  const rgb=palette[index].map((value,channel)=>Math.round(value+(palette[index+1][channel]-value)*local));
  return 'rgb('+rgb.join(',')+')';
}
async function render(){
  const pdb=await fetch('/pdb/1779.pdb').then(response=>{
    if(!response.ok)throw new Error('PDB HTTP '+response.status);
    return response.text();
  });
  const viewer=$3Dmol.createViewer(document.getElementById('mol'),{
    width:820,height:1100,backgroundAlpha:0,antialias:true
  });
  viewer.setBackgroundColor(0x000000,0);
  viewer.addModel(pdb,'pdb');
  viewer.setStyle({},{});
  viewer.setStyle({chain:'A'},{cartoon:{
    style:'oval',thickness:1.14,arrows:true,tubes:true,colorfunc:spectrum
  }});
  viewer.setProjection('perspective');
  viewer.zoomTo({chain:'A'});
  viewer.zoom(1.48);
  viewer.rotate(27,'y');
  viewer.rotate(-13,'x');
  viewer.render();
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  viewer.render();
  document.documentElement.dataset.ready='true';
}
render().catch(error=>{
  document.documentElement.dataset.error=error?.stack||String(error);
  console.error(error);
});
</script></body></html>`;
}

async function startServer(){
  const serverFile=path.join(RUN,'server.mjs');
  await fs.writeFile(serverFile,`
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const root=${JSON.stringify(ROOT)};
const run=${JSON.stringify(RUN)};
const types=${JSON.stringify({'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.pdb':'text/plain; charset=utf-8'})};
http.createServer((request,response)=>{
  const pathname=new URL(request.url,'http://127.0.0.1').pathname;
  let file;
  if(pathname==='/3dmol-min.js')file=path.join(root,'vendor/3dmol/3Dmol-min.js');
  else if(pathname.startsWith('/pdb/'))file=path.join(root,'data/structures/pdb',path.basename(pathname));
  else if(pathname.startsWith('/rcsb/'))file=path.join(root,'data/structures/rcsb',path.basename(pathname));
  else if(pathname.startsWith('/alphafold/'))file=path.join(root,'data/structures/pdb',path.basename(pathname));
  else if(pathname.startsWith('/serve/'))file=path.join(run,'cards',path.basename(pathname));
  else if(pathname.startsWith('/cards/'))file=path.join(run,'cards',path.basename(pathname));
  if(!file||pathname.includes('..')||(!file.startsWith(root+path.sep)&&!file.startsWith(run+path.sep))){
    response.writeHead(404,{'Content-Type':'text/plain'});response.end('not found');return;
  }
  if(!fs.existsSync(file)){
    response.writeHead(404,{'Content-Type':'text/plain'});response.end('not found');return;
  }
  response.writeHead(200,{
    'Content-Type':types[path.extname(file)]||'application/octet-stream',
    'Cache-Control':'no-store',
    'Access-Control-Allow-Origin':'*',
  });
  fs.createReadStream(file).pipe(response);
}).listen(${PORT},'127.0.0.1',()=>console.log('render server ready'));
`,'utf8');
  const child=spawn(process.execPath,[serverFile],{stdio:['ignore','pipe','pipe']});
  let output='';
  child.stdout.on('data',chunk=>{output+=chunk;});
  child.stderr.on('data',chunk=>{output+=chunk;});
  for(let i=0;i<80;i++){
    if(output.includes('render server ready'))return child;
    if(child.exitCode!==null)throw new Error(`render server exited: ${output}`);
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  child.kill();
  throw new Error(`render server timeout: ${output}`);
}

function chrome(args,timeout=45000){
  const result=spawnSync(CHROME,[
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--default-background-color=00000000',
    ...args,
  ],{encoding:'utf8',timeout,maxBuffer:20*1024*1024});
  if(result.error)throw result.error;
  if(result.status!==0)throw new Error(`chrome failed (${result.status}): ${result.stderr||result.stdout}`);
  return result;
}

async function renderCard(card){
  const directory=path.join(RUN,'cards');
  const htmlFile=path.join(directory,`${card.id}.html`);
  await fs.writeFile(htmlFile,cardHTML(card),'utf8');
  const png=path.join(RUN,`${card.id}.png`);
  const dom=chrome([
    '--window-size=960,1280',
    '--virtual-time-budget=5000',
    '--dump-dom',
    `${SERVER}/cards/${card.id}.html`,
  ]).stdout;
  const error=dom.match(/data-error="([^"]+)"/)?.[1];
  if(error)throw new Error(`${card.symbol}: ${error}`);
  if(!dom.includes('data-ready="true"'))throw new Error(`${card.symbol}: 3Dmol rendering did not become ready`);
  chrome([
    '--window-size=960,1280',
    '--screenshot='+png,
    `${SERVER}/cards/${card.id}.html`,
  ]);
  const webp=path.join(OUT,`${card.id}.webp`);
  const temporary=path.join(RUN,`${card.id}.webp`);
  const converted=spawnSync('/usr/bin/convert',[png,'-quality','91','-define','webp:method=6',temporary],{encoding:'utf8'});
  if(converted.status!==0)throw new Error(`convert failed for ${card.symbol}: ${converted.stderr}`);
  await fs.rename(temporary,webp);
  if(inspect)await fs.copyFile(png,path.join(OUT,`${card.id}.inspect.png`));
  const stat=await fs.stat(webp);
  console.log(`${card.symbol.padEnd(6)} ${card.id.toString().padStart(4)}  ${(stat.size/1024).toFixed(0).padStart(4)} KiB  ${path.relative(ROOT,webp)}`);
}

async function renderCommon(){
  const htmlFile=path.join(RUN,'cards/common.html');
  await fs.writeFile(htmlFile,commonHTML(),'utf8');
  const png=path.join(RUN,'common.png');
  const dom=chrome([
    '--window-size=960,1280',
    '--virtual-time-budget=5000',
    '--dump-dom',
    `${SERVER}/cards/common.html`,
  ]).stdout;
  const error=dom.match(/data-error="([^"]+)"/)?.[1];
  if(error)throw new Error(`common: ${error}`);
  if(!dom.includes('data-ready="true"'))throw new Error('common: 3Dmol rendering did not become ready');
  chrome([
    '--window-size=960,1280',
    '--screenshot='+png,
    `${SERVER}/cards/common.html`,
  ]);
  const webp=path.join(OUT,'common.webp');
  const temporary=path.join(RUN,'common.webp');
  const converted=spawnSync('/usr/bin/convert',[
    png,'-quality','92','-define','webp:method=6','-define','webp:alpha-quality=100',temporary,
  ],{encoding:'utf8'});
  if(converted.status!==0)throw new Error(`convert failed for common art: ${converted.stderr}`);
  await fs.rename(temporary,webp);
  if(inspect)await fs.copyFile(png,path.join(OUT,'common.inspect.png'));
  const stat=await fs.stat(webp);
  console.log(`common        ${(stat.size/1024).toFixed(0).padStart(4)} KiB  ${path.relative(ROOT,webp)}`);
}

function structureHTML(entry,chains=null,source='rcsb',cardId=null){
  const chainList=(chains||'').split(',').map(chain=>chain.trim()).filter(Boolean);
  const selector=chainList.length?`{chain:${JSON.stringify(chainList.length===1?chainList[0]:chainList)}}`:'{}';
  const pdbUrl=`/serve/${entry}.pdb`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><style>
*{box-sizing:border-box}
html,body{margin:0;width:${WIDTH}px;height:${HEIGHT}px;overflow:hidden;background:transparent!important}
#stage{position:relative;width:${WIDTH}px;height:${HEIGHT}px;overflow:hidden;background:transparent!important;filter:drop-shadow(0 20px 24px #061134cc) drop-shadow(0 0 34px #64e4ff6b) saturate(1.2) contrast(1.08)}
#mol{position:absolute;left:55px;top:60px;width:850px;height:1160px;background:transparent!important}
</style></head><body><div id="stage"><div id="mol"></div></div>
<script src="/3dmol-min.js"></script><script>
window.onerror=(message,source,line,column,error)=>{document.documentElement.dataset.error=error?.stack||message+' '+source+':'+line+':'+column;console.error(error||message);};
const palette=[[78,244,255],[50,142,255],[134,99,255],[255,110,202],[255,215,126]];
let range=null;
function spectrum(atom){
  if(!range){const atoms=window.__viewer.selectedAtoms({});if(atoms.length){const values=atoms.map(a=>Number(a.resi)||0);range=[Math.min(...values),Math.max(...values)];}}
  const [lo,hi]=range||[0,1],t=Math.max(0,Math.min(1,((Number(atom.resi)||0)-lo)/Math.max(1,hi-lo)));
  const scaled=t*(palette.length-1),i=Math.min(palette.length-2,Math.floor(scaled)),local=scaled-i;
  const rgb=palette[i].map((v,k)=>Math.round(v+(palette[i+1][k]-v)*local));
  return 'rgb('+rgb.join(',')+')';
}
async function render(){
  let pdb=await fetch('${pdbUrl}').then(r=>{if(!r.ok)throw new Error('PDB HTTP '+r.status);return r.text();});
  // Multi-model NMR files overlay every model and make the ribbon look like a tiny cloud. Keep model 1.
  const modelStart=pdb.search(/(?:^|\\n)MODEL\\s/);
  if(modelStart>=0){
    const end=pdb.indexOf('ENDMDL',modelStart);
    if(end>modelStart)pdb=pdb.slice(0,modelStart)+pdb.slice(modelStart,end);
  }
  const viewer=$3Dmol.createViewer(document.getElementById('mol'),{width:850,height:1160,backgroundAlpha:0,antialias:true});
  window.__viewer=viewer;
  viewer.setBackgroundColor(0x000000,0);viewer.addModel(pdb,'pdb');viewer.setStyle({},{});
  const style={cartoon:{style:'oval',thickness:1.14,arrows:true,tubes:true,colorfunc:spectrum}};
  const selector=${selector};
  viewer.setStyle(selector,style);
  viewer.setProjection('perspective');viewer.zoomTo(selector);viewer.zoom(1.04);viewer.rotate(24,'y');viewer.rotate(-11,'x');
  viewer.render();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));viewer.render();
  document.documentElement.dataset.ready='true';
}
render().catch(error=>{document.documentElement.dataset.error=error?.stack||String(error);console.error(error);});
  </script></body></html>`;
}

function firstModelPdb(text){
  const modelStart=text.search(/(?:^|\n)MODEL\s/);
  if(modelStart<0)return text;
  const end=text.indexOf('ENDMDL',modelStart);
  return end>modelStart?text.slice(0,modelStart)+text.slice(modelStart,end):text;
}

const structureFile=record=>record.artFile||record.entry;

async function renderStructure(record){
  const {entry}=record;
  const file=structureFile(record);
  const done=path.join(STRUCTURE_OUT,`${file}.webp`);
  try{
    const size=(await fs.stat(done)).size;
    if(!args.has('--force')&&size>10000){console.log(`${entry} cached`);return;}
  }catch{}
  const prediction=record.matchType==='prediction';
  const pdbFile=prediction
    ?path.join(ROOT,record.pdb)
    :path.join(ROOT,'data/structures/rcsb',`${entry}.pdb`);
  if(!await fs.access(pdbFile).then(()=>true,()=>false))throw new Error(`missing PDB ${entry}`);
  // The render server receives only one static file per card. Normalise multi-model NMR deposits
  // to model 1 there as well; otherwise 3Dmol overlays every model and can miss the readiness frame.
  const servedName=`${prediction?'af':'pdb'}-${file}`;
  const servedPdb=path.join(RUN,'cards',`${servedName}.pdb`);
  await fs.writeFile(servedPdb,firstModelPdb(await fs.readFile(pdbFile,'utf8')),'utf8');
  const htmlFile=path.join(RUN,'cards',`struct-${file}.html`);
  await fs.writeFile(htmlFile,structureHTML(
    servedName,
    record.chains,prediction?'alphafold':'rcsb',record.cardId,
  ),'utf8');
  const png=path.join(RUN,`struct-${file}.png`);
  const readinessBudget=prediction?'30000':'5000';
  let dom='';
  for(let attempt=1;attempt<=3;attempt++){
    dom=chrome(['--window-size=960,1280',`--virtual-time-budget=${readinessBudget}`,'--dump-dom',`${SERVER}/cards/struct-${file}.html`]).stdout;
    const error=dom.match(/data-error="([^"]+)"/)?.[1];
    if(error)throw new Error(`${entry}: ${error}`);
    if(dom.includes('data-ready="true"'))break;
    if(attempt===3)throw new Error(`${entry}: 3Dmol did not become ready after 3 attempts`);
    await new Promise(resolve=>setTimeout(resolve,350));
  }
  // A visible PDB may still render an empty transparent canvas. Ask the page to wait until the WebGL frame has
  // actually been painted; the plain screenshot invocation can otherwise capture the blank first frame.
  chrome(['--window-size=960,1280','--virtual-time-budget=8000','--run-all-compositor-stages-before-draw','--screenshot='+png,`${SERVER}/cards/struct-${file}.html`]);
  const shell=spawnSync('/usr/bin/convert',[png,'-alpha','extract','-format','%[fx:mean]','info:'],{encoding:'utf8'}).stdout.trim();
  if(!(Number(shell)>.002))throw new Error(`${entry}: blank structure render (${shell})`);
  const webp=path.join(STRUCTURE_OUT,`${file}.webp`);
  const temp=path.join(RUN,`struct-${file}.webp`);
  const converted=spawnSync('/usr/bin/convert',[png,'-quality','90','-define','webp:method=6','-define','webp:alpha-quality=100',temp],{encoding:'utf8'});
  if(converted.status!==0)throw new Error(`convert ${entry}: ${converted.stderr}`);
  await fs.rename(temp,webp);
  console.log(`${entry} ${((await fs.stat(webp)).size/1024).toFixed(0)} KiB`);
}

async function main(){
  const structures=await readJSON(MANIFEST);
  const cards=await readJSON(path.join(DATA,'cards.json'));
  await fs.mkdir(OUT,{recursive:true});
  await fs.mkdir(STRUCTURE_OUT,{recursive:true});
  await fs.mkdir(RECIPES,{recursive:true});
  await fs.mkdir(path.join(RUN,'cards'),{recursive:true});
  if(structuresOnly){
    const manifest=await readJSON(VARIANT_MANIFEST);
    const records=manifest.cards.filter(record=>{
      if(only&&record.symbol!==only&&String(record.cardId)!==only)return false;
      if(shard&&Number(record.cardId)%shard[1]!==shard[0])return false;
      const done=path.join(STRUCTURE_OUT,`${structureFile(record)}.webp`);
      if(args.has('--force'))return true;
      return !existsSync(done)||statSync(done).size<=10000||record.matchType==='prediction';
    });
    if(records.length<manifest.cards.length)console.log(`reusing ${manifest.cards.length-records.length} existing RCSB renders`);
    const server=await startServer();
    try{for(const record of records)await renderStructure(record);}
    finally{server.kill('SIGTERM');if(!keep)await fs.rm(RUN,{recursive:true,force:true});else console.log(`kept ${path.relative(ROOT,RUN)}`);}
    console.log(`rendered ${records.length} card structures (${manifest.stats.experimental} experimental, ${manifest.stats.predicted} predicted)`);
    return;
  }
  if(commonOnly){
    const server=await startServer();
    try{
      await renderCommon();
    }finally{
      server.kill('SIGTERM');
      if(!keep)await fs.rm(RUN,{recursive:true,force:true});
      else console.log(`kept ${path.relative(ROOT,RUN)}`);
    }
    console.log(`rendered shared protein art at ${WIDTH}x${HEIGHT}`);
    return;
  }
  if(!structures.complete)throw new Error('AlphaFold manifest is incomplete');
  const artIds=(await readJSON(path.join(DATA,'art-manifest.json'))).map(Number);
  const models=artIds.map(id=>cardModel(structures,cards,id));
  const selected=only?models.filter(card=>card.symbol===only||String(card.id)===only):models;
  if(only&&selected.length!==1)throw new Error(`unknown --only ${only}`);
  const recipeFile=path.join(RECIPES,'manifest.json');
  const recipes=models.map(card=>({id:card.id,symbol:card.symbol,uniprot:card.uniprot,entry:card.entry,version:card.version,plddt:card.plddt,length:card.length,reel:card.reel}));
  await fs.writeFile(recipeFile,JSON.stringify({
    source:'KEGG + AlphaFold Protein Structure Database',
    renderer:'3Dmol.js 2x, Chrome headless, ImageMagick WebP',
    cards:recipes,
  },null,2)+'\n','utf8');

  const server=await startServer();
  try{
    for(const card of selected)await renderCard(card);
  }finally{
    server.kill('SIGTERM');
    if(!keep)await fs.rm(RUN,{recursive:true,force:true});
    else console.log(`kept ${path.relative(ROOT,RUN)}`);
  }
  console.log(`rendered ${selected.length} protein cards at ${WIDTH}x${HEIGHT}`);
}

if(args.has('--help')){
  console.log('usage: node scripts/render-protein-cards.mjs [--only SYMBOL | --common-only | --structures]');
  process.exit(0);
}
await main();
