// Remove the cards that have no picture anywhere (Bangumi has the character but no image for it) from the pool.
// Works and their indices are left alone, so saved work packs keep pointing at the same works; saved card keys for
// removed ids are dropped on load by validKey().
const fs = require('fs');
const path = require('path');

const ART = 'assets/cards';
const DRY = process.argv.includes('--dry');

const cardsFile = 'data/cards.json';
const srFile = 'data/sr.json';
const packsFile = 'data/packs.json';
const manifestFile = 'data/art-manifest.json';

const cards = JSON.parse(fs.readFileSync(cardsFile, 'utf8'));
const have = new Set(fs.readdirSync(ART).filter((f) => f.endsWith('.webp')).map((f) => Number(f.slice(0, -5))));
const col = cards.cards;
const keep = [];
const removed = [];
for (let i = 0; i < col.id.length; i++) {
  if (have.has(col.id[i])) keep.push(i);
  else removed.push(i);
}
console.log(`cards ${col.id.length}, keep ${keep.length}, remove ${removed.length}`);

const removedInfo = removed.map((i) => `${col.id[i]}\t${col.tier[i]}\t${col.name[i]}\t${cards.works[col.work[i]][1]}`);
fs.writeFileSync('removed-cards.txt', removedInfo.join('\n') + '\n', 'utf8');
console.log('list -> removed-cards.txt');
if (DRY) process.exit(0);

const pick = (arr) => keep.map((i) => arr[i]);
for (const field of ['id', 'tier', 'name', 'ja', 'gender', 'work']) col[field] = pick(col[field]);
cards.cards = col;
fs.writeFileSync(cardsFile, JSON.stringify(cards), 'utf8');

const sr = JSON.parse(fs.readFileSync(srFile, 'utf8'));
const keptIds = new Set(col.id);
let srBefore = Object.keys(sr.cards).length;
for (const key of Object.keys(sr.cards)) if (!keptIds.has(Number(key))) delete sr.cards[key];
fs.writeFileSync(srFile, JSON.stringify(sr), 'utf8');
console.log(`sr.json cards ${srBefore} -> ${Object.keys(sr.cards).length}`);

const packs = JSON.parse(fs.readFileSync(packsFile, 'utf8'));
const wBefore = packs.warrior.length;
packs.warrior = packs.warrior.filter((id) => keptIds.has(Number(id)));
fs.writeFileSync(packsFile, JSON.stringify(packs), 'utf8');
console.log(`packs.json warrior ${wBefore} -> ${packs.warrior.length}`);

const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
const mBefore = manifest.length;
const mKeep = manifest.filter((id) => keptIds.has(Number(id)));
fs.writeFileSync(manifestFile, JSON.stringify(mKeep), 'utf8');
console.log(`art-manifest ${mBefore} -> ${mKeep.length}`);

// the pool must still build
const { createPool } = require('./js/anime-pool.js');
const pool = createPool({
  cards: JSON.parse(fs.readFileSync(cardsFile, 'utf8')),
  sr: JSON.parse(fs.readFileSync(srFile, 'utf8')),
  packs: JSON.parse(fs.readFileSync(packsFile, 'utf8')),
});
console.log('pool builds:', pool.size, 'cards;', pool.workCandidates().length, 'work packs');
console.log('tier sizes:', [0, 1, 2, 3, 4].map((t) => pool.tierSize(t)).join(','));
const sample = pool.draw('base', 0);
console.log('sample draw:', pool.card(sample).name);
