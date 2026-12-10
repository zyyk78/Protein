/* Protein card pool: the pure logic behind every draw.
   Loads the KEGG E. coli card pool, indexes it by tier and pathway pack, picks cards (duplicates allowed),
   generates attributes for N/R proteins and gives every card its banded score. No DOM access.
   The page gets `window.AnimePool`; node gets `module.exports`. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.AnimePool=api;
})(typeof self!=='undefined'?self:this,function(){
'use strict';

const TIER_COUNT=5;
// Six game-facing protein metrics. 知名度 stays the leaderboard proxy in cards.json; the radar's fourth
// axis is the derived functional-core score from sr.json. None are experimental measurements.
const SLOT_NAMES=['催化力','调控力','连接度','分子功能核心度','结构复杂度','功能显著度'];
const SR_TO_SLOT=[0,1,2,3,4,5];
const FAMOUS_TOP=120; // classic/key proteins, roughly the top decile of this pool
const MIN_WORK_CARDS=8; // pathway packs need enough proteins to make a varied draw
const HOT_WORKS=12; // central pathways
const ATTR_PACK_MIN=85;
const WARRIOR_RE=/chemotaxis|flagell|secretion|transport|toxin|defense/i;

// Original pack keys and the anime pack that takes each one's place.
const MEDIA_PACKS={asia:[2,'信号包'],europe:[4,'包膜包'],americas:[1,'代谢包'],africa:[3,'转运包'],oceania:[5,'稳态包']};
const FAMOUS_PACKS={asiaFamous:[2,'信号关键蛋白包'],europeFamous:[4,'包膜关键蛋白包'],americasFamous:[1,'代谢关键蛋白包'],famous:[null,'关键蛋白包'],goldFamous:[null,'教科书蛋白包']};
// The original country packs, in the original order. Round 2 gave each one a popular work; work packs now cover every
// work big enough, and a save's old country packs turn into the work packs that held their place (cards.json legacy).
const COUNTRY_KEYS=['cn','jp','kr','in','pk','vn','th','ph','id','tr','ir','ar','eg','ng','et','ke','gb','fr','de','it','es','gr','ru','us','mx','br','pe','au'];
// Era packs: [from, to) by the year of the work.
// Keep the legacy pack keys for save compatibility but give them protein meanings.
// These legacy keys encode the five pathway categories, not anime release years.
const ERA_PACKS={ancient:[null,1,'膜与结构包'],antiquity:[1,2,'代谢核心包'],medieval:[2,3,'信号核心包'],earlymodern:[3,4,'转运核心包'],modern:[4,null,'稳态核心包']};
const ATTR_PACKS={genius:[1,'调控力包'],beauty:[4,'结构复杂度包'],lucky:[3,'核心功能包'],strong:[0,'催化力包'],happy:[5,'显著度包']};
const THEME_PACKS={women:['信号感知与转导','高通量信号包'],men:['基因表达调控','转录调控包']};
const RNA_PACK='rnaProcessing';
const AGE_PACKS={kid:'通路枢纽包',youth:'热门通路包',elder:'经典通路包'};
const WHOLE_POOL=new Set(['base','rare','superRare','gold','mega']);
const NAME_PACK_KEYS=new Set(['past','namesake']);
const WORK_KINDS=new Set(['work','workRare']);
// Card score bands per tier (N R SR SSR UR).
const SCORE_BANDS=[[1,39],[20,59],[40,79],[60,94],[80,100]];

// Small deterministic generator (mulberry32) seeded from a number and a salt.
function seeded(seed,salt=0){
  let a=(Math.imul(seed>>>0^0x9e3779b9,0x85ebca6b)^Math.imul(salt>>>0,0xc2b2ae35)^Math.floor(seed/4294967296))>>>0;
  return ()=>{
    a=a+0x6d2b79f5>>>0;
    let t=a;
    t=Math.imul(t^t>>>15,t|1);
    t^=t+Math.imul(t^t>>>7,t|61);
    return ((t^t>>>14)>>>0)/4294967296;
  };
}
function hashText(text){
  let h=0x811c9dc5;
  for(const ch of String(text).normalize('NFKC')){h=Math.imul(h^ch.codePointAt(0),0x01000193)>>>0;}
  return h;
}
const hanChars=text=>new Set([...String(text)].filter(ch=>/\p{Script=Han}/u.test(ch)));
// A work title short enough for a pack's name plate: the first part that has Chinese in it (subtitles and
// romanised halves dropped), at most PACK_TITLE_MAX characters.
const PACK_TITLE_MAX=10;
function shortTitle(title){
  title=String(title).trim();
  const parts=title.split(/[～〜~：:\s]+/).filter(Boolean);
  let out=parts.find(part=>/\p{Script=Han}/u.test(part)&&[...part].length>=2)??title;
  const chars=[...out];
  if(chars.length>PACK_TITLE_MAX)out=chars.slice(0,PACK_TITLE_MAX-1).join('')+'…';
  return out;
}

function createPool(data){
  const {cards,sr}=data,col=cards.cards;
  const N=col.id.length;
  const ids=Int32Array.from(col.id),tiers=Uint8Array.from(col.tier),works=Int32Array.from(col.work);
  const index=new Map();
  for(let i=0;i<N;i++)index.set(ids[i],i);
  const workInfo=cards.works.map(([ip,title,media,year])=>({ip,title,media,mediaName:cards.media[media]??'',year}));
  // works are listed in order of their most popular card; count cards, SR+ and each card's place inside its work
  const workCards=new Int32Array(workInfo.length),workRare=new Int32Array(workInfo.length),workRank=new Int32Array(N);
  for(let i=0;i<N;i++){const w=works[i];workRank[i]=++workCards[w];if(tiers[i]>=2)workRare[w]++;}
  const srCards=sr.cards;

  // Attributes come from sr.json; the fallback keeps the original pool contract if data is incomplete.
  const attrs=new Uint8Array(N*6);
  for(let i=0;i<N;i++){
    const row=srCards[ids[i]],o=i*6;
    if(row)row[0].forEach((value,k)=>{attrs[o+SR_TO_SLOT[k]]=value;});
    else{const rng=seeded(ids[i],0x5eed);for(const slot of [0,1,2,3,4,5])attrs[o+slot]=Math.floor(rng()*99);}
  }

  const warrior=new Set(data.packs?.warrior??[]);
  const rnaProcessing=new Set(data.packs?.rnaProcessing??[]);
  const year=i=>workInfo[works[i]].year;
  const media=i=>workInfo[works[i]].media;
  // `bigWorks`: pathways with enough proteins and an SR+ for a varied pack. `allWorks`: every pathway that has
  // a protein, used by the pathway ten-pull picker.
  const bigWorks=[],allWorks=[];
  for(let w=0;w<workInfo.length;w++){
    if(workCards[w]>0)allWorks.push(w);
    if(workCards[w]>=MIN_WORK_CARDS&&workRare[w]>0)bigWorks.push(w);
  }
  const bigWorkSet=new Set(bigWorks),allWorkSet=new Set(allWorks);
  // How a save from the previous pool maps onto this one: old work index -> new (-1: gone), old country key -> work.
  const legacy=cards.legacy&&Array.isArray(cards.legacy.works)?{works:cards.legacy.works,countries:cards.legacy.countries??{}}:{works:[],countries:{}};

  // A filter on a card index for every original pack key (a rare twin shares its pack's filter).
  function filterFor(kind){
    if(WHOLE_POOL.has(kind))return null;
    if(MEDIA_PACKS[kind]){const m=MEDIA_PACKS[kind][0];return i=>media(i)===m;}
    if(Object.hasOwn(FAMOUS_PACKS,kind)){const m=FAMOUS_PACKS[kind][0];return m===null?i=>i<FAMOUS_TOP:i=>i<FAMOUS_TOP&&media(i)===m;}
    if(ERA_PACKS[kind]){const [from,to]=ERA_PACKS[kind];return i=>{const m=media(i);return m!=null&&(from===null||m>=from)&&(to===null||m<to);};}
    if(ATTR_PACKS[kind]){const slot=ATTR_PACKS[kind][0];return i=>attrs[i*6+slot]>=ATTR_PACK_MIN;}
    if(THEME_PACKS[kind]){const g=THEME_PACKS[kind][0];return i=>col.gender[i]===g;}
    if(kind==='warrior')return i=>warrior.has(ids[i]);
    if(kind===RNA_PACK)return i=>rnaProcessing.has(ids[i]);
    if(kind==='kid')return i=>workRare[works[i]]>=Math.max(1,Math.floor(workCards[works[i]]/5));
    if(kind==='youth')return i=>works[i]<HOT_WORKS;
    if(kind==='elder')return i=>workRare[works[i]]>=3;
    return null; // unknown kinds draw from the whole pool
  }
  function buildPack(test){
    const byTier=Array.from({length:TIER_COUNT},()=>[]);
    for(let i=0;i<N;i++)if(!test||test(i))byTier[tiers[i]].push(i);
    return {byTier,size:byTier.reduce((s,list)=>s+list.length,0),has:test?i=>test(i):()=>true};
  }
  const packCache=new Map();
  // A pack key is `kind:cards`; a work pack is `work:<cards>:<work index>` (its rare twin `workRare:3:<work index>`,
  // the 氨基酸 shop's pathway ten-pull `work:10:<pathway index>`).
  const workOfKey=key=>{const [kind,,extra]=String(key).split(':');return WORK_KINDS.has(kind)?Number(extra):null;};
  function pack(key){
    const kind=String(key).split(':')[0],w=workOfKey(key);
    const cacheKey=w===null?kind:'work#'+w;
    if(!packCache.has(cacheKey))packCache.set(cacheKey,buildPack(w===null?filterFor(kind):i=>works[i]===w));
    return packCache.get(cacheKey);
  }
  const whole=()=>pack('base');
  // namesake: every card whose name shares a Chinese character with the typed name (the last name is kept)
  let namesakeLast=null;
  function namesakePack(name){
    if(namesakeLast?.name===name)return namesakeLast.pack;
    const want=hanChars(name);
    const p=buildPack(want.size?i=>[...String(col.name[i])].some(ch=>want.has(ch)):()=>false);
    namesakeLast={name,pack:p};
    return p;
  }

  // Any card of a tier from a list (duplicates are allowed: a card already owned turns into 氨基酸).
  const pickFrom=(list,rng)=>list.length?list[Math.floor(rng()*list.length)]:-1;
  // Any card of a tier from a pack's tier lists; a pack with no card of that tier gives one of its highest tier instead,
  // so a pack never hands out a card from outside it. Only a pack with no cards at all falls back to the whole pool.
  // Returns a card index.
  function pickIn(byTier,tier,rng){
    let i=pickFrom(byTier[tier],rng);
    if(i<0){const top=byTier.findLastIndex(list=>list.length>0);if(top>=0)i=pickFrom(byTier[top],rng);}
    return i<0?pickFrom(whole().byTier[tier],rng):i;
  }
  // Draw one card of a tier from a pack. Returns a card id.
  const draw=(key,tier,rng=Math.random)=>ids[pickIn(pack(key).byTier,tier,rng)];
  // Which tiers a pack has cards in.
  const tiersIn=key=>pack(key).byTier.map(list=>list.length>0);
  // How many cards of each tier a pack has.
  const tierCounts=key=>pack(key).byTier.map(list=>list.length);
  // Famous packs: UR or one of the regular tiers like the original, then any card of that part, uniformly.
  function drawFamous(key,odds,rng=Math.random){
    const p=pack(key),part=list=>list.flatMap(t=>p.byTier[t]);
    const ur=part([4]),regular=part(odds.regularTiers);
    const first=rng()<odds.urChance?[ur,regular]:[regular,ur];
    for(const list of first){const i=pickFrom(list,rng);if(i>=0)return ids[i];}
    return draw(key,odds.regularTiers.at(-1),rng);
  }
  // Past-life pack: the name fixes the character of each tier, so the same name always meets the same characters.
  function drawPast(name,tier){
    const list=whole().byTier[tier],rng=seeded(hashText(name),0x9a57^tier);
    return ids[list[Math.floor(rng()*list.length)]];
  }
  const drawNamesake=(name,tier,rng=Math.random)=>ids[pickIn(namesakePack(name).byTier,tier,rng)];
  // Which tiers the namesake pack of a name has cards in.
  const namesakeTiers=name=>namesakePack(name).byTier.map(list=>list.length>0);
  // Whether a card's name shares a Chinese character with the typed name.
  const sharesName=(id,name)=>{const i=index.get(Number(id)),want=hanChars(name);return i!==undefined&&[...String(col.name[i])].some(ch=>want.has(ch));};

  function card(id){
    const i=index.get(Number(id));if(i===undefined)return null;
    const w=workInfo[works[i]],row=srCards[ids[i]];
    const title=String(w.title).replace(/[\s：:～〜~、，,]+$/u,'')||w.title; // a few titles end in a dangling separator
    return {
      id:ids[i],tier:tiers[i],name:col.name[i],ja:col.ja[i],gender:col.gender[i],
      work:title,workIndex:works[i],ip:w.ip,media:w.media,mediaName:w.mediaName,year:w.year,
      ec:col.ec?.[i]??'',class:col.class?.[i]??'',role:col.role?.[i]??'',pathways:col.pathways?.[i]??'',
      fame:col.fame?.[i]??null,proteinId:col.proteinId?.[i]??'',length:col.length?.[i]??null,keggId:col.keggId?.[i]??'',
      rank:i+1,workRank:workRank[i],workSize:workCards[works[i]],
      attributes:Array.from(attrs.subarray(i*6,i*6+6)),
      talents:row?row[1].map(k=>sr.talents[k]):[],wish:row?row[2]:null,
    };
  }
  const packNames={};
  for(const [k,[,name]] of Object.entries(MEDIA_PACKS))packNames[k]=name;
  for(const [k,[,name]] of Object.entries(FAMOUS_PACKS))packNames[k]=name;
  for(const [k,v] of Object.entries(ERA_PACKS))packNames[k]=v[2];
  for(const [k,[,name]] of Object.entries(ATTR_PACKS))packNames[k]=name;
  for(const [k,[,name]] of Object.entries(THEME_PACKS))packNames[k]=name;
  Object.assign(packNames,AGE_PACKS,{warrior:'高价值蛋白包',[RNA_PACK]:'RNA 结合与加工包'});
  const packBadges={};

  // Card score, banded by rarity: inside its band a card's place follows the mean of its six attributes among the
  // cards of its own tier (ties share a score), so the same card always has the same score.
  const scores=new Uint8Array(N);
  for(let t=0;t<TIER_COUNT;t++){
    const list=[];
    for(let i=0;i<N;i++)if(tiers[i]===t){let sum=0;for(let k=0;k<6;k++)sum+=attrs[i*6+k];list.push([sum,i]);}
    list.sort((a,b)=>a[0]-b[0]);
    const [lo,hi]=SCORE_BANDS[t],n=list.length;
    for(let a=0;a<n;){
      let b=a;while(b+1<n&&list[b+1][0]===list[a][0])b++;
      const place=n>1?(a+b)/2/(n-1):1; // mid-rank of the tie group, 0..1
      for(let k=a;k<=b;k++)scores[list[k][1]]=Math.round(lo+place*(hi-lo));
      a=b+1;
    }
  }
  const score=id=>{const i=index.get(Number(id));return i===undefined?0:scores[i];};

  // Where a value sits among all cards, for the attribute dialog: 1 + how many cards are above it.
  const slotSorted=new Map();
  function attrPlace(slot,value){
    if(!slotSorted.has(slot)){const list=new Uint8Array(N);for(let i=0;i<N;i++)list[i]=attrs[i*6+slot];list.sort();slotSorted.set(slot,list);}
    const list=slotSorted.get(slot);
    let lo=0,hi=N;while(lo<hi){const mid=lo+hi>>1;if(list[mid]<=value)lo=mid+1;else hi=mid;}
    return {rank:1+N-lo,total:N};
  }
  // The best-known protein in a pathway pack, for the cover.
  const workTop=new Map();
  function workTopCard(key){
    const w=workOfKey(key);
    if(!Number.isInteger(w))return null;
    if(!workTop.size)for(let i=N-1;i>=0;i--)workTop.set(works[i],ids[i]); // cards are in popularity order
    return workTop.get(w)??null;
  }
  // The binder's 按通路 view: every pathway's proteins (highest tier first, then fame) and its count per tier,
  // built on first use.
  let byWork=null;
  function workLists(){
    if(byWork)return byWork;
    const W=workInfo.length,start=new Int32Array(W+1);
    for(let w=0;w<W;w++)start[w+1]=start[w]+workCards[w];
    const fill=start.slice(0,W),order=new Int32Array(N),totals=new Int32Array(W*TIER_COUNT),withCards=[];
    for(let t=TIER_COUNT-1;t>=0;t--)for(let i=0;i<N;i++)if(tiers[i]===t){const w=works[i];order[fill[w]++]=i;totals[w*TIER_COUNT+t]++;}
    for(let w=0;w<W;w++)if(workCards[w]>0)withCards.push(w);
    return byWork={start,order,totals,withCards};
  }
  const workTierTotals=w=>{const t=workLists().totals;return Array.from(t.subarray(w*TIER_COUNT,(w+1)*TIER_COUNT));};
  const workCardIds=w=>{const {start,order}=workLists();return Array.from(order.subarray(start[w],start[w+1]),i=>ids[i]);};
  // What a player owns per work: work index -> {tiers: owned per tier, owned: total, best: the id of the best card
  // (highest tier, then most popular)}. Unknown ids and repeats are skipped.
  function ownedByWork(keys){
    const out=new Map(),seen=new Set();
    for(const key of keys){
      const i=index.get(Number(key));
      if(i===undefined||seen.has(i))continue;
      seen.add(i);
      const w=works[i];let row=out.get(w);
      if(!row){row={tiers:new Array(TIER_COUNT).fill(0),owned:0,best:-1};out.set(w,row);}
      row.tiers[tiers[i]]++;row.owned++;
      if(row.best<0||tiers[i]>tiers[row.best]||tiers[i]===tiers[row.best]&&i<row.best)row.best=i;
    }
    for(const row of out.values())row.best=ids[row.best];
    return out;
  }
  // Media that have cards, for the binder filter.
  const mediaUsed=[...new Set(Array.from(works,w=>workInfo[w].media))].filter(m=>cards.media[m]).sort((a,b)=>a-b).map(m=>[m,cards.media[m]]);

  return {
    size:N,has:id=>index.has(Number(id)),card,score,draw,drawFamous,drawPast,drawNamesake,namesakeTiers,sharesName,hasHan:name=>hanChars(name).size>0,tiersIn,tierCounts,
    pack,packNames,
    // Every pathway with proteins (the 自选通路十连 list), the shelf subset, and membership tests for both.
    workCandidates:()=>allWorks.slice(),workShelfList:()=>bigWorks.slice(),
    isWorkCandidate:w=>allWorkSet.has(Number(w)),isWorkShelf:w=>bigWorkSet.has(Number(w)),
    // a work's title, media, year and card count (for the 自选作品十连 list)
    workInfo:w=>workInfo[w]?{index:Number(w),ip:workInfo[w].ip,title:String(workInfo[w].title).replace(/[\s：:～〜~、，,]+$/u,'')||workInfo[w].title,media:workInfo[w].media,mediaName:workInfo[w].mediaName,year:workInfo[w].year,size:workCards[w]}:null,
    // every card id of some tiers, most popular first (the 指定兑换 list)
    idsOfTiers:list=>{const want=new Set(list),out=[];for(let i=0;i<N;i++)if(want.has(tiers[i]))out.push(ids[i]);return out;},
    workPackName:w=>workInfo[w]?shortTitle(workInfo[w].title)+'包':'通路包',workBadge:w=>workInfo[w]?[...shortTitle(workInfo[w].title)][0]:null,
    // the pool's version and the map from the previous one (an old save's work indices and country packs)
    poolTag:cards.pool??null,legacyWork:w=>{const v=legacy.works[w];return Number.isInteger(v)&&v>=0?v:null;},
    legacyCountry:key=>{const v=legacy.countries[key];return Number.isInteger(v)&&v>=0?v:null;},
    tierSize:t=>whole().byTier[t].length,isNamePack:key=>NAME_PACK_KEYS.has(String(key).split(':')[0]),
    packBadge:key=>{const w=workOfKey(key);return w!==null?(bigWorkSet.has(w)?[...shortTitle(workInfo[w].title)][0]:null):packBadges[String(key).split(':')[0].replace(/Rare$/,'')]??null;},
    // the binder's 按通路 view: pathways with proteins, their protein ids, tier totals and owned counts
    worksWithCards:()=>workLists().withCards.slice(),workCardIds,workTierTotals,ownedByWork,
    workTopCard,attrPlace,mediaUsed,idAt:i=>ids[i],attributesAt:i=>Array.from(attrs.subarray(i*6,i*6+6)),
  };
}

return {createPool,SCORE_BANDS,SLOT_NAMES,WARRIOR_RE,COUNTRY_KEYS,WORK_KINDS,MIN_WORK_CARDS,FAMOUS_TOP,ERA_PACKS,seeded,hashText,shortTitle};
});
