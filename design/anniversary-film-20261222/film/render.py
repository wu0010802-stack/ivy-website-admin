"""把某一段算成影片片段（每 40 格一個檔，改哪裡只重算那幾檔）。

    python3 render.py <h|v> <起> <迄> [工人數]      例：python3 render.py h 0 1600 4

輸出 output/anniversary-film/v2/seg-{h,v}/<起始格>.mp4（RGB、幾乎無損，最後合成時再壓成交付檔）。
"""
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', '..', 'output', 'anniversary-film', 'v2')
STEP = 40


def encoder(p, w, h):
    return subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{w}x{h}', '-r', '30', '-i', '-', '-c:v', 'libx264rgb', '-preset', 'veryfast', '-crf', '7', '-threads', '1', p], stdin=subprocess.PIPE)


def worker(vert, a, b):
    import cv2
    cv2.setNumThreads(1)
    from lib import to8
    k = 'v' if vert else 'h'
    os.makedirs(f'{OUT}/seg-{k}', exist_ok=True)
    S = {}

    def scene(f):
        if f < 1440:
            if 'w' not in S:
                from act12 import World
                S['w'] = World(vert)
            return S['w']
        if f < 1600:
            if 'c' not in S:
                from act12 import World
                from city_act import City
                S['c'] = City(S.get('w') or World(vert))
            return S['c']
        if f < 3520:
            if 'f' not in S:
                from footage import Footage
                S['f'] = Footage(vert)
            return S['f']
        if 'm' not in S:
            from act5 import Finale
            S['m'] = Finale(vert)
        return S['m']
    while True:
        jobs = [f for f in range(a, b, STEP) if not os.path.exists(f'{OUT}/seg-{k}/{f:04d}.mp4')]
        for f in jobs:                                                      # 搶一段來算（用鎖檔，多個工人不會重複）
            lock = f'{OUT}/seg-{k}/{f:04d}.lock'
            try:
                os.close(os.open(lock, os.O_CREAT | os.O_EXCL))
                break
            except FileExistsError:
                continue
        else:
            return
        t = time.time()
        p = f'{OUT}/seg-{k}/{f:04d}.tmp.mp4'
        enc = None
        try:
            for g in range(f, min(f + STEP, 4320)):
                im = to8(scene(g).render(g), seed=g + 1)
                if enc is None:
                    enc = encoder(p, im.shape[1], im.shape[0])
                enc.stdin.write(im.tobytes())
            enc.stdin.close()
            assert enc.wait() == 0
            os.replace(p, f'{OUT}/seg-{k}/{f:04d}.mp4')
            print(k, f, round(time.time() - t, 1), 's', flush=True)
        finally:
            os.remove(lock)


if __name__ == '__main__':
    k, a, b = sys.argv[1], int(sys.argv[2]) // STEP * STEP, int(sys.argv[3])
    n = int(sys.argv[4]) if len(sys.argv) > 4 else 4
    if n == 0:
        worker(k == 'v', a, b)
    else:
        env = dict(os.environ, OMP_NUM_THREADS='1', OPENBLAS_NUM_THREADS='1')
        ps = [subprocess.Popen([sys.executable, '-W', 'ignore', __file__, k, str(a), str(b), '0'], env=env, cwd=HERE) for _ in range(n)]
        sys.exit(max(p.wait() for p in ps))
