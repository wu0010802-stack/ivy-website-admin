"""從明華原片量出每一句燒入字幕的字形與淡入淡出，存成 cache/mh-pat.npy、mh-alpha.npy（footage_build.py 用）。

字幕固定不動、底下的畫面會動：把同一句字幕出現期間的很多格疊起來看，留下來的就是乾淨的字形。
    python3 sub_lib.py
"""
import os
import subprocess
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', '..', 'output', 'anniversary-film')
CACHE = f'{OUT}/v2/cache'
Y0, HH, FPS = 2170, 310, 30000 / 1001                                        # 字幕帶（來源 2160×3840）
WIN = [('孩子最需要的', .35, 1.6), ('是一份信任', 2.0, 3.6), ('在老師的呵護下', 3.75, 5.6), ('於擁抱中成長', 5.95, 7.9), ('勇於表達自我', 13.2, 15.3), ('從真實體驗中學習', 16.0, 22.6), ('快樂學習', 25.0, 27.2),
       ('用信心造就不同', 27.6, 30.2), ('用藝術釋放情緒', 30.6, 34.5), ('用體驗培養關愛', 34.9, 37.6), ('陽光 奔跑 歡笑', 38.2, 39.8), ('給寶貝最快樂的童年', 40.4, 42.5)]
KER = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (31, 31))


def inkness(a):
    """像字的程度：這個像素比周圍（開運算後的底）亮多少，0–1"""
    mn = a.min(-1).astype(np.float32)
    op = cv2.morphologyEx(mn, cv2.MORPH_OPEN, KER)
    return np.clip((mn - op) / np.maximum(241 - op, 12), 0, 1) * (mn - op > 8)


def main():
    cv2.setNumThreads(1)
    p = subprocess.Popen(['ffmpeg', '-v', 'error', '-i', f'{OUT}/src/minghua.mp4', '-vf', f'crop=2160:{HH}:0:{Y0},format=rgb24', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE, bufsize=10 ** 8)
    W, q = [], []
    with ThreadPoolExecutor(4) as ex:
        while len(b := p.stdout.read(2160 * HH * 3)) == 2160 * HH * 3:
            q.append(ex.submit(lambda b=b: (inkness(np.frombuffer(b, np.uint8).reshape(HH, 2160, 3)) * 255).astype(np.uint8)))
            if len(q) > 40:
                W.append(q.pop(0).result())
        W += [r.result() for r in q]
    W = np.stack(W)
    P = []
    for _, a, b in WIN:
        r = np.percentile(W[np.unique(np.linspace(a * FPS, b * FPS, 34).astype(int))], 62, axis=0).astype(np.float32) / 255
        core = (r > .86).astype(np.uint8)
        core[:52] = 0
        core[205:] = 0
        n, lab, st, _ = cv2.connectedComponentsWithStats(core)
        keep = np.isin(lab, [j for j in range(1, n) if st[j, 4] > 70 and st[j, 3] < 140]).astype(np.uint8)
        if len(P) == 4:                                                          # 「勇於表達自我」左下角混進一小塊背景
            keep[170:196, 760:790] = 0
        P.append(np.clip((r - .12) / .80, 0, 1) * cv2.dilate(keep, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))))
    P = np.stack(P).astype(np.float32)
    A = np.zeros((len(W), len(WIN)), np.float32)
    for k, (_, a, b) in enumerate(WIN):                                         # 每一格的濃度：只看和前後句不重疊的筆畫
        other = np.zeros(P[k].shape, np.uint8)
        for j in (k - 1, k + 1):
            if 0 <= j < len(P):
                other |= (P[j] > .5).astype(np.uint8)
        o = np.where((P[k] > .9) & (cv2.dilate(other, np.ones((7, 7), np.uint8)) == 0))
        for i in range(max(0, int(a * FPS) - 26), min(len(W), int(b * FPS) + 27)):
            A[i, k] = np.percentile(W[i][o], 70) / 255
    A[A > .965] = 1
    A[A < .10] = 0
    for k in range(len(WIN)):                                                 # 只留和「全滿那一段」連著的，前後零星的是底下的亮塊被誤認
        on = np.where(A[:, k] >= 1)[0]
        if len(on):
            lo, hi = on[0], on[-1]
            while lo > 0 and A[lo - 1, k] > 0:
                lo -= 1
            while hi < len(A) - 1 and A[hi + 1, k] > 0:
                hi += 1
            A[:lo, k] = 0
            A[hi + 1:, k] = 0
    np.save(f'{CACHE}/mh-pat.npy', P)
    np.save(f'{CACHE}/mh-alpha.npy', A)


if __name__ == '__main__':
    main()
