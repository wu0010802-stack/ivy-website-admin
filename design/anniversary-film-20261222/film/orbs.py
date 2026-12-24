"""2006–2019：一年一屆。每半拍有一盞燈從校舍的窗口升起來——先是一張日常照片，越飛越小，剛好在那一拍變成環上那一年的星。"""
import os

import cv2
import numpy as np

import timeline as TL
from lib import *

HERE = os.path.dirname(os.path.abspath(__file__))
IMG = os.path.join(HERE, '..', '..', '..', 'web', 'public', 'assets')
# 官網正在用的日常照片；(圓心 x、圓心 y、直徑佔照片高的比例)
PHOTOS = [('cur-hero', .475, .43, .80), ('day-hello', .465, .52, .84), ('cur-kite', .42, .43, .82), ('env-hero-hug', .63, .47, .94), ('day-lunch', .30, .44, .66), ('cur-floor-painting', .42, .50, .96), ('about-curious', .50, .50, .84),
          ('day-outside', .54, .42, .82), ('cur-activities', .50, .46, .88), ('env-care-meal', .50, .43, .84), ('cur-integrated', .52, .48, .90), ('home-about', .60, .63, .72), ('cur-daily-reading', .48, .46, .92), ('cur-years', .47, .52, .96)]
# 從哪扇窗出來（崇德校舍圖的座標）
EXIT = [(1347, 712), (560, 712), (1330, 548), (431, 714), (1488, 556), (366, 595), (1330, 424), (712, 620), (1484, 412), (498, 595), (928, 724), (431, 490), (1330, 284), (366, 490)]
N = 300


def _prep():
    v, u = (np.mgrid[0:N, 0:N].astype(np.float32) + .5) / N * 2 - 1
    d = np.hypot(u, v)
    out = []
    for name, cx, cy, k in PHOTOS:
        im = cv2.cvtColor(cv2.imread(f'{IMG}/{name}.webp'), cv2.COLOR_BGR2RGB)
        h, w = im.shape[:2]
        s = int(k * h)
        x, y = int(np.clip(cx * w - s / 2, 0, w - s)), int(np.clip(cy * h - s / 2, 0, h - s))
        a = s2l(cv2.resize(im[y:y + s, x:x + s], (N, N), interpolation=cv2.INTER_AREA).astype(np.float32) / 255)
        g = (a @ np.array([.3, .5, .2], np.float32))[..., None]
        a = (g + (a - g) * .86) * np.array([1.10, .96, .74], np.float32) * .92        # 像從燈籠裡透出來的暖色
        a = a * (1 - .45 * smooth(.55, 1.0, d))[..., None] + (smooth(.80, .985, d) * smooth(1.0, .97, d))[..., None] * hexl('#FFDDA3') * .75
        out.append((a.astype(np.float32), smooth(1.0, .975, d)))
    return out


_P = None


def draw(img, f, k, door):
    """door(x, y) → 崇德校舍圖座標換成這一格的畫面座標"""
    global _P
    if _P is None:
        _P = _prep()
    H, W = img.shape[:2]
    x, y, R = TL.geo(f, k)
    D0 = 214 if k == 'h' else 196
    for i in range(13, -1, -1):
        hit = 958 + 10 * i
        dur = min(48, hit - 914)
        t = (f - (hit - dur)) / dur
        if not 0 <= t < 1:
            continue
        side = 1 if EXIT[i][0] > 900 else -1
        p0 = np.array(door(*EXIT[i]), float)
        # 終點：這一年的星此刻在環上的位置
        p3 = np.array(TL.ring_pos(9 + i, f, k), float)
        reach = (R + (150 if k == 'h' else 44)) * side
        p1 = np.array([p0[0] + side * (90 if k == 'h' else 60), p0[1] - 190])
        p2 = np.array([x + reach * (1.18 if k == 'h' else 1.32), y + R * .30])
        e = ez_io(t) * .55 + t * .45

        def at(q):
            return (1 - q) ** 3 * p0 + 3 * (1 - q) ** 2 * q * p1 + 3 * (1 - q) * q * q * p2 + q ** 3 * p3
        p = at(e)
        size = ez_out(t / .30, 3) * (1 - smooth(.66, 1.0, t) * .95)
        D = max(3., D0 * size)
        p[0] = np.clip(p[0], D / 2 + 8, W - D / 2 - 8)                          # 直式：不要飛出畫面
        a = clamp(t / .10) * (1 - smooth(.90, 1.0, t) * .55)
        # 飛過的地方留一點金粉
        for m in range(1, 15):
            q = at(max(0., e - .020 * m))
            j = np.array([np.sin(m * 7.3 + i), np.cos(m * 5.1 + i * 2)]) * (3 + m * 1.1)
            glow(img, q[0] + j[0], q[1] + j[1] + m * 1.2, 2.2, hexl('#FFD48A'), .8 * (1 - m / 15) ** 1.6 * a, 2.2)
        glow(img, p[0], p[1], D * .40, hexl('#FFC673'), .30 * a, 2.2)
        s = D / N
        x0, y0 = int(np.floor(p[0] - D / 2)) - 1, int(np.floor(p[1] - D / 2)) - 1
        n = int(np.ceil(D)) + 3
        xa, ya, xb, yb = max(0, x0), max(0, y0), min(W, x0 + n), min(H, y0 + n)
        if xa >= xb or ya >= yb:
            continue
        M = np.float32([[s, 0, p[0] - D / 2 - x0], [0, s, p[1] - D / 2 - y0]])
        ph, al = _P[i]
        if s < .5:
            q = max(1, int(1 / s / 1.4))
            ph, al = cv2.resize(ph, (N // q, N // q), interpolation=cv2.INTER_AREA), cv2.resize(al, (N // q, N // q), interpolation=cv2.INTER_AREA)
            M[:, :2] *= N / (N // q)
        c, m = cv2.warpAffine(ph, M, (n, n), flags=cv2.INTER_LINEAR), cv2.warpAffine(al, M, (n, n), flags=cv2.INTER_LINEAR) * a
        c, m = c[ya - y0:yb - y0, xa - x0:xb - x0], m[ya - y0:yb - y0, xa - x0:xb - x0, None]
        hot = 1 + 2.2 * smooth(.72, 1.0, t)                              # 快到環上時越來越亮，變成一顆星
        img[ya:yb, xa:xb] = img[ya:yb, xa:xb] * (1 - m) + (c * hot + hexl('#FFE2A8') * (hot - 1) * .5) * m
