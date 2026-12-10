#!/usr/bin/env node
/*
 * Cache official AlphaFold records for the UR poster cards and for any high-rarity card that has no
 * sufficiently similar experimental RCSB structure. API metadata goes through the installed
 * alphafold-skill helper; PDB files are the static artefacts linked from each record.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const STRUCT=path.join(ROOT,'data/structures');
const AF_DIR=path.join(STRUCT,'alphafold');
const PDB_DIR=path.join(STRUCT,'pdb');
const SKILL=process.env.ALPHAFOLD_SKILL_ROOT
  ||'/home/zyyk78/.codex/plugins/cache/openai-api-curated/life-science-research/981b02c0/skills/alphafold-skill';
const REQUEST=path.join(SKILL,'scripts/rest_request.py');

// UR posters are frozen by stable KEGG b-number and UniProt accession. Keeping the expected length
// catches an accession mix-up before a wrong structure is baked into a card.
const UR_PROTEINS=[
  {id:344,symbol:'lacZ',uniprot:'P00722',length:1024,model:'AF-P00722-F1'},
  {id:3404,symbol:'envZ',uniprot:'P0AEJ4',length:450,model:'AF-P0AEJ4-F1'},
  {id:1882,symbol:'cheY',uniprot:'P0AE67',length:129,model:'AF-P0AE67-F1'},
  {id:1888,symbol:'cheA',uniprot:'P07363',length:654,model:'AF-P07363-F1'},
  {id:3405,symbol:'ompR',uniprot:'P0AA16',length:239,model:'AF-P0AA16-F1'},
  {id:3357,symbol:'crp',uniprot:'P0ACJ8',length:210,model:'AF-P0ACJ8-F1'},
  {id:14,symbol:'dnaK',uniprot:'P0A6Y8',length:638,model:'AF-P0A6Y8-F1'},
  {id:3734,symbol:'atpA',uniprot:'P0ABB0',length:513,model:'AF-P0ABB0-F1'},
  {id:1779,symbol:'gapA',uniprot:'P0A9B2',length:331,model:'AF-P0A9B2-F1'},
  {id:98,symbol:'secA',uniprot:'P10408',length:901,model:'AF-P10408-F1'},
  {id:723,symbol:'sdhA',uniprot:'P0AC41',length:588,model:'AF-P0AC41-F1'},
  {id:720,symbol:'gltA',uniprot:'P0ABH7',length:427,model:'AF-P0ABH7-F1'},
];

// AlphaFold is only ever used for the exact UniProt accession. The curated list below was a historical
// fallback; the build now discovers every card with an accepted accession so R/N cards are not left on
// the shared art merely because their symbol was not hand-entered.
const VARIANT_FALLBACK_PROTEINS=[
  {id:4058,symbol:'uvrA',uniprot:'P0A698',length:940},
  {id:911,symbol:'rpsA',uniprot:'P0AG67',length:557},
  {id:1923,symbol:'fliC',uniprot:'P04949',length:498},
  {id:2784,symbol:'relA',uniprot:'P0AG20',length:744},
  {id:1421,symbol:'trg',uniprot:'P05704',length:546},
  {id:3650,symbol:'spoT',uniprot:'P0AG24',length:702},
  {id:400,symbol:'phoR',uniprot:'P08400',length:431},
  {id:1890,symbol:'motA',uniprot:'P09348',length:295},
  {id:1889,symbol:'motB',uniprot:'P0AF06',length:308},
  {id:1040,symbol:'csgD',uniprot:'P52106',length:216},
  {id:2687,symbol:'luxS',uniprot:'P45578',length:171},
  {id:1264,symbol:'trpE',uniprot:'P00895',length:520},
  {id:1852,symbol:'zwf',uniprot:'P0AC53',length:491},
  {id:1702,symbol:'ppsA',uniprot:'P23538',length:792},
  {id:2193,symbol:'narP',uniprot:'P31802',length:215},
  {id:1612,symbol:'fumA',uniprot:'P0AC33',length:548},
  {id:4399,symbol:'creC',uniprot:'P08401',length:474},
  {id:3025,symbol:'qseB',uniprot:'P52076',length:219},
  {id:1608,symbol:'rstA',uniprot:'P52108',length:239},
  {id:2078,symbol:'baeS',uniprot:'P30847',length:467},
  {id:1609,symbol:'rstB',uniprot:'P18392',length:433},
  {id:3863,symbol:'polA',uniprot:'P00582',length:928},
  {id:1861,symbol:'ruvA',uniprot:'P0A809',length:203},
];

const UR_MODELS=new Map(UR_PROTEINS.map(protein=>[protein.id,protein.model]));

const argValue=name=>{
  const i=process.argv.indexOf(name);
  return i<0?null:process.argv[i+1];
};
const FORCE=process.argv.includes('--force');
const ONLY=argValue('--only');
const readJSON=async file=>JSON.parse(await fs.readFile(file,'utf8'));

async function exists(file){
  try{await fs.access(file);return true;}catch{return false;}
}

async function cachedPrediction(protein){
  const file=path.join(AF_DIR,`${protein.id}.json`);
  if(!FORCE&&await exists(file))return JSON.parse(await fs.readFile(file,'utf8'));
  const request={
    base_url:'https://alphafold.ebi.ac.uk/api',
    path:`prediction/${protein.uniprot}`,
    save_raw:true,
    raw_output_path:file,
  };
  const result=spawnSync('python3',[REQUEST],{
    input:JSON.stringify(request),
    encoding:'utf8',
    maxBuffer:4*1024*1024,
  });
  if(result.status!==0)throw new Error(result.stderr||result.stdout||`AlphaFold request failed for ${protein.uniprot}`);
  let reply;
  try{reply=JSON.parse(result.stdout);}
  catch{throw new Error(`AlphaFold helper returned non-JSON output for ${protein.uniprot}`);}
  if(!reply.ok)throw new Error(`${reply.error?.code||'request failed'}: ${reply.error?.message||''}`);
  return JSON.parse(await fs.readFile(file,'utf8'));
}

function pickRecord(protein,records){
  if(!Array.isArray(records)||!records.length)throw new Error(`${protein.symbol}: AlphaFold returned no records`);
  const model=UR_MODELS.get(protein.id)??`AF-${protein.uniprot}-F1`;
  const exact=records.filter(record=>record.entryId===model);
  if(exact.length===1)return exact[0];
  if(exact.length>1)throw new Error(`${protein.symbol}: duplicate AlphaFold entry ${model}`);
  if(records.length===1&&records[0].uniprotAccession===protein.uniprot)return records[0];
  throw new Error(`${protein.symbol}: expected ${model}, got ${records.map(r=>r.entryId).join(', ')}`);
}

function pdbSummary(text,protein,record){
  const chains=new Set(),ca=new Map();
  for(const line of text.split(/\r?\n/)){
    if(!line.startsWith('ATOM  '))continue;
    const chain=line[21]?.trim();
    if(chain)chains.add(chain);
    if(line.slice(12,16).trim()!=='CA')continue;
    const residue=Number(line.slice(22,26));
    const plddt=Number(line.slice(60,66));
    if(Number.isFinite(residue)&&Number.isFinite(plddt)&&!ca.has(residue))ca.set(residue,plddt);
  }
  if(!ca.size)throw new Error(`${protein.symbol}: no CA atoms in AlphaFold PDB`);
  const values=[...ca.values()];
  const mean=values.reduce((sum,n)=>sum+n,0)/values.length;
  const residues=[...ca.keys()].sort((a,b)=>a-b);
  // Sequence and residue range are the authoritative checks. KEGG's ORF-derived length may differ by
  // a few residues from the mature UniProt/AlphaFold chain (S6/rpsF is 131 CDS aa vs 135 UniProt aa),
  // so do not require the KEGG length to equal the full AlphaFold model length.
  if(residues[0]!==record.uniprotStart||residues.at(-1)!==record.uniprotEnd){
    throw new Error(`${protein.symbol}: residue range ${residues[0]}-${residues.at(-1)} != ${record.uniprotStart}-${record.uniprotEnd}`);
  }
  const sequence=record.uniprotSequence||record.sequence||'';
  if(sequence&&sequence.length!==residues.length){
    throw new Error(`${protein.symbol}: ${residues.length} CA residues, expected ${sequence.length} UniProt sequence residues`);
  }
  return {
    chains:[...chains].sort(),
    plddtMean:Math.round(mean*100)/100,
    residueStart:residues[0],
    residueEnd:residues.at(-1),
  };
}

async function download(url,file,refresh=FORCE){
  if(!refresh&&await exists(file))return;
  const temporary=`${file}.part`;
  const response=await fetch(url,{headers:{'User-Agent':'ecoli-protein-gacha/1.0 (AlphaFold structure cache)'}});
  if(!response.ok)throw new Error(`${url}: HTTP ${response.status}`);
  const text=await response.text();
  await fs.writeFile(temporary,text,'utf8');
  await fs.rename(temporary,file);
}

async function main(){
  await fs.mkdir(AF_DIR,{recursive:true});
  await fs.mkdir(PDB_DIR,{recursive:true});
  const cardsFile=await readJSON(path.join(ROOT,'data/cards.json'));
  const cols=cardsFile.cards;
  const allCards=Array.from(cols.id, (id,index)=>({
    id:Number(id),
    symbol:cols.name[index],
    uniprot:cols.uniprot[index],
    length:cols.length[index],
  })).filter(protein=>protein.uniprot&&protein.length>0);
  // UR models are required for the poster renderer. During a full variant build, high-rarity cards that
  // were not solved at ≥98% identity also use their exact UniProt AlphaFold model. R/N cards are
  // downloaded only when explicitly requested (--include-rn or --all), keeping the first smoke pass small.
  const variantManifestFile=path.join(STRUCT,'variant-manifest.json');
  let exactFallbackIds=new Set();
  try{
    const previousVariants=JSON.parse(await fs.readFile(variantManifestFile,'utf8')).cards??[];
    const missingExperimental=new Set(previousVariants
      .filter(row=>row.matchType==='function-fallback'||row.matchType==='prediction')
      .map(row=>Number(row.cardId)));
    exactFallbackIds=missingExperimental;
  }catch{}
  const includeRN=process.argv.includes('--include-rn')||process.argv.includes('--all');
  const tierArg=argValue('--tiers');
  const tiers=tierArg?new Set(tierArg.split(',').map(Number)):null;
  let PROTEINS;
  if(tiers){
    const known=new Map([...UR_PROTEINS,...VARIANT_FALLBACK_PROTEINS].map(p=>[p.id,p]));
    PROTEINS=allCards.filter((protein,index)=>tiers.has(Number(cols.tier[index]))).map(p=>known.get(p.id)??p);
  }else if(includeRN){
    const known=new Map([...UR_PROTEINS,...VARIANT_FALLBACK_PROTEINS].map(p=>[p.id,p]));
    PROTEINS=allCards.map(p=>known.get(p.id)??p);
  }else{
    PROTEINS=[
      ...UR_PROTEINS,
      ...VARIANT_FALLBACK_PROTEINS.filter(protein=>exactFallbackIds.has(protein.id)),
    ];
  }
  if(ONLY&&!PROTEINS.some(p=>p.symbol===ONLY||String(p.id)===ONLY)){
    const extra=allCards.find(p=>p.symbol===ONLY||String(p.id)===ONLY);
    if(extra)PROTEINS.push(extra);
  }
  const selected=ONLY?PROTEINS.filter(p=>p.symbol===ONLY||String(p.id)===ONLY):PROTEINS;
  if(selected.length!==(ONLY?1:PROTEINS.length))throw new Error(`Unknown --only target ${ONLY}`);

  const manifestFile=path.join(STRUCT,'manifest.json');
  let previous={};
  if(await exists(manifestFile))previous=JSON.parse(await fs.readFile(manifestFile,'utf8'));
  const manifest={source:'AlphaFold Protein Structure Database',api:'https://alphafold.ebi.ac.uk/api',proteins:{...previous.proteins}};
  let succeeded=0;
  const failures=[];

  for(const protein of selected){
    process.stdout.write(`${protein.symbol.padEnd(5)} ${protein.uniprot}  `);
    try{
      const records=await cachedPrediction(protein);
      const record=pickRecord(protein,records);
      if(record.uniprotAccession!==protein.uniprot)throw new Error(`${protein.symbol}: wrong UniProt ${record.uniprotAccession}`);
      // Confidence is recorded rather than used as a pass/fail gate. Disordered regions can legitimately pull
      // the whole-chain mean below 70 even when the ordered domains are useful for a stylised card illustration.
      if(!Number.isFinite(record.globalMetricValue))throw new Error(`${protein.symbol}: AlphaFold record has no global pLDDT`);
      if(!record.pdbUrl)throw new Error(`${protein.symbol}: AlphaFold record has no pdbUrl`);
      const pdbRel=`data/structures/pdb/${protein.id}.pdb`;
      const pdbFile=path.join(ROOT,pdbRel);
      await download(record.pdbUrl,pdbFile);
      let summary;
      try{
        summary=pdbSummary(await fs.readFile(pdbFile,'utf8'),protein,record);
      }catch{
        // A stale/partial cached PDB is recoverable: fetch this exact model once more before giving up.
        await download(record.pdbUrl,pdbFile,true);
        summary=pdbSummary(await fs.readFile(pdbFile,'utf8'),protein,record);
      }
      manifest.proteins[protein.id]={
        cardId:protein.id,
        symbol:protein.symbol,
        uniprot:protein.uniprot,
        entryId:record.entryId,
        latestVersion:record.latestVersion,
        modelEntityId:record.modelEntityId,
        sequenceStart:record.uniprotStart,
        sequenceEnd:record.uniprotEnd,
        globalPLDDT:record.globalMetricValue,
        plddtMeanCA:summary.plddtMean,
        chains:summary.chains,
        residueStart:summary.residueStart,
        residueEnd:summary.residueEnd,
        pdbUrl:record.pdbUrl,
        entryUrl:`https://alphafold.ebi.ac.uk/entry/${record.entryId}`,
        pdb: pdbRel,
        metadata:`data/structures/alphafold/${protein.id}.json`,
      };
      succeeded++;
      console.log(`v${record.latestVersion}  ${record.entryId}  pLDDT ${record.globalMetricValue}  ${summary.chains.join(',')}`);
    }catch(error){
      failures.push({id:protein.id,symbol:protein.symbol,uniprot:protein.uniprot,error:error.message});
      console.log(`FAIL ${error.message}`);
    }
    if(succeeded%10===0)await fs.writeFile(manifestFile,JSON.stringify(manifest,null,2)+'\n','utf8');
  }

  // Keep previously fetched models when a later --only or partial run updates the manifest.
  const available=manifest.proteins;
  manifest.urComplete=UR_PROTEINS.every(protein=>available[protein.id]);
  const requiredIds=new Set(manifest.cards?.filter(row=>row.matchType==='prediction').map(row=>Number(row.cardId))??[]);
  manifest.complete=PROTEINS.filter(protein=>requiredIds.has(protein.id)).every(protein=>available[protein.id]);
  manifest.failures=failures;
  manifest.requested=tiers?[...tiers]:includeRN?'all':PROTEINS.map(p=>p.id);
  manifest.generatedAt=new Date().toISOString();
  await fs.writeFile(manifestFile,JSON.stringify(manifest,null,2)+'\n','utf8');
  console.log(`manifest ${Object.keys(available).length}/${PROTEINS.length} · ${succeeded} succeeded · ${failures.length} failed · ${path.relative(ROOT,manifestFile)}`);
  if(failures.length)process.exitCode=2;
}

await main();
