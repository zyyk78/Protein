# Second pass for the cards Bangumi has no picture for under their own id: search the character by name and accept
# only an exact name match (same character entered twice). Anything else would put another person's face on the card.
import io
import json
import os
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from PIL import Image

ROOT = os.path.dirname(os.path.abspath(__file__))
ART = os.path.join(ROOT, 'assets', 'cards')
MANIFEST = os.path.join(ROOT, 'data', 'art-manifest.json')
CARDS = os.path.join(ROOT, 'data', 'cards.json')
RECOVERED = os.path.join(ROOT, 'art-recovered-by-name.json')
STILL = os.path.join(ROOT, 'art-still-missing.txt')

UA = 'ani-linxy-local/1.0 (https://ani.linxy.dev/ local personal copy)'
SEARCH = 'https://api.bgm.tv/v0/search/characters'
DELAY = 0.7
WORKERS = 2

_lock = threading.Lock()
_next_at = [0.0]


def wait_turn():
    with _lock:
        now = time.monotonic()
        at = max(now, _next_at[0])
        _next_at[0] = at + DELAY
        wait = at - now
    if wait > 0:
        time.sleep(wait)


def post(url, payload, attempts=4):
    data = json.dumps(payload).encode('utf-8')
    for attempt in range(attempts):
        req = urllib.request.Request(url, data=data, headers={
            'User-Agent': UA, 'Content-Type': 'application/json', 'Accept': 'application/json'})
        try:
            with urllib.request.urlopen(req, timeout=25) as res:
                return json.loads(res.read().decode('utf-8'))
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            if e.code in (429, 500, 502, 503, 504):
                time.sleep(min(float(e.headers.get('Retry-After') or (2 ** attempt)), 30))
                continue
            return None
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
            time.sleep(1.2 * (attempt + 1))
    return None


def get_bytes(url):
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=30) as res:
        return res.read()


def fetch_one(row):
    card_id, names = row
    wait_turn()
    try:
        for keyword in names:
            if not keyword:
                continue
            found = post(SEARCH, {'keyword': keyword, 'filter': {'type': [1]}})
            for item in (found or {}).get('data') or []:
                if item.get('id') == card_id:
                    continue
                if item.get('name') not in names:
                    continue                       # exact match only: a different spelling is a different person
                images = item.get('images') or {}
                url = images.get('large') or images.get('medium') or images.get('small')
                if not url:
                    continue
                raw = get_bytes(url)
                image = Image.open(io.BytesIO(raw))
                image.seek(0)
                if image.mode not in ('RGB', 'RGBA'):
                    image = image.convert('RGB')
                image.save(os.path.join(ART, f'{card_id}.webp'), 'WEBP', quality=86, method=4)
                return ('ok', card_id, item.get('name'))
        return ('missing', card_id, 'no exact-name match')
    except Exception as e:                          # noqa: BLE001
        return ('error', card_id, f'{type(e).__name__}: {e}')


def main():
    cards = json.load(open(CARDS, encoding='utf-8'))['cards']
    have = {int(f[:-5]) for f in os.listdir(ART) if f.endswith('.webp')}
    rows = [(int(cid), [str(cards['ja'][i] or '').strip(), str(cards['name'][i] or '').strip()])
            for i, cid in enumerate(cards['id']) if int(cid) not in have]
    print(f'{len(rows)} cards left', flush=True)

    recovered, missing = [], []
    done = 0
    started = time.time()
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        for status, card_id, info in pool.map(fetch_one, rows):
            done += 1
            (recovered if status == 'ok' else missing).append(card_id)
            if done % 25 == 0 or done == len(rows):
                print(f'{done}/{len(rows)}  recovered {len(recovered)}  left {len(missing)}  '
                      f'{(time.time() - started) / 60:.0f} min', flush=True)
                json.dump(sorted(recovered), open(RECOVERED, 'w'))

    manifest = [int(i) for i in json.load(open(MANIFEST, encoding='utf-8'))]
    merged = sorted(set(manifest) | set(recovered))
    json.dump(merged, open(MANIFEST, 'w'))
    with open(STILL, 'w', encoding='utf-8') as f:
        f.write('\n'.join(str(i) for i in sorted(missing)))
    print(f'DONE recovered by name {len(recovered)}  still missing {len(missing)}')
    print(f'manifest {len(manifest)} -> {len(merged)}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
