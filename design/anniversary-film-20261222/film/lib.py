"""共用工具：線性光運算、雜訊、模糊、光點、輸出。全片的光都在線性空間相加，最後才壓成螢幕亮度。"""
import cv2
import numpy as np


class Fmt:
    """橫式 1920×1080／直式 1080×1920。版面數字都放在各幕自己的表裡，這裡只有尺寸"""
    def __init__(self, vert):
        self.v = bool(vert)
        self.W, self.H = (1080, 1920) if vert else (1920, 1080)
        self.k = 'v' if vert else 'h'
        yy, xx = np.mgrid[0:self.H, 0:self.W].astype(np.float32)
        self.xx, self.yy = xx, yy


def s2l(x):
    x = np.asarray(x, np.float32)
    return np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4).astype(np.float32)


def l2s(x):
    """線性 → sRGB（cv2.pow 有向量化，比 np.power 快很多）"""
    x = np.clip(x, 0, 1).astype(np.float32)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * cv2.pow(x, 1 / 2.4).reshape(x.shape) - 0.055)


def hexl(h):
    h = h.lstrip('#')
    return s2l(np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], np.float32))


def load(p):
    im = cv2.cvtColor(cv2.imread(p), cv2.COLOR_BGR2RGB)
    return s2l(im.astype(np.float32) / 255)


def gb(x, s):
    """高斯模糊；大半徑先縮小再模糊再放大"""
    if s < 5:
        return cv2.GaussianBlur(x, (0, 0), s)
    k = max(2, int(s / 2.6))
    h, w = x.shape[:2]
    y = cv2.resize(x, (max(4, round(w / k)), max(4, round(h / k))), interpolation=cv2.INTER_AREA)
    y = cv2.GaussianBlur(y, (0, 0), s / k)
    return cv2.resize(y, (w, h), interpolation=cv2.INTER_CUBIC if k < 12 else cv2.INTER_LINEAR)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# 緩動
def clamp(x, a=0., b=1.):
    return a if x < a else b if x > b else x


def prog(f, a, b):
    return clamp((f - a) / (b - a))


def ez_out(t, p=3):
    return 1 - (1 - clamp(t)) ** p


def ez_in(t, p=3):
    return clamp(t) ** p


def ez_io(t):
    t = clamp(t)
    return t * t * t * (t * (6 * t - 15) + 10)


def lerp(a, b, t):
    return a + (b - a) * t


def fbm(w, h, scale, seed, oct=6, gain=.52):
    r = np.random.default_rng(seed)
    out = np.zeros((h, w), np.float32)
    amp, tot, s = 1, 0, scale
    for _ in range(oct):
        gw, gh = int(w / s) + 4, int(h / s) + 4
        g = r.random((gh, gw)).astype(np.float32)
        ox, oy = r.random(2) * s
        m = np.float32([[1 / s, 0, ox / s + .5], [0, 1 / s, oy / s + .5]])
        out += amp * cv2.warpAffine(g, m, (w, h), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REFLECT)
        tot += amp
        amp *= gain
        s /= 2.03
    return out / tot


def fbm_tile(n, cells, seed, oct=6, gain=.52):
    """可以無縫重複的雜訊（n×n），cells＝最粗一層的格數"""
    r = np.random.default_rng(seed)
    out = np.zeros((n, n), np.float32)
    amp, tot, c = 1, 0, cells
    for _ in range(oct):
        if c > n // 2:
            break
        g = np.pad(r.random((c, c)).astype(np.float32), 2, mode='wrap')
        s = c / n
        m = np.float32([[s, 0, 2], [0, s, 2]])
        out += amp * cv2.warpAffine(g, m, (n, n), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REFLECT)
        tot += amp
        amp *= gain
        c *= 2
    return out / tot


def warp(x, dx, dy, border=cv2.BORDER_REFLECT):
    h, w = x.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    if border == cv2.BORDER_WRAP:
        return cv2.remap(x, np.mod(xx + dx, w), np.mod(yy + dy, h), cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)
    return cv2.remap(x, xx + dx, yy + dy, cv2.INTER_CUBIC, borderMode=border)


def tonemap(x):
    """亮部柔和收到 1（保留暖色），暗部不動"""
    k = .72
    m = cv2.max(cv2.max(x[..., 0], x[..., 1]), x[..., 2])
    hot = m > k
    if not hot.any():
        return x
    y = x.copy()
    q, mh = x[hot], m[hot]
    mm = k + (1 - k) * (1 - np.exp(-(mh - k) / ((1 - k) * 1.35)))
    q = q * (mm / mh)[:, None]
    over = (np.clip((mh - 1.2) / 6, 0, 1) * .75)[:, None]
    y[hot] = q + (mm[:, None] - q) * over
    return y


_noise = None


def to8(x, seed=1, grain=.005, tone=True):
    """線性光 → 8 位元 sRGB，加一點底片顆粒與抖色（不然夜空會有色帶）"""
    global _noise
    s = l2s(tonemap(x) if tone else x)
    h, w = s.shape[:2]
    if _noise is None or _noise[0].shape[0] < h + 64 or _noise[0].shape[1] < w + 64:
        r = np.random.default_rng(5)
        a = cv2.GaussianBlur(r.normal(0, 1, (2048, 2048)).astype(np.float32), (0, 0), .7)
        b = (r.random((2048, 2048, 3)).astype(np.float32) - .5) / 255
        _noise = (a, b)
    r = np.random.default_rng(seed)
    ox, oy, ux, uy = r.integers(0, 2048 - w), r.integers(0, 2048 - h), r.integers(0, 2048 - w), r.integers(0, 2048 - h)
    n = _noise[0][oy:oy + h, ox:ox + w, None]
    if r.random() < .5:
        n = n[:, ::-1]
    s = s + n * (1.55 * grain) * (1 - .5 * s) + _noise[1][uy:uy + h, ux:ux + w]
    return (np.clip(s, 0, 1) * 255 + .5).astype(np.uint8)


def save(x, p, q=94, seed=1, grain=.005):
    im = x if x.dtype == np.uint8 else to8(x, seed, grain)
    cv2.imwrite(p, cv2.cvtColor(im, cv2.COLOR_RGB2BGR), [1, q] if p.endswith('jpg') else [cv2.IMWRITE_PNG_COMPRESSION, 1])


def _win(img, x, y, hx, hy):
    h, w = img.shape[:2]
    x0, x1, y0, y1 = max(0, int(x - hx)), min(w, int(x + hx) + 2), max(0, int(y - hy)), min(h, int(y + hy) + 2)
    if x0 >= x1 or y0 >= y1:
        return None
    return slice(y0, y1), slice(x0, x1), np.arange(x0, x1, dtype=np.float32)[None] - np.float32(x), np.arange(y0, y1, dtype=np.float32)[:, None] - np.float32(y)


def glow(img, x, y, r, c, a=1.0, p=2.0):
    q = _win(img, x, y, r * 6, r * 6)
    if q:
        ys, xs, dx, dy = q
        d = np.hypot(dx, dy) / r
        img[ys, xs] += (a / (1 + d ** p * 6) * np.clip(1 - d / 6, 0, 1))[..., None] * np.asarray(c, np.float32)


def star(img, x, y, r, c=(1, .86, .62), a=1.0, streak=260, spike=1.0, core=1.0):
    """主星：核心＋十字芒＋水平寬銀幕光。每個部分只算看得到的範圍；外圈的光暈在邊界前就收到 0，不會看到圓盤"""
    if a <= 0:
        return
    c = np.asarray(c, np.float32)
    col = c * .55 + .45
    reach = r * (46 if a > .3 else 26)
    q = _win(img, x, y, reach, reach)
    if q:
        ys, xs, dx, dy = q
        d = np.hypot(dx, dy)
        near = np.exp(-(d / r) ** 2) * 9 * core + np.exp(-d / (r * 2.2)) * 1.3
        if spike > 0:
            u, v = (dx + dy) / 1.4142, (dx - dy) / 1.4142
            near += (np.exp(-np.abs(u) / (r * 2.4 * spike)) * np.exp(-(v / (r * .12)) ** 2) + np.exp(-np.abs(v) / (r * 2.4 * spike)) * np.exp(-(u / (r * .12)) ** 2)) * .8
        far = np.exp(-d / (r * 8)) * .17 * np.clip(1 - d / reach, 0, 1) ** 2
        img[ys, xs] += (a * near)[..., None] * col + (a * far)[..., None] * (c * .8 + .2)
    if streak > 0:
        q = _win(img, x, y, streak * 7, r * .15 * 4 + 2)
        if q:
            ys, xs, dx, dy = q
            img[ys, xs] += (a * np.exp(-(np.abs(dx) / streak) ** .8 * 1.6) * np.exp(-(dy / (r * .15)) ** 2) * 1.7)[..., None] * col
        q = _win(img, x, y, streak * 3.2, r * 5.5)
        if q:
            ys, xs, dx, dy = q
            img[ys, xs] += (a * np.exp(-np.abs(dx) / (streak * .5)) * np.exp(-np.abs(dy) / (r * .9)) * .09)[..., None] * col
    if spike > 0:
        q = _win(img, x, y, r * .14 * 4 + 2, r * 7 * spike * 7)
        if q:
            ys, xs, dx, dy = q
            img[ys, xs] += (a * np.exp(-np.abs(dy) / (r * 7 * spike)) * np.exp(-(dx / (r * .14)) ** 2) * 1.6)[..., None] * col


def splat(shape, x, y, c):
    """把一堆光點用雙線性攤到像素上。c：n×3 的能量"""
    h, w = shape
    ix, iy = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
    k = (ix >= 0) & (iy >= 0) & (ix < w - 1) & (iy < h - 1)
    ix, iy, fx, fy, c = ix[k], iy[k], (x[k] - ix[k]).astype(np.float32), (y[k] - iy[k]).astype(np.float32), c[k]
    out = np.zeros((h * w, 3), np.float32)
    idx = np.concatenate([iy * w + ix, iy * w + ix + 1, (iy + 1) * w + ix, (iy + 1) * w + ix + 1])
    wt = np.concatenate([(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy])
    for ch in range(3):
        out[:, ch] = np.bincount(idx, weights=wt * np.tile(c[:, ch], 4), minlength=h * w)
    return out.reshape(h, w, 3)


def polyline(shape, pts, w=1, closed=False):
    lay = np.zeros(shape, np.float32)
    cv2.polylines(lay, [(np.asarray(pts, np.float64) * 16).round().astype(np.int32)], closed, 1.0, max(1, int(round(w))), cv2.LINE_AA, 4)
    return lay
