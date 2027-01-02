"""從成片抽封面與總表（output/anniversary-film/final-v2/，不進版控）。

    python3 sheet.py
封面：校徽＋「常春藤 30 週年」那一格。總表：每 2 秒一格，左上角是秒數。
"""
import os
import subprocess

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
FIN = os.path.abspath(os.path.join(HERE, '..', '..', '..', 'output', 'anniversary-film', 'final-v2'))
COVER = 3856

for name, w, h, cols, tag in (('1080p', 1920, 1080, 9, '16x9'), ('vertical', 1080, 1920, 12, '9x16')):
    p = f'{FIN}/ivy-30th-film-{name}-master.mp4'
    if not os.path.exists(p):
        continue
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{COVER / 30:.4f}', '-i', p, '-frames:v', '1', '-vf', 'scale=in_color_matrix=bt709:in_range=tv:out_range=pc,format=yuvj444p', '-q:v', '2', f'{FIN}/poster-{tag}.jpg'], check=True)
    tw = 320 if w > h else 200
    th = round(tw * h / w)
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', p, '-vf', f"select='not(mod(n-30,60))',scale={tw}:{th}:flags=area:in_color_matrix=bt709:in_range=tv,format=bgr24", '-fps_mode', 'passthrough', '-f', 'rawvideo', '-'], capture_output=True, check=True).stdout
    f = np.frombuffer(raw, np.uint8).reshape(-1, th, tw, 3)
    cells = []
    for i, im in enumerate(f):
        im = im.copy()
        s = 1 + 2 * i
        cv2.rectangle(im, (0, 0), (46, 15), (0, 0, 0), -1)
        cv2.putText(im, f'{s // 60}:{s % 60:02d}', (4, 12), 0, .42, (200, 235, 255), 1, cv2.LINE_AA)
        cells.append(im)
    while len(cells) % cols:
        cells.append(np.zeros_like(cells[0]))
    cv2.imwrite(f'{FIN}/contact-sheet-{tag}.jpg', np.vstack([np.hstack(cells[i:i + cols]) for i in range(0, len(cells), cols)]), [1, 88])
    print(tag, len(f), '格')
