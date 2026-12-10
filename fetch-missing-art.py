# Fill in the cards that have no picture: ask Bangumi for the character's own image and store it as
# assets/cards/{id}.webp, then add the recovered ids to data/art-manifest.json.
# Run with the bundled Python (Pillow lives there):
#   ...python.exe fetch-missing-art.py
import io
import json
import os
import re
import sys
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
RECOVERED = os.path.join(ROOT, 'art-recovered.json')
STILL = os.path.join(ROOT, 'art-still-missing.txt')

UA = 'ani-linxy-local/1.0 (https://ani.linxy.dev/ local personal copy)'
API = 'https://api.bgm.tv/v0/characters/{}'
DELAY = 0.55          # one character request per this many seconds, across all workers
WORKERS = 3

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


def get(url, binary=False, attempts=4):
    for attempt in range(attempts):
        req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': '*/*'})
        try:
            with urllib.request.urlopen(req, timeout=25) as res:
                data = res.read()
                return data if binary else json.loads(data.decode('utf-8'))
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            if e.code in (429, 500, 502, 503, 504):
                delay = float(e.headers.get('Retry-After') or (2 ** attempt))
                time.sleep(min(delay, 30))
                continue
            raise
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
            time.sleep(1.5 * (attempt + 1))
    return None


def pick_image(images):
    if not images:
        return None
    for size in ('large', 'medium', 'small', 'grid'):
        if images.get(size):
            return images[size]
    return None


def fetch_one(card_id):
    wait_turn()
    try:
        person = get(API.format(card_id))
        if not person:
            return ('missing', card_id, 'no character')
        url = pick_image(person.get('images'))
        if not url:
            return ('missing', card_id, 'no image')
        raw = get(url, binary=True)
        if not raw:
            return ('missing', card_id, 'image download failed')
        image = Image.open(io.BytesIO(raw))
        image.seek(0)
        if image.mode not in ('RGB', 'RGBA'):
            image = image.convert('RGB')
        out = os.path.join(ART, f'{card_id}.webp')
        image.save(out, 'WEBP', quality=86, method=4)
        return ('ok', card_id, os.path.getsize(out))
    except Exception as e:                      # noqa: BLE001 - one bad card must not stop the run
        return ('error', card_id, f'{type(e).__name__}: {e}')


def main():
    cards = json.load(open(CARDS, encoding='utf-8'))['cards']['id']
    have = {int(f[:-5]) for f in os.listdir(ART) if f.endswith('.webp')}
    todo = sorted({int(i) for i in cards} - have)
    print(f'{len(todo)} cards without art', flush=True)

    recovered, missing, errors = [], [], []
    done = 0
    started = time.time()
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        for status, card_id, info in pool.map(fetch_one, todo):
            done += 1
            if status == 'ok':
                recovered.append(card_id)
            elif status == 'error':
                errors.append((card_id, info))
                missing.append(card_id)
            else:
                missing.append(card_id)
            if done % 50 == 0 or done == len(todo):
                rate = done / max(1e-9, time.time() - started)
                left = (len(todo) - done) / max(rate, 1e-9) / 60
                print(f'{done}/{len(todo)}  ok {len(recovered)}  missing {len(missing)}  '
                      f'errors {len(errors)}  {rate:.1f}/s  ETA {left:.0f} min', flush=True)
                json.dump(sorted(recovered), open(RECOVERED, 'w'))

    manifest = [int(i) for i in json.load(open(MANIFEST, encoding='utf-8'))]
    merged = sorted(set(manifest) | set(recovered))
    json.dump(merged, open(MANIFEST, 'w'))
    with open(STILL, 'w', encoding='utf-8') as f:
        f.write('\n'.join(str(i) for i in sorted(missing)))
    print(f'DONE recovered {len(recovered)}  still missing {len(missing)}  errors {len(errors)}')
    print(f'manifest {len(manifest)} -> {len(merged)}')
    for card_id, info in errors[:10]:
        print('  error', card_id, info)
    return 0


if __name__ == '__main__':
    sys.exit(main())
