"""第五幕〈光，還在前面〉第 3520–4320 格。
舞台燈暗掉，只剩地上那圈光；光圈變成三十顆星的環，離開舞台、升到高雄上空、轉正成一個圓。
五個上行的音，五所學校的星一顆一顆亮，月亮跟著一步一步變圓；滿月上組出 30 週年校徽。最後地平線開始變亮。"""
import os

import cv2
import numpy as np

from geo import CXY
from lib import *
from sky import Field, dawn, gradient, hollow, low_cloud

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.join(HERE, '..', '..', '..', 'output', 'anniversary-film')
CREST = os.path.join(BASE, 'stills', 'crest')
CAMP = [0, 4, 8, 23, 24]                                                     # 義華、明華、崇德、國際、仁武在環上的位置
NOTE = [3600, 3620, 3640, 3660, 3680]                                         # 五個上行的音
V = {'h': dict(moon=(960, 392, 290), gap=44, hor=948., pool=(929, 936, 720, 65), F=1500.),
     'v': dict(moon=(540, 700, 330), gap=46, hor=1566., pool=(518, 1200, 497, 45), F=1500.)}
CREAM, GOLD = hexl('#FFE6AE'), hexl('#EFBC4B')


def ring_at(f, k):
    """環：圓心、半徑、扁的程度（1＝正圓）。從舞台地上的光圈，升成月亮外圈"""
    v = V[k]
    px, py, prx, pry = v['pool']
    mx, my, mr = v['moon']
    R = mr + v['gap']
    t = ez_io(prog(f, 3522, 3604))
    back = ez_out(prog(f, 3520, 3560), 2.2)                                   # 舞台往後退的時候先跟著縮
    r0 = prx * lerp(1, .74, back)
    x = lerp(px, mx, t)
    y = lerp(py, my, ez_io(prog(f, 3526, 3608)))
    r = lerp(r0, R, t)
    ph = lerp(np.arcsin(pry / prx), np.pi / 2, ez_io(prog(f, 3530, 3608)))
    return x, y, r, float(np.sin(ph))


def star_pos(i, f, k):
    x, y, r, s = ring_at(f, k)
    a = -np.pi / 2 + i / 30 * 2 * np.pi
    return x + r * np.cos(a), y + r * np.sin(a) * s


class Finale:
    def __init__(self, vert):
        self.F = F = Fmt(vert)
        self.k = F.k
        v = self.v = V[F.k]
        self.sky = Field(31)
        self.cl = low_cloud(F, 19)
        W, H, xx, yy = F.W, F.H, F.xx, F.yy
        # 月面＝米白的紙：很淡的月海、紙纖維、邊緣稍暗
        MX, MY, MR = v['moon']
        self.d = np.hypot(xx - MX, yy - MY)
        q = self.d / MR
        mare, fib = smooth(.50, .72, fbm(W, H, 300, 61, 6)), fbm(W, H, 7, 62, 3)
        t = np.clip(q, 0, 1)
        face = (hexl('#FFF8E6') * (1 - .075 * mare)[..., None] + hexl('#EAD9B0') * .05 * mare[..., None]) * (1 - .20 * t ** 5)[..., None] * (.975 + .05 * fib)[..., None]
        self.face = face * (1 + .035 * (-(xx - MX) - (yy - MY)) / MR / 1.4)[..., None]
        self.cov = smooth(MR + .8, MR - .8, self.d)
        # 校徽圖層
        self.SZ = SZ = int(round(MR * 2.056))
        self.L = {}
        for n in ['wreathL', 'wreathR', 'star1', 'star2', 'star3', 'star4', 'star5', 'star6', 'crown', 'kids', 'banner', 'ribbon']:
            im = cv2.imread(f'{CREST}/{n}.png', cv2.IMREAD_UNCHANGED).astype(np.float32) / 255
            a = im[..., 3:]
            pm = cv2.resize(s2l(im[..., 2::-1]) * a, (SZ, SZ), interpolation=cv2.INTER_AREA)
            self.L[n] = (pm, cv2.resize(a, (SZ, SZ), interpolation=cv2.INTER_AREA))
        self.o = (MX - SZ / 2 + 1, MY - SZ / 2 + MR * .032)
        # 遠處的高雄燈火（同一份街道資料，換成低角度）
        z = np.load(f'{BASE}/v2/cache/city.npz')
        P, I, C = z['P'], z['I'], z['C']
        r = np.random.default_rng(12)
        n = 90000
        far = np.c_[r.normal(0, 13000, n), 4600 + r.exponential(9000, n)].astype(np.float32)         # 往北延伸到地平線的零星燈火
        cl0 = fbm(256, 256, 60, 3, 4)
        q0 = cl0[(far[:, 1] / 170).astype(int) % 256, (far[:, 0] / 230 + 128).astype(int) % 256]
        s = q0 + .16 * (r.random(n) - .5) > .50
        s &= (np.abs(far[:, 0]) > 5200) | (far[:, 1] > P[:, 1].max() - 700)              # 不要疊在街道資料上
        near = sum(np.exp(-np.hypot(P[:, 0] - x, P[:, 1] - y) / 320) for x, y in CXY.values())
        lo, hi = P.min(0), P.max(0)
        rr = r.random(len(P))
        I = I * smooth(0, 1800, hi[1] - P[:, 1] - 900 * rr) * smooth(0, 2400, P[:, 1] - lo[1]) * smooth(0, 1800, hi[0] - P[:, 0] - 900 * rr) * smooth(0, 1800, P[:, 0] - lo[0] - 900 * rr)
        I = I * (.8 + 5 * near)
        k = (I > .34) | (r.random(len(P)) < .16)                                       # 太密會糊成一片：留街道，房子的窗只留一部分
        P, C, I = P[k], C[k], np.minimum(I[k], 3) ** 1.5 * 1.5
        self.P = np.r_[P, far[s]].astype(np.float64)
        self.I = np.r_[I, 1.0 * (.3 + 1.2 * r.random(s.sum()) ** 3)].astype(np.float32)
        self.C = np.r_[C, np.where(r.random(s.sum())[:, None] < .6, hexl('#FFC57A'), hexl('#FFF0DA'))].astype(np.float32)
        self.big = r.random(len(self.P)) < .10
        self.tw = r.random(len(self.P)).astype(np.float32) * 6.28
        nz = fbm(W, 8, 520, 3, 5)[0]
        X = np.arange(W)
        c1, c2 = (1430, 260) if not vert else (860, 120)
        self.ridge = -6 - 44 * np.clip((nz - .42) * 2.4, 0, 1) * np.exp(-((X - c1) / 420.) ** 2) - 30 * np.clip((nz - .40) * 2.4, 0, 1) * np.exp(-((X - c2) / 300.) ** 2)
        self.stage = None
        self.thin = smooth(.50, .74, warp(fbm(W, int(H * 3), 460, 91, 6)[:H], (fbm(W, H, 300, 92, 4) - .5) * 200, (fbm(W, H, 300, 93, 4) - .5) * 30))

    def _stage(self, f):
        """最後一鏡的舞台：往後退、暗掉，地上的光多留一下"""
        if self.stage is None:
            from footage import Footage
            self.stage = Footage(self.F.v)
        F, st = self.F, self.stage
        u = ez_out(prog(f, 3520, 3566), 2.2)
        import footage
        s = footage.SHOT[3519]
        g = dict(footage.BASE, **footage.G[s['id']])
        im = st.raw(s, s['n'] - 1)
        if F.v:
            h, w = im.shape[:2]
            k_ = F.W / w * lerp(1, .74, u)
            px, py = self.v['pool'][:2]
            cx, cy = px / F.W * w, py / F.H * h
            a = cv2.warpAffine(im, np.float32([[k_, 0, px - cx * k_], [0, k_, lerp(py, py + 60, u) - cy * k_]]), (F.W, F.H), flags=cv2.INTER_AREA)
            m = np.ones((F.H, F.W), np.float32)
            y0 = lerp(py, py + 60, u) - cy * k_
            for lo, hi, ax, size in ((px - cx * k_, px + (w - cx) * k_, F.xx, F.W), (y0, y0 + h * k_, F.yy, F.H)):      # 舞台縮小後露出來的邊，縮多少就柔多少
                for e, sgn in ((max(0., lo), 1), (max(0., size - hi), -1)):
                    if e > .5:
                        edge = lo if sgn > 0 else hi
                        m = m * smooth(edge, edge + sgn * min(230., 8 + e * 2.6), ax)
            x = grade_(a, g) * m[..., None]
            pc = (px, lerp(py, py + 60, u), self.v['pool'][2] * lerp(1, .74, u), self.v['pool'][3] * lerp(1, .74, u))
        else:
            sc = lerp(.815, .815 * .74, u)
            x = st.stage(im, g, f, scale=sc)
            # stage() 固定把光圈放在 y=936；往後退時往下沉一點
            x = np.roll(x, int(round(34 * u)), 0)
            x[:int(round(34 * u))] = 0
            pc = (960 - (.5 - .48) * F.W * sc, 936 + 34 * u, .46 * F.W * sc, 65 * lerp(1, .74, u))
        pool = np.clip(1.35 - np.hypot((F.xx - pc[0]) / pc[2], (F.yy - pc[1]) / (pc[3] * 1.3)), 0, 1)[..., None]
        a, b = 1 - ez_io(prog(f, 3520, 3544)), 1 - ez_io(prog(f, 3522, 3562))
        return x * (a * (1 - pool) + b * pool)

    def crest(self, f):
        """第 f 格校徽組到哪裡：回傳乘在月面上的顏色（SZ×SZ×3）與墨色遮罩"""
        SZ = self.SZ
        full = np.ones((SZ, SZ, 3), np.float32)
        ink = np.zeros((SZ, SZ), np.float32)
        yy, xx = np.mgrid[0:SZ, 0:SZ].astype(np.float32) / SZ

        def put(n, m=None, sc=1., dy=0., a=1., rot=0., c=None):
            nonlocal full, ink
            pm, al = self.L[n]
            if sc != 1 or dy or rot:
                cx, cy = c
                M = cv2.getRotationMatrix2D((cx * SZ, cy * SZ), rot, sc)
                M[1, 2] += dy
                pm, al = cv2.warpAffine(pm, M, (SZ, SZ), flags=cv2.INTER_LINEAR), cv2.warpAffine(al, M, (SZ, SZ), flags=cv2.INTER_LINEAR)
            w = a if m is None else m * a
            if m is not None:
                w = w[..., None]
            pm, al1 = pm * w, al[..., None] * w
            full = full * (1 - al1) + pm
            ink = np.maximum(ink, al1[..., 0])
        for n, x0 in (('wreathL', .30), ('wreathR', .70)):                             # 葉子由下往上一片一片
            t = prog(f, 3690, 3722)
            if t > 0:
                y = .61 - .30 * ez_out(t, 2.)
                put(n, m=smooth(y - .012, y + .012, yy))
        pos = {'star1': (.271, .276), 'star2': (.317, .216), 'star3': (.393, .176), 'star4': (.600, .176), 'star5': (.677, .216), 'star6': (.726, .276)}
        for i, n in enumerate(('star1', 'star2', 'star3', 'star4', 'star5', 'star6')):
            t = prog(f, 3704 + i * 3, 3716 + i * 3)
            if t > 0:
                put(n, sc=max(.02, back_out(t)), rot=(1 - ez_out(t)) * -70, c=pos[n], a=min(1, t * 4))
        t = prog(f, 3720, 3734)
        if t > 0:
            put('crown', dy=-(1 - back_out(t)) * SZ * .05, sc=1., c=(.497, .152), a=min(1, t * 3))
        t = prog(f, 3728, 3744)
        if t > 0:
            put('kids', dy=(1 - back_out(t, 1.4)) * SZ * .045, sc=lerp(.94, 1, back_out(t, 1.4)), c=(.503, .60), a=min(1, t * 3))
        t = prog(f, 3740, 3756)
        if t > 0:
            h = .27 * ez_out(t, 3)
            put('banner', m=smooth(h + .004, h - .004, np.abs(xx - .4995)))
        t = prog(f, 3758, 3784)
        if t > 0:
            x = lerp(.17, .84, ez_io(t) * .4 + ez_out(t, 2.2) * .6)
            put('ribbon', m=smooth(x + .012, x - .012, xx + (yy - .78) * .12))
        return full, ink

    def render(self, f):
        F, v = self.F, self.v
        W, H, xx, yy = F.W, F.H, F.xx, F.yy
        MX, MY, MR = v['moon']
        up = ez_io(prog(f, 3526, 3616))                                             # 鏡頭從舞台抬到夜空
        hor = v['hor'] + (1 - up) * H * .30
        vis = ez_io(prog(f, 3530, 3592))
        img = np.zeros((H, W, 3), np.float32)
        warm = ez_io(prog(f, 4040, 4270))                                           # 地平線慢慢亮起來
        phase = sum(.2 * ez_out((f - n) / 15) for n in NOTE if f > n)                    # 月亮亮了幾成
        if vis > 0:
            rx, ry, rr, rs = ring_at(f, self.k)
            a = -np.deg2rad(.011) * (f - 3520)
            c, s = np.cos(a), np.sin(a)
            M = np.array([[c, -s, MX - c * MX + s * MY], [s, c, MY - s * MX - c * MY + (1 - up) * H * .22]])
            low = smooth(hor - 386, hor, yy)
            img = (gradient(F, H * 1.02) + self.sky.nebula(M, W, H)) * (1 - .35 * low)[..., None]
            img += (np.exp(-((yy - hor) / 120) ** 2) * (yy < hor))[..., None] * (hexl('#C98A4E') * .05 + hexl('#2F7D69') * .11)
            q = self.d / MR
            dens = smooth(1.05, 1.5, q) * smooth(hor - 20, hor - 330, yy) * (1 - .45 * warm)
            img += self.sky.stars([M], W, H, f, dens=dens)
            if warm > 0:
                img = dawn(img, F, W / 2, hor, .95 * warm, self.cl, 1.15 if not F.v else .8)
            img = self.city(img, f, hor, warm)
            img *= vis
        if f < 3566:
            img = img + self._stage(f)
        # 月亮
        seen = ez_io(prog(f, 3566, 3602))
        if seen > 0:
            q = self.d / MR
            u, w_ = (xx - MX) / MR, (yy - MY) / MR
            nz = np.sqrt(np.clip(1 - u * u - w_ * w_, 0, 1))
            al = np.arccos(np.clip(2 * phase - 1, -1, 1))
            lit = smooth(-.04, .16, u * np.sin(al) + nz * np.cos(al)) if phase < .999 else np.ones_like(u)
            if phase <= 0:
                lit = np.zeros_like(u)
            glowa = phase ** 1.4
            img *= (1 - .55 * glowa * np.where(q > 1, np.exp(-(q - 1) * 2.2), 1))[..., None]
            img += glowa * ((np.where(q > 1, np.exp(-(q - 1) * 2.1) * .20, 0))[..., None] * hexl('#BFE3CB') + (np.where(q > 1, np.exp(-(q - 1) * 10) * .34, 0))[..., None] * hexl('#FFE6B8'))
            face = self.face
            if f > 3688:
                full, ink = self.crest(f)
                SZ, (ox, oy) = self.SZ, self.o
                x0, y0 = int(ox), int(oy)
                k = slice(y0, y0 + SZ), slice(x0, x0 + SZ)
                sh = np.roll(np.roll(gb(ink, 4.5), 7, 0), 3, 1) * .24 + np.roll(gb(ink, 13), 11, 0) * .12
                face = face.copy()
                face[k] = face[k] * (1 - sh * (1 - ink))[..., None] * full
            if 3756 <= f < 3812:                                                    # 金光掃過
                t = prog(f, 3758, 3796)
                p = (u + w_ * .35) - lerp(-1.5, 1.6, ez_io(t))
                face = face * (1 + .30 * np.exp(-(p / .16) ** 2) + .10 * np.exp(-(p / .5) ** 2))[..., None]
            cov = (self.cov * seen)[..., None]
            body = face * (lit * 1.10 + .012)[..., None] + (1 - lit)[..., None] * hexl('#1F5A48') * .085
            img = img * (1 - cov) + body * cov
            img += (np.exp(-((self.d - MR) / 2.0) ** 2) * (.05 + .30 * lit) * seen)[..., None] * hexl('#FFE7B4')
        self.ring(img, f, phase)
        if f > 3590:                                                              # 月光照在低處的薄雲
            band = np.exp(-((yy - (hor - 66)) / 40) ** 2)
            img += (self.thin * band * np.exp(-((xx - MX) / 620) ** 2) * phase)[..., None] * hexl('#CDE8D8') * .075
        img *= (1 - .30 * smooth(.6, 1.12, np.hypot((xx / W - .5) * 1.05, (yy / H - .45) * 1.05)))[..., None]
        if f > 4060:                                                              # 最下面一行來源，壓暗才讀得到
            img *= (1 - .78 * ez_io(prog(f, 4060, 4088)) * smooth(H - (104 if not F.v else 170), H - (52 if not F.v else 90), yy))[..., None]
        if f > 4246:
            img *= 1 - ez_io(prog(f, 4246, 4314))
        return img

    def city(self, img, f, hor, warm):
        F = self.F
        W, H = F.W, F.H
        cy = -7300. + 420 * prog(f, 3540, 4320)
        dy = self.P[:, 1] - cy
        k = dy > 1500
        P, dy = self.P[k], dy[k]
        X, Y = W / 2 + self.v['F'] * P[:, 0] / dy, hor + self.v['F'] * 505. / dy
        a = self.I[k] * (7000 / dy) ** 1.25 * .50 * (.86 + .20 * np.sin(f * .11 + self.tw[k])) * (1 - .30 * warm)
        big, near = self.big[k], smooth(9000, 4200, dy)
        c = (self.C[k] * a[:, None]).astype(np.float32)
        g = smooth(hor - 1, hor + 3, F.yy)[..., None]
        img = img * (1 - g) + (hexl('#06140F') * .8 + hexl('#3A2A1C') * .05 * warm) * g
        L = cv2.GaussianBlur(splat((H, W), X[~big], Y[~big], c[~big]), (0, 0), .62) * 1.35
        L += cv2.GaussianBlur(splat((H, W), X[big], Y[big], c[big] * ((1 + 2.4 * near[big]) * 2.2)[:, None].astype(np.float32)), (0, 0), 1.25) * 2.2      # 近的、亮的那幾盞大一點
        img = img + L * 1.1 + gb(L, 3) * .38 + gb(L, 12) * .13 + gb(L, 50) * .13
        m = (smooth(-1.2, 1.2, F.yy - (hor + self.ridge)[None]) * smooth(hor + 3, hor - 1, F.yy))[..., None]
        return img * (1 - m) + hexl('#0A231B') * .62 * m

    def ring(self, img, f, phase):
        F, k = self.F, self.k
        x, y, r, s = ring_at(f, k)
        a_ = ez_io(prog(f, 3514, 3534))
        if a_ <= 0:
            return
        boom = np.exp(-max(0, f - 3522) / 22) * min(1, max(0, (f - 3516) / 6))
        th = np.linspace(-np.pi, np.pi, 361)
        lay = polyline((F.H, F.W), np.c_[x + r * np.cos(th), y + r * np.sin(th) * s], 1)
        calm = lerp(1., .45, ez_io(prog(f, 3600, 3700)))
        img += (lay[..., None] * hexl('#FFE2A0') * .62 + gb(lay, 4)[..., None] * GOLD * .75 + gb(lay, 15)[..., None] * GOLD * .55) * a_ * calm * (1 + 1.6 * boom)
        end = ez_io(prog(f, 4000, 4060)) * .25
        for i in range(30):
            px, py = star_pos(i, f, k)
            big = i in CAMP
            t0 = 3516 + abs((i + 7) % 30 - 15) * 1.1                                  # 光沿著圈跑一圈
            e = f - t0
            if e < 0:
                continue
            ch = np.exp(-e / 7) * min(1, (e + 1) / 2)
            if f >= 3758:                                                         # 第 47 小節：金光繞一圈
                q = f - 3760 - i * 1.15
                ch += 1.1 * np.exp(-q / 9) * min(1, (q + 1) / 2) if q >= 0 else 0
            lit = 0.
            if big:
                n = NOTE[CAMP.index(i)]
                if f >= n:
                    lit = .42 + .58 * ez_out((f - n) / 8)
                    fl = np.exp(-(f - n) / 10) * min(1, (f - n + 1) / 2)
                    ch += 2.2 * fl
            rr_, aa = (3.0 + 1.7 * lit, .46 + .42 * lit) if big else (2.5, .46)
            sc = 1.12 if F.v else 1.
            star(img, px, py, rr_ * sc * (1 + ch * .8), (1, .82, .50), (aa + end) * (1 + ch * 1.1), streak=(8 + 20 * lit) * (1 + ch * 2.4), spike=.42 + .25 * lit + .3 * ch)
        # 故事，還在繼續：環的外面，下一圈的位置再點三顆還沒亮的星
        t = ez_io(prog(f, 3912, 3960))
        if t > 0:
            R2 = r + 30
            g = [-90 + 12 * j for j in (0, .5, 1, 1.5, 2, 2.5, 3)]
            u = np.linspace(0, 1, 60)
            an = np.deg2rad(-90 + 36 * u * t)
            rad = r + 36 * np.clip(u * 3 * t, 0, 1) ** .8 * (1 - 0)
            lay = polyline((F.H, F.W), np.c_[x + rad * np.cos(an), y + rad * np.sin(an)], 1)
            img += (lay * .5 + gb(lay, 4) * .4)[..., None] * GOLD * .30
            for j in range(1, 4):
                b = clamp(t * 4 - j)
                if b > 0:
                    an = np.deg2rad(-90 + 12 * j)
                    hollow(img, x + (r + 36) * np.cos(an), y + (r + 36) * np.sin(an), 5.6, b * (1.15 - .28 * j) * (.8 + .2 * np.sin(f * .07 + j)))


def back_out(t, s=1.9):
    t = clamp(t) - 1
    return 1 + (s + 1) * t ** 3 + s * t ** 2


def grade_(a, g):
    from footage import grade
    return grade(a.astype(np.float32) / 255, g)


if __name__ == '__main__':
    import sys
    import time
    cv2.setNumThreads(1)
    R = Finale(sys.argv[1] == 'v')
    for f in map(int, sys.argv[3:]):
        t = time.time()
        save(R.render(f), f'{sys.argv[2]}-{f}.jpg', seed=f)
        print(f, round(time.time() - t, 2), flush=True)
