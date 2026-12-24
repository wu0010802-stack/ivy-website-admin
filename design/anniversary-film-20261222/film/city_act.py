"""第二幕〈星圖・高雄〉第 1440–1600 格：環合起來的那一拍，視角從抬頭看天變成從天上往下看，
街道的燈從五所學校往外一條一條亮開；最後往明華那一點光裡落下去，光滿出來，接到白天的操場。"""
import json
import os

import cv2
import numpy as np

from geo import AREA, CAMPUS, CXY, G
from geo import RING as RR
from lib import *

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, '..', '..', '..', 'output', 'anniversary-film', 'v2', 'cache')
F0, DIVE = 1440, (1550, 1599)
V = {   # 焦距、圓心在畫面上的位置（開始、結束）
    'h': dict(F=1690., c0=(1280, 546), c1=(1236, 560)),
    'v': dict(F=1690. * 432 / 493.6, c0=(540, 1020), c1=(540, 1092))}
ORDER = list(CXY)
BIG = {y - 1997 for *_, y in CAMPUS.values()}


class Cam:
    """第 f 格的鏡頭（f 可以是小數）"""
    def __init__(self, f, k):
        v = V[k]
        W, H = (1920, 1080) if k == 'h' else (1080, 1920)
        q = f - F0
        self.e = e = ez_io((q + 4) / 104)
        self.d = d = prog(f, *DIVE) ** 2.3                                    # 落下去：越來越快
        self.p = p = np.deg2rad(88 + (41 - 88) * e + 27 * ez_io(d))
        D = 11300. * (1.10 - .10 * e) * (1 - .035 * prog(q, 60, 112))
        self.D = float(np.exp(lerp(np.log(D), np.log(240.), d)))
        self.F = v['F']
        cx, cy = lerp(v['c0'][0], v['c1'][0], e), lerp(v['c0'][1], v['c1'][1], e)
        g = ez_io(min(1, d * 1.5))
        self.cx, self.cy = lerp(cx, W / 2, g), lerp(cy, H / 2, g)
        tx, ty = CXY['明華']
        a = ez_out(prog(f, *DIVE) * 1.05, 2.4) if f > DIVE[0] else 0.
        self.t = np.array([tx * a, ty * a, 0.])
        self.Hs = 620. * (.12 + .88 * e)
        self.f = np.array([0, np.cos(p), -np.sin(p)])
        self.u = np.array([0, np.sin(p), np.cos(p)])
        self.o = self.t - self.D * self.f

    def proj(self, x, y, z=0.):
        x, y, z = np.broadcast_arrays(np.asarray(x, float), np.asarray(y, float), np.asarray(z, float))
        d = np.stack([x - self.o[0], y - self.o[1], z - self.o[2]], -1)
        w = np.maximum(d @ self.f, 1.)
        return self.cx + self.F * d[..., 0] / w, self.cy - self.F * (d @ self.u) / w, w


def labels(f, k):
    """五校星與地名在畫面上的位置（給字卡用）"""
    c = Cam(f, k)
    out = {n: [float(q) for q in c.proj(*CXY[n], c.Hs)[:2]] for n in ORDER}
    out.update({n: [float(q) for q in c.proj(a * G, -b * G)[:2]] for n, (a, b) in AREA.items()})
    return out


class City:
    def __init__(self, world):
        """world：第一幕的 World。城市從第 1440 格那片夜空底下亮起來，天還會順著慣性再轉一點才停"""
        self.fmt, self.k, self.w = world.F, world.k, world
        self._sky = {}
        z = np.load(f'{CACHE}/city.npz')
        P, I, C = z['P'], z['I'], z['C']
        self.P, self.I = P.astype(np.float64), I
        dist = [np.hypot(P[:, 0] - x, P[:, 1] - y) for x, y in CXY.values()]
        self.dn = np.min(dist, 0)
        self.near = sum(7.5 * np.exp(-d / 230) + 2.6 * np.exp(-d / 700) for d in dist).astype(np.float32)
        g = np.clip(self.near / 5, 0, 1)[:, None]
        self.C = (C * (1 - g) + (hexl('#FFC65E') * (1 - g * .35) + g * .35) * g).astype(np.float32)
        self.jit = np.random.default_rng(6).random(len(P)).astype(np.float32)
        lo, hi = P.min(0), P.max(0)                                          # 街道資料的邊界不要是一條直線
        r = np.random.default_rng(8).random(len(P))
        edge = [smooth(0, 2600, (v - 900 * r)) for v in (P[:, 0] - lo[0], hi[0] - P[:, 0], P[:, 1] - lo[1], hi[1] - P[:, 1])]
        self.I = self.I * (edge[0] * edge[1] * edge[2] * edge[3]).astype(np.float32)
        self.ring_w = smooth(3900, 3200, np.hypot(P[:, 0], P[:, 1]))
        W, H = self.fmt.W, self.fmt.H
        self.ter, self.shim, self.w1, self.w2 = fbm(W, H, 240, 44, 6), fbm(W, H, 22, 5, 3), fbm(W, H, 150, 8, 4), fbm(W, H, 14, 9, 3)
        self.map = json.load(open(f'{HERE}/data/skymap.json'))

    def sky(self, q):
        """慣性：每格轉的角度乘 0.8，大約一秒停住"""
        q = min(q, 34)
        if q in self._sky:
            return self._sky[q]
        import timeline as TL
        from sky import gradient
        F, k = self.fmt, self.k
        x, y, R = TL.geo(1440, k)
        M0 = np.vstack([TL.sky_matrix(k)[2880], [0, 0, 1]])

        def at(u):
            th = -np.deg2rad(2.4 * (1 - .8 ** u) / .2)
            c, s_ = np.cos(th), np.sin(th)
            return (np.array([[c, -s_, x - c * x + s_ * (y + R)], [s_, c, (y + R) - s_ * x - c * (y + R)], [0, 0, 1]]) @ M0)[:2]
        v = 2.4 * .8 ** q
        n = int(np.clip(v * 11, 1, 26))
        Ms = [at(max(0, q - .5) + .5 * i / max(1, n - 1)) for i in range(n)] if n > 1 else [at(q)]
        img = gradient(F, F.H * 1.05) + self.w.sky_f.nebula(at(q), F.W, F.H) + self.w.sky_f.stars(Ms, F.W, F.H, 1440 + q)
        if q == 34:
            self._sky = {34: img}
        return img

    def lights(self, f, cam):
        """所有街燈、車流、窗戶。快的時候沿著移動方向拖成線；離得近的燈變大"""
        q = f - F0
        W, H = self.fmt.W, self.fmt.H
        front = 7600 * (1 - np.exp(-max(0, q - 2) / 30.))
        age = (front - self.dn - 900 * self.jit) / 900.
        on = np.clip(age, 0, 1) * (1 + 2.6 * np.exp(-np.clip(age, 0, None) * 1.7) * (age > 0) * np.exp(-q / 60))
        sx, sy, w = cam.proj(self.P[:, 0], self.P[:, 1])
        near = .62 + self.near
        a = self.I * (11300 / w) ** 2 * (.30 + .70 * self.ring_w) * near * np.exp(-np.clip(w - 11300, 0, None) / 7000) * on
        pad = 60
        ok = (w > 30) & (sx > -pad) & (sx < W + pad) & (sy > -pad) & (sy < H + pad) & (a > 1e-4)
        if not ok.any():
            return np.zeros((H, W, 3), np.float32)
        P, A, C, w = self.P[ok], a[ok].astype(np.float32), self.C[ok], w[ok]
        n = 1
        if cam.d > 0:
            c0 = Cam(f - .55, self.k)
            x0, y0, _ = c0.proj(P[:, 0], P[:, 1])
            n = int(np.clip(np.percentile(np.hypot(sx[ok] - x0, sy[ok] - y0), 90) / 2.2, 1, 22))
        X, Y = [sx[ok]], [sy[ok]]
        for i in range(1, n):
            x, y, _ = Cam(f - .55 * i / n, self.k).proj(P[:, 0], P[:, 1])
            X.append(x)
            Y.append(y)
        sig = 1.5 * self.fmt_scale(cam) * 11300 / w * .30                      # 近的燈有大小
        out = np.zeros((H, W, 3), np.float32)
        lev = np.clip(np.floor(np.log2(np.maximum(sig, .5) / .5)).astype(int), 0, 5)
        A = A * (1.0 / n) ** .72
        for l in range(lev.max() + 1):
            k = lev == l
            if not k.any():
                continue
            s = 2 if l == 0 else 1. / 2 ** max(0, l - 1)
            h_, w_ = int(H * s) + 4, int(W * s) + 4
            x, y = np.concatenate([v[k] for v in X]) * s, np.concatenate([v[k] for v in Y]) * s
            c = np.tile(C[k] * A[k][:, None], (n, 1)).astype(np.float32)
            b = cv2.GaussianBlur(splat((h_, w_), x, y, c), (0, 0), 1.05)
            if l == 0:
                out += cv2.resize(b[:H * 2, :W * 2], (W, H), interpolation=cv2.INTER_AREA) * 4 * 2.1
            else:
                b = b[:max(1, int(H * s)), :max(1, int(W * s))]
                out += (cv2.resize(b, (W, H), interpolation=cv2.INTER_LINEAR) if s < 1 else b) * s * s * 2.1
        return out

    def fmt_scale(self, cam):
        return cam.F / 1690.

    def render(self, f):
        F, k = self.fmt, self.k
        W, H, xx, yy = F.W, F.H, F.xx, F.yy
        q, cam = f - F0, Cam(f, k)
        g, e, d = ez_io((q - 1) / 30), cam.e, cam.d
        ry, rx = (cam.cy - yy) / cam.F, (xx - cam.cx) / cam.F
        dz = cam.f[2] + ry * cam.u[2]
        t = cam.D * np.sin(cam.p) / np.maximum(-dz, 1e-3)
        dist = t * np.sqrt(rx ** 2 + (cam.f[1] + ry * cam.u[1]) ** 2 + dz ** 2)
        haze = smooth(10500, 24000, dist)[..., None]
        land = (hexl('#0A1F18') * .62 * (.55 + .9 * self.ter)[..., None]) * (1 - haze) + hexl('#123F33') * .62 * haze
        sky = self.sky(q)
        img = sky * (1 - g) + land * g
        deep = 1 - smooth(.05, .5, d)                                            # 落到低空後，湖、河、環都看不到了
        wm, ed = np.zeros((H, W), np.float32), np.zeros((H, W), np.float32)
        if deep > 0:
            for w in self.map['water']:
                r = np.array(w['ring']).reshape(-1, 2) * G
                a, b, _ = cam.proj(r[:, 0], -r[:, 1])
                p = [np.clip(np.c_[a, b], -9000, 9000).round().astype(np.int32)]
                cv2.fillPoly(wm, p, 1.0, cv2.LINE_AA)
                cv2.polylines(ed, p, True, 1.0, 1, cv2.LINE_AA)
            wm *= g * deep
            ed *= g * deep
            img = img * (1 - wm[..., None]) + wm[..., None] * (hexl('#0E3A31') * .42 + hexl('#7FD6BC') * (.055 * smooth(.45, .8, self.w1) + .02 * self.w2)[..., None]) + ed[..., None] * hexl('#A9E4D0') * .13
        L = self.lights(f, cam) * (1 - wm[..., None] * .97)
        img += L * 1.15 + gb(L, 1.8) * .55 + gb(L, 7) * .24 + gb(L, 30) * .15 + gb(L, 110) * .12
        if deep > 0:
            lay = np.zeros((H, W), np.float32)
            for r in self.map['river']:
                r = np.array(r).reshape(-1, 2) * G
                a, b, _ = cam.proj(r[:, 0], -r[:, 1])
                cv2.polylines(lay, [(np.clip(np.c_[a, b], -9000, 9000) * 16).round().astype(np.int32)], False, 1.0, 3, cv2.LINE_AA, 4)
            lay *= ez_io((q - 4) / 26) * deep
            img = img * (1 - .75 * np.clip(gb(lay, 1.6) * 1.6, 0, 1))[..., None] + (lay * (.10 + .95 * smooth(.35, .8, np.roll(self.shim, int(q) // 2, 1))))[..., None] * hexl('#A6F0D8') * .8 + gb(lay, 6)[..., None] * hexl('#6FD0B4') * .22
        # 遠方接到天空；放字的地方壓暗
        top = (smooth(360, 60, yy) if k == 'h' else smooth(660, 280, yy)) * e * (1 - d)
        img = img * (1 - top[..., None] * .93) + sky * top[..., None] * 1.05
        if k == 'h':
            img *= (1 - .80 * smooth(880, 330, xx) * (.35 + .65 * g) * (1 - ez_io(d * 2.2)))[..., None]
        else:
            img *= (1 - .66 * smooth(800, 560, yy) * g * (1 - ez_io(d * 2.2)))[..., None]
        if deep > 0:
            self.ring(img, q, cam, g, deep)
        # 往光裡落：明華那一點越來越亮，最後整個畫面都是光
        if d > 0:
            x, y, w = [float(v) for v in cam.proj(*CXY['明華'], 0.)]
            rad = 58 * (11300 / w) ** .62
            gx = np.hypot((xx - x), (yy - y) / max(.5, np.sin(cam.p))) / rad
            img += (np.exp(-gx * 1.7) * (.42 + 2.6 * d))[..., None] * hexl('#FFC25E')
            b = smooth(.52, 1.0, d)
            img += (b ** 1.6 * (1.1 * np.exp(-(gx / 3.2) ** 2) + .55 * b))[..., None] * (hexl('#FFE3AE') * 2.2)
            img += b ** 3 * hexl('#FFF6E4') * 1.5
        img *= (1 - .30 * (1 - d) * smooth(.62, 1.1, np.hypot((xx / W - (.6 if k == 'h' else .5)) * 1.0, (yy / H - .52) * 1.15)))[..., None]
        return img

    def ring(self, img, q, cam, g, deep):
        F = self.fmt
        H, W, xx, yy = F.H, F.W, F.xx, F.yy
        pulse = np.exp(-q / 16)
        s0 = cam.F / 1690.
        th = -np.pi / 2 + np.arange(361) / 360 * 2 * np.pi
        ax, ay, _ = cam.proj(np.cos(th) * RR, -np.sin(th) * RR, cam.Hs)
        lay = polyline((H, W), np.clip(np.c_[ax, ay], -9000, 9000), 1) * deep
        img *= (1 - .42 * np.clip(gb(lay, 5) * 7, 0, 1))[..., None]
        img += (lay[..., None] * hexl('#FFE6AE') * 1.15 + gb(lay, 3.5)[..., None] * hexl('#EFBC4B') * 1.1 + gb(lay, 16)[..., None] * hexl('#EFBC4B') * .8) * (1 + 1.5 * pulse)
        for i in range(30):
            a = -np.pi / 2 + i / 30 * 2 * np.pi
            x, y, w = [float(v) for v in cam.proj(np.cos(a) * RR, -np.sin(a) * RR, cam.Hs)]
            if not (-200 < x < W + 200 and -200 < y < H + 200):
                continue
            s = 11300 / w * s0
            run = q - i
            ch = np.exp(-run / 6) * min(1, run / 1.5) if run >= 0 else 0
            star(img, x, y, (4.0 if i in BIG else 2.7) * min(s, 2.2) * (1 + ch * .9), (1, .84, .55), (.62 if i in BIG else .42) * (1 + ch * 1.2) * deep, streak=(26 if i in BIG else 13) * min(s, 2.2) * (1 + ch * 2), spike=.7)
        pos = {n: (cam.proj(*CXY[n], cam.Hs), cam.proj(*CXY[n], 0)) for n in ORDER}
        for a, b in zip(ORDER, ORDER[1:]):
            p0, p1 = [float(v) for v in pos[a][0][:2]], [float(v) for v in pos[b][0][:2]]
            sh = polyline((H, W), np.clip([p0, p1], -9000, 9000), 5) * deep
            img *= (1 - .45 * g * np.clip(gb(sh, 3.5), 0, 1))[..., None]
            ln = polyline((H, W), np.clip([p0, p1], -9000, 9000), 2) * deep
            img += (ln + gb(ln, 4) * .9)[..., None] * hexl('#FFE6B0') * 1.05 * (1 + .8 * pulse)
        for n in ORDER:
            (x, y, w), (gx, gy, _) = [[float(v) for v in p] for p in pos[n]]
            hgt = max(gy - y, 1.)
            tt = np.clip((yy - y) / hgt, 0, 1)
            ce = x + (gx - x) * tt
            img += ((np.exp(-((xx - ce) / (1 + .9 * tt)) ** 2) * (yy >= y) * (yy <= gy) * (1.15 - .35 * tt) + np.exp(-((xx - ce) / (4 + 16 * tt)) ** 2) * (yy >= y) * (yy <= gy + 3) * .11) * g * min(1, hgt / 20) * deep)[..., None] * hexl('#FFE3AE')
            img += (np.exp(-np.sqrt(((xx - gx) / 58) ** 2 + ((yy - gy) / (58 * np.sin(cam.p))) ** 2) * 1.9) * (.42 * g + .9 * pulse * g) * deep)[..., None] * hexl('#FFC25E')
            star(img, x, y, 7.4 * (1 + .42 * pulse) * lerp(1, .86, F.v), (1, .84, .56), (1.0 + .35 * pulse) * deep, streak=74 * (1 + .75 * pulse) * s0, spike=.85 * (1 + .25 * pulse))


if __name__ == '__main__':
    import sys
    import time

    from act12 import World
    cv2.setNumThreads(1)
    w = World(sys.argv[1] == 'v')
    c = City(w)
    for f in map(int, sys.argv[3:]):
        t = time.time()
        save(c.render(f), f'{sys.argv[2]}-{f}.jpg', seed=f)
        print(f, round(time.time() - t, 2), flush=True)
