#!/usr/bin/env node
/*
 * Build a compact, provenance-aware structure library for the E. coli protein cards.
 *
 * Priority:
 *   1. exact E. coli protein in RCSB (UniProt sequence → PDB sequence identity ≥ 98%)
 *   2. AlphaFold model for the exact KEGG/UniProt accession
 *   3. no structure: the card keeps the painted placeholder
 *
 * The browser only sees rendered transparent WebP cut-outs in assets/protein-cards/structures/.
 * Raw PDB files stay under data/structures/rcsb/ as a reproducibility cache.
 */

import fs from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const DATA=path.join(ROOT,'data');
const STRUCT=path.join(DATA,'structures');
const RCSB_DIR=path.join(STRUCT,'rcsb');
const RCSB_META=path.join(STRUCT,'rcsb-metadata');
const ALPHAFOLD_MANIFEST=path.join(STRUCT,'manifest.json');
const SKILL=process.env.RCSB_SKILL_ROOT
  ||'/home/zyyk78/.codex/plugins/cache/openai-api-curated/life-science-research/981b02c0/skills/rcsb-pdb-skill';
const REQUEST=path.join(SKILL,'scripts/rest_request.py');
// Full-pool by default: UR, SSR, SR, then R and N. AlphaFold is used only for the exact accession,
// so a full run never fabricates a function-level stand-in.
const LIMIT=Number(argValue('--limit')||process.env.STRUCTURE_LIMIT||Infinity);
const CANDIDATES=Number(argValue('--candidates')||process.env.STRUCTURE_CANDIDATES||6);
const TIER_ARG=argValue('--tiers');
const TIERS=TIER_ARG?new Set(TIER_ARG.split(',').map(Number)):null;
function argValue(name){
  const i=process.argv.indexOf(name);
  return i<0?null:process.argv[i+1];
}
const FORCE=process.argv.includes('--force');
const readJSON=async file=>JSON.parse(await fs.readFile(file,'utf8'));
const exists=async file=>{try{await fs.access(file);return true;}catch{return false;}};

function rcsb(payload){
  const result=spawnSync('python3',[REQUEST],{input:JSON.stringify(payload),encoding:'utf8',maxBuffer:32*1024*1024});
  if(result.status!==0)return null;
  try{
    const reply=JSON.parse(result.stdout);
    return reply.ok?reply:null;
  }catch{return null;}
}

function exactSearch(uniprot){
  // RCSB's sequence service wants raw sequence text. The accession is resolved without going through
  // the browser-facing API; the final sequence identity threshold is what makes the match exact.
  const fasta=rcsb({base_url:'https://rest.uniprot.org',path:`uniprotkb/${uniprot}.fasta`,response_format:'text',save_raw:true,raw_output_path:path.join(STRUCT,`${uniprot}.fasta`)});
  if(!fasta?.raw_output_path)return [];
  const text=spawnSync('cat',[fasta.raw_output_path],{encoding:'utf8'}).stdout;
  const sequence=text.split(/\r?\n/).filter(line=>!line.startsWith('>')).join('').replace(/[^A-Z]/gi,'');
  if(!sequence)return [];
  const reply=rcsb({
    base_url:'https://search.rcsb.org/rcsbsearch/v2',
    path:'query',
    method:'POST',
    json_body:{
      query:{type:'terminal',service:'sequence',parameters:{evalue_cutoff:1,identity_cutoff:0.98,sequence_type:'protein',value:sequence}},
      return_type:'polymer_entity',
      request_options:{paginate:{start:0,rows:12}},
    },
    record_path:'result_set',
    max_items:12,
  });
  return (reply?.records??[]).map(record=>String(record.identifier).split('_')[0]);
}

function sequenceCandidates(uniprot,identity=.98){
  const fastaFile=path.join(STRUCT,`${uniprot}.fasta`);
  let text='';
  try{text=readFileSync(fastaFile,'utf8');}catch{return [];}
  const sequence=text.split(/\r?\n/).filter(line=>!line.startsWith('>')).join('').replace(/[^A-Z]/gi,'');
  if(!sequence)return [];
  const reply=rcsb({
    base_url:'https://search.rcsb.org/rcsbsearch/v2',
    path:'query',
    method:'POST',
    json_body:{
      query:{type:'terminal',service:'sequence',parameters:{evalue_cutoff:1,identity_cutoff:identity,sequence_type:'protein',value:sequence}},
      return_type:'polymer_entity',
      request_options:{paginate:{start:0,rows:Math.max(12,CANDIDATES*2)}},
    },
    record_path:'result_set',
    max_items:Math.max(12,CANDIDATES*2),
  });
  return (reply?.records??[]).map(record=>({entry:String(record.identifier).split('_')[0],score:Number(record.score)}))
    .filter((item,index,list)=>list.findIndex(other=>other.entry===item.entry)===index);
}

async function downloadable(id){
  const file=path.join(RCSB_DIR,`${id}.pdb`);
  if(await exists(file))return true;
  try{
    const response=await fetch(`https://files.rcsb.org/download/${id}.pdb`,{method:'HEAD',headers:{'User-Agent':'ecoli-protein-gacha/1.0'}});
    return response.ok;
  }catch{return false;}
}

async function ensureRendererCandidate(id){
  const file=path.join(RCSB_DIR,`${id}.pdb`);
  if(await exists(file))return pdbCanRenderRibbon(file);
  try{
    await downloadPdb(id);
    return pdbCanRenderRibbon(file);
  }catch{
    return false;
  }
}

async function downloadPdb(id){
  const file=path.join(RCSB_DIR,`${id}.pdb`);
  if(!FORCE&&await exists(file))return file;
  const response=await fetch(`https://files.rcsb.org/download/${id}.pdb`,{headers:{'User-Agent':'ecoli-protein-gacha/1.0 (RCSB structure cache)'}});
  if(!response.ok)throw new Error(`PDB ${id}: HTTP ${response.status}`);
  const text=await response.text();
  await fs.writeFile(`${file}.part`,text,'utf8');
  await fs.rename(`${file}.part`,file);
  return file;
}

async function metadata(id){
  const file=path.join(RCSB_META,`${id}.json`);
  if(!FORCE&&await exists(file))return readJSON(file);
  const reply=rcsb({base_url:'https://data.rcsb.org/rest/v1',path:`core/entry/${id}`,save_raw:true,raw_output_path:file,max_items:5,max_depth:3});
  if(!reply)throw new Error(`metadata ${id}: request failed`);
  return readJSON(file);
}

function alphaFoldVariant(cardId,symbol,uniprot,ec,manifest){
  const record=manifest?.proteins?.[String(cardId)]??manifest?.proteins?.[cardId];
  if(!record||record.uniprot!==uniprot)return null;
  return {
    cardId,symbol,uniprot,ec,
    entry:record.entryId,
    exact:false,
    matchType:'prediction',
    chains:'A',
    artFile:record.entryId,
    pdb:record.pdb,
    provenance:'exact UniProt AlphaFold prediction',
    source:'AlphaFold Protein Structure Database',
    plddt:record.globalPLDDT,
  };
}

function pdbCanRenderRibbon(file){
  let text='';
  try{text=readFileSync(file,'utf8');}catch{return false;}
  const atoms=text.split(/\r?\n/).filter(line=>line.startsWith('ATOM'));
  const names=new Set(atoms.map(line=>line.slice(12,16).trim()));
  // Old backbone-only deposits (e.g. 1DPI contains 546 CA atoms and no N/C/O) cannot be traced
  // as a cartoon by 3Dmol. Use the exact AlphaFold model instead of emitting a transparent image.
  return atoms.length>=100&&names.has('N')&&names.has('CA')&&names.has('C');
}

// PDB's DBREF/DBREF1 records identify the exact polymer entity by UniProt accession. Selecting all
// matching chains keeps biologically relevant homo-oligomers together while never showing unrelated
// subunits. Long accessions are split over DBREF1/DBREF2 records.
function pdbChainForUniprot(file,uniprot){
  let text='';
  try{text=readFileSync(file,'utf8');}catch{return null;}
  const chains=new Set();
  for(const line of text.split(/\r?\n/)){
    if(line.startsWith('DBREF1 ')){
      const match=line.match(/^DBREF1\s+\S+\s+(\S)\s+\S+\s+\S+\s+UNP\s+(\S+)/);
      if(match&&uniprot&&match[2].startsWith(uniprot))chains.add(match[1]);
      continue;
    }
    const match=line.match(/^DBREF\s+\S+\s+(\S)\s+\S+\s+\S+\s+(UNP)\s+(\S+)/);
    if(!match||match[3]!==uniprot)continue;
    const chain=match[1];
    if(chain)chains.add(chain);
  }
  return chains.size?[...chains].sort().join(','):null;
}

function chainFor(file,uniprot,fallback=null){
  return pdbChainForUniprot(file,uniprot)??fallback??null;
}

async function main(){
  await fs.mkdir(RCSB_DIR,{recursive:true});
  await fs.mkdir(RCSB_META,{recursive:true});
  const cards=await readJSON(path.join(DATA,'cards.json'));
  const cols=cards.cards;
  const chosen=new Map();
  const rows=[];
  const previous=(await exists(path.join(STRUCT,'variant-manifest.json')))
    ? (await readJSON(path.join(STRUCT,'variant-manifest.json'))).cards??[]
    : [];
  const previousById=new Map(previous.map(row=>[Number(row.cardId),row]));
  const alphaFold=await readJSON(ALPHAFOLD_MANIFEST).catch(()=>({proteins:{}}));

  const priority=[...cols.id.keys()].sort((a,b)=>cols.tier[b]-cols.tier[a]||a-b);
  for(const i of priority){
    if(TIERS&&!TIERS.has(cols.tier[i]))continue;
    const cardId=Number(cols.id[i]),symbol=cols.name[i],ec=(cols.ec[i]||'').split(',')[0],uniprot=cols.uniprot?.[i]||'';
    // A cached prior selection is still an RCSB-backed result. Refresh its chain selector from the PDB's
    // authoritative DBREF metadata instead of trusting the old hand-written table.
    const prior=previousById.get(cardId);
    if(prior&&!FORCE){
      // Keep previously selected experimental structures. The old manifest also contains name-search
      // fallbacks from other organisms; replace those with the exact UniProt AlphaFold model.
      if(prior.matchType!=='function-fallback'&&prior.matchType!=='prediction'){
        const pdbFile=path.join(RCSB_DIR,`${prior.entry}.pdb`);
        if(!pdbCanRenderRibbon(pdbFile)){
          const predicted=alphaFoldVariant(cardId,symbol,uniprot,ec,alphaFold);
          if(predicted){
            rows.push(predicted);
            chosen.set(cardId,predicted.artFile);
            if(rows.length>=LIMIT)break;
            continue;
          }
        }
        const chains=chainFor(pdbFile,uniprot,prior.chains??null);
        const row={...prior,symbol,uniprot,ec,matchType:prior.matchType??'original',chains};
        row.artFile=row.chains?`${row.entry}-${cardId}`:row.entry;
        rows.push(row);
        chosen.set(cardId,row.artFile);
        if(rows.length>=LIMIT)break;
        continue;
      }
      const predicted=alphaFoldVariant(cardId,symbol,uniprot,ec,alphaFold);
      if(predicted){
        rows.push(predicted);
        chosen.set(cardId,predicted.artFile);
        if(rows.length>=LIMIT)break;
        continue;
      }
    }
    if(rows.length>=LIMIT)break;
    // R/N are filled from their exact AlphaFold accession first. This avoids hundreds of sequence-search
    // requests and guarantees one model per card. A card missing from AlphaFold still falls through to RCSB.
    if(TIERS&&(cols.tier[i]===0||cols.tier[i]===1)){
      const predicted=alphaFoldVariant(cardId,symbol,uniprot,ec,alphaFold);
      if(predicted){
        rows.push(predicted);
        chosen.set(cardId,predicted.artFile);
        if(rows.length>=LIMIT)break;
        continue;
      }
    }
    let candidates=[];
    if(uniprot){
      // Cache the sequence on the exact hit path as well.
      if(!await exists(path.join(STRUCT,`${uniprot}.fasta`)))exactSearch(uniprot);
      candidates=sequenceCandidates(uniprot,.98);
    }
    let pick=null;
    for(const candidate of candidates){
      if(await downloadable(candidate.entry)
        &&await ensureRendererCandidate(candidate.entry)){
        pick=candidate.entry;
        break;
      }
    }
    if(!pick){
      const predicted=alphaFoldVariant(cardId,symbol,uniprot,ec,alphaFold);
      if(predicted){
        rows.push(predicted);
        chosen.set(cardId,predicted.artFile);
        if(rows.length>=LIMIT)break;
        continue;
      }
    }
    if(!pick)continue;
    chosen.set(cardId,pick);
    const chains=chainFor(path.join(RCSB_DIR,`${pick}.pdb`),uniprot);
    rows.push({cardId,symbol,uniprot,ec,entry:pick,exact:true,matchType:'original',chains,artFile:chains?`${pick}-${cardId}`:pick,provenance:'sequence ≥98%'});
    try{
      await downloadPdb(pick);
      await metadata(pick);
    }catch(error){
      console.warn(`${symbol}: ${error.message}`);
    }
  }

  // A tier-scoped rebuild replaces only cards in the requested tiers. Merge by card ID instead of
  // concatenating partitions: the manifest is priority-ordered, so a full card ID sweep preserves the
  // SR+ rows even when the new N cards are appended after them.
  const selectedIds=new Set(rows.map(row=>Number(row.cardId)));
  const merged=TIERS
    ? [...previous.filter(row=>!selectedIds.has(Number(row.cardId))),...rows]
    : rows;
  const uniqueIds=new Set(merged.map(row=>Number(row.cardId)));
  if(uniqueIds.size!==merged.length)throw new Error('duplicate card IDs after structure manifest merge');
  const cardStructureMap=Object.fromEntries(merged.map(row=>[row.cardId,row.artFile]));
  await fs.writeFile(path.join(STRUCT,'variant-map.json'),JSON.stringify(cardStructureMap,null,2)+'\n','utf8');
  const experimental=merged.filter(row=>row.matchType==='original');
  const predicted=merged.filter(row=>row.matchType==='prediction');
  await fs.writeFile(path.join(STRUCT,'variant-manifest.json'),JSON.stringify({
    generatedAt:new Date().toISOString(),
    source:'RCSB PDB experimental structures + exact UniProt AlphaFold predictions',
    note:'Experimental RCSB matches require ≥98% sequence identity; cards without that match use the exact KEGG/UniProt AlphaFold model.',
    stats:{
      cards:merged.length,
      experimental:experimental.length,
      predicted:predicted.length,
      uniqueExperimentalEntries:new Set(experimental.map(row=>row.entry)).size,
      uniquePredictionModels:new Set(predicted.map(row=>row.entry)).size,
    },
    cards:merged,
  },null,2)+'\n','utf8');
  console.log(`selected ${chosen.size} structure variants (${experimental.length} experimental, ${predicted.length} AlphaFold)`);
}

if(process.argv.includes('--help')){
  console.log('usage: node scripts/fetch-structure-variants.mjs [--limit N] [--candidates N] [--force] [--tiers 0,1,2]');
  process.exit(0);
}
await main();
