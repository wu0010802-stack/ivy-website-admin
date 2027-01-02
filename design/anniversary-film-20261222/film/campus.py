"""把白天的校舍圖改成「天還沒亮，燈先亮」：整棟壓成墨綠的晨光前色調，窗戶從裡面亮起來（窗櫺、窗簾、天花板的燈、
櫃子的剪影都依每扇窗的透視畫進去），光照到走廊、牆面、地面。每扇窗、每一格拱廊各自有開燈的時間。"""
import os

import cv2
import numpy as np

from campus_data import CAMPUSES
from homes import trees
from lib import *

HERE = os.path.dirname(os.path.abspath(__file__))
IMG = os.path.join(HERE, '..', '..', '..', 'web', 'public', 'assets')
OUT = os.path.join(HERE, '..', '..', '..', 'output', 'anniversary-film', 'v2')
WARM, WARM2 = hexl('#FFB963'), hexl('#FFDDA3')
AMB, AMB_TOP = hexl('#2B6A5C'), hexl('#3C8178')


def sky_mask(key):
    """天空＝1。屋頂線以上的藍天和白雲，GrabCut 修邊（結果存檔，下次直接讀）"""
    p = f'{OUT}/cache/sky-{key}.png'
    if os.path.exists(p):
        return cv2.imread(p, 0).astype(np.float32) / 255
    d = CAMPUSES[key]()
    im = cv2.imread(f"{IMG}/{d['img']}")
    h, w = im.shape[:2]
    s = .5 if w > 2000 else 1.
    sm = cv2.resize(im, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    H, S, V = cv2.split(cv2.cvtColor(sm, cv2.COLOR_BGR2HSV))
    cand = (((H > 85) & (H < 128) & (S > 40) & (V > 90)) | ((S < 70) & (V > 190))).astype(np.uint8)
    full = np.zeros((h, w), np.uint8)
    cv2.fillPoly(full, [np.array([(0, 0)] + d['roof'] + [(w, 0)], np.int32)], 1)
    ml = cv2.resize(full, (sm.shape[1], sm.shape[0]), interpolation=cv2.INTER_NEAREST)
    grow, core = cv2.dilate(ml, np.ones((7, 7), np.uint8)), cv2.erode(ml, np.ones((13, 13), np.uint8))
    gc = np.full(ml.shape, cv2.GC_BGD, np.uint8)
    gc[(grow > 0) & (cand > 0)] = cv2.GC_PR_FGD
    gc[(grow > 0) & (cand == 0)] = cv2.GC_PR_BGD
    gc[(core > 0) & (cand > 0)] = cv2.GC_FGD
    cv2.grabCut(sm, gc, None, np.zeros((1, 65)), np.zeros((1, 65)), 4, cv2.GC_INIT_WITH_MASK)
    sky = ((gc == 1) | (gc == 3)).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(sky, connectivity=4)
    keep = np.zeros_like(sky)
    for i in range(1, n):
        if st[i, cv2.CC_STAT_AREA] > (400 if s < 1 else 60) and (st[i, cv2.CC_STAT_TOP] < 5 or st[i, cv2.CC_STAT_AREA] > (3000 if s < 1 else 60)):
            keep[lab == i] = 1
    keep = cv2.GaussianBlur(cv2.resize(keep * 255, (w, h), interpolation=cv2.INTER_CUBIC), (0, 0), 1.6 if s < 1 else .8)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    cv2.imwrite(p, keep)
    return keep.astype(np.float32) / 255


def interior(seed, cols=2, rows=(.34,), curtain=.5, kind='class', n=192):
    """一扇窗裡面看到的光（正面、n×n），窗櫺是剪影"""
    r = np.random.default_rng(seed)
    v, u = np.mgrid[0:n, 0:n].astype(np.float32) / n
    cx = .25 + .5 * r.random()
    I = .62 + .95 * np.exp(-((v - .06) / .24) ** 2) * np.exp(-((u - cx) / .55) ** 2) - .24 * v
    ph = r.random() * 6.28
    k = 5 + int(r.random() * 5)
    fold = 1 + .13 * np.sin(6.283 * (u * k) + ph + 1.2 * np.sin(6.283 * u * 2 + ph))
    top = rows[0] if rows and kind != 'lace' else 0
    if kind == 'lace':                                                      # 明華大窗上緣的一排蕾絲簾
        edge = .30 + .10 * np.abs(np.sin(np.pi * u * 5)) + .34 * np.abs(2 * u - 1) ** 5
        cur = smooth(edge + .015, edge - .015, v)
    else:
        cw = curtain * (.25 + .2 * r.random())
        cur = np.clip(smooth(cw + .03, cw - .03, u) + smooth(1 - cw - .03, 1 - cw + .03, u), 0, 1) * smooth(top - .02, top + .02, v)
    I = I * (1 - cur) + I * .62 * fold * cur
    if kind in ('class', 'lace'):                                            # 窗台上的櫃子、盆栽、小椅背
        x = 0
        while x < 1:
            w = .05 + .16 * r.random()
            t = .80 + .14 * r.random()
            I *= 1 - .62 * smooth(x - .004, x + .004, u) * smooth(x + w + .004, x + w - .004, u) * smooth(t - .008, t + .008, v)
            x += w + .02 * r.random()
    fr = np.zeros_like(I)
    t = .018 / max(.6, cols / 2.2)
    for i in range(1, cols):
        fr = np.maximum(fr, smooth(t * 1.25, t * .75, np.abs(u - i / cols)))
    for q in rows:
        fr = np.maximum(fr, smooth(.024, .014, np.abs(v - q)))
    e = np.minimum(np.minimum(u, 1 - u), np.minimum(v, 1 - v))
    fr = np.maximum(fr, smooth(.03, .018, e))
    return np.clip(I, .05, None) * (1 - .93 * fr)


PACE = {'yihua': 5.0, 'minghua': 4.4, 'chongde': 4.4, 'international': 3.9, 'renwu': 4.7}      # 一個十六分音符幾格（義華就是 5）
PAD = 130                                                                                # 照片左右多留的寬度（畫面像素），種樹遮邊


class Campus:
    """key、縮放 S、只取原圖的 x 範圍 crop。frame(a) 回傳這一刻的線性影像（還沒去背）；a＝從點燈那一格起算的格數"""
    def __init__(self, key, S, crop=None, amb=1.0, seed=5, lead=15, pb=0):
        d = CAMPUSES[key]()
        pace = PACE[key]
        self.key, self.S, self.d, self.pace, self.lead = key, S, d, pace, lead
        lin = load(f"{IMG}/{d['img']}")
        sk = sky_mask(key)
        self.cx0 = cx0 = 0 if crop is None else crop[0]
        full = lin.shape[1]
        cx1 = full if crop is None else min(full, crop[1])
        for x0, y0, x1, y1 in d.get('clear', ()):
            sk[y0:y1, x0:x1] = 1
        lin, sk = lin[:, cx0:cx1], sk[:, cx0:cx1]
        ip = cv2.INTER_AREA if S < 1 else cv2.INTER_CUBIC
        lin = np.clip(cv2.resize(lin, None, fx=S, fy=S, interpolation=ip), 0, 1)
        if S > 1:                                                          # 放大的部分補一點銳利
            lin = np.clip(lin + (lin - gb(lin, 1.2)) * .5, 0, 1)
        self.sky = np.clip(cv2.resize(sk, (lin.shape[1], lin.shape[0]), interpolation=ip), 0, 1)
        pl, pr = PAD if cx0 == 0 else 0, PAD if cx1 == full else 0
        w0 = lin.shape[1]
        lin = cv2.copyMakeBorder(lin, 0, 0, pl, pr, cv2.BORDER_REPLICATE)
        self.sky = cv2.copyMakeBorder(self.sky, 0, 0, pl, pr, cv2.BORDER_CONSTANT, value=1.)
        if pb:                                                             # 直式：路面往下多接一段
            n = int(min(pb, lin.shape[0] - (d['base'] + 14) * S))
            road = lin[-n:]
            parts, y = [], 0
            while y < pb:
                road = road[::-1]
                parts.append(road)
                y += n
            lin = np.concatenate([lin] + parts)[:lin.shape[0] + pb]
            self.sky = cv2.copyMakeBorder(self.sky, 0, pb, 0, 0, cv2.BORDER_CONSTANT, value=0.)
        self.pl = pl
        cx0 = self.cx0 = cx0 - pl / S
        self.h, self.w = h, w = lin.shape[:2]
        U = 0.62 if key == 'yihua' else 1.0                                  # 手標的長度單位：義華那張原圖比較大
        k = lambda p: [((x - cx0) * S, y * S) for x, y in p]
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        L = lin @ np.array([.2126, .7152, .0722], np.float32)
        alb = lin * (np.power(np.maximum(gb(L, 60), .02), -.45) * .5)[..., None]
        gray = (alb @ np.array([.3, .5, .2], np.float32))[..., None]
        self.alb = alb = gray + (alb - gray) * .7
        up = smooth(h * .95, h * .1, yy)[..., None]
        self.base = alb * (AMB * (1 - up) + AMB_TOP * up) * .15 * amb
        # 照片左右邊緣：先柔柔地收掉，再種一叢樹蓋住接縫
        by, tr = int(d['base'] * S) - 6, np.zeros((h, w), np.float32)
        ex = np.ones((h, w), np.float32)
        for side in ([0] if pl else []) + ([1] if pr else []):
            e = d.get('edge', (60, 60))[side] * S
            X = xx - pl if side == 0 else (pl + w0) - xx
            if key == 'yihua' and side == 0:                                 # 義華左邊是隔壁的樓，柔柔淡進霧裡
                ex *= smooth(2, max(8, e), X)
            else:                                                          # 其他是樹：沿著葉子的形狀收邊，不要一條直的漸層
                q = X + (fbm(w, h, 64 * S, 91 + side, 5) - .5) * 2.4 * e
                leaf = smooth(e * .52 - 2.5, e * .52 + 2.5, q)
                road = smooth(4, e * 1.5 + 170 * S, X)                               # 路面：寬寬地融過去，看不出接縫
                t = smooth(by - 4, by + 10, yy)
                ex *= leaf * (1 - t) + road * t
            tw = int(pl + e + 30)
            c_, a_ = trees(tw, by, 40 + side + len(key), by, max(4, tw // 34), size=(34 * S / U * .9, 74 * S / U * .9), dark=1.0)
            x0 = 0 if side == 0 else w - tw
            m = a_[..., None]
            self.base[:by, x0:x0 + tw] = self.base[:by, x0:x0 + tw] * (1 - m) + c_
            alb[:by, x0:x0 + tw] = alb[:by, x0:x0 + tw] * (1 - m) + hexl('#1E4A36') * .5 * m
            tr[:by, x0:x0 + tw] = np.maximum(tr[:by, x0:x0 + tw], a_)
        self.sky = 1 - np.maximum((1 - self.sky) * ex, tr)
        n_, lab, st, _ = cv2.connectedComponentsWithStats((self.sky < .5).astype(np.uint8), connectivity=8)      # 沒有連著的碎葉清掉
        if n_ > 2:
            big = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))
            loose = cv2.dilate(((lab > 0) & (lab != big)).astype(np.uint8), np.ones((7, 7), np.uint8)) > 0
            self.sky[loose & (lab != big)] = 1
        # 樹葉與樹幹：擋在窗前的要留剪影
        srgb = l2s(lin)
        mx, mn = srgb.max(-1), srgb.min(-1)
        green = smooth(.02, .09, srgb[..., 1] - np.maximum(srgb[..., 0] * .96, srgb[..., 2])) * smooth(.12, .22, (mx - mn) / np.maximum(mx, .05))
        dark = smooth(.30, .16, mx)
        self.P, rr = [], np.random.default_rng(seed)
        self.t_win = []
        n = 192
        for i, W_ in enumerate(d['windows']):
            t = .75 * rr.random()
            tone = (WARM * (1 - t) + WARM2 * t) * (.86 + .3 * rr.random())
            fl = rr.random()
            q = np.float32(k(W_['q']))
            if q[:, 0].max() < 4 or q[:, 0].min() > w - 4:
                continue
            I = interior(seed * 100 + i, W_.get('cols', 2), W_.get('rows', (.34,)), W_.get('curtain', .5), W_.get('kind', 'class'))
            M = cv2.getPerspectiveTransform(np.float32([[0, 0], [n, 0], [n, n], [0, n]]), q)
            x0, y0 = np.maximum(np.floor(q.min(0)).astype(int) - 2, 0)
            x1, y1 = np.ceil(q.max(0)).astype(int) + 3
            x1, y1 = min(w, x1), min(h, y1)
            ss = 4
            Tm = np.float32([[ss, 0, -x0 * ss], [0, ss, -y0 * ss], [0, 0, 1]]) @ M
            size = (int(x1 - x0) * ss, int(y1 - y0) * ss)
            p = cv2.warpPerspective(I, Tm, size, flags=cv2.INTER_LINEAR)
            m = cv2.warpPerspective(np.ones_like(I), Tm, size, flags=cv2.INTER_LINEAR)
            if W_.get('mask') is not None:
                mm = np.zeros(size[::-1], np.float32)
                cv2.fillPoly(mm, [((np.array(k(W_['mask'])) - [x0, y0]) * ss).astype(np.int32)], 1.0, cv2.LINE_AA)
                m = m * mm
                p = p * (1 - .85 * (mm - cv2.erode(mm, np.ones((5, 5), np.uint8))))
            p = cv2.resize(p * m, (int(x1 - x0), int(y1 - y0)), interpolation=cv2.INTER_AREA)
            m = cv2.resize(m, (int(x1 - x0), int(y1 - y0)), interpolation=cv2.INTER_AREA)
            q_ = 1 - tr[y0:y1, x0:x1]
            p, m = p * q_, m * q_
            if W_.get('occ'):
                o = green[y0:y1, x0:x1] if W_['occ'] == 1 else np.maximum(green[y0:y1, x0:x1], dark[y0:y1, x0:x1])
                p, m = p * (1 - .93 * o), m * (1 - .9 * o)
            self.P.append((y0, y1, x0, x1, (p * W_.get('s', 1.))[..., None] * tone, m))
            self.t_win.append((lead + W_['step'] * pace, fl))
        # 走廊、拱廊、門廊：照亮裡面的牆，再加一盞吊燈
        self.C, self.t_cor = [], []
        for c in d['arcades']:
            q = np.array(k(c['poly']))
            if q[:, 0].max() < 4 or q[:, 0].min() > w - 4:
                continue
            bl = c.get('blur', 7 * U) * (S / (.62 if key == 'yihua' else .9))
            pad = int(bl * 3) + 3
            x0, y0 = np.maximum(np.floor(q.min(0)).astype(int) - pad, 0)
            x1, y1 = np.ceil(q.max(0)).astype(int) + pad
            x1, y1 = min(w, x1), min(h, y1)
            m = np.zeros((y1 - y0, x1 - x0), np.float32)
            cv2.fillPoly(m, [((q - [x0, y0]) * 16).round().astype(np.int32)], 1.0, cv2.LINE_AA, 4)
            m = cv2.GaussianBlur(m, (0, 0), bl)
            pat = alb[y0:y1, x0:x1] * (m * c['s'])[..., None] * WARM
            if c.get('lamp'):
                lx, ly = k([c['lamp']])[0]
                dx, dy = xx[y0:y1, x0:x1] - lx, yy[y0:y1, x0:x1] - ly
                rad = 20 * S
                pat = pat * (.55 + 1.5 * np.exp(-np.hypot(dx * .8, np.clip(dy, 0, None)) / (rad * 1.5)))[..., None]
                pat += (np.exp(-(np.hypot(dx, dy * 1.25) / (3.0 * S)) ** 2) * 2.6 + np.exp(-np.hypot(dx, dy) / (rad * .42)) * .30 * m)[..., None] * WARM2
            self.C.append((y0, y1, x0, x1, pat.astype(np.float32)))
            self.t_cor.append(lead + c['step'] * pace)
        self.up = np.zeros_like(lin)
        for cx, cy, ang, ln, wd, s in d['uplights']:
            (cx, cy), ln, wd = k([(cx, cy)])[0], ln * S, wd * S
            dx, dy = xx - cx, cy - yy
            t, o = dx * np.sin(ang) + dy * np.cos(ang), dx * np.cos(ang) - dy * np.sin(ang)
            tc = np.clip(t, 0, None)
            self.up += alb * (np.exp(-(o / (wd * (.4 + .6 * tc / ln))) ** 2) * np.exp(-tc / ln) * smooth(-14 * S, 20 * S, t) * s)[..., None] * WARM2
        self.lamps = np.zeros_like(lin)
        for cx, cy, rad, s in d['lamps']:
            (cx, cy) = k([(cx, cy)])[0]
            glow(self.lamps, cx, cy, rad * S, WARM2, s, 2.4)
        g = d['ground']
        self.ground = (g[0] * S, g[1] * S, g[2] * S, g[3] * S)
        self.S1 = S / (.62 if key == 'yihua' else .9)                        # 光暈半徑跟著縮放
        self.t_up = lead + d['up'] * pace

    def lit(self, a, i=None, hold=1.0):
        """點燈後第 a 格，每扇窗的亮度：亮起來的瞬間多一點，再沉到常亮；少數幾扇像日光燈閃一下"""
        out = []
        for j, (t, fl) in enumerate(self.t_win):
            e = a - t
            if e < 0:
                out.append(0.)
                continue
            v = ez_out(e / 7) * (1 + .45 * np.exp(-e / 5))
            if fl < .20 and 2 <= e < 4:
                v *= .45
            out.append(float(v * (1 + .012 * np.sin(a * .21 + j * 1.9)) * hold))
        return out

    def frame(self, a, hold=1.0, lit=None):
        h, w = self.h, self.w
        lit = self.lit(a) if lit is None else lit
        cor = [ez_out((a - t) / 9) * (1 + .35 * np.exp(-max(0, a - t) / 6)) if a > t else 0. for t in self.t_cor]
        up = ez_out((a - self.t_up) / 26)
        img = self.base.copy()
        if max(lit + cor + [up]) * hold <= 0:
            return img
        E, cover = np.zeros((h, w, 3), np.float32), np.zeros((h, w), np.float32)
        for v, (y0, y1, x0, x1, p, m) in zip(lit, self.P):
            v *= hold
            if v > 0:
                E[y0:y1, x0:x1] += p * v
                cover[y0:y1, x0:x1] = np.maximum(cover[y0:y1, x0:x1], m * min(1., v))
        src = E.copy()                                                    # 會往外照的光＝窗＋拱廊
        for v, (y0, y1, x0, x1, p) in zip(cor, self.C):
            v *= hold
            if v > 0:
                img[y0:y1, x0:x1] += p * v
                src[y0:y1, x0:x1] += p * v * .8
        s1 = self.S1
        lo = cv2.resize(src, (max(8, w // 4), max(8, h // 4)), interpolation=cv2.INTER_AREA)
        spill = gb(lo, 10 / 4 * s1) * .32 + gb(lo, 30 / 4 * s1) * .42 + gb(lo, 85 / 4 * s1) * .42 + gb(lo, 220 / 4 * s1) * .12
        img += self.alb * cv2.resize(spill, (w, h), interpolation=cv2.INTER_LINEAR) * 1.25 + self.up * (up * hold)
        g0, a0, a1, reach = self.ground
        col = src[int(a0):int(a1)].mean(0)[None]                               # 每一欄的窗光灑到地上，越遠越散
        rows = np.arange(int(g0), h)
        if len(rows):
            g = np.zeros((len(rows), w, 3), np.float32)
            for q in range(0, len(rows), 4):
                c = cv2.GaussianBlur(col, (0, 0), 7 + q * .30, borderType=cv2.BORDER_REFLECT)
                g[q:q + 4] = c[0]
            q = np.arange(len(rows), dtype=np.float32)
            g *= (np.exp(-q / reach) * smooth(-1, 18, q))[:, None, None]
            img[int(g0):] += self.alb[int(g0):] * gb(g, 2.5) * 2.9
        if self.d['wet']:                                                  # 地面有一點濕：亮著的窗在路面上拉出倒影
            y0, amt = self.d['wet'][0] * self.S, self.d['wet'][1]
            n = min(h - int(y0), int(y0))
            if n > 8:
                m = src[int(y0) - n:int(y0)][::-1]
                m = cv2.blur(cv2.resize(m, (w // 2, n // 2), interpolation=cv2.INTER_AREA), (5, max(3, int(34 * self.S))))
                m = cv2.resize(m, (w, n), interpolation=cv2.INTER_LINEAR)
                img[int(y0):int(y0) + n] += m * (smooth(0, 14, np.arange(n, dtype=np.float32)) * np.exp(-np.arange(n) / (190 * self.S)))[:, None, None] * amt * .30
        img = img * (1 - cover[..., None] * .96) + E * 1.75 + self.lamps * (up * hold)
        lo = cv2.resize(E, (w // 4, h // 4), interpolation=cv2.INTER_AREA)
        img += gb(E, 5 * s1) * .20 + cv2.resize(gb(lo, 5 * s1) * .12 + gb(lo, 75 / 4 * s1) * .075, (w, h), interpolation=cv2.INTER_LINEAR)
        return img
