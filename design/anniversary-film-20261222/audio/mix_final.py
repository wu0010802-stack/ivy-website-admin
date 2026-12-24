"""配樂（第一版同一份總譜重算）＋第二版音效 → 成片聲音（48 kHz、24-bit）。
響度 -14 LUFS；真峰值壓在 -1.5 dBTP 以下（AAC 編碼後會再冒 0.3–0.5 dB，成品守在 -1 以內）。
音效的音頭撞到配樂本來就頂到天花板的那一下時，只在前後 20 毫秒讓開（沿用第一版的做法）。

    python3 mix_final.py       → output/anniversary-film/music/film-audio-v2-{h,v}.wav
"""
import importlib.util
import os

import numpy as np
import pyloudnorm as pyln
import soundfile as sf

HERE = os.path.dirname(os.path.abspath(__file__))
OLD = os.path.join(HERE, '..', '..', 'anniversary-film-20261110', 'scripts', 'mix_final.py')
spec = importlib.util.spec_from_file_location('mix_v1', OLD)
v1 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(v1)

for k in 'hv':
    music, sr = sf.read(f'{v1.MUS}/score-master.wav', dtype='float64')
    foley, _ = sf.read(f'{v1.MUS}/foley-v2-{k}.wav', dtype='float64')
    n = min(len(music), len(foley))
    music, foley = music[:n], foley[:n]
    foley, ducked = v1.duck_under_peaks(music, foley, sr)
    x = music + foley
    m = pyln.Meter(sr)
    x *= 10 ** ((-14 - m.integrated_loudness(x)) / 20)
    tp = v1.true_peak_db(x)
    if tp > -1.5:
        x *= 10 ** ((-1.5 - tp) / 20)
    t = np.arange(n) / sr
    x *= np.clip((144.0 - t) / .12, 0, 1)[:, None] * np.clip(t / .004, 0, 1)[:, None]                    # 頭尾收乾淨
    sf.write(f'{v1.MUS}/film-audio-v2-{k}.wav', x, sr, subtype='PCM_24')
    print(k, f'{m.integrated_loudness(x):.2f} LUFS, 真峰值 {v1.true_peak_db(x):.2f} dBTP', '讓開', ducked)
