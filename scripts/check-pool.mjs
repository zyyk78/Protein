#!/usr/bin/env node
/* Fast, dependency-free integrity checks for the generated KEGG E. coli pool. */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const readJSON=file=>JSON.parse(fs.readFileSync(path.join(ROOT,file),'utf8'));
const assert=(condition,message)=>{if(!condition)throw new Error(message);};

const cards=readJSON('data/cards.json');
const sr=readJSON('data/sr.json');
const packs=readJSON('data/packs.json');
const source=readJSON('data/source.json');
const col=cards.cards;

assert(cards.source?.org==='eco','cards.json must be built for KEGG eco');
assert(source.org==='eco','source.json must describe KEGG eco');
assert(col.id.length===col.tier.length&&col.id.length===col.name.length,'card columns differ in length');
assert(new Set(col.id).size===col.id.length,'duplicate stable b-number / card id');
assert(col.id.length===source.proteins,`protein count ${col.id.length} != source ${source.proteins}`);
assert(cards.works.length===source.pathwayCount,'pathway count mismatch');
assert(cards.works.some(([,title])=>title==='双组分信号系统'),'two-component pathway missing');
assert(cards.works.some(([,title])=>title==='三羧酸循环'),'TCA pathway missing');
assert(Object.keys(sr.cards).length===col.id.length,'every protein must have six attributes');
assert(Object.keys(sr.talents).length>0,'protein tags missing');
assert(Object.keys(packs.pathways).length===cards.works.length,'pathway packs missing');
const variants=readJSON('data/structures/variant-map.json');
const variantManifest=readJSON('data/structures/variant-manifest.json');
const structureCount=variantManifest.cards.length;
assert(structureCount>0,'structure manifest is empty');
assert(variantManifest.stats.cards===structureCount,'structure manifest count is stale');
assert(Object.keys(variants).length===structureCount,'structure map does not match the manifest');
assert(variantManifest.stats.experimental+variantManifest.stats.predicted===structureCount,'structure provenance totals must cover every card');
assert(Object.values(variants).every(Boolean),'structure map contains an empty card image');
for(const row of variantManifest.cards){
  assert(col.id.includes(row.cardId),`unknown structure card ${row.cardId}`);
  assert(variants[row.cardId]===row.artFile,`structure map mismatch for ${row.symbol}`);
  assert(row.matchType==='original'||row.matchType==='prediction',`unexpected structure match ${row.matchType} for ${row.symbol}`);
  assert(fs.existsSync(path.join(ROOT,'assets/protein-cards/structures',`${row.artFile}.webp`)),`missing structure art for ${row.symbol}`);
}
for(const [id,row] of Object.entries(sr.cards)){
  assert(row[0].length===6,`${id} must have six attributes`);
  assert(row[0].every(v=>Number.isInteger(v)&&v>=0&&v<=110),`${id} attribute out of range`);
}
assert((packs.rnaProcessing??[]).length>100,'RNA-binding/processing pack is missing');
assert(packs.rnaProcessing.includes(col.id[col.name.indexOf('rne')]),'RNase E must be in the RNA-processing pack');

const shardKeys=Object.keys(col.id).reduce((sum,_,i)=>{
  const shard=(col.id[i]%256).toString(16).padStart(2,'0');
  return sum+(fs.existsSync(path.join(ROOT,'data/summary',`${shard}.json`))?1:0);
},0);
assert(shardKeys===col.id.length,'summary shards missing');

const context={module:{exports:{}},self:{},Date,console};
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(ROOT,'js/anime-pool.js'),'utf8'),context);
const pool=context.module.exports.createPool({cards,sr,packs});
assert(pool.size===col.id.length,`pool size ${pool.size} != ${col.id.length}`);
assert(pool.workCandidates().length===cards.works.length,'not every pathway is selectable');
const gltAIndex=col.name.indexOf('gltA');
assert(gltAIndex>=0&&col.ec[gltAIndex]==='2.3.3.16','gltA must use E. coli citrate synthase EC 2.3.3.16');
for(const symbol of ['lacZ','cheY','dnaK','ompR','gapA','atpA']){
  const i=col.name.indexOf(symbol);
  assert(i>=0,`${symbol} missing from pool`);
  const card=pool.card(col.id[i]);
  assert(card.tier>=2,`${symbol} should be SR or above`);
}

const counts=[0,1,2,3,4].map(t=>pool.tierSize(t));
assert(counts.every(n=>n>0),'every rarity tier must be non-empty');
assert(JSON.stringify(counts)==='[500,330,240,130,53]',`unexpected rarity distribution: ${counts.join('/')}`);
assert(JSON.stringify([0,1,2,3,4].map(tier=>source.tierCounts[['N','R','SR','SSR','UR'][tier]]))===JSON.stringify(counts),
  'source.json tier counts do not match cards.json');
assert(variantManifest.cards.filter(row=>col.tier[col.id.indexOf(row.cardId)]===1).length===counts[1],
  'every R card must have its own structure mapping');
const variantIds=new Set(variantManifest.cards.map(row=>Number(row.cardId)));
assert(variantManifest.cards.length===col.id.length&&variantIds.size===col.id.length,
  'structure manifest must map every card exactly once');
for(const id of col.id){
  assert(variantIds.has(Number(id)),`missing structure mapping for card ${id}`);
}
const gltATier=col.tier[col.name.indexOf('gltA')];
assert(gltATier===4,'gltA must be UR under the popularity-ranked distribution');
for(const row of variantManifest.cards.filter(card=>col.tier[col.id.indexOf(card.cardId)]===4)){
  assert(variants[row.cardId],`UR card ${row.symbol} has no image mapping`);
  assert(fs.existsSync(path.join(ROOT,'assets/protein-cards/structures',`${variants[row.cardId]}.webp`)),
    `UR card ${row.symbol} structure image is missing`);
}
assert(pool.pack('rnaProcessing').size===packs.rnaProcessing.length,'RNA-processing pack contents do not match');
console.log(`PASS ${pool.size} proteins, ${cards.works.length} pathways, tiers ${counts.join('/')}, structures ${variantManifest.stats.experimental} experimental + ${variantManifest.stats.predicted} predicted (${variantManifest.cards.length}/${col.id.length} cards)`);
