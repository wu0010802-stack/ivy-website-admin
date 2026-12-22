"""投籃那一鏡（橫式）最前面兩格：原片那一格上一句字幕還沒退完，改從下一個來源格開始取，前兩格慢一點點接上。

    python3 fix_first.py        （footage_build.py h mh-basketball 之後跑一次）
"""
import cv2

import edl
import footage_build as F
from interp import Interp

s = next(q for q in edl.S if q['id'] == 'mh-basketball')
f0, ratio, last = edl.span(s)
n = last - f0 + 1
fr, *_ = F.decode(dict(s, t=(f0 + 1) / edl.SRC_FPS - .001, n=3, speed=1.), False)
fr = fr[:3]
fr, mk = F.unsub(fr, (0, 0, edl.SW, edl.SH), f0 + 1)                             # 框會動的鏡頭：先清整張，最後才裁
fr = [F.fill(F.fill(f, m), F.crest_mask()) for f, m in zip(fr, mk)]
sm = []
for i, f in enumerate(fr):
    X, Y, w, h = edl.crop_px(s, False, (i + 1) / (n - 1))
    sm.append(cv2.resize(f[Y:Y + h, X:X + w], (2112, 1188), interpolation=cv2.INTER_LANCZOS4))
R = Interp()
two = 2 * ratio - 1                                                              # 第三格本來就在這個位置
for k, t in ((0, 0.), (1, two / 2)):
    im = sm[0] if t < .03 else R(sm[0], sm[1], t)
    cv2.imwrite(f'{F.OUT}/v2/shots-h/mh-basketball/{k + 1:04d}.jpg', cv2.cvtColor(im, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 95, cv2.IMWRITE_JPEG_SAMPLING_FACTOR, cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444])
print('ok', f0 + 1, round(two / 2, 3))
