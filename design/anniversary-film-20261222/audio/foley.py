"""第二版的音效：跟著畫面格數合成的光、空氣與開關聲，混在配樂底下（只補質感，不搶旋律）。全部用程式算，沒有外部素材。

時間直接讀畫面的程式（film/timeline.py、campus_data.py），畫面改了、聲音跟著改。
    python3 foley.py h|v     → output/anniversary-film/music/foley-v2-{h,v}.wav
"""
import os
import sys

import numpy as np
import soundfile as sf
from scipy import signal

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'film'))
import timeline as TL                                                       # noqa: E402
from campus import PACE                                                     # noqa: E402
from campus_data import CAMPUSES                                            # noqa: E402

OUT = os.path.abspath(os.path.join(HERE, '..', '..', '..', 'output', 'anniversary-film', 'music'))
SR, FPS, DUR = 48000, 30, 144.0
VERT = len(sys.argv) > 1 and sys.argv[1] == 'v'
rng = np.random.default_rng(1997)
N = int(DUR * SR)
OUTB = np.zeros((N, 2))
STAR = .22 if VERT else .32                                                  # 主星在畫面上的左右位置
WIDE = .55 if VERT else 1.
# D 大調五聲音階（配樂主要在 D 大調，這幾個音放哪個和弦上都不會打架）
PENTA = [587.33, 659.26, 739.99, 880.0, 987.77, 1174.66, 1318.51, 1479.98, 1760.0, 1975.53, 2349.32, 2637.02, 2959.96, 3520.0]


def s(f):
    return int(round(f / FPS * SR))


def db(x):
    return 10 ** (x / 20)


def norm(x):
    return x / (np.sqrt(np.mean(x ** 2)) + 1e-12)


def place(sig, start, pan0=0., pan1=None):
    """放進立體聲；給兩個 pan 就會移動"""
    a, b = max(0, start), min(N, start + len(sig))
    if b <= a:
        return
    x = sig[a - start:b - start]
    p = np.full(len(x), pan0) if pan1 is None else np.linspace(pan0, pan1, len(sig))[a - start:b - start]
    p = (np.clip(p * WIDE, -1, 1) + 1) * np.pi / 4
    OUTB[a:b, 0] += x * np.cos(p)
    OUTB[a:b, 1] += x * np.sin(p)


def noise(n, lo, hi, order=2):
    sos = signal.butter(order, [lo, min(hi, SR / 2 - 100)], btype='band', fs=SR, output='sos')
    return signal.sosfilt(sos, rng.standard_normal(n + 4000))[4000:]


def sweep(n, f0, f1, f2=None, kind='low', order=2):
    """截止頻率會滑的雜訊（f0→f1，或 f0→f1→f2）"""
    x, out, zi, blk = rng.standard_normal(n + 512), np.zeros(n), None, 256
    for i in range(0, n, blk):
        p = i / max(1, n - 1)
        fc = f0 * (f1 / f0) ** p if f2 is None else (f0 * (f1 / f0) ** (p * 2) if p < .5 else f1 * (f2 / f1) ** (p * 2 - 1))
        sos = signal.butter(order, min(fc, SR / 2 - 200), btype=kind, fs=SR, output='sos')
        if zi is None:
            zi = np.zeros((sos.shape[0], 2))
        y, zi = signal.sosfilt(sos, x[i:i + blk], zi=zi)
        m = min(blk, n - i)
        out[i:i + m] = y[:m]
    return out


def hump(n, peak=.5, p=1.5):
    """中間高兩頭低的音量；peak＝最大聲在哪裡"""
    t = np.linspace(0, 1, n)
    u = np.where(t < peak, t / peak * .5, .5 + (t - peak) / (1 - peak) * .5)
    return np.sin(np.pi * u) ** p


def bell(f, dur, bright=1.):
    n = int(dur * SR)
    t = np.arange(n) / SR
    o = np.zeros(n)
    for r, a, d in ((1., 1., 1.6), (2.76, .5 * bright, 1.), (5.4, .28 * bright, .55), (8.93, .14 * bright, .3)):
        o += a * np.sin(2 * np.pi * f * r * (1 + rng.uniform(-.002, .002)) * t + rng.uniform(0, 6.28)) * np.exp(-t / (d * dur / 3.2))
    return o * np.minimum(1, t / .004) * np.minimum(1, (dur - t) / .05)


def pluck(f, dur=.42):
    """開燈的一聲：很小的玻璃音，前面有一點點開關的觸感"""
    n = int(dur * SR)
    t = np.arange(n) / SR
    o = np.sin(2 * np.pi * f * t) * np.exp(-t / .11) + .35 * np.sin(2 * np.pi * f * 3.01 * t) * np.exp(-t / .035)
    k = min(n, int(.012 * SR))
    o[:k] += .5 * noise(k, 1800, 6000) * np.exp(-np.arange(k) / (.003 * SR))
    return o * np.minimum(1, t / .0015)


def glint(f, dur=.09):
    t = np.arange(int(dur * SR)) / SR
    return np.sin(2 * np.pi * f * t) * np.exp(-t / (dur / 4)) * np.minimum(1, t / .002)


def thump(f, dur=.6, d=.16):
    t = np.arange(int(dur * SR)) / SR
    return np.sin(2 * np.pi * (f * (1 + .5 * np.exp(-t / .03))) * t) * np.exp(-t / d) * np.minimum(1, t / .006)


def whoosh(f0, f1, a, b, level, p0, p1, peak=.55, mid=5200, end=600):
    n = s(f1) - s(f0)
    place(norm(sweep(n, a, mid, end)) * hump(n, peak, 1.5) * db(level), s(f0), p0, p1)


def crickets(f0, f1, level):
    """天亮前的蟲聲：兩隻，遠遠的"""
    n = s(f1) - s(f0)
    t = np.arange(n) / SR
    o = np.zeros(n)
    for fc, rate, per, ph, g in ((4350, 31, 1.62, .0, 1.), (4720, 27, 2.15, .8, .6)):
        gate = np.clip(np.sin(2 * np.pi * (t + ph) / per) * 4 - .6, 0, 1)
        o += g * np.sin(2 * np.pi * fc * t + .4 * np.sin(2 * np.pi * 5 * t)) * np.clip(np.sin(2 * np.pi * rate * t), 0, 1) ** 2 * gate
    fade = np.minimum(1, np.minimum(t / 1.6, (t[-1] - t) / 2.2))
    place(norm(o) * np.clip(fade, 0, 1) * db(level), s(f0), -.55, -.35)


def main():
    # ── 開場：夜裡的蟲聲；鏡頭從整圈星環推進到義華 ──
    crickets(8, 330, -50)
    n = s(312) - s(138)
    place(norm(sweep(n, 420, 3600)) * hump(n, .62, 1.6) * db(-41), s(138), -.2, STAR)
    for i in range(30):                                                          # 三十顆還沒亮的星，一顆一顆淡淡地閃
        place(norm(glint(rng.uniform(3600, 6800))) * db(-50), s(14 + i * 4.2), np.sin(i / 30 * 6.28) * .6)

    # ── 五所校園 ──
    base = {'yihua': 1567.98, 'minghua': 1760.0, 'chongde': 1479.98, 'international': 1975.53, 'renwu': 2349.32}
    for key, _, h in TL.KEYS:
        place(norm(bell(base[key], 3.2)) * db(-37), s(h), STAR)
        k = int(.9 * SR)
        place(norm(noise(k, 4000, 14000)) * np.exp(-np.arange(k) / (.18 * SR)) * db(-40), s(h), STAR)
        place(norm(thump(70)) * db(-42), s(h), 0)
        n = s(h + 26) - s(h + 4)                                                 # 光落到屋頂
        place(norm(sweep(n, 5200, 900)) * hump(n, .35, 1.4) * db(-42), s(h + 4), STAR)
        d = CAMPUSES[key]()
        steps = {}
        for w in list(d['windows']) + list(d['arcades']):                         # 每個十六分音符：這一刻有幾扇窗亮
            steps.setdefault(int(round(w['step'])), []).append(np.mean([p[0] for p in (w.get('q') or w['poly'])]))
        W = 2820 if key == 'yihua' else 1737
        for j, (st, xs) in enumerate(sorted(steps.items())):
            f = h + 15 + st * PACE[key]
            i = min(len(PENTA) - 1, 2 + int(st * .72)) if key != 'renwu' else min(len(PENTA) - 1, 1 + int(st * .72))
            place(norm(pluck(PENTA[i])) * db(-43 + min(3, len(xs) * .5)), s(f), (np.mean(xs) / W - .3) * 1.1)
    # ── 鏡頭移動 ──
    m = TL.MOVE
    whoosh(m['a'][0] + 6, m['a'][1] - 4, 500, 0, -34, -.1, .35, .48)
    for q in ('b', 'c'):                                                          # 從街坊前面滑過：一陣長的，加上一棟一棟擦過去的短風
        a, b = m[q]
        whoosh(a + 4, b, 480, 0, -34, .4, -.4, .5, mid=4600)
        for i in range(7):
            u = .24 + .52 * i / 6
            f = a + (b - a) * u
            n = int(.17 * SR)
            place(norm(sweep(n, 700, 3200, 500)) * hump(n, .5, 2.) * db(-40 - 5 * abs(u - .5)), s(f) - n // 2, .9, -.9)
    whoosh(m['w0'][0] + 2, m['w0'][1] + 8, 2600, 0, -36, .3, 0, .45, mid=5600, end=420)
    whoosh(m['w1'][0] - 2, m['w1'][1], 500, 0, -35, 0, .3, .6)
    whoosh(m['r'][0] + 4, m['r'][1], 420, 0, -34, 0, 0, .8, mid=6200, end=2600)

    # ── 一年一屆：星軌的氣流、孩子的燈升起來、變成星 ──
    n = s(1090) - s(948)
    t = np.arange(n) / SR
    air = norm(noise(n, 480, 3800)) * hump(n, .5, 1.) * db(-41)
    p = (np.clip(.7 * np.sin(2 * np.pi * .5 * t) * WIDE, -1, 1) + 1) * np.pi / 4
    OUTB[s(948):s(948) + n, 0] += air * np.cos(p)
    OUTB[s(948):s(948) + n, 1] += air * np.sin(p)
    for i in range(14):
        hit = 958 + 10 * i
        side = .6 if i % 2 == 0 else -.6
        a = hit - min(48, hit - 914)
        n = int(.62 * SR)
        place(norm(sweep(n, 500, 3800)) * hump(n, .35, 1.6) * db(-46), s(a), side * .6, side)
        place(norm(glint(PENTA[5 + i % 5] * 2, .16)) * db(-42), s(hit), 0)

    # ── 2022–2026、環合起來、城市的燈亮開 ──
    for i, hz in enumerate((1174.66, 1318.51, 1567.98, 1760.0, 1975.53)):
        place(norm(bell(hz, 1.4)) * db(-41 + i), s(1416 + 5 * i), -.4 + .2 * i)
    place(norm(bell(1174.66, 3.6)) * db(-39), s(1440), 0)
    place(norm(bell(2349.32, 2.4)) * db(-43), s(1440), 0)
    place(norm(thump(52, 1.4, .42)) * db(-34), s(1440), 0)
    for i in range(30):
        a = 2 * np.pi * i / 30
        place(norm(glint(3200 + 110 * i, .07)) * db(-46), s(1440 + i), .6 * np.sin(a))
    for _ in range(170):                                                          # 街燈一盞一盞往外亮：先密後疏
        f = 1442 + rng.gamma(2.2, 11.)
        if f < 1535:
            place(norm(glint(rng.uniform(2600, 7600), .06)) * db(-49 + rng.uniform(-3, 2)), s(f), rng.uniform(-.9, .9))
    n = s(1540) - s(1442)
    place(norm(sweep(n, 260, 1500, 320)) * hump(n, .28, 1.2) * db(-40), s(1442), 0)

    # ── 往明華的光裡落 ──
    n = s(1600) - s(1548)
    t = np.linspace(0, 1, n)
    place(norm(sweep(n, 320, 9500)) * t ** 2.4 * db(-30), s(1548), 0)
    fr = 220 * (2600 / 220) ** t
    place(norm(np.sin(2 * np.pi * np.cumsum(fr) / SR)) * t ** 3 * db(-47), s(1548), 0)
    n = int(2.2 * SR)
    place(norm(noise(n, 2200, 12000)) * np.exp(-np.arange(n) / (.42 * SR)) * np.minimum(1, np.arange(n) / 200) * db(-37), s(1600), 0)

    # ── 白天收、後台燈亮 ──
    n = s(2752) - s(2698)
    place(norm(sweep(n, 1800, 260, 900)) * hump(n, .45, 1.4) * db(-42), s(2698), 0)
    # ── 最大的一聲鈸：金色光點散開 ──
    for _ in range(80):
        f = 3201 + rng.gamma(1.6, 12.)
        if f < 3275:
            place(norm(glint(rng.uniform(3000, 8200), .07)) * db(-45), s(f), rng.uniform(-.9, .9))
    # ── 聚光燈的布幕拉開 ──
    whoosh(3364, 3400, 500, 0, -43, -.2, .2, .4, mid=2200, end=500)

    # ── 舞台燈關掉，光圈離開地面 ──
    place(norm(thump(46, 1.6, .5)) * db(-31), s(3520), 0)
    k = int(.05 * SR)
    place(norm(noise(k, 900, 5200)) * np.exp(-np.arange(k) / (.008 * SR)) * db(-33), s(3520), 0)      # 開關「喀」
    n = s(3606) - s(3524)
    place(norm(sweep(n, 300, 5200, 2400)) * hump(n, .66, 1.5) * db(-38), s(3524), 0)
    for i in range(30):
        place(norm(glint(2400 + 90 * i, .08)) * db(-46), s(3518 + i * .9), .6 * np.sin(i / 30 * 6.28))
    # ── 五所學校的星、月亮變圓 ──
    for i, pan in enumerate((0, .35, .5, -.5, -.45)):
        f = 3600 + 20 * i
        k = int(1.0 * SR)
        place(norm(noise(k, 4200, 13000)) * np.exp(-np.arange(k) / (.2 * SR)) * db(-42), s(f), pan)
        place(norm(thump(64, .5, .12)) * db(-43), s(f), pan * .4)
    # ── 校徽 ──
    for i in range(10):                                                           # 葉子一片一片
        k = int(.06 * SR)
        place(norm(noise(k, 2600, 9000)) * hump(k, .3, 1.5) * db(-45), s(3691 + i * 3), -.3 if i % 2 else .3)
    for i in range(6):
        place(norm(pluck(PENTA[6 + i], .3)) * db(-42), s(3705 + 3 * i), -.35 + .14 * i)
    place(norm(pluck(1174.66, .5)) * db(-39), s(3727), 0)
    place(norm(pluck(880., .5)) * db(-38), s(3734), -.1)
    place(norm(pluck(1108.73, .5)) * db(-39), s(3738), .1)
    whoosh(3740, 3757, 700, 0, -41, 0, 0, .4, mid=3000, end=900)
    whoosh(3757, 3784, 800, 0, -38, -.4, .45, .35, mid=5200, end=1200)
    for i in range(30):
        place(norm(glint(3000 + 120 * i, .09)) * db(-43), s(3760 + 1.15 * i), .6 * np.sin(i / 30 * 6.28))
    # ── 故事，還在繼續：下一圈的三顆 ──
    for i, f in enumerate((3924, 3936, 3948)):
        place(norm(bell(PENTA[8 + i], 1.6, .5)) * db(-45 - i), s(f), .15 + .12 * i)
    crickets(4060, 4290, -53)

    os.makedirs(OUT, exist_ok=True)
    p = f"{OUT}/foley-v2-{'v' if VERT else 'h'}.wav"
    sf.write(p, OUTB.astype(np.float32), SR, subtype='FLOAT')
    print(p, f'peak {20 * np.log10(np.abs(OUTB).max()):.1f} dBFS, rms {20 * np.log10(np.sqrt(np.mean(OUTB ** 2))):.1f}')


if __name__ == '__main__':
    main()
