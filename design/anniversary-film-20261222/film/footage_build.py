"""把兩支原片做成第三、四幕要用的影格：抽來源格 → 清掉燒入字幕 → 裁框 → 縮到輸出大小 → 補幀做慢動作。

    python3 footage_build.py h|v [鏡頭 id ...]

輸出 output/anniversary-film/v2/shots-{h,v}/<id>/0001.jpg …（橫 2112×1188、直 1188×2112，比成片大 1.1 倍留給慢推）。

清字幕：字幕是固定位置的白字。明華那支有一層右下的柔陰影，
陰影和淡入淡出中的半透明字都可以直接反算回原本的畫面；只有完全蓋住的筆畫才交給 LaMa 補（ONNX，本機 CPU；孩子的畫面不離開這台機器）。
（原本連陰影一起塗掉重畫，2026-12-22 發現手臂上會留下一塊一塊的灰印，改成反算。）
"""
import json
import os
import shutil
import subprocess
import sys

import cv2
import numpy as np

import edl

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', '..', 'output', 'anniversary-film')
SRC = {'mh': f'{OUT}/src/minghua.mp4', 'gr': f'{OUT}/src/graduation.mp4'}
BAND = {'mh': [(.578, .634, .17, .83)], 'gr': [(.118, .250, .06, .94)]}   # 字幕帶（佔來源寬高）
CREST = {'mh': (.0169, .1133, .8157, .9718), 'gr': (.026, .128, .035, .215)}                              # 角落的校徽
NT = int(os.environ.get('THREADS', '2'))
cv2.setNumThreads(NT)
_lama = None


def lama(img, mask):
    global _lama
    if _lama is None:
        import onnxruntime as ort
        so = ort.SessionOptions(); so.intra_op_num_threads = NT; so.log_severity_level = 3
        _lama = ort.InferenceSession(f'{OUT}/lama/lama_fp32.onnx', so, providers=['CPUExecutionProvider'])
    r = _lama.run(None, {'image': (img.transpose(2, 0, 1)[None] / 255.).astype(np.float32), 'mask': (mask > 0).astype(np.float32)[None, None]})[0][0]
    return np.clip(r.transpose(1, 2, 0), 0, 255)


def mix(orig, new, m):
    a = (m > 0).astype(np.float32)
    a = np.maximum(cv2.GaussianBlur(a, (0, 0), 2.0), a)[..., None]
    return np.clip(orig * (1 - a) + new * a + .5, 0, 255).astype(np.uint8)


def crest_mask():
    """明華原片右上角的校徽：固定不動，拿十格不同的畫面疊起來看，不變的地方就是它（只遮圖案本身，花邊之間的底留著）"""
    p = f'{OUT}/v2/cache/mh-crest.npy'
    if not os.path.exists(p):
        a, b, c, d = CREST['mh']
        x, y, w, h = (int(q) // 2 * 2 for q in (c * edl.SW - 40, 0, (d - c) * edl.SW + 90, b * edl.SH + 60))      # ffmpeg 裁切要偶數
        fr = [np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-ss', str(t), '-i', SRC['mh'], '-frames:v', '1', '-vf', f'crop={w}:{h}:{x}:{y}', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True, check=True).stdout, np.uint8).reshape(h, w, 3) for t in (.6, 8.5, 14.8, 18.5, 25.8, 28.5, 36.2, 39.2, 41., 41.6)]
        q = cv2.morphologyEx((np.stack(fr).astype(np.float32).std(0).mean(-1) < 14).astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        n, lab, st, _ = cv2.connectedComponentsWithStats(cv2.dilate(q, np.ones((15, 15), np.uint8)))
        m = np.zeros((edl.SH, edl.SW), np.uint8)
        m[y:y + h, x:x + w] = np.isin(lab, [i for i in range(1, n) if st[i, 4] > 900]) * np.uint8(255)
        np.save(p, m)
    return np.load(p)


def fill(im, m):
    """把遮罩蓋到的範圍補起來。模型固定吃 512×512、一次要兩三秒，字幕帶又寬又扁，
    所以把帶子切成左右兩段、上下疊成一張去補（每段 512×256），一格只跑一次。只動遮罩裡的像素"""
    ys, xs = np.where(m > 0)
    if len(xs) == 0:
        return im
    H, W = m.shape
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    if x1 - x0 < 2.2 * (y1 - y0):                                                # 接近方形的（校徽）：整塊看，四周多留一點
        q = int(min(max(x1 - x0, y1 - y0) * 2.1, H, W))
        X, Y = int(np.clip((x0 + x1 - q) // 2, 0, W - q)), int(np.clip((y0 + y1 - q) // 2, 0, H - q))
        a = cv2.resize(im[Y:Y + q, X:X + q].astype(np.float32), (512, 512), interpolation=cv2.INTER_AREA)
        b = (cv2.resize(m[Y:Y + q, X:X + q], (512, 512), interpolation=cv2.INTER_AREA) > 12).astype(np.uint8)
        out = im.copy()
        out[Y:Y + q, X:X + q] = mix(im[Y:Y + q, X:X + q], cv2.resize(lama(a, b), (q, q), interpolation=cv2.INTER_CUBIC), m[Y:Y + q, X:X + q])
        return out
    half = max((x1 - x0) / 2 + 60, (y1 - y0) * 2 + 120, 256); half = int(min(half, W)); tall = int(min(half // 2, H))
    mid = (x0 + x1) // 2; cy = (y0 + y1) // 2; Y = int(np.clip(cy - tall // 2, 0, H - tall))
    Xs = [int(np.clip(mid - half + 30, 0, W - half)), int(np.clip(mid - 30, 0, W - half))]
    img, msk = np.zeros((512, 512, 3), np.float32), np.zeros((512, 512), np.uint8)
    for k, X in enumerate(Xs):
        a = cv2.resize(im[Y:Y + tall, X:X + half].astype(np.float32), (512, 256), interpolation=cv2.INTER_AREA)
        b = (cv2.resize(m[Y:Y + tall, X:X + half], (512, 256), interpolation=cv2.INTER_AREA) > 12).astype(np.uint8)
        if k:
            a, b = a[::-1], b[::-1]                       # 第二段上下翻，接縫兩邊才接得起來
        img[k * 256:k * 256 + 256] = a; msk[k * 256:k * 256 + 256] = b
    r = lama(img, msk)
    new = im.astype(np.float32)
    for k, X in enumerate(Xs):
        p = r[k * 256:k * 256 + 256]
        p = cv2.resize(p[::-1] if k else p, (half, tall), interpolation=cv2.INTER_CUBIC)
        xx = np.arange(X, X + half)
        w = (1. if k == 0 else np.clip((xx - mid + 24) / 48., 0, 1).astype(np.float32))                # 兩段在中間 48 像素內接起來
        w = np.broadcast_to(np.asarray(w, np.float32), (half,))[None, :, None]
        new[Y:Y + tall, X:X + half] = new[Y:Y + tall, X:X + half] * (1 - w) + p * w
    y0_, y1_ = max(0, y0 - 12), min(H, y1 + 12)
    out = im.copy()
    out[y0_:y1_] = mix(im[y0_:y1_], new[y0_:y1_], m[y0_:y1_])
    return out


LUM = np.array([.299, .587, .114], np.float32)
CHROMA = 5.5                                                                 # 顏色被沖淡的範圍（像素）
INK = 241.                                                                   # 字的亮度
# 陰影的濃淡：用十二句字幕、兩百多格畫面回歸出來的（右下 11、10 像素的幾層模糊＋字周圍的一圈），解釋 82% 的變異
COEF = [-.006, -.658, -.300, -.083, -.068, .147, -.133]


def shadow_basis(m):
    h, w = m.shape
    sm = cv2.warpAffine(m, np.float32([[1, 0, 11], [0, 1, 10]]), (w, h))
    return [cv2.GaussianBlur(sm, (0, 0), q) for q in (4, 8, 14)] + [cv2.GaussianBlur(m, (0, 0), q) for q in (4, 8, 14, 22)]


_sub = None


def unsub(fr, box, f0, strength=1.):
    """明華的字幕：陰影與半透明的部分反算回去（字形和每一格的濃度由 sub_lib.py 量好）。回傳 (影格, 還要補的筆畫遮罩)"""
    global _sub
    from sub_lib import CACHE, HH, Y0
    if _sub is None:
        _sub = np.load(f'{CACHE}/mh-pat.npy'), np.load(f'{CACHE}/mh-alpha.npy')
    pats, alpha = _sub
    x, y, cw, ch = box
    masks = [np.zeros((ch, cw), np.uint8) for _ in fr]
    a, b, c, d = max(0, Y0 - y), min(ch, Y0 + HH - y), 0, cw                       # 這個框裡看得到的字幕帶
    if b - a < 60:
        return fr, masks
    P = pats[:, a + y - Y0:b + y - Y0, x:x + cw]
    SH = {}

    def shade(k):
        if k not in SH:
            SH[k] = 1 - np.exp(strength * sum(c_ * b_ for c_, b_ in zip(COEF, shadow_basis(pats[k]))))[a + y - Y0:b + y - Y0, x:x + cw]
        return SH[k]

    def undo(z, al):
        """字幕圖層（字＋陰影）以濃度 v 疊在畫面上：I ＝ v·m·白 ＋ 原畫面 ×（1 − v·(m＋s−m·s)）。照這個式子反過來算。
        亮度和顏色分開：影片壓縮時顏色的解析度低，白字和陰影會把旁邊的顏色沖淡，所以顏色要除以「糊過的」係數"""
        m_ = np.zeros(z.shape[:2], np.float32)
        L = z @ LUM
        C = z - L[..., None]
        for k, v in al.items():
            m, sh = P[k], shade(k)
            am = np.minimum(m * v, .62)
            L = (L - am * INK) / np.maximum(1 - am - v * sh * (1 - m), .22)
            C = C / np.maximum(cv2.GaussianBlur(1 - v * (m + sh - m * sh), (0, 0), CHROMA), .16)[..., None]
            m_ = np.maximum(m_, m * v)
        L = np.clip(L, 0, 255)
        return np.clip(L[..., None] + C, 0, 255), m_
    out = []
    for i in range(len(fr)):
        f, fr[i] = fr[i], None                                                     # 用過就放掉，省記憶體
        al = {k: float(v) for k, v in enumerate(alpha[f0 + i]) if v > 0}
        if not al:
            out.append(f)
            continue
        z = f[a:b, c:d].astype(np.float32)
        for k in [k for k, v in al.items() if v < 1]:                                # 淡入淡出：濃度再微調到「看不出字」為止
            edge = np.where((P[k] > .02) | (cv2.dilate(P[k], np.ones((9, 9), np.uint8)) > .02))
            y0, y1, x0, x1 = edge[0].min(), edge[0].max() + 1, edge[1].min(), edge[1].max() + 1
            oth = [P[j] for j in al if j != k]                                            # 和另一句重疊的筆畫不算
            free = cv2.dilate((np.max(oth, 0) > .02).astype(np.uint8), np.ones((9, 9), np.uint8)) == 0 if oth else np.ones(P[k].shape, bool)
            inside = ((cv2.erode((P[k] > .85).astype(np.uint8), np.ones((3, 3), np.uint8)) > 0) & free)[y0:y1, x0:x1].astype(np.float32)
            ring = ((P[k] < .02) & free & (cv2.dilate(P[k], np.ones((15, 15), np.uint8)) > .3))[y0:y1, x0:x1].astype(np.float32)
            wi, wr = cv2.GaussianBlur(inside, (0, 0), 9), cv2.GaussianBlur(ring, (0, 0), 9)
            sel = (wi > .03) & (wr > .03)
            best = (1e9, al[k])
            for v in np.arange(max(.02, al[k] - .30), min(.99, al[k] + .10), .02):
                g, m = undo(z, {**al, k: float(v)})
                L = g.mean(-1)[y0:y1, x0:x1]
                e = cv2.GaussianBlur(L * inside, (0, 0), 9)[sel] / wi[sel] - cv2.GaussianBlur(L * ring, (0, 0), 9)[sel] / wr[sel]
                q = float(np.mean(np.minimum(np.abs(e), 40)))
                if q < best[0]:
                    best = (q, float(v))
            al[k] = best[1]
        g, m = undo(z, al)
        near = (m > .50).astype(np.uint8)
        o = f.copy()
        o[a:b, c:d] = (g + .5).astype(np.uint8)
        # 筆畫旁邊 9 像素以內，顏色被白字暈染（壓縮時顏色的解析度低），一起補掉；更外圈反算得很準，留著
        masks[i][a:b, c:d] = cv2.dilate(near, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (19, 19))) * np.uint8(255)
        out.append(o)
    return out, masks


def clean_sequence(fr, mk, step):
    """整段清字幕：每 step 格跑一次模型，中間的格子用光流從前後兩張補好的搬過來（比較快，也不會一格一格閃）。
    算光流之前先用便宜的 inpaint 把字蓋掉，不然固定不動的字會把光流釘住"""
    n = len(fr); rows = np.where(np.max([m.max(1) for m in mk], 0) > 0)[0]
    if len(rows) == 0:
        return fr
    H, W = mk[0].shape; y0, y1 = max(0, rows[0] - 240), min(H, rows[-1] + 240)
    keys = sorted(set(list(range(0, n, step)) + [n - 1])); done = {k: fill(fr[k], mk[k]) for k in keys}; out = []
    def small(i):
        g = cv2.resize(fr[i][y0:y1], None, fx=.4, fy=.4, interpolation=cv2.INTER_AREA); m = (cv2.resize(mk[i][y0:y1], (g.shape[1], g.shape[0]), interpolation=cv2.INTER_AREA) > 8).astype(np.uint8)
        return cv2.cvtColor(cv2.inpaint(g, m, 3, cv2.INPAINT_TELEA), cv2.COLOR_RGB2GRAY)
    sm = [small(i) for i in range(n)]; dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    yy, xx = np.mgrid[0:y1 - y0, 0:W].astype(np.float32)
    redo = 0
    for i in range(n):
        if i in done:
            out.append(done[i]); fr[i] = None; continue
        a = max(k for k in keys if k < i); b = min(k for k in keys if k > i); acc = 0
        for k, w in ((a, (b - i) / (b - a)), (b, (i - a) / (b - a))):
            fl = cv2.resize(cv2.GaussianBlur(dis.calc(sm[i], sm[k], None), (0, 0), 3), (W, y1 - y0), interpolation=cv2.INTER_LINEAR) / .4
            acc = acc + w * cv2.remap(done[k][y0:y1], xx + fl[..., 0], yy + fl[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
        m = mk[i][y0:y1]
        ring = (cv2.dilate(m, np.ones((17, 17), np.uint8)) > 0) & (m == 0)                    # 搬得準不準：看遮罩外圈和這一格本來的畫面差多少
        off = np.abs(acc[ring] - fr[i][y0:y1][ring]).mean(-1)
        if len(off) and (off > 20).mean() > .03:                                            # 動得太快、跟不上：這一格自己補
            out.append(fill(fr[i], mk[i])); fr[i] = None; redo += 1
            continue
        o = fr[i].copy(); o[y0:y1] = mix(fr[i][y0:y1], acc, m); out.append(o); fr[i] = None
    if redo:
        print('   光流跟不上、單獨補的格數', redo, '/', n, flush=True)
    return out


def text_masks(frames, src, box):
    """每一格的字幕遮罩（裁框後的座標）"""
    x, y, cw, ch = box; h, w = frames[0].shape[:2]
    masks = [np.zeros((h, w), np.uint8) for _ in frames]
    for by0, by1, bx0, bx1 in BAND[src]:
        a, b, c, d = int(by0 * edl.SH) - y, int(by1 * edl.SH) - y, int(bx0 * edl.SW) - x, int(bx1 * edl.SW) - x
        a, b, c, d = max(0, a), min(h, b), max(0, c), min(w, d)
        if b - a < 20 or d - c < 20:
            continue
        ind = []
        ker = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (31, 31))
        for f in frames:
            g = f[a:b, c:d]; mx = g.max(-1); mn = g.min(-1); op = cv2.morphologyEx(mx, cv2.MORPH_OPEN, ker)
            ind.append(((mn > 196) & (mx.astype(int) - mn < 34) & (mx.astype(int) - op > 14)).astype(np.float32))
        ind = np.stack(ind); tot = ind.mean(0) > .30
        for i in range(len(frames)):
            lo, hi = max(0, i - 9), min(len(frames), i + 10)
            t = (tot | (ind[lo:hi].mean(0) > .32)).astype(np.uint8)
            t = cv2.morphologyEx(t, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
            g1 = cv2.dilate(t, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (17, 17)))
            if src == 'mh':                                # 右下的陰影
                g2 = cv2.dilate(t, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (27, 27)))
                g1 = np.maximum(g1, np.roll(np.roll(g2, 9, 0), 9, 1))
            masks[i][a:b, c:d] = np.maximum(masks[i][a:b, c:d], g1 * 255)
    return masks


def decode(shot, vert):
    f0, ratio, last = edl.span(shot); n = last - f0 + 1
    moving = not vert and (len(shot['h']) == 6 or bool(shot['pan']))
    box = edl.crop_px(shot, vert); x, y, cw, ch = (0, 0, edl.SW, edl.SH) if moving else box
    cmd = ['ffmpeg', '-v', 'error', '-ss', f'{(f0 - .25) / edl.SRC_FPS:.4f}', '-i', SRC[shot['src']], '-frames:v', str(n), '-vf',
           f'scale=in_color_matrix=bt709:out_color_matrix=bt709:in_range=tv:out_range=pc,format=rgb24,crop={cw}:{ch}:{x}:{y}', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, bufsize=10 ** 7)                # 4K 影格很佔記憶體：一格一格讀
    fr = []
    while len(b := p.stdout.read(cw * ch * 3)) == cw * ch * 3:
        fr.append(np.frombuffer(bytearray(b), np.uint8).reshape(ch, cw, 3))
    assert p.wait() == 0 and len(fr) == n, (shot['id'], len(fr), n)
    return fr, box, ratio, moving


def build(shot, vert):
    shot = edl.cut(shot, vert)
    OW, OH = (1188, 2112) if vert else (2112, shot['tall'] or 1188)
    dst = f"{OUT}/v2/shots-{'v' if vert else 'h'}/{shot['id']}"; meta = {k: shot[k] for k in ('id', 'src', 'n', 't', 'speed', 'pan', 'rev', 'clean')}
    if shot['pan'] and not vert:
        meta['crest'] = 2
    if shot['shade'] != 1 and vert:
        meta['shade'] = shot['shade']
    meta.update(box=shot['v' if vert else 'h'], vert=vert, ver=11 if shot['src'] == 'mh' and ('v' if vert else 'h') in shot['clean'] else 6)
    if shot['tall'] and not vert:
        meta['tall'] = shot['tall']
    mp = f'{dst}/meta.json'
    if os.path.exists(mp) and json.load(open(mp)) == json.loads(json.dumps(meta)):
        return
    lock = f'{dst}.lock'                                                          # 好幾個行程一起跑，各拿各的鏡頭
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    try:
        os.close(os.open(lock, os.O_CREAT | os.O_EXCL))
    except FileExistsError:
        return
    shutil.rmtree(dst, ignore_errors=True); os.makedirs(dst)
    fr, box, ratio, moving = decode(shot, vert)
    if moving:
        box = (0, 0, edl.SW, edl.SH)                                        # 框會動的鏡頭：先清整張，最後才裁
    if ('v' if vert else 'h') in shot['clean']:
        if shot['src'] == 'mh':
            fr, mk = unsub(fr, box, edl.span(shot)[0], shot['shade'] if vert else 1.)
        else:
            mk = text_masks(fr, shot['src'], box)
        if shot['src'] == 'gr' and vert and box[0] < .2 * edl.SW and box[1] < .1 * edl.SH:           # 校徽也補掉（後面是暗的舞台）
            a, b, c, d = CREST['gr']
            for m in mk:
                cv2.rectangle(m, (int(c * edl.SW) - box[0], int(a * edl.SH) - box[1]), (int(d * edl.SW) - box[0], int(b * edl.SH) - box[1]), 255, -1)
        step = 3 if shot['speed'] >= .75 else 4                                         # 筆畫很細，中間的格子用光流搬就夠
        if shot['src'] == 'gr' and vert and shot['id'] == 'gr-spotlight':                             # 校徽、兩行字分開補（離得遠）
            c0, c1 = int(.135 * edl.SH) - box[1], int(.203 * edl.SH) - box[1]; cx = int(.23 * edl.SW)
            A, B, C = [m.copy() for m in mk], [m.copy() for m in mk], [m.copy() for m in mk]
            for p, q, r in zip(A, B, C):
                p[c0:] = 0; p[:, cx:] = 0; q[:c0] = 0; q[c1:] = 0; r[:c1] = 0
            for M in (A, B, C):
                fr = clean_sequence(fr, M, 6)
        else:
            fr = clean_sequence(fr, mk, step)
            if shot['src'] == 'mh' and moving and shot['pan']:                                    # 框會往上：右上角的校徽也補掉
                m = crest_mask()
                fr = clean_sequence(fr, [m] * len(fr), 3)
    if moving:
        o = []
        for i, f in enumerate(fr):
            X, Y, w, h = edl.crop_px(shot, vert, i / max(1, len(fr) - 1))
            o.append(f[Y:Y + h, X:X + w].copy())
        fr = o
    if shot['rev']:
        fr = fr[::-1]
    sm = [cv2.resize(f, (OW, OH), interpolation=cv2.INTER_AREA if f.shape[1] >= OW else cv2.INTER_LANCZOS4) for f in fr]
    from interp import Interp
    R = Interp()
    for k in range(shot['n']):
        p = k * ratio; i = int(np.floor(p + 1e-6)); t = p - i
        im = sm[i] if t < .03 else sm[min(i + 1, len(sm) - 1)] if t > .97 else R(sm[i], sm[min(i + 1, len(sm) - 1)], t)
        cv2.imwrite(f'{dst}/{k + 1:04d}.jpg', cv2.cvtColor(im, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 95, cv2.IMWRITE_JPEG_SAMPLING_FACTOR, cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444])
    json.dump(meta, open(mp, 'w'), ensure_ascii=False)
    if os.path.exists(lock):
        os.remove(lock)
    print('done', shot['id'], 'v' if vert else 'h', flush=True)


if __name__ == '__main__':
    os.environ.setdefault('RIFE_THREADS', str(NT))
    v = sys.argv[1] == 'v'; ids = sys.argv[2:]
    for s in edl.S:
        if not ids or s['id'] in ids:
            build(s, v)
