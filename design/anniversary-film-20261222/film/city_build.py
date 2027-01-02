"""把 OpenStreetMap 的街道變成夜裡的燈火（路燈、車流、窗戶），存成點雲 cache/city.npz。
來源檔在 output/anniversary-film/osm/（scripts/osm-fetch.sh 抓的，不進版控）。© OpenStreetMap 貢獻者（ODbL）。"""
import glob
import json
import os

import numpy as np

from geo import ll
from lib import hexl

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', '..', 'output', 'anniversary-film')
CLS = {'motorway': (30, .62, 12, .62), 'trunk': (30, .62, 11, .60), 'primary': (28, .60, 10, .56), 'secondary': (29, .56, 8, .48), 'tertiary': (31, .50, 6, .36)}

if __name__ == '__main__':
    r = np.random.default_rng(18)
    seen, P, I, C, roads = set(), [], [], [], 0
    amber, gold, white, mint = hexl('#FFA95A'), hexl('#FFCF85'), hexl('#FFEFD6'), hexl('#CFF3E4')
    for f in [f'{OUT}/osm/main.json'] + sorted(glob.glob(f'{OUT}/osm/res-*.json')):
        for e in json.load(open(f))['elements']:
            if e['type'] != 'way' or e['id'] in seen:
                continue
            seen.add(e['id'])
            g = e['geometry']
            x, y = ll([p['lat'] for p in g], [p['lon'] for p in g])
            hw = e['tags']['highway'].replace('_link', '')
            step, b, off, traf = CLS.get(hw, (34, .50, 4.5, 0))
            dx, dy = np.diff(x), np.diff(y)
            seg = np.hypot(dx, dy)
            s = np.r_[0, np.cumsum(seg)]
            L = s[-1]
            if L < 8:
                continue
            roads += 1

            def at(t):
                k = np.clip(np.searchsorted(s, t) - 1, 0, len(seg) - 1)
                return np.interp(t, s, x), np.interp(t, s, y), -dy[k] / np.maximum(seg[k], 1), dx[k] / np.maximum(seg[k], 1)
            t = np.arange(r.random() * step, L, step)                              # 路燈
            px, py, nx, ny = at(t)
            for side in ((1, -1) if hw in CLS else (1 if r.random() < .5 else -1,)):
                P.append(np.c_[px + nx * off * side, py + ny * off * side])
                I.append(b * (.35 + 1.5 * r.random(len(t)) ** 3))
                C.append(np.where((r.random(len(t)) < (.5 if hw in CLS else .66))[:, None], amber, gold))
            if traf:                                                                # 車流
                n = int(L / 9 * traf * .5)
                t = r.random(n) * L
                px, py, _, _ = at(t)
                P.append(np.c_[px + r.normal(0, off * .45, n), py + r.normal(0, off * .45, n)])
                I.append(traf * .22 * (.3 + r.random(n) ** 2))
                C.append(np.where((r.random(n) < .6)[:, None], gold, white))
            n = r.poisson(L / 15 * (1.15 if hw not in CLS else 1.6))                    # 路兩旁房子的窗
            t = r.random(n) * L
            px, py, nx, ny = at(t)
            d = (9 + r.exponential(17, n)) * np.where(r.random(n) < .5, 1, -1)
            P.append(np.c_[px + nx * d, py + ny * d])
            I.append(.10 + .62 * r.random(n) ** 5)
            q = r.random(n)[:, None]
            C.append(np.where(q < .5, gold, np.where(q < .78, white, np.where(q < .9, mint, amber))))
    P, I, C = [np.concatenate(v).astype(np.float32) for v in (P, I, C)]
    os.makedirs(f'{OUT}/v2/cache', exist_ok=True)
    np.savez(f'{OUT}/v2/cache/city.npz', P=P, I=I, C=C)
    print('道路', roads, '光點', len(P))
