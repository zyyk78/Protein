// Sync the 12/8 upstream data change into the local pool, without touching anything we changed ourselves:
//   - 人气榜: 初音未来 moves to #1 (the whole card order follows upstream, which is what rank/人气 derives from)
//   - Fate: the old 「Fate/Zero (游戏)」 work is split into 「Fate/Zero (书籍)」 + 「Fate/stay night (游戏)」
//   - +1 card: 鸣依 (43417, SR, 宝可梦)
// Our 289 deleted artless cards stay deleted; our own added cards (on the expand-pool branch) are not involved.
const fs = require('fs');

const ours = JSON.parse(fs.readFileSync('data/cards.json', 'utf8'));
const up = JSON.parse(fs.readFileSync('_upstream/data_cards.json', 'utf8'));
const sr = JSON.parse(fs.readFileSync('data/sr.json', 'utf8'));
const upSr = JSON.parse(fs.readFileSync('_upstream/data_sr.json', 'utf8'));

const upById = new Map();
up.cards.id.forEach((id, i) => upById.set(Number(id), i));
const ourIds = ours.cards.id.map(Number);
const ourSet = new Set(ourIds);

const missingInUpstream = ourIds.filter((id) => !upById.has(id));
console.log('our cards', ourIds.length, '| not in upstream:', missingInUpstream.length);

// every card we keep, in upstream order, then anything upstream does not know (none expected)
const order = up.cards.id.map(Number).filter((id) => ourSet.has(id));
const extras = ourIds.filter((id) => !upById.has(id));
const newIds = [...order, ...extras];

// the new card: 鸣依
const NEW_CARD = 43417;
if (!ourSet.has(NEW_CARD) && upById.has(NEW_CARD)) newIds.push(NEW_CARD);

// works: only the ones that still own a card, in upstream order
const subjectOf = (id) => up.works[up.cards.work[upById.get(id)]][0];
const used = new Set(newIds.map(subjectOf));
const newWorks = up.works.filter((w) => used.has(w[0]));
const workIndex = new Map(newWorks.map((w, i) => [w[0], i]));

// rebuild the columns
const col = { id: [], tier: [], name: [], ja: [], gender: [], work: [] };
for (const id of newIds) {
  const i = upById.get(id);
  col.id.push(id);
  col.tier.push(up.cards.tier[i]);
  col.name.push(up.cards.name[i]);
  col.ja.push(up.cards.ja[i]);
  col.gender.push(up.cards.gender[i]);
  col.work.push(workIndex.get(up.works[up.cards.work[i]][0]));
}
ours.cards = col;
ours.works = newWorks;
fs.writeFileSync('data/cards.json', JSON.stringify(ours), 'utf8');

// sr rows: bring over every card we have that upstream has a row for (that also covers 鸣依)
const upRows = upSr.cards;
let added = 0;
for (const id of newIds) {
  const row = upRows[id] ?? upRows[String(id)];
  if (row && !sr.cards[id]) { sr.cards[id] = row; added++; }
}
fs.writeFileSync('data/sr.json', JSON.stringify(sr), 'utf8');

// warrior packs: upstream's list is a superset of ours
const packs = JSON.parse(fs.readFileSync('data/packs.json', 'utf8'));
const upPacks = JSON.parse(fs.readFileSync('_upstream/data_packs.json', 'utf8'));
packs.warrior = [...new Set([...(packs.warrior || []), ...(upPacks.warrior || [])])].sort((a, b) => a - b);
fs.writeFileSync('data/packs.json', JSON.stringify(packs), 'utf8');

// art manifest + picture for 鸣依
const manifest = JSON.parse(fs.readFileSync('data/art-manifest.json', 'utf8'));
const manifestSet = new Set(manifest.map(Number));
const needArt = newIds.filter((id) => !manifestSet.has(id));
console.log('cards missing from art-manifest:', needArt.length, needArt.slice(0, 5));

console.log('cards', col.id.length, 'works', newWorks.length, 'sr rows +', added);
console.log('top 5:', col.name.slice(0, 5).join(' / '));
console.log('fate works:', newWorks.filter((w) => /Fate/.test(w[1])).map((w) => `${w[1]}(${w[2]})`).join(' + '));
console.log('鸣依:', col.name[col.id.indexOf(NEW_CARD)], 'tier', col.tier[col.id.indexOf(NEW_CARD)]);
fs.writeFileSync('_need-art.json', JSON.stringify(needArt));
