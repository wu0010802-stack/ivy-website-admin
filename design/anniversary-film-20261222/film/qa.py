"""成片檢查：格數、長度、色彩標記、響度與真峰值；找全黑／重複格、非剪接點的突然跳動、一秒內閃三次以上的地方。

    python3 qa.py <影片> [影片 ...]
"""
import json
import subprocess
import sys

import numpy as np

import edl
import timeline as TL

CUTS = {s['start'] for s in edl.S} | {1600, 3520} | {h for *_, h in TL.KEYS} | {1440}


def probe(p):
    r = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-show_streams', '-show_format', '-of', 'json', p], capture_output=True, text=True).stdout)
    v = next(s for s in r['streams'] if s['codec_type'] == 'video')
    a = next(s for s in r['streams'] if s['codec_type'] == 'audio')
    return v, a, r['format']


for p in sys.argv[1:]:
    v, a, f = probe(p)
    print('■', p.split('/')[-1], f"{v['width']}×{v['height']} {v['profile']}@{v['level']} {v['pix_fmt']} {v.get('color_space')}/{v.get('color_range')} {v['nb_frames']} 格 {float(f['duration']):.3f} 秒 {int(f['size']) / 1e6:.1f} MB {int(f['bit_rate']) / 1e6:.1f} Mb/s｜{a['codec_name']} {a['sample_rate']} {a['channels']}ch {int(a['bit_rate']) / 1e3:.0f}k")
    W, H = (96, 54) if v['width'] > v['height'] else (54, 96)
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', p, '-vf', f'scale={W}:{H}:flags=area,format=gray', '-f', 'rawvideo', '-'], capture_output=True).stdout
    x = np.frombuffer(raw, np.uint8).reshape(-1, H, W).astype(np.float32)
    m = x.mean((1, 2))
    d = np.abs(np.diff(x, axis=0)).mean((1, 2))
    dark = np.where(m < 1.5)[0]
    same = np.where(d < .02)[0] + 1
    jump = [(int(i + 1), round(float(d[i]), 1)) for i in np.argsort(-d)[:60] if d[i] > 9 and min(abs(i + 1 - c) for c in CUTS) > 3]
    # 閃爍：全畫面平均亮度一秒內來回超過三次、每次超過 10%
    L = (m / 255) ** 2.2
    flick = []
    for i in range(0, len(L) - 30, 5):
        w = L[i:i + 30]
        s = np.diff(w)
        turns, acc, prev = 0, 0., 0
        for q in s:
            if np.sign(q) == prev or prev == 0:
                acc += abs(q)
            else:
                turns += acc > .1
                acc = abs(q)
            prev = np.sign(q) or prev
        if turns + (acc > .1) > 6:
            flick.append(i)
    print('   全黑格', f'{dark.min()}–{dark.max()}（{len(dark)}）' if len(dark) else '無', '｜重複格', len(same), list(same[:8]), '｜非剪接點的跳動', jump[:12], '｜閃爍', flick[:6] or '無')
    r = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', p, '-map', '0:a', '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True).stderr
    s = r[r.rindex('Summary:'):]
    print('   響度', [q.strip() for q in s.splitlines() if 'I:' in q or 'Peak:' in q or 'LRA:' in q])
