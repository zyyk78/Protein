/* Protein card faces: abstract pathway-coloured art behind the protein structure.
   Also loads the generated KEGG summaries. Browser only; the page gets `window.AnimeFace`. */
(()=>{
'use strict';
// Resolve assets against this page, not the domain root. The same files therefore work at
// http://localhost/ locally and at https://user.github.io/Protein/ on GitHub Pages.
const STRUCT_ART_DIR=new URL('assets/protein-cards/structures/',document.baseURI).href;
const STRUCT_THUMB_DIR=new URL('thumbs/',STRUCT_ART_DIR).href;
const COMMON_ART=new URL('common.webp',STRUCT_ART_DIR).href;
const ART_DIR=new URL('assets/protein-cards/',document.baseURI).href;
// Binder and ten-pull previews use half-resolution copies of the same transparent structures.
// Result cards still upgrade to the untouched 960x1280 originals.
let artIds=new Set();
let variants=new Map();
const summaries=new Map();

function hash(text){
  let h=0x811c9dc5;
  for(const ch of String(text)){h=Math.imul(h^ch.codePointAt(0),0x01000193)>>>0;}
  return h;
}
function randomFor(id,salt=0){
  let a=(Math.imul((id|0)^0x9e3779b9^salt,0x85ebca6b)^Math.floor(Number(id)/4294967296))>>>0;
  return()=>{
    a=a+0x6d2b79f5>>>0;
    let t=a;
    t=Math.imul(t^t>>>15,t|1);
    t^=t+Math.imul(t^t>>>7,t|61);
    return((t^t>>>14)>>>0)/4294967296;
  };
}
// the work's own colour: a hue fixed by its title, kept in the theme's cool-to-pink range (cyan, blue, violet, pink),
// so no placeholder comes out olive or brown
function workHue(card){return 185+hash(card.work)%160;}
function paintPlaceholder(canvas,card){
  const g=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
  const tier=Math.max(0,Math.min(4,Number(card.tier)||0));
  // One loading field and final field per rarity: a plain colour gradient plus the structure.
  // Rings, particles, stripes and sheens are intentionally absent from every view.
  const fields=[
    ['#9aa3b1','#596476','#323c4d'],
    ['#4b82dc','#2a56a8','#17346f'],
    ['#8d62e0','#5631a6','#34206c'],
    ['#f7d77a','#d39c2d','#956512'],
    ['#3d3552','#191724','#08080c'],
  ];
  const colors=fields[tier],bg=g.createLinearGradient(0,0,w,h);
  bg.addColorStop(0,colors[0]);bg.addColorStop(.58,colors[1]);bg.addColorStop(1,colors[2]);
  g.fillStyle=bg;g.fillRect(0,0,w,h);
}
// The published site keeps the art on other hosts (js/site-config.js); local dev reads assets/cards.
const SITE=window.ANIME_SITE||null;
const artUrl=id=>SITE?.artBase?SITE.artBase(Number(id)):`${ART_DIR}${Number(id)}.webp`;
const hasArt=id=>artIds.has(Number(id));
// A shared transparent ribbon is used only when no function-level structure variant exists. Its identity and
// pathway stay in the card UI outside the illustration.
function sharedVariation(card){
  const n=hash(card.id*2654435761+card.work*97);
  return [
    `--art-hue:${(n%101)-50}deg`,
    `--art-scale:${(.92+(n>>>8&31)/200).toFixed(3)}`,
    `--art-shift:${((n>>>13&31)-15.5).toFixed(1)}%`,
    `--art-rotate:${((n>>>18&15)-7.5).toFixed(1)}deg`,
    `--art-flip:${n>>>27&1?-1:1}`,
  ].join(';');
}
function artSrc(card,thumb){
  if(hasArt(card.id))return artUrl(card.id);
  const variant=variants.get(Number(card.id));
  return variant?`${thumb?STRUCT_THUMB_DIR:STRUCT_ART_DIR}${variant}.webp`:COMMON_ART;
}
function artMarkup(card,{thumb=false,lazy=false,fetchPriority=null}={}){
  const specific=hasArt(card.id),variant=variants.get(Number(card.id)),generic=!specific&&!variant;
  return `<img class="card-art${generic?' common-art':''}" src="${artSrc(card,thumb)}" crossorigin="anonymous" alt="" decoding="async"${lazy?' loading="lazy"':''}${fetchPriority?` fetchpriority="${fetchPriority}"`:''}${generic?` style="${sharedVariation(card)}"`:''} data-generic="${generic?'true':'false'}" data-thumb="${thumb?'true':'false'}">`;
}
// The face of a card inside a box: a painted placeholder, with the card's picture over it when there is one.
// size is the placeholder's canvas size; lazy waits to fetch the picture until it nears the screen.
// A thumb may carry data-full-src and is upgraded by watchArt once its full card is visible.
function markup(card,{size=[672,440],lazy=false,thumb=false,fetchPriority=null}={}){
  const html=artMarkup(card,{thumb,lazy,fetchPriority});
  const art=thumb?html.replace('<img ',`<img data-full-src="${artSrc(card,false)}" `):html;
  return `<canvas class="card-placeholder" width="${size[0]}" height="${size[1]}" data-card="${card.id}" aria-hidden="true"></canvas>${art}`;
}
// Kept as an API alias for old callers. UR now uses the exact same face markup as every tier.
function urMarkup(card,{size=[480,640],lazy=false,thumb=false,fetchPriority=null}={}){
  return markup(card,{size,lazy,thumb,fetchPriority});
}
// A visible result card starts on the lightweight copy, then swaps to the original once it
// has been fetched and decoded. The swap does not wait for the entrance ceremony.
function upgradeArt(img){
  const src=img.dataset.fullSrc;
  if(!src||img.dataset.upgrading==='true')return;
  img.dataset.upgrading='true';img.removeAttribute('data-full-src');
  const full=new Image();
  full.crossOrigin='anonymous';full.decoding='async';
  const decode=element=>typeof element.decode==='function'?element.decode():Promise.resolve();
  const settle=()=>decode(img).catch(()=>{}).then(()=>{
    if(!img.isConnected)return;
    img.dataset.thumb='false';
    img.dataset.fullReady='true';
    // watchArt may already have marked the thumbnail ready. Keep the class in place, but tell
    // the browser to repaint only after the full-size bitmap is decoded and drawable.
    img.closest('.portrait,.thumb')?.classList.add('art-ready');
  });
  full.onload=()=>{
    if(!img.isConnected)return;
    img.src=src;
    if(img.complete)settle();
  };
  full.onerror=()=>{img.dataset.upgrading='false';img.dataset.fullReady='true';};
  full.src=src;
}
function watchArt(img){
  const box=img.closest('.ur-card-art')||img.parentElement;
  let done=false;
  const ready=()=>{
    if(done||!img.naturalWidth)return;
    done=true;
    const decoded=typeof img.decode==='function'?img.decode():Promise.resolve();
    decoded.catch(()=>{}).then(()=>{
      if(!img.isConnected)return;
      box.classList.add('art-ready');
    });
  };
  img.addEventListener('load',ready,{once:true});
  img.addEventListener('error',()=>{if(!done)img.remove();},{once:true}); // the placeholder stays
  if(img.complete)ready();
}
// Paints the placeholders and wires up the pictures of every card face under root. cardOf maps an id to a card.
function mount(root,cardOf){
  for(const canvas of root.querySelectorAll('canvas.card-placeholder')){
    const card=cardOf(canvas.dataset.card);
    if(card)paintPlaceholder(canvas,card);
    const img=canvas.parentElement?.querySelector('img.card-art');
    if(img?.classList.contains('card-art'))watchArt(img);
  }
}
// The picture as a loaded image (for drawing into the share picture), or null when there is none.
function image(id){
  return new Promise(resolve=>{
    const img=new Image();img.crossOrigin='anonymous'; // drawn into canvases that are read back
    img.onload=()=>resolve(img);img.onerror=()=>resolve(null);
    const variant=variants.get(Number(id));
    img.src=hasArt(id)?artUrl(id):variant?`${STRUCT_ART_DIR}${variant}.webp`:COMMON_ART;
  });
}
// Generated KEGG summaries, split into 256 shards by id % 256 (two hex digits).
function summary(id){
  const shard=(Number(id)%256).toString(16).padStart(2,'0');
  if(!summaries.has(shard)){
    const path=new URL(`data/summary/${shard}.json`,document.baseURI).href;
    summaries.set(shard,fetch(path).then(r=>{if(!r.ok)throw new Error(r.status);return r.json();}).catch(error=>{summaries.delete(shard);throw error;}));
  }
  return summaries.get(shard).then(map=>map[id]??'');
}
// Kept for API compatibility with the original card renderer.
const isJapanese=text=>/[ぁ-ゖ]/.test(text)&&!/[的是了们这个她他]/.test(text);

window.AnimeFace={
  setArt(ids){artIds=new Set((ids??[]).map(Number));},
  setVariants(map){variants=new Map(Object.entries(map??{}).map(([id,v])=>[Number(id),v]));},
  hasArt,artUrl,sharedVariation,markup,urMarkup,mount,image,upgradeArt,summary,isJapanese,paintPlaceholder,workHue,
};
})();
