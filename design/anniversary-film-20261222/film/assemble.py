"""把算好的片段＋字＋聲音合成交付檔。

    python3 assemble.py h|v [起 迄]      （給了起迄就只合那一段，拿來預覽）

輸出 output/anniversary-film/final-v2/：
    ivy-30th-film-1080p-master.mp4 / -1080p-web.mp4（橫式）、ivy-30th-film-vertical-master.mp4 / -vertical-web.mp4（直式）
"""
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.abspath(os.path.join(HERE, '..', '..', '..', 'output', 'anniversary-film'))
V2, FIN = f'{BASE}/v2', f'{BASE}/final-v2'
STEP, TOTAL = 40, 4320


def main():
    k = sys.argv[1]
    a, b = (int(sys.argv[2]) // STEP * STEP, int(sys.argv[3])) if len(sys.argv) > 3 else (0, TOTAL)
    whole = (a, b) == (0, TOTAL)
    W, H = (1080, 1920) if k == 'v' else (1920, 1080)
    os.makedirs(FIN, exist_ok=True)
    seg = [f'{V2}/seg-{k}/{f:04d}.mp4' for f in range(a, b, STEP)]
    miss = [os.path.basename(p) for p in seg if not os.path.exists(p)]
    assert not miss, ('缺片段', miss)
    lst = f'{V2}/list-{k}.txt'
    open(lst, 'w').write(''.join(f"file '{p}'\n" for p in seg))
    # 沒有字的那幾格補一張全透明的
    from PIL import Image
    blank, seq = f'{V2}/blank-{k}.png', f'{V2}/textseq-{k}'
    Image.new('RGBA', (W, H), (0, 0, 0, 0)).save(blank)
    os.makedirs(seq, exist_ok=True)
    for f in range(a, b):
        p, q = f'{V2}/text-{k}/{f:04d}.png', f'{seq}/{f:04d}.png'
        if os.path.lexists(q):
            os.remove(q)
        os.symlink(p if os.path.exists(p) else blank, q)
    n = 'vertical' if k == 'v' else '1080p'
    col = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv']
    vf = '[0:v]format=gbrp[v];[1:v]format=gbrap[t];[v][t]overlay=format=gbrp:shortest=1,scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p'
    cmd = ['ffmpeg', '-v', 'error', '-stats', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-framerate', '30', '-start_number', str(a), '-i', f'{seq}/%04d.png', '-ss', f'{a / 30:.6f}', '-t', f'{(b - a) / 30:.6f}', '-i', f'{BASE}/music/film-audio-v2-{k}.wav']
    meta = ['-metadata', 'title=長成自己喜歡的樣子｜常春藤 30 週年', '-metadata', 'artist=常春藤教育機構', '-metadata', 'copyright=街道資料 © OpenStreetMap 貢獻者（ODbL）；鋼琴取樣 Salamander Grand Piano, Alexander Holm (CC BY 3.0)', '-movflags', '+faststart']
    base = ['-r', '30', '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.2', '-pix_fmt', 'yuv420p', *col]
    if whole:
        cmd += ['-filter_complex', vf + ',split=2[a][b]',
                '-map', '[a]', '-map', '2:a', *base, '-preset', 'medium', '-tune', 'film', '-crf', '16', '-maxrate', '40M', '-bufsize', '60M', '-c:a', 'aac', '-b:a', '320k', *meta, f'{FIN}/ivy-30th-film-{n}-master.mp4',
                '-map', '[b]', '-map', '2:a', *base, '-preset', 'medium', '-crf', '21', '-maxrate', '12M', '-bufsize', '24M', '-g', '60', '-c:a', 'aac', '-b:a', '192k', *meta, f'{FIN}/ivy-30th-film-{n}-web.mp4']
    else:
        cmd += ['-filter_complex', vf + '[a]', '-map', '[a]', '-map', '2:a', *base, '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-b:a', '192k', f'{FIN}/preview-{k}-{a:04d}-{b:04d}.mp4']
    subprocess.run(cmd, check=True)


if __name__ == '__main__':
    main()
