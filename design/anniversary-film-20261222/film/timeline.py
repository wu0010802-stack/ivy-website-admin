"""第一、二幕的鏡頭與星環（第 0–1600 格）。

世界的規則：頭頂有一圈三十顆年份星，時間往前走＝整片天轉動，現在這一年永遠轉到圈的最上面。
五所學校各自掛在自己那一年的星星底下。2026 走完，環剛好轉滿一圈，回到 1997 那顆的位置：三十年。

  cur   現在轉到第幾年（0＝1997，可以是小數；30＝2027＝又回到 0）
  R     星環半徑（畫面像素）：校園段很大，只看得到頭頂一段弧；遠景縮小成整個圓
  top   環上最高那一點（現在這一年）在畫面上的位置
"""
import numpy as np

from lib import ez_in, ez_io, ez_out, lerp, prog, smooth

N = 1600
KEYS = [('yihua', 0, 320), ('minghua', 4, 640), ('chongde', 8, 800), ('international', 23, 1120), ('renwu', 24, 1280)]
HIT = {k: h for k, _, h in KEYS}
IDX = {k: i for k, i, _ in KEYS}
CAMP = {0, 4, 8, 23, 24}
MOVE = {'a': (556, 650), 'b': (734, 816), 'w0': (902, 954), 'w1': (1082, 1122), 'c': (1222, 1294), 'r': (1392, 1441)}

# 每一年的星在第幾格亮
LIT = {0: 320, 4: 640, 8: 800, 23: 1120, 24: 1280}
LIT.update({1: 590, 2: 603, 3: 616, 5: 764, 6: 775, 7: 786})
LIT.update({9 + i: 958 + 10 * i for i in range(14)})
LIT.update({25 + i: 1416 + 5 * i for i in range(5)})

L = {   # 版面：校園段的主星、環半徑；開場、遠景、合環時的環（圓心與半徑）
    'h': dict(top=(1262, 176), R=2400., intro=(960, 470, 336), wide=(960, 408, 300), map=(1280, 546, 494), side=2700, drop=980, homes=(1950, 760)),
    'v': dict(top=(826, 372), R=1900., intro=(540, 742, 392), wide=(540, 742, 396), map=(540, 1020, 432), side=2300, drop=1250, homes=(1105, 700))}


def cur(f):
    if f < 320:
        return -1.7 * (1 - ez_io(prog(f, -120, 316)))
    a, b = MOVE['a']
    if f < b:
        return 4 * ez_io(prog(f, a, b))
    a, b = MOVE['b']
    if f < 880:
        return 4 + 4 * ez_io(prog(f, a, b))
    if f < 958:                                                     # 慢慢加速到每半拍一年
        t = prog(f, 902, 958)
        return 8 + t ** 5.6
    if f < 1088:
        return 9 + (f - 958) / 10
    if f < 1200:                                                    # 2019 → 2020：先收住，再轉過去
        t = prog(f, 1088, 1126)
        return 22 + 1 * (1 - (1 - t) ** 3.8)
    a, b = MOVE['c']
    if f < 1380:
        return 23 + ez_io(prog(f, a, b))
    if f < 1416:
        return 24 + prog(f, 1392, 1416) ** 4.8
    return min(30., 25 + (f - 1416) / 5)


def _geo(f, L):
    """回傳 (topx, topy, R)"""
    tx, ty = L['top']
    R0 = L['R']

    def ring(c):
        return c[0], c[1] - c[2], c[2]

    def mix(a, b, t):
        return lerp(a[0], b[0], t), lerp(a[1], b[1], t), float(np.exp(lerp(np.log(a[2]), np.log(b[2]), t)))
    camp = (tx, ty, R0)
    if f < 316:
        return mix(ring(L['intro']), camp, ez_io(prog(f, 138, 312)))
    for m, d in (('a', 1.0), ('c', .35), ('b', .35)):
        a, b = MOVE[m]
        if a <= f < b:                                              # 抬頭：主星先往下移，再回到上緣
            t = prog(f, a, b)
            return tx, ty + (L['drop'] * .27 * d) * np.sin(np.pi * ez_io(t)) ** 2, R0
    a, b = MOVE['w0']
    if f >= a and f < 1082:
        return mix(camp, ring(L['wide']), ez_io(prog(f, a, b)))
    a, b = MOVE['w1']
    if f >= 1082 and f < 1200:
        return mix(ring(L['wide']), camp, ez_io(prog(f, a, b)))
    a, b = MOVE['r']
    if f >= a:
        return mix(camp, ring(L['map']), ez_io(prog(f, a - 4, b)))
    return camp


def geo(f, k):
    return _geo(f, L[k])


def ring_pos(i, f, k):
    """第 i 顆年份星在畫面上的位置"""
    x, y, R = geo(f, k)
    th = -np.pi / 2 + np.deg2rad(12 * (i - cur(f)))
    return x + R * np.cos(th), y + R + R * np.sin(th)


def buildings(f, k):
    """這一格畫面上有哪些校舍：(key, dx, dy, zoom, blurx, blury)；座標是相對於各校定位點的位移"""
    s, d = L[k]['side'], L[k]['drop']
    out = []

    def off(key, g):
        def at(q):
            return np.array(g(q), float)
        p, q = at(f), at(f - .5)
        out.append((key, p[0], p[1], p[2], abs(p[0] - q[0]), abs(p[1] - q[1])))
    a, b = MOVE['a']
    if 140 < f < a + 74:
        off('yihua', lambda q: (0, d * (1 - ez_io(prog(q, 150, 312))) + d * 1.08 * ez_in(prog(q, a, a + 50), 2.4), 1 + .045 * prog(q, 300, 590) ** .9))
    if a + 45 < f < 820:
        x = lambda q: -s * ez_io(prog(q, *MOVE['b']))
        off('minghua', lambda q: (x(q), d * 1.08 * (1 - ez_out(prog(q, a + 45, b + 6), 2.6)), 1 + .035 * prog(q, 640, 760)))
    if 732 < f < 1116:
        x = lambda q: s * (1 - ez_io(prog(q, *MOVE['b'])))
        off('chongde', lambda q: (x(q), d * .75 * ez_in(prog(q, 1082, 1112), 2.0), 1 + .035 * prog(q, 800, 902)))
    if 1096 < f < 1298:
        x = lambda q: -s * ez_io(prog(q, *MOVE['c']))
        off('international', lambda q: (x(q), d * 1.02 * (1 - ez_out(prog(q, 1100, 1142), 3)), 1 + .035 * prog(q, 1120, 1240)))
    if 1220 < f < 1436:
        x = lambda q: s * (1 - ez_io(prog(q, *MOVE['c'])))
        off('renwu', lambda q: (x(q), d * 1.05 * ez_in(prog(q, 1392, 1434), 2.5), 1 + .04 * prog(q, 1280, 1400)))
    return out


def far(f):
    """崇德那棟縮到遠景位置的程度（退場時留在遠景的大小）"""
    return ez_io(prog(f, *MOVE['w0'])) if f < 1200 else 0.


def wide(f):
    """0＝校園近景的版面，1＝崇德遠景（整個星環在頭頂）"""
    return ez_io(prog(f, *MOVE['w0'])) * (1 - ez_io(prog(f, *MOVE['w1'])))


_M = {}


def sky_matrix(k):
    """每半格一個矩陣：星空圖 → 畫面。每一步都是「繞著當下的環心轉」＋一點點位移與縮放，整條累積起來"""
    if k in _M:
        return _M[k]
    n = (N + 4) * 2
    M = np.zeros((n, 2, 3))
    A = np.array([[1, 0, 0], [0, 1, 0], [0, 0, 1]], float)
    px, py, pR = geo(0, k)
    pc = cur(0)
    for j in range(n):
        f = j / 2
        x, y, R = geo(f, k)
        c = cur(f)
        th = -np.deg2rad(12 * (c - pc)) - np.deg2rad(.0045)          # 時間往前，天逆時針轉；靜止時也很慢地在動
        cx, cy = x, y + R
        co, si = np.cos(th), np.sin(th)
        T = np.array([[co, -si, cx - co * cx + si * cy], [si, co, cy - si * cx - co * cy], [0, 0, 1]])
        z = float((R / pR) ** .10)
        Z = np.array([[z, 0, x * (1 - z)], [0, z, y * (1 - z)], [0, 0, 1]])
        D = np.array([[1, 0, (x - px) * .55], [0, 1, (y - py) * .55], [0, 0, 1]])
        A = D @ Z @ T @ A
        M[j] = A[:2]
        px, py, pR, pc = x, y, R, c
    _M[k] = M
    return M


def shutter(f, k, n):
    """曝光期間（半格，180 度快門）的 n 個矩陣，最後一個是現在"""
    M = sky_matrix(k)
    a, b = M[max(0, int(round(f * 2)) - 1)], M[int(round(f * 2))]
    return [a + (b - a) * (i / max(1, n - 1)) for i in range(n)] if n > 1 else [b]


if __name__ == '__main__':
    for f in (0, 150, 300, 320, 590, 603, 616, 640, 700, 765, 775, 800, 860, 940, 958, 1000, 1088, 1120, 1200, 1280, 1300, 1400, 1416, 1440):
        print(f, round(cur(f), 2), [round(v) for v in geo(f, 'h')], [(b[0], *[round(float(v), 2) for v in b[1:]]) for b in buildings(f, 'h')])
