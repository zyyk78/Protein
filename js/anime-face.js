/* Protein card faces: abstract pathway-coloured art behind the protein structure.
   Also loads the generated KEGG summaries. Browser only; the page gets `window.AnimeFace`. */
(()=>{
'use strict';
const ART_DIR='assets/protein-cards/';
const COMMON_ART=`${ART_DIR}common.webp`;
const STRUCT_ART_DIR=`${ART_DIR}structures/`;
// a picture this much taller than wide is a full-body picture: it is shown whole over a blurred copy of itself (fitShape)
const TALL_RATIO=1.8;
const WIDE_RATIO=.6; // wider than 5:3: cropping to the middle can lose the face, so it shows whole too
const CUT_LIMIT=1.6; // cropping to the box would keep less than 1/1.6 of the picture's height or width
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
  const g=canvas.getContext('2d'),w=canvas.width,h=canvas.height,u=Math.min(h/176,w/336),hue=workHue(card);
  const tier=Math.max(0,Math.min(4,Number(card.tier)||0));
  g.save();
  if(tier===0){
    // N: a quiet, flat grey-blue ground. No halo, ring, sheen or medallion.
    g.fillStyle='#414957';g.fillRect(0,0,w,h);
  }else if(tier===1){
    // R: one restrained blue field, still without a halo.
    g.fillStyle='#285b9e';g.fillRect(0,0,w,h);
  }else{
    const palettes=[
      ['#203b78','#315f9e'],
      ['#5b3510','#b77818'],
      [`hsl(${hue} 52% 18%)`,`hsl(${(hue+34)%360} 58% 34%)`],
    ];
    const [from,to]=palettes[tier-2];
    const bg=tier===4?g.createLinearGradient(0,0,w,h):g.createRadialGradient(w*.48,h*.4,0,w*.5,h*.48,Math.max(w,h)*.82);
    if(tier===4){
      // A temporary loading ground. It is deliberately dark so the transparent structure never
      // disappears into rainbow stripes; .art-ready hides this canvas as soon as the image is ready.
      bg.addColorStop(0,'#14112b');bg.addColorStop(.38,'hsl(220 42% 22%)');
      bg.addColorStop(.72,'#141423');bg.addColorStop(1,'#080912');
    }else{
      bg.addColorStop(0,to);bg.addColorStop(1,from);
    }
    g.fillStyle=bg;g.fillRect(0,0,w,h);
    // SR and above get a restrained ring; larger and more chromatic tiers get more atmosphere behind the protein.
    const cx=w/2,cy=h*.43;
    for(let i=0;i<tier-1;i++){
      g.beginPath();g.arc(cx,cy,Math.min(w,h)*(.19+i*.075),0,Math.PI*2);
      g.strokeStyle=`rgba(255,255,255,${.17-i*.045})`;g.lineWidth=(2.2-i*.45)*u;g.stroke();
    }
    if(tier>=3){
      const r=randomFor(card.id,0xa11ce);
      for(let i=0;i<(tier===4?72:36);i++){
        g.globalAlpha=.12+r()*.28;g.fillStyle=i%3?'#ffffff':`hsl(${(hue+i*37)%360} 90% 76%)`;
        g.beginPath();g.arc(r()*w,r()*h,(.5+r()*1.35)*u,0,Math.PI*2);g.fill();
      }
      g.globalAlpha=1;
    }
    // Sheen stays behind the structure image; it never recolours the protein itself.
    g.globalAlpha=tier===4?.2:tier===3?.12:.08;g.fillStyle='#ffffff';
    for(let x=-h;x<w+h;x+=70*u){g.beginPath();g.moveTo(x,0);g.lineTo(x+26*u,0);g.lineTo(x+26*u-h,h);g.lineTo(x-h,h);g.closePath();g.fill();}
    g.globalAlpha=1;
  }
  g.restore();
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
function urVariation(card){
  const n=hash(`${card.id}:${card.work}:${card.tier}`);
  const hue=(n>>>0)%360, hue2=(hue+65+(n>>>9)%95)%360;
  const hue3=(hue2+52+(n>>>15)%121)%360;
  const angle=Math.round((n>>>19)%360);
  return `--ur-hue:${hue};--ur-hue-2:${hue2};--ur-hue-3:${hue3};--ur-angle:${angle}deg;--ur-turn:${((n>>>17)%61-30)}deg;--ur-x:${35+(n>>>23)%31}%;--ur-y:${31+(n>>>29)%26}%`;
}
// The face of a card inside a box: a painted placeholder, with the card's picture over it when there is one.
// size is the placeholder's canvas size; lazy waits to fetch the picture until it nears the screen.
function markup(card,{size=[672,440],lazy=false}={}){
  const specific=hasArt(card.id);
  const functionArt=variants.get(Number(card.id));
  const generic=!specific&&!functionArt;
  const src=specific?artUrl(card.id):functionArt?`${STRUCT_ART_DIR}${functionArt}.webp`:COMMON_ART;
  const art=`<img class="card-art${generic?' common-art':''}" src="${src}" crossorigin="anonymous" alt="" decoding="async"${lazy?' loading="lazy"':''}${generic?` style="${sharedVariation(card)}"`:''} data-generic="${generic?'true':'false'}">`;
  return `<canvas class="card-placeholder" width="${size[0]}" height="${size[1]}" data-card="${card.id}" aria-hidden="true"></canvas>${art}`;
}
// The UR poster is U+2192 card art with a live effect layer behind it.
function urMarkup(card,{size=[480,640],lazy=false}={}){
  const variant=variants.get(Number(card.id));
  const src=variant?`${STRUCT_ART_DIR}${variant}.webp`:COMMON_ART;
  const generic=!variant;
  return `<div class="ur-card-art" style="${urVariation(card)}"><canvas class="card-placeholder" width="${size[0]}" height="${size[1]}" data-card="${card.id}" aria-hidden="true"></canvas>`+
    `<img class="card-art${generic?' common-art':''}" src="${src}" crossorigin="anonymous" alt="" decoding="async"${lazy?' loading="lazy"':''}${generic?` style="${sharedVariation(card)}"`:''} data-generic="${generic?'true':'false'}">`+
    '<span class="ur-art-fx" aria-hidden="true"><i></i><u></u><b></b></span></div>';
}
// Whether a picture is shown whole (over a blurred copy of itself) or cropped to fill its box. A picture much taller
// or wider than usual is always shown whole; so is one the box's own shape would cut much of away, like a squarish
// headshot in a card's wide portrait box, which keeps only the eyes when cropped. The box's shape can change after
// the card is built (it is often not on screen yet), so it is checked again whenever the box resizes.
function fitShape(box){
  const img=box.querySelector('img.card-art');
  if(!img||!img.naturalWidth)return;
  if(img.dataset.generic==='true')return; // the shared art is transparent and stays contained
  const ratio=img.naturalHeight/img.naturalWidth,boxRatio=box.clientWidth?box.clientHeight/box.clientWidth:0;
  const cut=boxRatio?Math.max(ratio/boxRatio,boxRatio/ratio):1;
  const whole=ratio>TALL_RATIO||ratio<WIDE_RATIO||cut>CUT_LIMIT;
  if(whole&&!box.querySelector('.card-art-blur')){
    const backdrop=document.createElement('img');
    backdrop.className='card-art-blur';backdrop.alt='';backdrop.decoding='async';backdrop.setAttribute('aria-hidden','true');
    backdrop.src=img.currentSrc||img.src;
    img.before(backdrop);
  }
  box.classList.toggle('art-tall',whole);
}
const shapeWatch=typeof ResizeObserver==='function'?new ResizeObserver(entries=>{
  for(const {target} of entries){if(target.isConnected)fitShape(target);else shapeWatch.unobserve(target);}
}):null;
function watchArt(img){
  const box=img.closest('.ur-card-art')||img.parentElement;
  let done=false;
  const ready=()=>{
    if(done||!img.naturalWidth)return;
    done=true;
    const decoded=typeof img.decode==='function'?img.decode():Promise.resolve();
    decoded.catch(()=>{}).then(()=>{
      if(!img.isConnected)return;
      fitShape(box);shapeWatch?.observe(box);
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
    const img=(canvas.closest('.ur-card-art')||canvas.parentElement)?.querySelector('img.card-art');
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
  if(!summaries.has(shard))summaries.set(shard,fetch(`data/summary/${shard}.json`).then(r=>{if(!r.ok)throw new Error(r.status);return r.json();}).catch(error=>{summaries.delete(shard);throw error;}));
  return summaries.get(shard).then(map=>map[id]??'');
}
// Kept for API compatibility with the original card renderer.
const isJapanese=text=>/[ぁ-ゖ]/.test(text)&&!/[的是了们这个她他]/.test(text);

window.AnimeFace={
  setArt(ids){artIds=new Set((ids??[]).map(Number));},
  setVariants(map){variants=new Map(Object.entries(map??{}).map(([id,v])=>[Number(id),v]));},
  hasArt,artUrl,sharedVariation,markup,urMarkup,mount,image,summary,isJapanese,paintPlaceholder,workHue,TALL_RATIO,
};
})();
