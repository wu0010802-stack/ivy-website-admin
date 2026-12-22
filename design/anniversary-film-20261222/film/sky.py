"""夜空。星點與星雲放在一張可以無縫重複的大圖上，用一個 2×3 矩陣搬到畫面，所以整片天可以一直轉下去。"""
import numpy as np

from lib import *

T = 4096                      # 星空圖一格代表的畫面像素
NB = 1024                     # 星雲圖的解析度（很柔的東西，四分之一就夠）


class Field:
    def __init__(self, seed=7, n=8200):
        r = np.random.default_rng(seed)
        s = NB / T
        q, p = fbm_tile(NB, 7, seed, 5) - .5, fbm_tile(NB, 9, seed + 1, 5) - .5
        n1 = warp(fbm_tile(NB, 8, seed + 2, 7), q * 420 * s, p * 420 * s, cv2.BORDER_WRAP)
        n2 = warp(fbm_tile(NB, 16, seed + 3, 6), p * 300 * s, q * 300 * s, cv2.BORDER_WRAP)
        c1, c2 = smooth(.43, .88, n1) ** 1.5, smooth(.46, .86, n2) ** 1.6
        v, u = np.mgrid[0:NB, 0:NB].astype(np.float32) / NB
        t = v - .5 - .10 * np.sin(2 * np.pi * u) - q * .16                     # 一道星河
        b = np.exp(-(t / .062) ** 2)
        dust = smooth(.42, .7, n2)
        self.neb = (c1[..., None] * hexl('#1E6B4E') * .34 + (c1 * c2)[..., None] * hexl('#7FD0A8') * .16
                    + (b * (.35 + .65 * n1) * (1 - .7 * dust))[..., None] * hexl('#3E8C6C') * .26
                    + (b ** 3 * (1 - dust) * .5)[..., None] * hexl('#E9D6A4') * .07).astype(np.float32)
        dens = np.clip(.35 + .9 * n1 - .75 * c1 * c2 + .5 * b, .08, 1)
        xy = r.random((n * 2, 2)) * T
        ix = (xy * s).astype(int) % NB
        xy = xy[r.random(len(xy)) < dens[ix[:, 1], ix[:, 0]]][:n]
        n = len(xy)
        big = r.random(n) ** 11
        tint = np.array([[1, .95, .86], [1, .84, .6], [.72, .95, .88]], np.float32)[r.choice(3, n, p=[.62, .22, .16])]
        amp = .045 + .16 * r.random(n) ** 3 + big * 2.3
        self.xy, self.amp, self.tint, self.cls = xy, amp.astype(np.float32), tint, np.digitize(.5 + big * 1.05, [.62, 1.05])
        self.sig = (.52, .86, 1.36)
        self.tw = np.c_[.05 + .08 * r.random(n), r.random(n) * 6.28].astype(np.float32)

    def nebula(self, M, w, h):
        """M：星空圖座標 → 畫面座標（2×3）"""
        s = NB / T
        A = M.copy().astype(np.float64)
        A[:, :2] /= s
        # 先算半解析度再放大：星雲本來就柔
        A2 = A * .5
        x = cv2.warpAffine(self.neb, A2, (w // 2, h // 2), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)
        return cv2.resize(x, (w, h), interpolation=cv2.INTER_LINEAR)

    def _where(self, M, w, h, pad):
        A, b = M[:, :2], M[:, 2]
        c = np.array([[-pad, -pad], [w + pad, -pad], [w + pad, h + pad], [-pad, h + pad]], np.float64)
        q = (c - b) @ np.linalg.inv(A).T
        k0, k1 = np.floor(q.min(0) / T).astype(int), np.floor(q.max(0) / T).astype(int)
        P, I = [], []
        for ky in range(k0[1], k1[1] + 1):
            for kx in range(k0[0], k1[0] + 1):
                p = (self.xy + [kx * T, ky * T]) @ A.T + b
                k = np.where((p[:, 0] > -pad) & (p[:, 0] < w + pad) & (p[:, 1] > -pad) & (p[:, 1] < h + pad))[0]
                P.append((self.xy[k] + [kx * T, ky * T]))
                I.append(k)
        return np.concatenate(P), np.concatenate(I)

    def stars(self, Ms, w, h, f=0, dens=None, gain=1.0, keep=1.0, weights=None, pw=.62):
        """Ms：曝光期間的幾個矩陣（頭一個最早）。只有一個就是定點；多個就是星星拖出的線"""
        P, I = self._where(Ms[-1], w, h, 40 if len(Ms) == 1 else 260)
        if keep < 1:
            k = (I * 2654435761 % 1000) < keep * 1000
            P, I = P[k], I[k]
        a = self.amp[I] * (.86 + .22 * np.sin(f * self.tw[I, 0] + self.tw[I, 1])) * gain
        if dens is not None:
            q = P @ Ms[-1][:, :2].T + Ms[-1][:, 2]
            a = a * dens[np.clip(q[:, 1], 0, h - 1).astype(int), np.clip(q[:, 0], 0, w - 1).astype(int)]
        n = len(Ms)
        wt = np.full(n, n ** -pw, np.float32) if weights is None else np.asarray(weights, np.float32)
        out = np.zeros((h, w, 3), np.float32)
        for c, sg in enumerate(self.sig):
            k = self.cls[I] == c
            if not k.any():
                continue
            X = np.concatenate([P[k] @ m[:, :2].T + m[:, 2] for m in Ms])
            C = np.concatenate([(a[k] * w_ * 2 * np.pi * (sg * sg + .16))[:, None] * self.tint[I[k]] for w_ in wt])
            out += cv2.GaussianBlur(splat((h, w), X[:, 0], X[:, 1], C.astype(np.float32)), (0, 0), sg)
        return out + gb(out, 7) * .55 + gb(out, 22) * .35


def gradient(fmt, hy, dark=1.0):
    """夜空底色：上深下淺，跟著地平線走（hy＝地平線在畫面上的 y）"""
    top, mid, low = hexl('#04100C'), hexl('#0A2219'), hexl('#0C2A20')
    v = (fmt.yy[:, :1] - hy + 1080 * .92) / 1080
    g = top + (mid - top) * smooth(0, .62, v)[..., None] + (low - mid) * smooth(.55, 1, v)[..., None]
    return np.broadcast_to(g * dark, (fmt.H, fmt.W, 3)).astype(np.float32)


DAWN = [(-.05, '#C07A45', .55), (0, '#D08E58', .60), (.05, '#B0977A', .42), (.13, '#6FA094', .30), (.27, '#2F6E60', .24), (.48, '#14463A', .18), (.80, '#081F18', .10)]


def dawn(img, fmt, cx, hy, a, cl, wide=1.0, ref=1080):
    """天亮前的地平線：由下往上是暖橘→淺青→墨綠；中間亮、兩側沉回夜色。cl＝低空的薄雲（fmt 大小、以地平線對齊的雜訊）"""
    e = (hy - fmt.yy[:, :1]) / ref
    X = np.array([q[0] for q in DAWN], np.float32)
    C = np.stack([hexl(q[1]) * q[2] for q in DAWN])
    ramp = np.stack([np.interp(e, X, C[:, k]) for k in range(3)], -1).astype(np.float32)
    side = np.exp(-((fmt.xx[:1] - cx) / (1920 * .40 * wide)) ** 2)
    m = (side * smooth(.86, .02, e) * a)[..., None]
    img = img * (1 - np.minimum(m * .92, .97)) + ramp * m * 1.15
    sh = int(round(hy)) - cl.shape[0] + 200                                     # 雲跟著地平線上下
    y0, y1 = max(0, sh), min(fmt.H, sh + cl.shape[0])
    if y1 > y0:
        c = cl[y0 - sh:y1 - sh] * np.exp(-((e[y0:y1] - .11) / .10) ** 2) * side * a
        img[y0:y1] += c[..., None] * (hexl('#FFB783') * .10 + hexl('#7FC0AE') * .03)
    return img


def low_cloud(fmt, seed):
    w, h = fmt.W, 700
    q, r = fbm(w, h, 620, seed, 5) - .5, fbm(w, h, 480, seed + 1, 5) - .5
    return smooth(.46, .80, warp(fbm(w, int(h * 3.6), 520, seed + 9, 6)[:h], q * 160, r * 30))


def hollow(img, x, y, r, a):
    """還沒亮的年份星：一個很淡的小圓環"""
    q = _hw(img, x, y, r)
    if q:
        ys, xs, d = q
        img[ys, xs] += (a * (np.exp(-((d - r) / .9) ** 2) * .55 + np.exp(-(d / 1.1) ** 2) * .5 + np.exp(-d / (r * 1.6)) * .05))[..., None] * hexl('#DCEBD8')


def _hw(img, x, y, r):
    from lib import _win
    q = _win(img, x, y, r * 6, r * 6)
    return None if q is None else (q[0], q[1], np.hypot(q[2], q[3]))
