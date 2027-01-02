"""字卡要跟著星星走的位置，算好存成 cache/pos-{h,v}.json（text.html 讀）。"""
import json
import os

import act5
import city_act
import timeline as TL

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', '..', 'output', 'anniversary-film', 'v2', 'cache')

for k in 'hv':
    P = {}

    def put(f, name, xy):
        P.setdefault(str(f), {})[name] = [round(float(xy[0]), 2), round(float(xy[1]), 2)]
    for y in (1998, 1999, 2000, 2002, 2003, 2004, 2022, 2023, 2024, 2025, 2026):       # 經過的年份
        i = y - 1997
        for f in range(TL.LIT[i] - 26, TL.LIT[i] + 34):
            put(f, str(y), TL.ring_pos(i, f, k))
    for f in range(900, 1130):                                                         # 遠景的環心
        x, y, R = TL.geo(f, k)
        put(f, 'ring', (x, y + R))
    for f in range(1440, 1600):
        for n, xy in city_act.labels(f, k).items():
            put(f, n, xy)
    for f in range(3590, 3830):
        for n, i in zip(('義華', '明華', '崇德', '國際', '仁武'), act5.CAMP):
            put(f, n, act5.star_pos(i, f, k))
    os.makedirs(OUT, exist_ok=True)
    json.dump(P, open(f'{OUT}/pos-{k}.json', 'w'), ensure_ascii=False)
    print(k, len(P))
