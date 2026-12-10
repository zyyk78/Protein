#!/usr/bin/env node
/*
 * Build the Escherichia coli K-12 MG1655 protein gacha pool from KEGG.
 *
 * KEGG supplies pathway membership; the UniProt reference-proteome snapshot supplies reviewed protein
 * identities and accessions. Responses are cached under data/kegg/ so the generated pool can be rebuilt
 * offline; --refresh downloads fresh KEGG and UniProt snapshots.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const DATA=path.join(ROOT,'data');
const RAW=path.join(DATA,'kegg');
const UNIPROT_FILE=path.join(RAW,'uniprot-reviewed.tsv');
const ORG='eco';
const ORGANISM='Escherichia coli K-12 MG1655';
const REFRESH=process.argv.includes('--refresh');
const KEGG='https://rest.kegg.jp';
const UNIPROT='https://rest.uniprot.org/uniprotkb/stream';

const SELECTED_PATHWAYS=[
  {code:'00010',zh:'糖酵解与糖异生',media:1,weight:100},
  {code:'00020',zh:'三羧酸循环',media:1,weight:100},
  {code:'00030',zh:'戊糖磷酸途径',media:1,weight:92},
  {code:'00190',zh:'氧化磷酸化',media:1,weight:98},
  {code:'00620',zh:'丙酮酸代谢',media:1,weight:90},
  {code:'00061',zh:'脂肪酸生物合成',media:1,weight:78},
  {code:'00071',zh:'脂肪酸降解',media:1,weight:66},
  {code:'00230',zh:'嘌呤代谢',media:1,weight:86},
  {code:'00240',zh:'嘧啶代谢',media:1,weight:84},
  {code:'00250',zh:'丙氨酸、天冬氨酸和谷氨酸代谢',media:1,weight:74},
  {code:'00260',zh:'甘氨酸、丝氨酸和苏氨酸代谢',media:1,weight:70},
  {code:'00270',zh:'半胱氨酸和甲硫氨酸代谢',media:1,weight:72},
  {code:'00290',zh:'缬氨酸、亮氨酸和异亮氨酸生物合成',media:1,weight:60},
  {code:'00300',zh:'赖氨酸生物合成',media:1,weight:52},
  {code:'00330',zh:'精氨酸和脯氨酸代谢',media:1,weight:58},
  {code:'00340',zh:'组氨酸代谢',media:1,weight:50},
  {code:'00400',zh:'芳香族氨基酸生物合成',media:1,weight:76},
  {code:'00520',zh:'氨基糖与核苷酸糖代谢',media:1,weight:68},
  {code:'00052',zh:'半乳糖代谢',media:1,weight:72},
  {code:'00540',zh:'脂多糖生物合成',media:4,weight:64},
  {code:'00550',zh:'肽聚糖生物合成',media:4,weight:82},
  {code:'00790',zh:'叶酸生物合成',media:1,weight:56},
  {code:'00860',zh:'卟啉代谢',media:1,weight:54},
  {code:'00900',zh:'萜类骨架生物合成',media:1,weight:50},
  {code:'02010',zh:'ABC 转运系统',media:3,weight:94},
  {code:'02020',zh:'双组分信号系统',media:2,weight:100},
  {code:'02024',zh:'群体感应',media:2,weight:92},
  {code:'02026',zh:'生物膜形成',media:2,weight:88},
  {code:'02030',zh:'细菌趋化性',media:2,weight:98},
  {code:'02040',zh:'鞭毛组装',media:2,weight:84},
  {code:'02060',zh:'磷酸转移酶系统（PTS）',media:3,weight:80},
  {code:'03018',zh:'RNA 降解与蛋白质质量控制',media:5,weight:82},
  {code:'03010',zh:'核糖体',media:6,weight:94},
  {code:'03020',zh:'RNA 聚合酶',media:6,weight:92},
  {code:'03030',zh:'DNA 复制',media:6,weight:96},
  {code:'00970',zh:'氨酰-tRNA 生物合成',media:6,weight:78},
  {code:'03410',zh:'碱基切除修复',media:6,weight:70},
  {code:'03420',zh:'核苷酸切除修复',media:6,weight:72},
  {code:'03430',zh:'错配修复',media:6,weight:70},
  {code:'03440',zh:'同源重组',media:6,weight:74},
  {code:'03060',zh:'蛋白质输出',media:2,weight:80},
  {code:'03070',zh:'细菌分泌系统',media:2,weight:86},
  {code:'04156',zh:'整合应激反应信号通路',media:2,weight:76},
];

const MEDIA=['代谢通路','信号通路','转运系统','细胞包膜与防御','RNA 与蛋白质稳态','分子生物学中心法则'];

// Human-calibrated "textbook familiarity" anchors. These are game-facing popularity proxies, not exact
// web-search counts. Proteins without an anchor use KEGG membership and annotation quality as their fallback.
const STAR_SCORES={
  lacZ:100,cheY:99,envZ:98,ompR:98,cheA:97,crp:97,dnaK:96,atpA:95,gapA:94,
  dnaA:96,dnaB:94,dnaE:95,gyrA:94,recA:97,mutS:93,uvrA:92,rpoB:95,rpoC:94,
  rpoA:90,rpoD:92,rpoS:86,rpoN:80,rpsA:90,rplA:86,tufA:92,fusA:91,ligA:90,polA:93,ssb:90,dnaG:89,
  groL:94,rho:88,ruvA:85,ruvB:85,mutL:88,uvrB:84,uvrC:82,
  rne:84,hfq:82,pnp:80,rnr:76,pcnB:74,deaD:72,rhlB:70,rhlE:69,rnhA:71,rnhB:69,rppH:68,
  gltA:93,sdhA:92,secA:92,flhC:91,flhD:90,tolC:90,ompF:89,ompC:88,
  pfkA:88,pykF:87,mdh:87,aceE:86,aceF:84,acs:83,glnA:84,relA:83,spoT:82,
  cheW:86,tar:85,trg:82,motA:80,motB:79,fliC:87,arcA:83,arcB:82,
  phoB:81,phoR:80,cpxA:80,cpxR:81,fnr:84,hns:82,dksA:79,
  thrA:78,ilvE:75,trpE:76,purF:77,pyrB:74,murA:82,accA:78,fabI:79,
  lpxC:76,nuoA:80,pgi:78,eno:77,zwf:75,rpiA:66,tpiA:70,fbaA:71,
  pgk:69,gpmA:68,pykA:76,ppsA:73,maeA:65,maeB:66,sucA:82,sucB:78,sdhB:77,
  sdhC:72,sdhD:71,fumA:68,fumB:65,fumC:74,glpK:72,glpD:70,araA:75,
  secB:70,secD:68,secE:69,secF:67,secY:73,tatA:65,tatB:63,tatC:64,
  acrA:80,acrB:84,acrD:68,emrA:64,emrB:65,mdfA:60,
  flhE:56,flgA:54,flgB:55,flgC:55,flgD:54,flgE:61,flgF:54,flgG:55,
  fliA:73,fliD:62,fliE:55,fliF:60,fliG:61,fliH:55,fliI:63,fliJ:53,fliK:53,
  fliL:52,fliM:60,fliN:58,fliO:52,fliP:59,fliQ:54,fliR:54,fliS:55,fliT:52,
  ptsG:78,ptsH:74,ptsI:76,crr:71,manX:62,manY:60,manZ:60,fruB:64,
  ntrB:70,ntrC:76,dcuS:68,dcuR:72,rstA:66,rstB:65,torS:67,torR:70,
  kdpD:72,kdpE:75,baeS:65,baeR:69,creB:64,creC:66,narX:72,narL:78,
  narQ:65,narP:69,qseC:64,qseB:67,zraS:60,zraR:63,
  csrA:82,csrB:72,luxS:77,lsrA:62,lsrB:61,lsrC:60,lsrD:60,lsrF:58,
  pgaA:60,pgaB:60,pgaC:60,pgaD:58,csgA:77,csgB:70,csgD:79,csgE:58,csgF:57,csgG:59,
};

const KEY_PATHS={
  lacZ:['00052','00010'],cheY:['02030','02020'],cheA:['02030','02020'],
  ompR:['02020','02026'],envZ:['02020','02026'],crp:['02020','02024','02026'],
  dnaK:['03018','04156'],atpA:['00190'],gapA:['00010'],gltA:['00020'],
  sdhA:['00020','00190'],secA:['03060','03070'],tolC:['03070','02010'],
  dnaA:['03030'],dnaB:['03030'],dnaE:['03030'],gyrA:['03030'],
  recA:['03440'],mutS:['03430'],uvrA:['03420'],rpoA:['03020'],rpoB:['03020'],
  rpoC:['03020'],rpsA:['03010'],rplA:['03010'],tufA:['00970'],fusA:['00970'],
  ligA:['03030'],polA:['03030'],ssb:['03030'],dnaG:['03030'],groL:['03018','03010'],
};

const KEYWORDS={
  rna:/RNA|rRNA|tRNA|ribonucle|ribosom|RNase|helicase|transcript/i,
  enzyme:/enzyme|synthase|dehydrogenase|kinase|transferase|phosphatase|reductase|oxidase|hydrolase|lyase|ligase|isomerase|decarboxylase|aminotransferase|carboxylase|peptidase|protease/i,
  regulator:/regulator|transcription|sigma factor|response regulator|DNA-binding/i,
  sensor:/sensor|histidine kinase|signal|chemotaxis|quorum|two-component/i,
  transport:/transporter|permease|channel|porin|pump|symporter|antiporter|ABC|PTS/i,
  membrane:/membrane|outer membrane|inner membrane|lipoprotein|porin|channel|pilus|flagell/i,
};

const TAG_NAMES={
  rna:'RNA结合与加工',
  enzyme:'催化酶',regulator:'转录调控',sensor:'信号感知',transport:'膜转运',
  membrane:'膜与结构',hub:'通路枢纽',famous:'经典蛋白',essential:'核心节点',broad:'广泛分布',
};

const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const round=n=>Math.round(n);
const uniq=list=>[...new Set(list)];
const byCode=new Map(SELECTED_PATHWAYS.map(p=>[p.code,p]));

async function copySeedCache(filename){
  const target=path.join(RAW,filename);
  try{await fs.access(target);return;}catch{}
  const seeds={
    'pathways.tsv':'/tmp/eco_pathways.tsv',
    'genes.tsv':'/tmp/eco_genes.tsv',
    'pathway-links.tsv':'/tmp/eco_pathway.tsv',
    'enzyme-links.tsv':'/tmp/eco_enzymes.tsv',
  };
  try{await fs.copyFile(seeds[filename],target);}catch{}
}

async function fetchCached(kind,suffix,filename){
  const target=path.join(RAW,filename);
  await copySeedCache(filename);
  if(!REFRESH){
    try{return await fs.readFile(target,'utf8');}catch{}
  }
  const url=`${KEGG}/${kind}/${suffix}`;
  console.log(`fetch ${url}`);
  const response=await fetch(url,{headers:{'User-Agent':'ecoli-protein-gacha/1.0 (educational KEGG data builder)'}});
  if(!response.ok)throw new Error(`${url}: HTTP ${response.status}`);
  const text=await response.text();
  await fs.writeFile(target,text,'utf8');
  return text;
}

function parsePathwayList(text){
  const rows=[];
  for(const line of text.trim().split(/\r?\n/)){
    const [code,rawTitle]=line.split('\t');
    if(!code||!rawTitle)continue;
    rows.push({code:code.replace(/^eco/,''),title:rawTitle.replace(/\s+-\s+Escherichia coli K-12 MG1655\s*$/,'')});
  }
  return rows;
}

function geneLength(position){
  let total=0;
  for(const match of position.matchAll(/(\d+)\.\.(\d+)/g))total+=Math.abs(Number(match[2])-Number(match[1]))+1;
  return total;
}

function parseGenes(text){
  const rows=new Map();
  for(const line of text.trim().split(/\r?\n/)){
    const [rawId,type,position,annotation='']=line.split('\t');
    // KEGG pathway diagrams also contain rRNA and tRNA loci. This is a protein pool, so only CDS entries
    // are eligible; the old builder admitted them whenever a pathway happened to contain them.
    if(type!=='CDS')continue;
    const match=/^([^;]+);\s*(.*)$/.exec(annotation);
    if(!match)continue;
    const bNumber=rawId.replace(/^eco:/,'');
    const baseLength=geneLength(position);
    rows.set(rawId,{
      bNumber,numericId:Number(bNumber.replace(/^b/,'')),
      symbol:match[1].trim(),description:match[2].trim(),baseLength,
      length:Math.max(1,Math.round(baseLength/3)-1),
    });
  }
  return rows;
}

function parseLinks(text){
  const rows=[];
  for(const line of text.trim().split(/\r?\n/)){
    const [left,right]=line.split('\t');
    if(left&&right)rows.push([left,right]);
  }
  return rows;
}

function parseUniProt(text){
  const lines=text.trim().split(/\r?\n/);
  const header=lines.shift()?.split('\t')??[];
  const column=Object.fromEntries(header.map((name,index)=>[name,index]));
  if(column.Entry==null||column.KEGG==null||column.Length==null||column['Gene Names']==null)throw new Error('unexpected UniProt TSV columns');
  const rows=new Map();
  const records=[];
  lines.forEach((line,index)=>{
    const row=line.split('\t');
    const accession=row[column.Entry];
    const symbols=(row[column['Gene Names']]||'').split(/\s+/).filter(Boolean);
    const record={accession,symbols,length:Number(row[column.Length]),row:index};
    records.push(record);
    for(const match of (row[column.KEGG]||'').matchAll(/eco:(b\d+)/g)){
      rows.set(match[1],record);
    }
  });
  return {rows,records};
}

async function loadUniProt(){
  if(!REFRESH){
    try{return parseUniProt(await fs.readFile(UNIPROT_FILE,'utf8'));}catch{}
  }
  const query=new URLSearchParams({
    query:'proteome:UP000000625 AND reviewed:true',
    format:'tsv',
    fields:'accession,gene_names,protein_name,length,xref_kegg',
  });
  const url=`${UNIPROT}?${query}`;
  console.log(`fetch ${url}`);
  const response=await fetch(url,{headers:{'User-Agent':'ecoli-protein-gacha/1.0 (reviewed UniProt accession mapping)'}});
  if(!response.ok)throw new Error(`${url}: HTTP ${response.status}`);
  const text=await response.text();
  await fs.writeFile(UNIPROT_FILE,text,'utf8');
  return parseUniProt(text);
}

// KEGG's eco:b0720 enzyme link in the cached snapshot still points at the generic citrate synthase
// EC 2.3.3.1. E. coli GltA is EC 2.3.3.16; keep this source-controlled so a cache rebuild cannot regress it.
function correctedEnzyme(geneId,ec){
  return geneId==='eco:b0720'&&ec==='2.3.3.1'?'2.3.3.16':ec;
}

function pctRank(values){
  const sorted=[...values].sort((a,b)=>a-b),index=new Map();
  sorted.forEach((value,i)=>index.set(value,i/Math.max(1,sorted.length-1)));
  return value=>index.get(value)??0;
}

function tagsFor(symbol,description,ecs,pathwayCount){
  const tags=[];
  if(KEYWORDS.rna.test(description))tags.push('rna');
  for(const [key,pattern] of Object.entries(KEYWORDS))if(pattern.test(description))tags.push(key);
  if(!ecs.length&&!tags.length&&pathwayCount>=4)tags.push('hub');
  if(pathwayCount>=6)tags.push('broad');
  if(STAR_SCORES[symbol]>=85)tags.push('famous');
  if(pathwayCount>=3&&(ecs.length||KEYWORDS.regulator.test(description)))tags.push('essential');
  return uniq(tags).slice(0,4);
}

function roleFor(description,ecs,tags){
  if(tags.includes('rna'))return 'RNA 结合与加工';
  if(tags.includes('sensor'))return '信号感知与转导';
  if(tags.includes('regulator'))return '基因表达调控';
  if(tags.includes('transport'))return '膜运输';
  if(ecs.length)return '代谢催化';
  if(KEYWORDS.membrane.test(description))return '膜与细胞结构';
  return '辅助与连接';
}

function categoryFor(pathways){
  const counts=new Map();
  for(const p of pathways)counts.set(p.media,(counts.get(p.media)??0)+1);
  const media=[...counts].sort((a,b)=>b[1]-a[1]||b[0]-a[0])[0]?.[0]??1;
  return MEDIA[media-1];
}

function choosePrimaryPath(symbol,pathways){
  for(const code of KEY_PATHS[symbol]??[]){
    const found=pathways.find(p=>p.code===code);
    if(found)return found;
  }
  return [...pathways].sort((a,b)=>b.weight-a.weight||a.code.localeCompare(b.code))[0];
}

function textSummary(protein){
  const ec=protein.ecs.length?` EC ${protein.ecs.join(' / ')}。`:'';
  const shown=protein.pathways.slice(0,3).map(p=>p.zh).join('、');
  const pathText=protein.pathways.length>3?`${shown}等 ${protein.pathways.length} 条通路`:shown;
  return `KEGG 注释：${protein.description}${ec} 参与${pathText}。蛋白长度约 ${protein.length} aa。`;
}

function toCsv(header,rows){
  const line=row=>row.map(value=>{
    const text=String(value??'');
    return /[",\n]/.test(text)?`"${text.replaceAll('"','""')}"`:text;
  }).join(',');
  return `${line(header)}\n${rows.map(line).join('\n')}\n`;
}

async function main(){
  await fs.mkdir(RAW,{recursive:true});
  await fs.mkdir(path.join(DATA,'summary'),{recursive:true});

  const [pathwayText,geneText,pathwayLinksText,enzymeLinksText]=await Promise.all([
    fetchCached('list',`pathway/${ORG}`,'pathways.tsv'),
    fetchCached('list',ORG,'genes.tsv'),
    fetchCached('link',`pathway/${ORG}`,'pathway-links.tsv'),
    fetchCached('link',`enzyme/${ORG}`,'enzyme-links.tsv'),
  ]);

  const officialPathway=new Map(parsePathwayList(pathwayText).map(p=>[p.code,p.title]));
  const uniprot=await loadUniProt();
  const uniprotByLocus=uniprot.rows;
  const genes=parseGenes(geneText);
  const memberships=new Map();
  for(const [geneId,rawPath] of parseLinks(pathwayLinksText)){
    const code=rawPath.replace(/^path:eco/,''),meta=byCode.get(code);
    if(!meta)continue;
    let list=memberships.get(geneId);
    if(!list)memberships.set(geneId,list=[]);
    list.push({...meta,title:officialPathway.get(code)??meta.zh});
  }

  const enzymes=new Map();
  for(const [geneId,rawEc] of parseLinks(enzymeLinksText)){
    let list=enzymes.get(geneId);
    if(!list)enzymes.set(geneId,list=[]);
    list.push(correctedEnzyme(geneId,rawEc.replace(/^ec:/,'')));
  }

  // UniProt is the protein identity source. Restricting the pool to current reviewed UniProtKB entries
  // both gives every card a stable accession for AlphaFold and excludes obsolete/redundant RNA records.
  const proteins=[];
  for(const [geneId,gene] of genes){
    const pathways=memberships.get(geneId);
    if(!pathways?.length)continue;
    // KEGG can merge duplicate loci into one UniProt record. Conversely UniProt occasionally omits a
    // valid eco:b-number from its xref_kegg field (for example cheA and gyrA). Resolve those omissions only
    // when gene-symbol and length agree exactly; never map on a name alone.
    const record=uniprotByLocus.get(gene.bNumber)
      ?? uniprot.records.find(candidate=>candidate.symbols.includes(gene.symbol)&&candidate.length===gene.length);
    if(!record)continue;
    const ecs=uniq(enzymes.get(geneId)??[]).sort();
    proteins.push({...gene,geneId,pathways,ecs,uniprot:record.accession});
  }

  const lengthDist=pctRank(proteins.map(p=>p.length));
  const pathwayDist=pctRank(proteins.map(p=>p.pathways.length));
  const maxPathways=Math.max(...proteins.map(p=>p.pathways.length));

  for(const protein of proteins){
    const tags=tagsFor(protein.symbol,protein.description,protein.ecs,protein.pathways.length);
    protein.tags=tags;
    protein.role=roleFor(protein.description,protein.ecs,tags);
    protein.category=categoryFor(protein.pathways);
    protein.primaryPath=choosePrimaryPath(protein.symbol,protein.pathways);

    const curated=STAR_SCORES[protein.symbol]??0;
    const proxy=clamp(
      18
      +7*Math.log2(protein.pathways.length+1)
      +(protein.ecs.length?10:0)
      +(KEYWORDS.regulator.test(protein.description)?8:0)
      +(KEYWORDS.sensor.test(protein.description)?10:0)
      +(KEYWORDS.transport.test(protein.description)?6:0),
      10,78,
    );
    protein.fame=round(Math.max(curated,proxy)+(protein.numericId%5)/5);
    // KEGG does not provide conservation or essentiality scores. These are intentionally deterministic
    // game statistics: stable for a given locus, but never presented as measured biological values.
    protein.catalysis=round(clamp(
      (protein.ecs.length?50:16)+Math.min(24,protein.ecs.length*10)
      +Math.min(18,protein.pathways.length*2.2)+(KEYWORDS.enzyme.test(protein.description)?8:0),8,99));
    protein.regulation=round(clamp(
      18+(KEYWORDS.regulator.test(protein.description)?35:0)
      +(KEYWORDS.sensor.test(protein.description)?30:0)
      +(KEYWORDS.transport.test(protein.description)?12:0)
      +Math.min(18,protein.pathways.length*2),8,99));
    protein.connectivity=round(clamp(20+55*pathwayDist(protein.pathways.length)+12*protein.pathways.length/maxPathways,8,99));
    protein.complexity=round(clamp(16+70*lengthDist(protein.length)+(KEYWORDS.membrane.test(protein.description)?10:0),8,99));
    protein.functionalCore=round(clamp(
      24
      +(protein.ecs.length?20:0)
      +(tags.includes('sensor')||tags.includes('regulator')?24:0)
      +(protein.pathways.length>=4?22:0)
      +(tags.includes('famous')?28:0)
      +(protein.pathways.length>=2?12:0)
      +((protein.numericId*13)%9),8,99));
    protein.significance=round(clamp(
      25+35*pathwayDist(protein.pathways.length)+(protein.ecs.length?14:0)
      +(tags.includes('famous')?20:0)+(tags.includes('sensor')||tags.includes('regulator')?8:0),8,99));
    protein.conservation=clamp(35+protein.significance*.25+protein.connectivity*.15+(protein.pathways.length>=4?18:0)+((protein.numericId*17)%19)/3.2,8,99);
    protein.essentiality=clamp(22+protein.significance*.3+protein.connectivity*.18+(tags.includes('famous')?24:0)+(tags.includes('sensor')||tags.includes('regulator')?12:0)+((protein.numericId*11)%17)/3.4,8,99);
    protein.tags=uniq([...tags,...(protein.pathways.length>=5?['hub']:[]),...(protein.significance>=85?['essential']:[])]).slice(0,4);
  }

  proteins.sort((a,b)=>b.fame-a.fame||b.significance-a.significance||b.pathways.length-a.pathways.length||b.length-a.length||a.symbol.localeCompare(b.symbol));
  const N=proteins.length,tiers=['N','R','SR','SSR','UR'];
  // Smoother rarity economy: UR 53, SSR 130, SR 240, R 330, N 500.
  // Popularity rank alone decides the tier; no hidden anchor override may contradict a card's displayed grade.
  const quotas={UR:53,SSR:130,SR:240,R:330};
  if(Object.values(quotas).some(value=>!Number.isInteger(value)||value<0)||
      Object.values(quotas).reduce((sum,value)=>sum+value,0)>N){
    throw new Error(`invalid rarity quotas ${JSON.stringify(quotas)} for ${N} proteins`);
  }
  proteins.forEach((protein,index)=>{
    let tier=0;
    if(index<quotas.UR)tier=4;
    else if(index<quotas.UR+quotas.SSR)tier=3;
    else if(index<quotas.UR+quotas.SSR+quotas.SR)tier=2;
    else if(index<quotas.UR+quotas.SSR+quotas.SR+quotas.R)tier=1;
    protein.tier=tier;
    protein.rank=index+1;
  });

  const usedPaths=uniq(proteins.flatMap(p=>p.pathways.map(x=>x.code)));
  const works=usedPaths.map(code=>{
    const meta=byCode.get(code);
    return {code,ip:Number(code),title:meta.zh,official:officialPathway.get(code)??meta.zh,media:meta.media,weight:meta.weight,
      members:proteins.filter(p=>p.pathways.some(x=>x.code===code))};
  });
  works.sort((a,b)=>Math.min(...a.members.map(p=>p.rank))-Math.min(...b.members.map(p=>p.rank))||b.weight-a.weight||a.code.localeCompare(b.code));
  const workIndex=new Map(works.map((p,i)=>[p.code,i]));
  const workRank=new Map();

  const columns={id:[],tier:[],name:[],ja:[],gender:[],work:[],ec:[],class:[],role:[],pathways:[],fame:[],proteinId:[],length:[],keggId:[],uniprot:[]};
  const talents=[],talentIndex=new Map(),rarityRows={};
  const intern=tag=>{
    if(!talentIndex.has(tag)){talentIndex.set(tag,talents.length);talents.push(TAG_NAMES[tag]??tag);}
    return talentIndex.get(tag);
  };
  for(const protein of proteins){
    const primary=workIndex.get(protein.primaryPath.code);
    if(primary==null)throw new Error(`No work index for ${protein.primaryPath.code}`);
    const rankInPath=(workRank.get(protein.primaryPath.code)??0)+1;
    workRank.set(protein.primaryPath.code,rankInPath);
    columns.id.push(protein.numericId);
    columns.tier.push(protein.tier);
    columns.name.push(protein.symbol);
    columns.ja.push(protein.description);
    columns.gender.push(protein.role);
    columns.work.push(primary);
    columns.ec.push(protein.ecs.join(','));
    columns.class.push(protein.category);
    columns.role.push(protein.role);
    columns.pathways.push(protein.pathways.map(x=>x.code).join(','));
    columns.fame.push(protein.fame);
    columns.proteinId.push(protein.bNumber);
    columns.length.push(protein.length);
    columns.keggId.push(protein.geneId);
    columns.uniprot.push(protein.uniprot);
    const attr=[protein.catalysis,protein.regulation,protein.connectivity,protein.functionalCore,protein.complexity,protein.significance];
    rarityRows[protein.numericId]=[attr,protein.tags.map(intern),textSummary(protein)];
  }

  const generatedAt=new Date().toISOString();
  const urIds=proteins.filter(p=>p.tier===4).map(p=>p.numericId);
  let artManifest=[];
  try{artManifest=JSON.parse(await fs.readFile(path.join(DATA,'art-manifest.json'),'utf8'));}
  catch{}
  if(!Array.isArray(artManifest))artManifest=[];
  const cards={
    pool:'eco-kegg-v1',tiers,
    media:Object.fromEntries(MEDIA.map((name,i)=>[i+1,name])),
    works:works.map(p=>[p.ip,p.title,p.media,0]),
    cards:columns,
    legacy:{from:'eco-anime-v1',works:[],countries:{}},
    source:{organism:ORGANISM,org:ORG,database:'KEGG REST',generatedAt,selectedPathways:SELECTED_PATHWAYS.length,proteins:N,
      popularityMethod:'curated textbook familiarity + KEGG pathway centrality/annotation proxy'},
  };
  const sr={attributes:['催化力','调控力','连接度','分子功能核心度','结构复杂度','功能显著度'],talents,cards:rarityRows};
  const packs={
    pathways:Object.fromEntries(works.map(p=>[String(p.ip),p.members.map(x=>x.numericId)])),
    warrior:proteins.slice(0,Math.max(80,Math.ceil(N*0.08))).map(p=>p.numericId),
    keyProteins:proteins.filter(p=>STAR_SCORES[p.symbol]>=78).map(p=>p.numericId),
    rnaProcessing:proteins.filter(p=>p.tags.includes('rna')).map(p=>p.numericId),
  };
  const counts=Array.from({length:5},(_,tier)=>proteins.filter(p=>p.tier===tier).length);
  const source={
    organism:ORGANISM,org:ORG,generatedAt,proteins:N,pathwayCount:works.length,
    keggGeneRows:genes.size,pathwayLinks:parseLinks(pathwayLinksText).length,enzymeLinks:parseLinks(enzymeLinksText).length,
    tierCounts:Object.fromEntries(tiers.map((tier,i)=>[tier,counts[i]])),
    selectedPathways:works.map(p=>({code:`eco${p.code}`,title:p.title,official:p.official,proteins:p.members.length})),
    popularityProxy:{name:'KEGG 注释 + 经典研究锚点',
      warning:'Game-facing proxy; not measured web-search volume or citation count.',curatedAnchors:Object.keys(STAR_SCORES).length},
    uniprot:{source:'UniProtKB reviewed entries, E. coli K-12 reference proteome UP000000625',
      proteins:N, warning:'Not all KEGG pathway CDS entries have a current reviewed UniProtKB record.'},
    radarMetric:{slot:3,name:'分子功能核心度',method:'E. coli KEGG role, pathway breadth and textbook anchors',
      warning:'Game-facing derived metric; not measured expression abundance.'},
    rnaCatalysis:{proteinCards:proteins.filter(p=>p.tags.includes('rna')).length,
      note:'The pool contains CDS-encoded RNA-binding, processing and cleaving proteins. Catalytic rRNA and RNase P RNA are non-protein KEGG entries and remain outside the protein card pool.'},
  };
  const csvRows=proteins.map(p=>[
    p.bNumber,p.geneId,p.symbol,p.description,p.length,p.ecs.join(';'),tiers[p.tier],p.fame,p.catalysis,p.regulation,p.connectivity,p.functionalCore,p.complexity,p.significance,
    `eco${p.primaryPath.code} ${p.primaryPath.zh}`,p.pathways.map(x=>`eco${x.code} ${x.zh}`).join(';'),p.role,p.tags.join(';'),
  ]);
  const csv=toCsv(['b_number','kegg_gene_id','symbol','description','length_aa','ec_numbers','tier','popularity_proxy',
    'catalytic','regulatory','connectivity','functional_core','complexity','significance','primary_pathway','all_pathways','role','tags'],csvRows);
  const news={notes:[{id:'eco-kegg-v1',date:'2026-12-08',title:'大肠杆菌 KEGG 蛋白卡池上线',
    text:`收录 ${N} 个蛋白、${works.length} 条代谢与信号通路。评级与知名度均为可解释的游戏化代理指标。`}]};

  await Promise.all([
    fs.writeFile(path.join(DATA,'cards.json'),JSON.stringify(cards),'utf8'),
    fs.writeFile(path.join(DATA,'sr.json'),JSON.stringify(sr),'utf8'),
    fs.writeFile(path.join(DATA,'packs.json'),JSON.stringify(packs),'utf8'),
    fs.writeFile(path.join(DATA,'news.json'),JSON.stringify(news),'utf8'),
    fs.writeFile(path.join(DATA,'source.json'),JSON.stringify(source,null,2),'utf8'),
    fs.writeFile(path.join(DATA,'art-manifest.json'),JSON.stringify(urIds),'utf8'),
    fs.writeFile(path.join(DATA,'proteins.csv'),csv,'utf8'),
  ]);

  console.log(`wrote ${N} proteins / ${works.length} pathway packs`);
  console.log(`tiers ${tiers.map((tier,i)=>`${tier}:${counts[i]}`).join(' ')}`);
  console.log(`selected-KEGG memberships ${works.reduce((n,p)=>n+p.members.length,0)}`);
}

await main();
