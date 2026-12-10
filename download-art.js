// Download every card image from ani-img{0,1,2}.linxy.dev into assets/cards/{id}.webp
// Resumable: existing non-empty files are skipped. Run:  node download-art.js
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, 'assets', 'cards');
const CONCURRENCY = 12;
const RETRIES = 4;
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'art-manifest.json'), 'utf8'));
const ids = [...new Set(manifest.map(Number))].sort((a, b) => a - b);

fs.mkdirSync(DIR, { recursive: true });

const HEADERS = { Referer: 'https://ani.linxy.dev/', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' };
const todo = ids.filter((id) => {
  const f = path.join(DIR, id + '.webp');
  try { return fs.statSync(f).size < 100; } catch { return true; }
});

console.log(`total ${ids.length} images, ${todo.length} to fetch, ${ids.length - todo.length} already present`);
let done = 0, failed = [], missing = [];
const started = Date.now();

async function get(id) {
  const url = `https://ani-img${id % 3}.linxy.dev/${id}.webp`;
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    try {
      const res = await fetch(url, { headers: HEADERS });
      if (res.status === 404) return 'missing';
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 100) throw new Error('short body');
      fs.writeFileSync(path.join(DIR, id + '.webp'), buf);
      return 'ok';
    } catch (e) {
      if (attempt === RETRIES) return 'fail:' + e.message;
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1) + Math.random() * 300));
    }
  }
}

async function worker(queue) {
  while (queue.length) {
    const id = queue.pop();
    const r = await get(id);
    if (r.startsWith('fail')) failed.push(id + ' ' + r);
    else if (r === 'missing') missing.push(id); // the origin host has no art for this id either
    done++;
    if (done % 500 === 0 || done === todo.length) {
      const secs = (Date.now() - started) / 1000;
      const rate = done / secs;
      const eta = Math.round((todo.length - done) / rate / 60);
      console.log(`${done}/${todo.length}  ${rate.toFixed(1)}/s  ETA ${eta} min  failed ${failed.length}  missing ${missing.length}`);
    }
  }
}

(async () => {
  const queue = todo.slice();
  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker(queue)));
  console.log(`DONE ${done - failed.length - missing.length} ok, ${missing.length} missing on origin, ${failed.length} failed, ${((Date.now() - started) / 60000).toFixed(1)} min`);
  if (missing.length) fs.writeFileSync(path.join(__dirname, 'art-404-on-origin.txt'), missing.join('\n'));
  if (failed.length) {
    fs.writeFileSync(path.join(__dirname, 'art-failed.txt'), failed.join('\n'));
    console.log('failed list -> art-failed.txt');
  }
})();
