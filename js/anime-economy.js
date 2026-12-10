/* Anime gacha economy: the odds by level, 氨基酸 for duplicates, the 氨基酸 shop (prices, buying a card, no exp for what 氨基酸
   buys) and which tiers a pack can give.
   Pure logic, no DOM: the page gets `window.AnimeEconomy`; node gets `module.exports`. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.AnimeEconomy=api;
})(typeof self!=='undefined'?self:this,function(){
'use strict';

// The odds rise with the level: fast early, slower later, towards a limit they never reach.
// In percent, per tier: start + (limit - start) * (1 - e^(-k * (level - 1))) for SR / SSR / UR; R stays 30, N is the
// rest. Level 1: N 56 / R 30 / SR 11 / SSR 2.5 / UR 0.5; limit: N 48 / R 30 / SR 17 / SSR 4 / UR 1.
// k = 0.008 stretches the climb: half of it at level ~88, 90% at ~289, 99% at ~577 (k = 0.0246 had 90% by level 95).
// START and LIMIT must each sum to 100: the odds panel divides by the sum, so a leftover N (39 next to a 17/4/1 top end)
// printed as 42.86% and the rest with decimals.
const ODDS_START=Object.freeze([56,30,11,2.5,.5]);
const ODDS_LIMIT=Object.freeze([48,30,17,4,1]);
const ODDS_K=0.008;
function levelOdds(lv){
  const level=Number.isFinite(lv)&&lv>1?lv:1,f=-Math.expm1(-ODDS_K*(level-1));
  const odds=ODDS_START.map((start,t)=>t<2?start:start+(ODDS_LIMIT[t]-start)*f);
  odds[0]=100-odds[1]-odds[2]-odds[3]-odds[4];
  return odds;
}
// Name packs keep the weights they had (two thirds N, the rest in old plan A's proportions) at every level, as in the
// original, where name packs never followed the level: a name still leads to the same past life.
const NAME_PACK_WEIGHTS=Object.freeze([898,300,120,25,4]);
// A card the player already has turns into 氨基酸.
const STARDUST=Object.freeze([1,2,5,20,100]);
const stardustFor=tier=>STARDUST[tier]??0;
const TEN_PULL_COST=100;
const TEN=10;
// The 氨基酸 shop: random and rotating work ten-pulls at 100, a work of the player's choice at 150, and a card the player
// does not have yet bought outright (SR 150 / SSR 400 / UR 1,200; N and R are not for sale).
const SHOP=Object.freeze({random:TEN_PULL_COST,shelfWork:TEN_PULL_COST,pickWork:150,card:Object.freeze([0,0,150,400,1200])});
const cardPrice=tier=>SHOP.card[tier]||0;
// The packs the shop sells: `base:10` (random) and `work:10:<work>`. Nothing else gives these keys.
const isStardustPack=key=>key==='base:10'||String(key).startsWith('work:10:');
// Cards bought with 氨基酸 give no exp (so no level and no chest): otherwise buying a small work's ten-pull over and over
// would return more 氨基酸 than it costs. They still count as duplicates, into the collection and the trophies.
const packGivesExp=key=>!isStardustPack(key);

function weighted(weights,rng){
  const total=weights.reduce((a,b)=>a+b,0);
  let value=rng()*total;
  for(let t=0;t<weights.length;t++){if(weights[t]>0&&(value-=weights[t])<0)return t;}
  return weights.findLastIndex(w=>w>0);
}
// A pack's tier weights. `kindWeights` are the pack's original weights: a 0 there drops the tier (a rare pack has no N).
// `present` says which tiers the pack's cards have; tiers it lacks are dropped too, so the rest keep the level odds'
// proportions and a work pack only gives that work's characters. Only a pack with none of its kind's tiers keeps its
// kind's weights (the draw then gives the pack's highest tier). `odds` are levelOdds(the player's level).
function packWeights(kindWeights,present,odds=levelOdds(1)){
  const own=odds.map((p,t)=>kindWeights[t]>0?p:0);
  if(!present)return own;
  const there=own.map((w,t)=>present[t]?w:0);
  return there.some(w=>w>0)?there:own;
}
// Roll a tier from a weight list.
const rollTier=(weights,rng=Math.random)=>weighted(weights,rng);
// Collecting one card into a player's state ({keys, dupes, stardust}): a new card joins the collection, one already
// owned turns into 氨基酸. Returns the 氨基酸 it gave (0 for a new card).
function collect(state,key,tier){
  if(!state.keys.includes(key)){state.keys.push(key);return 0;}
  const gain=stardustFor(tier);
  state.dupes[key]=(state.dupes[key]??0)+1;
  state.stardust+=gain;
  return gain;
}
// Buying one card outright: only a card the player does not have, of a tier on sale, with enough 氨基酸.
// Returns the price, or the reason it cannot be bought ('owned', 'tier', 'short').
function cardDeal({tier,owned,balance}){
  const cost=cardPrice(tier);
  if(!cost)return {ok:false,reason:'tier',cost:0};
  if(owned)return {ok:false,reason:'owned',cost};
  if(balance<cost)return {ok:false,reason:'short',cost};
  return {ok:true,cost};
}

return {ODDS_START,ODDS_LIMIT,ODDS_K,levelOdds,NAME_PACK_WEIGHTS,STARDUST,TEN_PULL_COST,TEN,SHOP,weighted,packWeights,rollTier,
  stardustFor,cardPrice,isStardustPack,packGivesExp,collect,cardDeal};
});
