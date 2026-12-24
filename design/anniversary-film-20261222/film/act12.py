"""第一幕〈萬家燈火〉第 0–1440 格：夜空、星環、五所校園一棟一棟亮起來。第二幕的城市在 city_act.py。"""
import os

import cv2
import numpy as np

import orbs
import timeline as TL
from campus import OUT, WARM, WARM2, Campus
from homes import skyline, strip
from lib import *
from sky import Field, dawn, gradient, hollow, low_cloud

GOLD, CREAM = hexl('#EFBC4B'), hexl('#FFE6AE')
RING = (1, .84, .55)

# 每校在畫面上的定位：縮放、校舍圖左上角、地面在畫面上的 y、天亮的方向與強弱
PLACE = {
    'h': {'yihua': dict(S=.62, x=308.8, y=100, dawn=(1330, 676, 1.25, 1.0)), 'minghua': dict(S=.86, x=524, y=298, dawn=(1160, 742, 1.12, .95)), 'chongde': dict(S=.86, x=457, y=272, dawn=(1120, 700, 1.25, .95)),
          'international': dict(S=.86, x=480, y=290, dawn=(1240, 726, 1.30, 1.0)), 'renwu': dict(S=.86, x=518, y=280, dawn=(1262, 716, 1.60, 1.1))},
    'v': {'yihua': dict(S=.62, x=-638, y=735, crop=(980, 2820), dawn=(700, 1310, 1.25, .8)), 'minghua': dict(S=1.0, x=-596, y=788, crop=(560, 1737), dawn=(640, 1330, 1.12, .8)), 'chongde': dict(S=1.0, x=-656, y=760, crop=(0, 1736), dawn=(420, 1290, 1.25, .8)),
          'international': dict(S=1.0, x=-642, y=784, crop=(600, 1736), dawn=(600, 1290, 1.30, .8)), 'renwu': dict(S=1.0, x=-40, y=766, crop=(0, 1200), dawn=(826, 1300, 1.60, .9))}}
WIDE = {'h': dict(S=.655, x=960 - 880 * .655, y=1004 - 800 * .655), 'v': dict(S=.635, x=540 - 872 * .635, y=1512 - 800 * .635)}
PIVOT = {'h': (1240, 600), 'v': (600, 1240)}


class World:
    def __init__(self, vert, need=None):
        self.F = F = Fmt(vert)
        self.k = F.k
        self.sky_f = Field(7)
        self.cl = low_cloud(F, 11)
        self.mist = fbm(F.W, F.H, 300, 21, 5)
        self.cam = {}
        self.need = need
        r = np.random.default_rng(4)
        self.tr_keep = r.random(len(self.sky_f.xy)) < .62
        self.bases = {}
        self._homes, self._line = {}, {}

    def campus(self, key):
        if key not in self.cam:
            p = PLACE[self.k][key]
            self.cam[key] = Campus(key, p['S'], crop=p.get('crop'), pb=300 if self.F.v else 0)
        return self.cam[key]

    # ── 天空 ─────────────────────────────────────────────
    def horizon(self, f):
        """地平線跟著校舍走：畫面上最主要那棟的天亮參數"""
        best = None
        for key, dx, dy, z, *_ in TL.buildings(f, self.k):
            w = float(np.exp(-(dx / 900) ** 2))
            if best is None or w * np.exp(-dy / 500) > best[0]:
                best = (w * np.exp(-dy / 500), key, dx, dy)
        if best is None:
            return None
        _, key, dx, dy = best
        cx, hy, a, wd = PLACE[self.k][key]['dawn']
        names = [b[0] for b in TL.buildings(f, self.k)]
        if len(names) == 2 and abs(dy) < 2:                              # 橫移時兩校的天色互相過渡
            other = [n for n in names if n != key][0]
            s = TL.L[self.k]['side']
            w = smooth(0, 1, 1 - abs(dx) / s)
            c2, h2, a2, w2 = PLACE[self.k][other]['dawn']
            cx, hy, a, wd = lerp(c2, cx, w), lerp(h2, hy, w), lerp(a2, a, w), lerp(w2, wd, w)
        q = TL.far(f) if key == 'chongde' else 0.
        if q > 0:
            hy, a = lerp(hy, 905 if self.k == 'h' else 1400, q), lerp(a, .80, q)
            cx = lerp(cx, self.F.W / 2, q)
        return cx, hy + dy * .92, a, wd

    def sky(self, f):
        F, k = self.F, self.k
        hz = self.horizon(f)
        hy = hz[1] if hz else F.H * 1.05
        b = TL.sky_matrix(k)
        i = int(round(f * 2))
        mv = np.abs((b[i] - b[max(0, i - 1)]) @ np.array([F.W / 2, F.H / 3, 1.])).max()
        n = int(np.clip(np.ceil(mv / 1.2), 1, 26))
        img = gradient(F, min(hy, F.H * 1.05)) + self.sky_f.nebula(b[i], F.W, F.H) * smooth(-.02, .5, (hy - F.yy) / 1080)[..., None]
        dens = np.broadcast_to(1 - (1 - smooth(.04, .34, (hy - F.yy[:, :1]) / 1080)) * (1 if hz else 0), (F.H, F.W))
        q = TL.wide(f)
        img += self.sky_f.stars(TL.shutter(f, k, n), F.W, F.H, f, dens=dens, gain=1 - .35 * q)
        if q > .02:
            img += self.trails(f, q)[0] * dens[..., None]
        if hz and hz[2] > 0:
            img = dawn(img, F, hz[0], hy, hz[2], self.cl, hz[3])
        return img

    def trails(self, f, q):
        """崇德遠景：一年轉一格，星星在環外拖出星軌"""
        F = self.F
        x, y, R = TL.geo(f, self.k)
        c = np.array([x, y + R])
        turned = np.deg2rad(12 * max(0., TL.cur(f) - 8))
        span = min(turned, np.deg2rad(104)) + 1e-3
        M = TL.sky_matrix(self.k)[int(round(f * 2))]
        P, I = self.sky_f._where(M, F.W, F.H, 700)
        keep = self.tr_keep[I]
        P, I = P[keep], I[keep]
        d = P @ M[:, :2].T + M[:, 2] - c
        r, th = np.hypot(d[:, 0], d[:, 1]), np.arctan2(d[:, 1], d[:, 0])
        k = (r > 24) & (r < 1500)
        r, th, I = r[k], th[k], I[k]
        n = np.clip(r * span / 1.7, 2, 900).astype(int)
        j = np.repeat(np.arange(len(n)), n)
        u = (np.arange(n.sum()) - np.repeat(np.cumsum(n) - n, n)) / n[j]
        a = th[j] + u * span
        fall = lerp(.42, 1., smooth(R * .75, R * 1.12, r)) * smooth(1500, 700, r) ** .5
        w = (self.sky_f.amp[I] ** .75 * .46 * fall)[j] * (1 - u) ** 1.25
        col = self.sky_f.tint[I][j] * w[:, None] * .85
        t = splat((F.H, F.W), c[0] + r[j] * np.cos(a), c[1] + r[j] * np.sin(a), col.astype(np.float32))
        t = cv2.GaussianBlur(t, (0, 0), .72)
        return (t * 1.1 + gb(t, 6) * .4) * q, None

    # ── 星環 ─────────────────────────────────────────────
    def ring(self, img, f):
        F = self.F
        x, y, R = TL.geo(f, self.k)
        c = TL.cur(f)
        big = smooth(700, 1900, R)
        th = np.linspace(-np.pi, np.pi, 721)
        # 字的後面不要有環：校園段左半邊淡掉
        veil = 1 - big * smooth(860, 700, F.xx) * (1 - TL.wide(f)) if self.k == 'h' else 1 - big * smooth(660, 500, F.xx) * .9
        inten = lerp(.62, .34, big) * lerp(.55, 1, prog(f, 20, 120))
        close = smooth(1410, 1440, f)
        full = np.c_[x + R * np.cos(th), y + R + R * np.sin(th)]
        lay = polyline((F.H, F.W), full, 1) * (.42 + .58 * close)
        done = max(0., min(c, 30.)) * 12
        if done > .5 and f >= 320:                                        # 走過的年份：環線比較亮
            t2 = np.deg2rad(np.linspace(-90 - done, -90, max(3, int(done * 2))))
            lay = np.maximum(lay, polyline((F.H, F.W), np.c_[x + R * np.cos(t2), y + R + R * np.sin(t2)], 1))
        img += (lay * veil)[..., None] * CREAM * (1.15 * inten) + (gb(lay, 3.5) * veil)[..., None] * GOLD * (1.1 * inten) + (gb(lay, 16) * veil)[..., None] * GOLD * (.8 * inten)
        for i in range(30):
            px, py = TL.ring_pos(i, f, self.k)
            if not (-80 < px < F.W + 80 and -80 < py < F.H + 80):
                continue
            if i in TL.CAMP and abs(i - c) < .75 and big > .25 and f >= 300 - 60 * (i > 0):
                continue                                                   # 現在這一所的主星另外畫
            v = float(veil[min(F.H - 1, max(0, int(py))), min(F.W - 1, max(0, int(px)))]) if isinstance(veil, np.ndarray) else 1.
            sc = lerp(1., 1.75, big)
            e = f - TL.LIT[i]
            if e < 0:
                a = (.55 + .25 * np.sin(f * .06 + i * 1.7) ** 2) * v * lerp(.4, 1, prog(f, 0, 60))
                hollow(img, px, py, 4.6 * sc, a)
                continue
            qx, qy = TL.ring_pos(i, f - .5, self.k)
            L = float(np.hypot(px - qx, py - qy))
            n = int(np.clip(L / 3.2, 1, 9))
            ch = np.exp(-e / 7) * min(1, (e + 1) / 1.5)
            big_i = i in TL.CAMP
            r = (4.0 if big_i else 2.7) * sc * (1 + ch * .9)
            a = (.62 if big_i else .42) * (1 + ch * 1.2) * v
            for m in range(n - 1):                                          # 動得快時拖成一小段
                t = m / (n - 1)
                star(img, qx + (px - qx) * t, qy + (py - qy) * t, r * .8, RING, a * (n ** -.8), streak=0, spike=0)
            star(img, px, py, r, RING, a * (1 if n == 1 else .55), streak=(26 if big_i else 13) * sc * (1 + ch * 2), spike=.7 if n < 3 else 0)

    def main_star(self, img, f, roof=None):
        """校園段頭頂那顆主星：點亮的瞬間往下照一道光，落在屋頂上"""
        k = self.k
        c, (x, y, R) = TL.cur(f), TL.geo(f, k)
        big = smooth(700, 1900, R)
        for key, i, hit in TL.KEYS:
            if abs(i - c) >= .75 or big <= .25 or f < (240 if i == 0 else hit - 60):
                continue
            px, py = TL.ring_pos(i, f, k)
            m = float(big * smooth(.75, .2, abs(i - c)))
            e = f - hit
            flash = np.exp(-e / 9) * min(1, e / 2) if e >= 0 else 0.
            pre = clamp((e + 40) / 40) ** 3 * .42
            A = pre if e < 0 else .42 + .58 * ez_out(e / 6)
            if e < 0:
                hollow(img, px, py, 4.6 * 1.75, .7 * (1 - pre * 2) * (1 if i == 0 else 1))
            if A > .01:
                star(img, px, py, (lerp(4.0, 7.5, m)) * (.55 + .45 * min(1, A)) + flash * 20, (1, .80, .46), (A + flash * .95) * lerp(.65, 1, m), streak=(lerp(26, 92, m) + flash * 360) * (1 if k == 'h' else .8), spike=.8 + flash * 1.3)
            beam = (clamp((e - 2) / 8) * np.exp(-max(0, e - 14) / 46) + (.10 if e > 10 else 0)) * m
            if beam > .003:
                L = 330. if k == 'h' else 560.
                F = self.F
                tt = np.clip((F.yy - py) / L, 0, 1)
                img += (np.exp(-((F.xx - px) / (2.2 + 30 * tt)) ** 2) * (F.yy > py) * np.exp(-tt * 2.0) * smooth(1., .62, (F.yy - py) / L) * beam * .20)[..., None] * WARM2
            if flash > .01:
                glow(img, px, py, 260, (1, .80, .46), flash * .20, 2.0)

    # ── 校舍 ─────────────────────────────────────────────
    def placed(self, key, dx, dy, z, bx, by, f):
        """回傳 (影像, 遮罩)，已經放到畫面上"""
        F, k = self.F, self.k
        c = self.campus(key)
        p = PLACE[k][key]
        S, X, Y = 1., p['x'] + c.cx0 * p['S'], p['y']
        q = TL.far(f) if key == 'chongde' else 0.
        if q > 0:                                                         # 遠景：縮小、移到星環正下方
            w = WIDE[k]
            Sw = w['S'] / p['S'] * (1 - .035 * prog(f, 954, 1088))
            S = lerp(1., Sw, q)
            X = lerp(X, F.W / 2 - ((880 if k == 'h' else 872) - c.cx0) * p['S'] * Sw, q)
            Y = lerp(Y, (1004 if k == 'h' else 1512) - 800 * p['S'] * Sw, q)
            z = lerp(z, 1, q)
        a = f - TL.HIT[key]
        src = c.frame(a)
        if S < .95:
            src = cv2.GaussianBlur(src, (0, 0), .42 / S)
        cx, cy = PIVOT[k]
        s = S * z
        M = np.float32([[s, 0, X * z + cx * (1 - z) + dx], [0, s, Y * z + cy * (1 - z) + dy]])
        B = np.clip(cv2.warpAffine(src, M, (F.W, F.H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE), 0, None)
        sk = cv2.warpAffine(c.sky, M, (F.W, F.H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        top = M[1, 2]
        sk = np.where(F.yy < top + 5 * s, 1, sk)
        O = np.clip(1 - sk, 0, 1)
        ext = (M[0, 2], M[0, 2] + src.shape[1] * s)
        O = O * smooth(ext[0], ext[0] + 2, F.xx) * smooth(ext[1], ext[1] - 2, F.xx)
        gy = (c.d['base'] * p['S']) * s + top                                # 地面線
        self.bases[key] = gy
        if key == 'chongde':
            self.door = lambda u, v: (M[0, 0] * ((u - c.cx0) * p['S']) + M[0, 2], M[1, 1] * (v * p['S']) + M[1, 2])
        dep = (145 if k == 'h' else 330) * z
        B *= (1 - (.72 if k == 'h' else .90) * smooth(gy, gy + dep, F.yy))[..., None]
        if bx > .8 or by > .8:
            ks = (max(1, int(round(bx))) | 1, max(1, int(round(by))) | 1)
            B = cv2.blur(B * O[..., None], ks)
            O = cv2.blur(O, ks)
        else:
            B = B * O[..., None]
        return B, O, ext, gy

    def homes(self, key):
        """兩校之間的街坊（後排接在校舍圖的邊緣，前排比較近、比較暗、跑得比較快）"""
        if key not in self._homes:
            sd = {'b': (4, 9), 'c': (15, 23)}[key]
            hgt = 700
            back = strip(TL.L[self.k]['homes'][1], hgt, sd[0], hgt - 40, lo=(200, 330), hi=(280, 430), lit=.58, dark=1.5)
            front = strip(1300, hgt, sd[1], hgt - 10, lo=(180, 290), hi=(240, 370), lit=.45, dark=1.1, lamps=False)
            self._homes[key] = (back, front)
        return self._homes[key]

    def paste(self, img, layer, x, y, bx, s=1.):
        c, a = layer
        M = np.float32([[s, 0, x], [0, s, y]])
        c = cv2.warpAffine(c, M, (self.F.W, self.F.H), flags=cv2.INTER_LINEAR)
        a = cv2.warpAffine(a, M, (self.F.W, self.F.H), flags=cv2.INTER_LINEAR)
        if bx > .8:
            ks = (int(round(bx)) | 1, 1)
            c, a = cv2.blur(c, ks), cv2.blur(a, ks)
        return img * (1 - a[..., None]) + c

    def ground(self, img, f, gy, key, shift):
        """校舍後面：遠處一排家和樹（五校各看到不同的一段），再加一片暗的地面"""
        F, sd = self.F, TL.L[self.k]['side'] * .55
        off = {'yihua': 60, 'minghua': 1100, 'chongde': 1100 + sd, 'international': 2500 + sd, 'renwu': 2500 + 2 * sd}[key]
        if not self._line:
            self._line['line'] = skyline(int(2700 + 2 * sd + F.W * 1.25), 31)
        s = lerp(1., .74, TL.far(f) if key == 'chongde' else 0.)
        x = -(off + shift * .55) * s + (1 - s) * F.W / 2
        img = self.paste(img, self._line['line'], x, gy - 377 * s, 0, s)
        m = smooth(gy - 14, gy + 2, F.yy)[..., None]
        k = np.exp(-np.clip(F.yy - gy, 0, None) / 190)[..., None]
        return img * (1 - m) + (hexl('#1A3A2F') * .20 * k) * m

    def render(self, f):
        F, k = self.F, self.k
        img = self.sky(f)
        text = 1 - TL.wide(f)                                              # 左邊（橫式）留給字的暗部
        if k == 'h':
            img *= (1 - .55 * smooth(900, 260, F.xx) * smooth(640, 300, F.yy) * text * smooth(200, 320, f) * (1 - smooth(1392, 1430, f)))[..., None]
        self.ring(img, f)
        L = TL.buildings(f, k)
        if L:
            P = [self.placed(b[0], b[1], b[2], b[3], b[4], b[5], f) for b in L]
            if len(P) == 2 and abs(L[0][1]) + abs(L[1][1]) > 1:                  # 橫移：左邊那棟和右邊那棟在街坊後面接起來
                (B0, O0, e0, g0), (B1, O1, e1, g1) = P
                seam = (e0[1] + e1[0]) / 2
                w = smooth(seam - 110, seam + 110, F.xx)[..., None]
                B, O = B0 * (1 - w) + B1 * w, O0 * (1 - w[..., 0]) + O1 * w[..., 0]
                gy = (g0 + g1) / 2
            elif len(P) == 2:
                (B0, O0, _, g0), (B1, O1, _, g1) = P
                B, O, gy = B1 + B0 * (1 - O1[..., None]), 1 - (1 - O0) * (1 - O1), min(g0, g1)
            else:
                B, O, _, gy = P[0]
            j = 0 if len(L) == 2 and abs(L[0][1]) + abs(L[1][1]) > 1 else int(np.argmin([abs(b[2]) for b in L]))
            img = self.ground(img, f, gy, L[j][0], abs(L[j][1]))
            img = img * (1 - O[..., None]) + B
            if k == 'h' and text > 0:                                          # 左邊壓暗放字（天空另外壓）
                low = smooth(gy - 420, gy - 200, F.yy)
                img *= (1 - text * low * (1 - (1 - .60 * smooth(640, 330, F.xx)) * smooth(-60, 90, F.xx)))[..., None]
            if len(P) == 2 and abs(L[0][1]) + abs(L[1][1]) > 1:
                key = 'b' if f < 1000 else 'c'
                back, front = self.homes(key)
                bx = max(L[0][4], L[1][4])
                img = self.paste(img, back, TL.L[k]['homes'][0] + L[0][1], gy - 660 + 6, bx, 1.)
                u = 1 - abs(L[1][1]) / TL.L[k]['side']                             # 0→1
                fx = F.W * 1.02 - u * (F.W * 1.02 + 1340 * 1.5)
                img = self.paste(img, front, fx, gy + 70 - 690 * 1.18, bx * 1.55, 1.18)
            side = .35 + .65 * smooth(380, 820, F.xx) if k == 'h' else .8
            img += (np.exp(-((F.yy - gy - 9) / 38) ** 2) * side * self.mist)[..., None] * (hexl('#8CC4AC') * .035 + WARM * .03)
        if 905 < f < 1090:
            orbs.draw(img, f, k, self.door)
        self.main_star(img, f)
        cx, cy = (.58, .52) if k == 'h' else (.5, .5)
        img *= (1 - .22 * smooth(.6, 1.1, np.hypot((F.xx / F.W - cx) * 1.1, (F.yy / F.H - cy) * 1.1)))[..., None]
        if f < 46:                                                        # 開頭不是黑的：從很暗的天開始
            img *= lerp(.38, 1, ez_io(f / 46))
        return img


if __name__ == '__main__':
    import sys
    import time
    cv2.setNumThreads(1)
    vert, out, fs = sys.argv[1] == 'v', sys.argv[2], [float(x) for x in sys.argv[3:]]
    W = World(vert)
    for f in fs:
        t = time.time()
        im = W.render(f)
        save(im, f'{out}-{int(f):04d}.jpg', seed=int(f) + 1)
        print(int(f), round(time.time() - t, 2), 's', flush=True)
