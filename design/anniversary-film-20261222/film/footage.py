"""第三幕〈每一天〉、第四幕〈發光〉（第 1600–3520 格）：實拍。
統一調色（膚色一致、暗部帶一點品牌綠）、亮部柔柔暈開；慢推；舞台段有往上飄的金色光點，接到最後一幕的星。"""
import os

import cv2
import numpy as np

import edl
from lib import *

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', '..', 'output', 'anniversary-film', 'v2')

# 每一鏡的調色：曝光（檔）、白平衡 (R, G, B)、飽和、反差、暗部提亮、慢推（起、迄倍率）
BASE = dict(ev=0., wb=(1., 1., 1.), sat=1., con=1., lift=0., z=(1.0, 1.05))
G = {
    'mh-yard-hug': dict(ev=.10, wb=(1.05, 1., .95), sat=.94, z=(1.0, 1.045)), 'mh-hug-smile': dict(ev=.05, wb=(1.03, 1., .97), z=(1.02, 1.07)), 'mh-run-girls': dict(wb=(1.02, 1., .99), z=(1.0, 1.03)),
    'mh-climb': dict(ev=.12, wb=(1.05, 1., .95), z=(1.05, 1.0)), 'mh-laugh-drum': dict(ev=-.04, z=(1.0, 1.04)), 'mh-colour-wheel': dict(ev=.22, wb=(1.03, 1., .97), con=.94, lift=.012, z=(1.0, 1.05)),
    'mh-water-cups': dict(ev=-.18, con=1.06, z=(1.04, 1.0)), 'mh-water-hands': dict(ev=-.05, wb=(1.06, 1., .93), sat=.92, z=(1.0, 1.05)), 'mh-water-table': dict(ev=.0, wb=(1.02, 1., .97), z=(1.0, 1.04)),
    'mh-curious': dict(ev=-.04, wb=(.99, 1., 1.05), con=1.03, sat=.94, z=(1.0, 1.05)), 'mh-boy-laugh': dict(ev=.0, wb=(.96, 1., 1.07), sat=.88, z=(1.0, 1.05)), 'mh-art-mess': dict(ev=-.16, wb=(1.0, 1., 1.01), con=1.04, z=(1.0, 1.03)),
    'mh-chicken': dict(ev=.04, wb=(1.03, 1., .97), z=(1.0, 1.06)), 'mh-boy-look-up': dict(ev=.05, wb=(1.04, 1., .95), z=(1.04, 1.0)), 'mh-basketball': dict(ev=.04, wb=(1.03, 1., .96), z=(1.0, 1.0)),
    'mh-run-camera': dict(ev=.10, wb=(1.04, 1., .96), con=.97, z=(1.0, 1.03)), 'mh-purple-hands': dict(ev=-.10, wb=(1.0, 1., 1.01), z=(1.0, 1.06)), 'mh-look-up': dict(ev=.03, wb=(1.03, 1., .96), z=(1.0, 1.08)),
    'gr-hands': dict(ev=.04, wb=(1.08, .975, .98), sat=.88, con=1.05, z=(1.0, 1.08)), 'gr-crowns': dict(ev=-.10, wb=(.92, .90, 1.62), sat=.82, con=1.02, z=(1.0, 1.05)), 'gr-drum': dict(ev=.10, wb=(1.08, .94, 1.12), sat=.90, z=(1.0, 1.05)),
    'gr-sing': dict(ev=.10, wb=(1.02, 1., .98), con=.95, lift=.006, z=(1.0, 1.06)), 'gr-arm-up': dict(ev=.12, wb=(1.02, 1., .98), con=.95, lift=.006, z=(1.0, 1.05)), 'gr-drum-up': dict(ev=.06, wb=(1.08, .94, 1.14), sat=.90, z=(1.0, 1.08)),
    'gr-arms-raised': dict(ev=.02, wb=(1.10, 1.04, .84), sat=.88, z=(1.06, 1.0)), 'gr-gowns': dict(ev=.06, wb=(1.05, 1.02, .92), z=(1.0, 1.05)), 'gr-spotlight': dict(ev=.42, wb=(1.02, 1., .98), con=.94, lift=.004, z=(1.0, 1.0))}
SHOT = {}
for _s in edl.S:
    for _f in range(_s['start'], _s['start'] + _s['n']):
        SHOT[_f] = _s
CYM = {2880: .22, 3200: .55, 3360: .10}                                          # 鈸：那一格的光亮一下再退


def grade(x, g):
    """x：sRGB 0–1。回傳線性光。底片感：亮部柔收、黑不死黑、飽和收一點；暗部帶一點品牌的墨綠，亮部微暖"""
    y = s2l(x) * (np.array(g['wb'], np.float32) * 2 ** g['ev'])
    W = np.array([.2126, .7152, .0722], np.float32)
    L = (y @ W)[..., None]
    sat = g['sat'] * .98
    y = np.clip(L + (y - L) * sat, 0, None)
    t = 1.055 * cv2.pow(np.maximum(y, 0).astype(np.float32), 1 / 2.4).reshape(y.shape) - .055
    t = np.clip(t, 0, 1.4)
    t = .45 + (t - .45) * (1.03 * g['con'])                                   # 中間調
    k = .74                                                                 # 亮部從這裡開始柔收，最亮停在 0.975
    t = np.where(t > k, k + (.975 - k) * (1 - np.exp(-(np.maximum(t, k) - k) / (.975 - k) * 1.0)), t)
    t = np.maximum(t, 0)
    f = .012 + g['lift']
    t = f + t * (1 - f)
    # 膚色的橘不要太飽：只收「紅比綠高很多、又不太亮」的那一段
    r, gg, bb = t[..., 0], t[..., 1], t[..., 2]
    sk = smooth(.10, .26, r - bb) * smooth(.34, .16, np.abs(r - gg - .16)) * .09
    m = t.mean(-1)
    t = t + ((m[..., None] - t) * sk[..., None])
    L = m[..., None]
    sh, hi = np.clip(1 - L * 2.4, 0, 1), np.clip((L - .6) / .4, 0, 1)
    t = t + sh * np.array([-.004, .009, .005], np.float32)
    t = t * (1 + hi * np.array([.006, .0, -.022], np.float32))
    return s2l(np.clip(t, 0, 1))


# 字的後面柔柔壓暗一塊，白衣服、亮牆上也讀得清楚：(進, 出, 橫式中心與半徑, 直式中心與半徑)
CAP = [(1612, 1758, (470, 880, 560, 210), (440, 1120, 620, 210)), (2172, 2314, (1620, 880, 420, 210), (380, 1120, 520, 210)), (2574, 2708, (400, 880, 500, 210), (380, 1120, 580, 230)), (2742, 2876, (400, 880, 500, 210), (380, 1120, 540, 210))]


class Dust:
    """舞台上往上飄的光點"""
    def __init__(self, fmt, seed=12, n=120):
        r = np.random.default_rng(seed)
        self.F, self.n = fmt, n
        self.x, self.y = r.random(n), r.random(n)
        self.v, self.s = .0009 + .0016 * r.random(n), r.random(n) ** 3
        self.p, self.w = r.random(n) * 6.28, .02 + .05 * r.random(n)
        self.a = .35 + .65 * r.random(n)

    def draw(self, img, f, amt, burst=0.):
        F = self.F
        for i in range(self.n):
            y = (self.y[i] - self.v[i] * (f - 2880)) % 1.12 - .06
            x = (self.x[i] + .012 * np.sin(f * self.w[i] * .5 + self.p[i])) % 1.
            if burst > 0:                                                       # 鈸響：從中間往外推一下
                x, y = .5 + (x - .5) * (1 + burst * .5), .5 + (y - .5) * (1 + burst * .5)
            px, py = x * F.W, y * F.H
            d = np.hypot((x - .5) / .5, (y - .46) / .5)
            a = amt * self.a[i] * smooth(.35, .95, d) * (.55 + .45 * np.sin(f * self.w[i] * 2 + self.p[i]))
            if a < .01:
                continue
            r = 1.6 + 13 * self.s[i]
            q = _win_(img, px, py, r * 2.2)
            if q:
                ys, xs, dd = q
                disc = smooth(r * 1.15, r * .75, dd) if r > 5 else np.exp(-(dd / r) ** 2)
                img[ys, xs] += (disc * a * (.10 if r > 5 else .55))[..., None] * hexl('#FFD48A')


def _win_(img, x, y, r):
    from lib import _win
    q = _win(img, x, y, r, r)
    return None if q is None else (q[0], q[1], np.hypot(q[2], q[3]))


class Footage:
    def __init__(self, vert):
        self.F = Fmt(vert)
        self.k = self.F.k
        self.dust = Dust(self.F)

    def raw(self, s, i):
        i = int(np.clip(i, 0, s['n'] - 1))
        im = cv2.imread(f"{OUT}/shots-{self.k}/{s['id']}/{i + 1:04d}.jpg")
        assert im is not None, (s['id'], i)
        return cv2.cvtColor(im, cv2.COLOR_BGR2RGB)

    def plate(self, f, zoom=None):
        """這一格的實拍（調色後的線性光、已裁到畫面大小）"""
        F, s = self.F, SHOT[min(f, 3519)]
        g = dict(BASE, **G[s['id']])
        i = min(f, 3519) - s['start']
        im = self.raw(s, i)
        h, w = im.shape[:2]
        if s['tall'] and not F.v:
            return self.stage(im, g, f)
        u = i / max(1, s['n'] - 1)
        z = lerp(g['z'][0], g['z'][1], u if zoom is None else zoom)
        k = F.W / w * z
        cx, cy = w / 2, h / 2
        M = np.float32([[k, 0, F.W / 2 - cx * k], [0, k, F.H / 2 - cy * k]])
        im = cv2.warpAffine(im, M, (F.W, F.H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        return grade(im.astype(np.float32) / 255, g)

    def stage(self, im, g, f, scale=None):
        """橫式的聚光燈鏡頭：舞台縮在畫面下半部，四周沉進黑裡，字放在上面"""
        F = self.F
        h, w = im.shape[:2]
        s = (lerp(.860, .815, ez_io(prog(f, 3360, 3530))) if scale is None else scale) * F.W / w
        x0, y0 = F.W / 2 - w * s / 2, 936 - .787 * h * s
        a = cv2.warpAffine(im, np.float32([[s, 0, x0], [0, s, y0]]), (F.W, F.H), flags=cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC)
        m = smooth(x0 + 4, x0 + 190, F.xx) * smooth(x0 + w * s - 4, x0 + w * s - 190, F.xx) * smooth(y0 + 4, y0 + 240, F.yy)
        return grade(a.astype(np.float32) / 255, g) * m[..., None]

    def render(self, f):
        F = self.F
        x = self.plate(f)
        s = SHOT[f]
        # 亮部暈開：窗邊的光、白衣服、舞台燈
        hot = np.clip(x - .60, 0, None)
        x = x + (gb(hot, 14) * .11 + gb(hot, 60) * .12) * np.array([1.08, 1., .84], np.float32) * (1 - .6 * np.clip(x, 0, 1))
        if f < 2720:                                                          # 白天：左上角一片很淡的晨光，慢慢移動
            a = .5 + .5 * np.sin((f - 1600) * .011)
            d = np.hypot((F.xx / F.W + .12 - .16 * a) * .9, (F.yy / F.H + .16) * .9)
            sun = np.clip(1 - d / 1.05, 0, 1) ** 2 * (.085 + .03 * a)
            x = x * np.array([1.018, 1., .972], np.float32) + sun[..., None] * hexl('#FFD9A0') * (1 - .55 * np.clip(x, 0, 1))
        if f < 1640:                                                          # 從夜裡的光落進白天
            t = 1 - ez_out((f - 1600) / 38, 2.6)
            x = x * (1 + 1.4 * t) + t ** 1.5 * hexl('#FFF1D8') * .95 + (np.exp(-((F.xx / F.W - .5) ** 2 + (F.yy / F.H - .42) ** 2) / .10) * t)[..., None] * hexl('#FFE3AE') * .8
        if 2696 <= f < 2720:                                                  # 第三幕收：白天慢慢暗下來
            x = x * lerp(1, .10, ez_io(prog(f, 2694, 2722)))
        if 2720 <= f < 2760:                                                  # 後台的燈亮起
            x = x * lerp(.10, 1, ez_io(prog(f, 2716, 2756)))
        for a, b, h_, v_ in CAP:
            if a - 6 <= f < b:
                cx, cy, rx, ry = v_ if F.v else h_
                e = ez_io(prog(f, a - 6, a + 18)) * (1 - ez_io(prog(f, b - 16, b)))
                d = np.hypot((F.xx - cx) / rx, (F.yy - cy) / ry)
                x = x * (1 - (.60 if F.v and a == 2574 else .46) * e * smooth(1.35, .25, d))[..., None]     # 直式「每一天」壓在淺色圍兜上，再暗一點
        for c, a in CYM.items():
            if 0 <= f - c < 40:
                e = f - c
                b = a * np.exp(-e / 8) * min(1, (e + 1) / 2)
                x = x * (1 + b * 1.1) + b * .20 * hexl('#FFDDA3') * (1 + np.exp(-((F.xx / F.W - .5) ** 2 + (F.yy / F.H - .4) ** 2) / .12))[..., None]
        if f >= 2880:
            amt = smooth(2880, 2960, f) * (.55 if s['id'] != 'gr-spotlight' else .30) + .8 * np.exp(-max(0, f - 3200) / 30) * (f >= 3200)
            self.dust.draw(x, f, float(amt), float(np.exp(-(f - 3200) / 18) * min(1, (f - 3200) / 3)) if 3200 <= f < 3300 else 0.)
        x = x * (1 - .24 * smooth(.62, 1.12, np.hypot((F.xx / F.W - .5) * (1.05 if not F.v else .9), (F.yy / F.H - .5) * (1.05 if not F.v else 1.1))))[..., None]
        return x


if __name__ == '__main__':
    import sys
    cv2.setNumThreads(2)
    R = Footage(sys.argv[1] == 'v')
    for f in map(int, sys.argv[3:]):
        save(R.render(f), f'{sys.argv[2]}-{f}.jpg', seed=f)
