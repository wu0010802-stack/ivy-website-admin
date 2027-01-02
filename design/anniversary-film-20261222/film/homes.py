"""校園和校園之間的街坊：高雄常見的透天厝，屋頂有水塔、鐵皮加蓋、鐵窗和陽台。鏡頭從一所滑到下一所時，從這些亮著燈的家前面經過。"""
import cv2
import numpy as np

from lib import *

SS = 2


def strip(w, h, seed, base, lo=(230, 420), hi=(330, 560), lit=.5, dark=1.0, lamps=True):
    """回傳 (線性顏色 h×w×3, 透明度 h×w)。base＝地面在這張圖上的 y"""
    r = np.random.default_rng(seed)
    W, H = w * SS, h * SS
    wall, emit, al = np.zeros((H, W, 3), np.float32), np.zeros((H, W, 3), np.float32), np.zeros((H, W), np.float32)

    def rect(img, x0, y0, x1, y1, c):
        x0, x1, y0, y1 = [int(round(v * SS)) for v in (x0, x1, y0, y1)]
        img[max(0, y0):max(0, y1), max(0, x0):max(0, x1)] = c
    tones = [hexl('#2C4A40'), hexl('#33413A'), hexl('#3B4A44'), hexl('#26423A'), hexl('#40443C')]
    lights = [hexl('#FFC173'), hexl('#FFD79A'), hexl('#FFE9C8'), hexl('#FFB45E'), hexl('#D8F0E2')]
    x = 0.
    while x < w:
        bw = r.uniform(118, 190)
        if w - x < 104:                                                       # 最後不要剩一條細長的半棟
            break
        bw = min(bw, w - x)
        bh = r.uniform(*(lo if r.random() < .55 else hi))
        t = tones[r.integers(len(tones))] * r.uniform(.05, .10) * dark
        y0 = base - bh
        rect(wall, x, y0, x + bw - 1.5, base, t)
        rect(al, x, y0, x + bw - 1.5, base, 1.)
        rect(wall, x, y0, x + bw - 1.5, y0 + 3, t * 2.0)                         # 女兒牆上緣接到一點天光
        fl = int(round(bh / 88))
        fh = bh / fl
        for k in range(fl):
            fy = y0 + k * fh
            rect(wall, x, fy + fh - 5, x + bw - 1.5, fy + fh, t * 1.5)             # 樓板線
            n = 2 if bw < 150 else 3
            cw = (bw - 22) / n
            on = r.random() < lit
            c = lights[r.choice(5, p=[.34, .28, .18, .13, .07])] * r.uniform(.45, 1.15)
            for j in range(n):
                wx = x + 11 + j * cw + 5
                ww, wy0, wy1 = cw - 10, fy + 22, fy + fh - 24
                if k == fl - 1:
                    wy0, wy1 = fy + 18, base - 4                                       # 一樓：門或鐵捲門
                rect(wall, wx, wy0, wx + ww, wy1, t * .45)
                if on and r.random() < .82 and not (k == fl - 1 and r.random() < .55):
                    a, b, e, g = [int(round(q * SS)) for q in (wx, wx + ww, wy0, wy1)]
                    a, b, e, g = max(0, a), min(W, b), max(0, e), min(H, g)
                    if b > a and g > e:
                        u = np.linspace(0, 1, b - a, dtype=np.float32)[None, :, None]
                        v = np.linspace(1.15, .72, g - e, dtype=np.float32)[:, None, None]
                        cur = 1 - .34 * (np.sin(u * 34 + r.random() * 6) * .5 + .5) * (r.random() < .6)
                        emit[e:g, a:b] = c * v * cur
                        for m in (.5,):                                               # 窗框
                            q = a + int((b - a) * m)
                            emit[e:g, max(a, q - 1):q + 2] *= .12
                        if r.random() < .45:                                          # 鐵窗
                            for q in range(e, g, 14):
                                emit[q:q + 2, a:b] *= .25
            if r.random() < .5 and k < fl - 1:                                      # 陽台欄杆
                rect(wall, x + 4, fy + fh - 22, x + bw - 6, fy + fh - 19, t * 2.4)
                for q in np.arange(x + 6, x + bw - 6, 7):
                    rect(wall, q, fy + fh - 22, q + 1.2, fy + fh - 4, t * 2.0)
        if r.random() < .75:                                                      # 水塔
            tx, tr, th = x + r.uniform(18, bw - 50), r.uniform(13, 19), r.uniform(34, 46)
            rect(wall, tx + 3, y0 - 10, tx + 2 * tr - 3, y0, t)
            rect(al, tx + 3, y0 - 10, tx + 2 * tr - 3, y0, 1)
            for i in range(int(2 * tr * SS)):
                u = i / (2 * tr * SS)
                g = t * (1.2 + 4.2 * np.exp(-((u - .28) / .11) ** 2) + 1.4 * np.exp(-((u - .8) / .08) ** 2))
                a = int((tx) * SS) + i
                if 0 <= a < W:
                    wall[int((y0 - 10 - th) * SS):int((y0 - 10) * SS), a] = g
                    al[int((y0 - 10 - th) * SS):int((y0 - 10) * SS), a] = 1
            rect(wall, tx, y0 - 13 - th, tx + 2 * tr, y0 - 9 - th, t * 2.2)
            rect(al, tx, y0 - 13 - th, tx + 2 * tr, y0 - 9 - th, 1)
        if r.random() < .5:                                                       # 鐵皮加蓋
            sx, sw, sh = x + r.uniform(6, bw * .4), bw * r.uniform(.35, .5), r.uniform(30, 44)
            p = (np.array([(sx, y0), (sx, y0 - sh), (sx + sw, y0 - sh * .62), (sx + sw, y0)]) * SS).round().astype(np.int32)
            cv2.fillPoly(wall, [p], tuple(float(v) for v in t * .8), cv2.LINE_AA)
            cv2.fillPoly(al, [p], 1., cv2.LINE_AA)
        x += bw + (r.uniform(16, 46) if r.random() < .3 else 0)
    if lamps:
        for lx in np.arange(120, w, 520):                                        # 路燈
            q = np.array([(lx, base), (lx, base - 210), (lx + 46, base - 226)]) * SS
            cv2.polylines(wall, [q.round().astype(np.int32)], False, tuple(float(v) for v in hexl('#33423B') * .12 * dark), 5, cv2.LINE_AA)
            cv2.polylines(al, [q.round().astype(np.int32)], False, 1., 5, cv2.LINE_AA)
            glow(emit, (lx + 46) * SS, (base - 224) * SS, 7 * SS, hexl('#FFC98A'), 2.6, 2.2)
            cv2.circle(al, (int((lx + 46) * SS), int((base - 224) * SS)), 4 * SS, 1., -1, cv2.LINE_AA)
    f = lambda q: cv2.resize(q, (w, h), interpolation=cv2.INTER_AREA)
    wall, emit, al = f(wall), f(emit), f(al)
    out = wall + emit * 1.05 + gb(emit, 6) * .30 + gb(emit, 26) * .22
    return out.astype(np.float32), np.clip(al, 0, 1)


def trees(w, h, seed, base, n, size=(38, 80), tone='#0E2A20', dark=1.0):
    """一排樹的剪影（遠處的行道樹、公園）"""
    r = np.random.default_rng(seed)
    al, sh = np.zeros((h, w), np.float32), np.zeros((h, w), np.float32)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    ns = (fbm(w, h, 26, seed + 5, 4) - .5) * .75 + (fbm(w, h, 7, seed + 6, 2) - .5) * .55
    for x in np.sort(r.uniform(-20, w + 20, n)):
        s = r.uniform(*size)
        cy = base - s * r.uniform(.95, 1.25)
        for _ in range(4):
            ox, oy, q = r.normal(0, s * .34), r.normal(0, s * .22), s * r.uniform(.45, .72)
            x0, x1, y0, y1 = max(0, int(x + ox - q * 1.9)), min(w, int(x + ox + q * 1.9)), max(0, int(cy + oy - q * 1.7)), min(h, int(cy + oy + q * 1.7))
            u = .7 + .6 * r.random()
            if x0 >= x1 or y0 >= y1:
                continue
            k = slice(y0, y1), slice(x0, x1)
            d = np.hypot((xx[k] - x - ox) / q, (yy[k] - cy - oy) / (q * .82)) + ns[k] * 1.35
            m = smooth(1.03, .93, d)
            sh[k] = sh[k] * (1 - m) + m * (u + .8 * np.clip((cy + oy - yy[k]) / q, -.5, 1))
            al[k] = np.maximum(al[k], m)
        x0 = int(x)
        if 2 < x0 < w - 3:
            al[int(cy):base, x0 - 2:x0 + 2] = 1
    return (hexl(tone) * .16 * dark) * (sh * al)[..., None], al


def skyline(w, seed):
    """校舍旁邊、遠處的家：矮矮一排透天厝和樹，零星幾扇窗亮著。回傳 (顏色, 透明度)，高 420、地面在第 380 列"""
    import os
    p = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'output', 'anniversary-film', 'v2', 'cache', f'skyline-{w}-{seed}.npz')
    if os.path.exists(p):
        z = np.load(p)
        return z['c'].astype(np.float32), z['a'].astype(np.float32)
    h, b = 420, 380
    f, fa = strip(int(w / .42), 760, seed, 740, lo=(170, 300), hi=(260, 390), lit=.30, dark=1.35, lamps=False)
    f = cv2.resize(f, (w, 319), interpolation=cv2.INTER_AREA) * .62
    fa = cv2.resize(fa, (w, 319), interpolation=cv2.INTER_AREA)
    c, a = np.zeros((h, w, 3), np.float32), np.zeros((h, w), np.float32)
    y = b - 310
    c[y:y + 319], a[y:y + 319] = f, fa
    t, ta = trees(w, h, seed + 3, b, max(5, w // 70), size=(24, 52))
    c, a = c * (1 - ta[..., None]) + t, 1 - (1 - a) * (1 - ta)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    np.savez(f'{p}.{os.getpid()}.npz', c=c.astype(np.float16), a=a.astype(np.float16))
    os.replace(f'{p}.{os.getpid()}.npz', p)
    return c, a
