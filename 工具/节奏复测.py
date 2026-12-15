#!/usr/bin/env python3
# 节奏复测：量一条成片的「画面动不动」，用来检查揭晓那一下够不够炸、整片是不是死帧太多。
# 口径：缩到 448×252 灰度，去掉底部字幕区，逐像素求相邻帧亮度差平均值（0–255）。<0.5 记近静，>5 记剧烈。
# 只反映画面变化量，用来定位回看区间，不代替真人观看。
#
# 用法：
#   python3 节奏复测.py <成片.mp4> --命中 34.55                    量一条，命中写最强那一下的秒数
#   python3 节奏复测.py <成片.mp4> --命中 34.55 --对比 往期.mp4@47.80     （和往期成片对比）
#   python3 节奏复测.py <成片.mp4> --区间 10.9-13.6                  额外看某段的近静占比
# 依赖：numpy、ffmpeg（从 PATH 找；也可以用环境变量 FFMPEG 指定路径）。没装 numpy 时用：uv run --with numpy python 节奏复测.py ...
import argparse, os, shutil, subprocess as sp, sys
import numpy as np

FFMPEG = os.environ.get('FFMPEG') or shutil.which('ffmpeg') or 'ffmpeg'
W, H, 字幕上沿 = 448, 252, 204  # 第 204 行以下视为底部字幕区

def 帧差(路径, fps=30):
    # 逐帧流式读，内存只占两帧（长片在小内存机器上也能跑）
    p = sp.Popen([FFMPEG, '-v', 'error', '-i', 路径, '-vf', f'fps={fps},scale={W}:{H}:flags=area,format=gray',
                  '-f', 'rawvideo', '-'], stdout=sp.PIPE)
    n = W * H; prev = None; out = []
    while True:
        buf = p.stdout.read(n)
        if len(buf) < n: break
        cur = np.frombuffer(buf, dtype='uint8').reshape(H, W)[5:字幕上沿, :].astype('int16')
        if prev is not None: out.append(float(np.abs(cur - prev).mean()))  # 第 i 个值 = 第 i+1 帧相对第 i 帧
        prev = cur
    if p.wait() != 0: sys.exit(f'ffmpeg 读取失败：{路径}')
    return np.array(out)

def 量(路径, 命中=None, 区间=None, fps=30):
    d = 帧差(路径, fps)
    r = {'片': os.path.basename(路径), '帧数': len(d) + 1, '近静%': 100 * np.mean(d < .5), '剧烈%': 100 * np.mean(d > 5),
         '帧差中位数': float(np.median(d))}
    if 命中 is not None:
        f = int(round(命中 * fps))
        r['命中后14帧'] = float(np.median(d[f - 1:f + 13]))
        r['命中前10帧'] = float(np.median(d[max(f - 11, 0):f - 1]))
    if 区间:
        a, b = (int(round(x * fps)) for x in 区间)
        r['区间近静%'] = 100 * np.mean(d[a:b] < .5)
    return r

def 印(r):
    print(f"{r['片']}  {r['帧数']} 帧  近静 {r['近静%']:.1f}%  剧烈 {r['剧烈%']:.1f}%  全片帧差中位数 {r['帧差中位数']:.2f}", end='')
    if '命中后14帧' in r:
        print(f"  命中前10帧 {r['命中前10帧']:.2f} → 命中后14帧 {r['命中后14帧']:.2f}", end='')
    if '区间近静%' in r:
        print(f"  区间近静 {r['区间近静%']:.1f}%", end='')
    print()

if __name__ == '__main__':
    ap = argparse.ArgumentParser(description='节奏复测')
    ap.add_argument('成片')
    ap.add_argument('--命中', type=float, help='最强那一下的秒数')
    ap.add_argument('--区间', help='起-止秒数，如 10.9-13.6')
    ap.add_argument('--对比', nargs='*', default=[], help='对比的片子，写成 路径@命中秒数')
    ap.add_argument('--fps', type=int, default=30)
    a = ap.parse_args()
    区间 = tuple(float(x) for x in a.区间.split('-')) if a.区间 else None
    印(量(a.成片, a.命中, 区间, a.fps))
    for x in a.对比:
        p, _, t = x.partition('@')
        印(量(p, float(t) if t else None, None, a.fps))
    if a.命中 is not None:
        print('标准：命中后14帧 5.3–9.6，近静 8–43%；低于 5 说明揭晓那一下画面不够炸')
