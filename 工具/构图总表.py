# 用法：uv run --with numpy --with pillow python 构图总表.py <成片.mp4> [输出.jpg] [--saliency auto|dark|color]
#   （没有 uv 时：pip install numpy pillow，再 python3 构图总表.py ...）
# 依赖：numpy、pillow、ffmpeg 和 ffprobe（从 PATH 找；也可以用环境变量 FFMPEG / FFPROBE 指定路径）
# 构图总表：每镜取中间一帧，缩到手机竖屏全屏看横屏片的实际大小 900×506（原尺寸，不再缩小）拼成总表，
# 另把每格不带标记的 900×506 原图存到「<总表名>_单帧/」，逐张按手机实际大小看字读不读得出；
# 再做「眯眼测试」标出第一落点红圈，并报出落点贴边、画面平的可疑镜头。字幕带（画高 82% 以下）不参与找落点。
# --saliency:
#   auto（默认）：按全片抽样帧中位亮度自动判断（< 0.30 走 dark 暗底单光模式；否则走 color 亮底对比度/饱和度模式）
#   dark：暗底一处光画风（人间变量的剪影片就是这种），按高于画面中位亮度的区域找落点
#   color：亮底、插画风，按亮度局部反差 + 色彩饱和度组合找落点
import sys, subprocess, re, os, argparse, shutil, numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

parser = argparse.ArgumentParser(description='横屏成片手机端构图总表与眯眼落点检查')
parser.add_argument('src', help='输入视频路径')
parser.add_argument('out', nargs='?', default=None, help='输出总表 jpg 路径')
parser.add_argument('--saliency', choices=['auto', 'dark', 'color'], default='auto', help='落点算法模式（默认 auto）')
args = parser.parse_args()

ff = os.environ.get('FFMPEG') or shutil.which('ffmpeg')
fp_ = os.environ.get('FFPROBE') or shutil.which('ffprobe')
if not ff or not fp_:
    sys.exit('找不到 ffmpeg / ffprobe：先安装（Ubuntu: sudo apt install ffmpeg），或用环境变量 FFMPEG、FFPROBE 指定路径')
src = args.src
out = args.out or (os.path.splitext(src)[0] + '_构图总表.jpg')

# 切点检测
sc = subprocess.run([ff, '-v', 'info', '-i', src, '-vf', "select='gt(scene,0.14)',showinfo", '-f', 'null', '-'],
                    capture_output=True, text=True).stderr
cuts = []
for x in re.findall(r'pts_time:([0-9.]+)', sc):
    if float(x) - (cuts[-1] if cuts else 0) >= 0.4:
        cuts.append(float(x))
dur = float(subprocess.run([fp_, '-v', 'error', '-show_entries', 'format=duration',
                            '-of', 'csv=p=0', src], capture_output=True, text=True).stdout.strip())
edges = [0] + cuts + [dur]
shots = [(a, b) for a, b in zip(edges, edges[1:]) if b - a > 0.15]

CW, CH = 900, 506          # 每格就是手机竖屏全屏看横屏片的实际大小
COLS = 3
PAD, LAB = 14, 40
font = None
# 标签里有中文：优先用包里带的思源宋体（工具/ 的上一级 字体/），找不到再试常见系统中文字体
_here = os.path.dirname(os.path.abspath(__file__))
_fonts = [os.environ.get('RJ_FONT', ''), os.path.join(_here, '..', '字体', 'NotoSerifSC-Black.otf'),
          '/usr/share/fonts/opentype/noto/NotoSerifCJK-Black.ttc', '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
          '/System/Library/Fonts/Hiragino Sans GB.ttc', '/System/Library/Fonts/PingFang.ttc']
for fp in [p for p in _fonts if p]:
    try:
        font = ImageFont.truetype(fp, 28)
        break
    except Exception:
        pass
font = font or ImageFont.load_default()

def grab(t):
    raw = subprocess.run([ff, '-v', 'error', '-ss', f'{t:.3f}', '-i', src, '-frames:v', '1',
                          '-vf', f'scale={CW}:{CH}', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
                         capture_output=True).stdout
    return Image.frombytes('RGB', (CW, CH), raw)

frames = [grab((a + b) / 2) for a, b in shots]
单帧目录 = os.path.splitext(out)[0] + '_单帧'
os.makedirs(单帧目录, exist_ok=True)
for i, ((a, b), im) in enumerate(zip(shots, frames)):
    im.save(os.path.join(单帧目录, f'S{i+1:02d}_{(a + b) / 2:06.2f}s.png'))

# auto 模式按整片中位亮度自动决定 dark / color
mode = args.saliency
if mode == 'auto' and frames:
    meds = [float(np.median(np.asarray(im.convert('L'), np.float32) / 255.0)) for im in frames[::max(1, len(frames) // 12)]]
    mode = 'dark' if float(np.median(meds)) < 0.30 else 'color'

def compute_saliency(im, use_mode):
    if use_mode == 'dark':
        g = im.convert('L').resize((64, 36), Image.BILINEAR).filter(ImageFilter.GaussianBlur(3))
        Y = np.asarray(g, np.float32)[:30] / 255.0
        return np.clip(Y - np.median(Y), 0, None)
    # color 模式：亮度与全帧中位偏差 + 色彩饱和度（适配亮底绘本/插画）
    small = im.resize((64, 36), Image.BILINEAR).filter(ImageFilter.GaussianBlur(2))
    rgb = np.asarray(small, np.float32)[:30] / 255.0
    Y = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    sat = rgb.max(axis=2) - rgb.min(axis=2)
    lum_dev = np.abs(Y - np.median(Y))
    return 0.6 * lum_dev + 0.4 * np.clip(sat - np.median(sat), 0, None)

rows = (len(shots) + COLS - 1) // COLS
sheet = Image.new('RGB', (COLS * (CW + PAD) + PAD, rows * (CH + LAB + PAD) + PAD), (24, 24, 24))
dr = ImageDraw.Draw(sheet)
flags = []
for i, ((a, b), im) in enumerate(zip(shots, frames)):
    sal = compute_saliency(im, mode)
    yy, xx = np.unravel_index(sal.argmax(), sal.shape)
    fx, fy = (xx + 0.5) / 64, (yy + 0.5) / 36
    why = []
    if fx < 0.08 or fx > 0.92 or fy < 0.08:
        why.append('落点贴边')
    if sal.max() < 0.08:
        why.append('画面平、没有落点')
    c = ImageDraw.Draw(im)
    px, py = fx * CW, fy * CH
    c.ellipse([px - 30, py - 30, px + 30, py + 30], outline=(255, 40, 40), width=4)
    c.line([(0, CH * 0.82), (CW, CH * 0.82)], fill=(80, 160, 255), width=1)   # 字幕带上沿
    col, row = i % COLS, i // COLS
    x0, y0 = PAD + col * (CW + PAD), PAD + row * (CH + LAB + PAD)
    sheet.paste(im, (x0, y0 + LAB))
    lab = f'S{i+1:02d}  {a:5.1f}-{b:5.1f}s' + ('  ' + '、'.join(why) if why else '')
    dr.text((x0, y0 + 3), lab, fill=(255, 120, 120) if why else (220, 220, 220), font=font)
    if why:
        flags.append((i + 1, a, why))

os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
sheet.save(out, quality=88)
print(f'共 {len(shots)} 镜（模式：{mode}），总表：{out}')
print('每格 900×506 = 手机实际大小；红圈 = 眯眼落点（字幕带以上，最亮处可能是灯口，只当提示）；蓝线 = 字幕带上沿（画高 82%）')
print(f'不带标记的单帧：{单帧目录}/（S 编号是自动检测的镜头段，不一定等于节拍表镜号）')
for n, a, why in flags:
    print(f'  可疑 S{n:02d}（{a:.1f}s）：{"、".join(why)}')
if not flags:
    print('  自动检查没有可疑镜头，仍需人看总表')
