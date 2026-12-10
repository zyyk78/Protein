/* Protein trophies: the ladders and collection statistics, fitted to what the E. coli card pool can give.
   Pure logic, no DOM: the page gets `window.AnimeTrophy`; node gets `module.exports`. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.AnimeTrophy=api;
})(typeof self!=='undefined'?self:this,function(){
'use strict';

// A rung is [goal, grade]; grade 0 white, 1 blue, 2 purple, 3 orange, 4 rainbow. Hard goals start on a higher grade.
const TW=0,TB=1,TP=2,TO=3,TX=4;
// Protein-pool ladders. Pool-dependent ladders are additionally capped and fitted by createTrophies().
const STEPS={
  open:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  cards:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  level:[[2,TW],[5,TB],[10,TP],[20,TO],[40,TX]],
  r:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  sr:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  ssr:[[1,TB],[2,TP],[4,TO],[8,TX]],
  ur:[[1,TP],[2,TO],[4,TX]],
  rainbow:[[1,TP],[3,TO],[5,TX]],
  places:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  home:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  eras:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  old:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  now:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  roles:[[1,TW],[2,TB],[3,TP],[4,TO],[5,TX]],
  elders:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  century:[[1,TP],[3,TO],[5,TX]],
  babies:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  talents:[[1,TW],[2,TB],[3,TP],[4,TO],[5,TX]],
  gifted:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  genius:[[1,TB],[2,TP],[4,TO],[8,TX]],
  peak:[[1,TB],[2,TP],[4,TO],[8,TX]],
  hex:[[1,TB],[2,TP],[4,TO],[8,TX]],
  body:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  mind:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  joy:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  fame:[[1,TB],[2,TP],[4,TO],[8,TX]],
  looks:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  luck:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  kinds:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  ten:[[1,TB],[2,TP],[4,TO],[8,TX]],
  gold:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  blue:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  twin:[[1,TB],[2,TP],[4,TO],[8,TX]],
  hot:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  dry:[[1,TB],[2,TP],[4,TO],[8,TX]],
  night:[[1,TB],[2,TP],[4,TO],[8,TX]],
  dawn:[[1,TB],[2,TP],[4,TO],[8,TX]],
  streak:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  market:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  refresh:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  past:[[1,TB],[2,TP],[4,TO],[8,TX]],
  namesake:[[1,TB],[2,TP],[4,TO],[8,TX]],
  fav:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  shares:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  gifts:[[1,TB],[2,TP],[4,TO],[8,TX]],
  ads:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  stardust:[[10,TW],[50,TB],[200,TP],[800,TO],[2000,TX]],
  exchange:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
  total:[[1,TW],[2,TB],[4,TP],[8,TO],[12,TX]],
};
const ATTR_TRACKS=['body','mind','joy','fame','looks','luck']; // attribute slots 0..5
// The statistic behind each pool-capped ladder.
const POOL_STATS={
  cards:s=>s.cards,r:s=>s.tiers[1],sr:s=>s.tiers[2],ssr:s=>s.tiers[3],ur:s=>s.tiers[4],rainbow:s=>s.tiers.filter(Boolean).length,
  places:s=>s.places,home:s=>s.placeMax,eras:s=>s.eraMin,old:s=>s.old,now:s=>s.now,roles:s=>s.years,elders:s=>s.elders,century:s=>s.century,
  babies:s=>s.babies,talents:s=>s.talents,gifted:s=>s.gifted,genius:s=>s.genius,peak:s=>s.peak,hex:s=>s.hex,
  ...Object.fromEntries(ATTR_TRACKS.map((id,i)=>[id,s=>s.attr[i]])),
};
// The five buckets are the five pathway classes (media codes 1..5), not anime release years.
const ERAS=[[null,2],[2,3],[3,4],[4,5],[5,null]];
const eraOf=media=>{const value=Number(media);return Number.isInteger(value)?ERAS.findIndex(([from,to])=>(from===null||value>=from)&&(to===null||value<to)):-1;};
const FAMOUS_TOP=120,HEX_MIN=45,ATTR_TOP=.01,PEAK_TOP=.001;

// Keep a ladder's shape under a cap: goals above the cap scale down so the top rung is the cap, each rung still above
// the one before. A ladder already under its cap stays as it is.
function fitSteps(steps,max){
  if(!Number.isFinite(max)||max<1)return [];
  const top=steps.at(-1)[0];
  if(max==null||top<=max)return steps.map(step=>step.slice());
  const goals=steps.map(([g])=>Math.max(1,Math.round(g*max/top)));
  for(let k=1;k<goals.length;k++)goals[k]=Math.max(goals[k],goals[k-1]+1);
  goals[goals.length-1]=Math.min(goals.at(-1),max);
  for(let k=goals.length-2;k>=0;k--)goals[k]=Math.min(goals[k],goals[k+1]-1);
  return steps.map(([,grade],k)=>[goals[k],grade]).filter(([g])=>g>=1);
}
// Talents of a card with their rarity: the first at the card's tier, the others one tier lower (at least R).
const talentTiers=card=>card.talents.map((name,i)=>[name,Math.max(1,card.tier-(i?1:0))]);

function createTrophies(pool){
  // Attribute goals: the value at the pool's top 1% of each slot (the original's "reaches R"), and its top 0.1% for
  // the 极致 ladder (the original's "reaches SSR"); anime attributes stop at 100, the original's lines do not.
  const N=pool.size,slots=Array.from({length:6},()=>new Uint8Array(N));
  for(let i=0;i<N;i++)pool.attributesAt(i).forEach((v,k)=>{slots[k][i]=v;});
  const at=(list,share)=>{const sorted=list.slice().sort().reverse();return sorted[Math.min(N-1,Math.floor(N*share))];};
  const attrHigh=slots.map(list=>at(list,ATTR_TOP)),peakHigh=slots.map(list=>at(list,PEAK_TOP));

  function facts(card){
    const a=card.attributes;
    return {tier:card.tier,work:card.workIndex,year:card.media,era:eraOf(card.media),rank:card.rank,workRank:card.workRank,
      attr:a.map((v,k)=>v>=attrHigh[k]),peak:a.some((v,k)=>v>=peakHigh[k]),hex:Math.min(...a)>=HEX_MIN,talents:talentTiers(card)};
  }
  // Collection statistics over a list of card facts (each card counted once).
  function stats(list){
    const s={cards:0,tiers:[0,0,0,0,0],attr:[0,0,0,0,0,0],old:0,now:0,elders:0,century:0,babies:0,gifted:0,genius:0,peak:0,hex:0};
    const works=new Map(),years=new Set(),talents=new Set(),eras=[0,0,0,0,0];
    for(const m of list){
      s.cards++;s.tiers[m.tier]++;works.set(m.work,(works.get(m.work)??0)+1);
      if(m.era>=0)eras[m.era]++;
      if(m.year!=null){
        years.add(m.year);
        // Protein cards reuse `year` for the pathway class (1..5). "Membrane/structure" and
        // "signaling network" are the meaningful card subsets here.
        if(m.year===1||m.year===4)s.old++;
        if(m.year===2||m.year===3)s.now++;
      }
      if(m.rank<=FAMOUS_TOP)s.elders++;if(m.rank<=10)s.century++;if(m.workRank===1)s.babies++;
      m.attr.forEach((on,i)=>{if(on)s.attr[i]++;});if(m.peak)s.peak++;if(m.hex)s.hex++;
      if(m.talents.length>=3)s.gifted++;for(const [name,tier] of m.talents){talents.add(name);if(tier>=3)s.genius++;}
    }
    // `eraMin` is the least populated pathway category. Empty categories must not produce a zero-level trophy;
    // `fitSteps` handles a genuinely empty pool by removing that ladder.
    const filled=eras.filter(n=>n>0);
    s.places=works.size;s.placeMax=Math.max(0,...works.values());s.eraMin=filled.length?Math.min(...filled):0;s.years=years.size;s.talents=talents.size;
    return s;
  }
  // The most each ladder can reach: the statistics of the whole pool.
  const all=[];for(let i=0;i<N;i++)all.push(facts(pool.card(pool.idAt(i))));
  const best=stats(all);
  const limits=Object.fromEntries(Object.entries(POOL_STATS).map(([id,get])=>[id,get(best)]));
  // Only statistics capped by the finite card pool are scaled. Event counters such as packs opened, player level,
  // favorites, market claims and stardust can exceed the pool indefinitely and must keep their fixed ladders.
  const fitted=Object.fromEntries(Object.entries(STEPS).map(([id,steps])=>[id,
    Object.hasOwn(POOL_STATS,id)?fitSteps(steps,limits[id]):steps.map(step=>step.slice())]));
  return {facts,stats,limits,attrHigh,peakHigh,steps:id=>fitted[id],value:(id,s)=>POOL_STATS[id]?.(s)};
}

return {TW,TB,TP,TO,TX,STEPS,POOL_STATS,ATTR_TRACKS,ERAS,eraOf,fitSteps,talentTiers,createTrophies};
});
