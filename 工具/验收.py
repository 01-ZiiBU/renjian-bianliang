# 验收：按 SKILL.md「验收标准」测一条成片。任何一项不达标，最后以退出码 1 结束；全部通过退出码 0
# 用法：uv run --with numpy python 验收.py <成片.mp4> [--分辨率 1920x1080] [--切点 事件.json]
#   （没有 uv 时：pip install numpy，再 python3 验收.py ...）
#   --分辨率：要求的画面尺寸；不写时 1920x1080 和 1280x720 都算对
#   --切点：起步工程 `node 渲染.mjs 事件 > 事件.json` 的输出，用来核每个设计切点离拍网格是否在 ±50 ms 内
# 依赖：numpy、ffmpeg 和 ffprobe（从 PATH 找；也可以用环境变量 FFMPEG、FFPROBE 指定路径）
# 测什么：
#   成品检查：完整解码无错、分辨率、帧率 30、音画时长一致（相差 ≤ 0.1 秒）、真峰值 ≤ −1 dBTP、综合响度 −14.5 ~ −12.5 LUFS
#   画面：暗部、高光、中位亮度、中心/四角亮度比、暖色时长占比（缩到 192×108、每秒 10 帧统计）
#   节奏：均镜长、最长镜（ffmpeg 场景分数 > 0.14，0.4 秒内的跳变算同一镜；暗画面里的硬切可能检不出，镜数会偏少）
#   卡点（给了 --切点 时）：实际换镜时刻和拍网格 t(Bi) 的误差 ≤ ±50 ms（用场景分数 > 0.08 找换镜）；检不出的只提示，不算不达标
import argparse, json, os, re, shutil, subprocess, sys
import numpy as np

ap = argparse.ArgumentParser(description='人间变量成片验收')
ap.add_argument('src'); ap.add_argument('--分辨率'); ap.add_argument('--切点')
a = ap.parse_args()
ff = os.environ.get('FFMPEG') or shutil.which('ffmpeg'); fp = os.environ.get('FFPROBE') or shutil.which('ffprobe')
if not ff or not fp:
    sys.exit('找不到 ffmpeg / ffprobe：先安装（Ubuntu: sudo apt install ffmpeg），或用环境变量 FFMPEG、FFPROBE 指定路径')
f = a.src
if not os.path.exists(f): sys.exit(f'找不到文件：{f}')
失败 = []
def chk(name, v, lo, hi, fmt='{:.3f}'):
    ok = lo <= v <= hi; print(f'{"通过" if ok else "不达标"}  {name} = {fmt.format(v)}（要求 {lo}–{hi}）')
    if not ok: 失败.append(name)
def flag(name, ok, msg):
    print(f'{"通过" if ok else "不达标"}  {name}：{msg}')
    if not ok: 失败.append(name)

# ---------- 成品检查 ----------
print('【成品】')
dec = subprocess.run([ff, '-v', 'error', '-xerror', '-i', f, '-map', '0', '-f', 'null', '-'], capture_output=True, text=True)
flag('完整解码', dec.returncode == 0 and not dec.stderr.strip(), '无错误' if dec.returncode == 0 and not dec.stderr.strip() else dec.stderr.strip()[:300])
info = json.loads(subprocess.run([fp, '-v', 'error', '-show_entries', 'stream=codec_type,width,height,avg_frame_rate,duration', '-of', 'json', f], capture_output=True, text=True).stdout or '{}')
vs = [s for s in info.get('streams', []) if s.get('codec_type') == 'video']; aus = [s for s in info.get('streams', []) if s.get('codec_type') == 'audio']
if vs:
    v = vs[0]; size = f"{v['width']}x{v['height']}"
    flag('分辨率', size == a.分辨率 if a.分辨率 else size in ('1920x1080', '1280x720'), f'{size}' + (f'（要求 {a.分辨率}）' if a.分辨率 else '（要求 1920x1080 或 1280x720）'))
    n, d = map(float, v['avg_frame_rate'].split('/')); fps = n / d if d else 0
    flag('帧率', abs(fps - 30) < 0.01, f'{fps:.2f}（要求 30）')
else:
    flag('视频流', False, '没有视频流')
if vs and aus:
    dv, da = float(vs[0].get('duration', 0)), float(aus[0].get('duration', 0))
    flag('音画时长一致', abs(dv - da) <= 0.1, f'画面 {dv:.3f} 秒，声音 {da:.3f} 秒，相差 {abs(dv - da):.3f}（要求 ≤ 0.1）')
else:
    flag('音轨', False, '没有音轨')
lu = subprocess.run([ff, '-hide_banner', '-i', f, '-vn', '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True).stderr
Is = re.findall(r'I:\s+(-?[0-9.]+) LUFS', lu); TP = re.findall(r'Peak:\s+(-?[0-9.inf]+) dBFS', lu)
if Is: chk('综合响度 LUFS', float(Is[-1]), -14.5, -12.5, '{:.1f}')
if TP:
    tp = float(TP[-1]); flag('真峰值', tp <= -1.0, f'{tp:.1f} dBTP（要求 ≤ −1）')

# ---------- 画面 ----------
print('【画面】')
W, H = 192, 108
raw = subprocess.run([ff, '-v', 'error', '-i', f, '-vf', f'fps=10,scale={W}:{H}', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True).stdout
fr = np.frombuffer(raw, np.uint8).reshape(-1, H, W, 3).astype(np.float32) / 255
Y = fr @ np.array([0.2126, 0.7152, 0.0722], np.float32)
mx = fr.max(-1); mn = fr.min(-1); dd = np.maximum(mx - mn, 1e-6); r, g, b = fr[..., 0], fr[..., 1], fr[..., 2]
h = np.where(mx == r, ((g - b) / dd) % 6, np.where(mx == g, (b - r) / dd + 2, (r - g) / dd + 4)) * 60
w = np.where(mx > 0, (mx - mn), 0); ang = np.deg2rad(h)
hue = (np.rad2deg(np.arctan2((w * np.sin(ang)).sum((1, 2)), (w * np.cos(ang)).sum((1, 2)))) + 360) % 360; ch = w.mean((1, 2))
warm = ((hue < 60) | (hue >= 330)) & (ch >= 0.04); cold = (hue >= 150) & (hue < 260) & (ch >= 0.04)
k = H // 5; c = Y[:, H // 4:3 * H // 4, W // 4:3 * W // 4].mean((1, 2)); co = np.concatenate([Y[:, :k, :k], Y[:, :k, -k:], Y[:, -k:, :k], Y[:, -k:, -k:]], 1).mean((1, 2))
chk('暗部占比（亮度<0.15）', float((Y < 0.15).mean()), 0.40, 0.75)
chk('高光占比（亮度>0.8）', float((Y > 0.8).mean()), 0.005, 0.07)
chk('中位亮度', float(np.median(Y)), 0.07, 0.22)
chk('中心/四角亮度比（中位）', float(np.median(c / np.maximum(co, 1e-3))), 3.0, 8.0)
chk('暖色时长占比', float(warm.mean()), 0.40, 1.0)
print('       冷色时长占比', round(float(cold.mean()), 2))

# ---------- 节奏 ----------
print('【节奏】')
def 场景点(th):
    e = subprocess.run([ff, '-v', 'info', '-i', f, '-vf', f"select='gt(scene,{th})',showinfo", '-f', 'null', '-'], capture_output=True, text=True).stderr
    return [float(t) for t in re.findall(r'pts_time:([0-9.]+)', e)]
cuts = []
for t in 场景点(0.14):
    if t - (cuts[-1] if cuts else 0) >= 0.4: cuts.append(t)  # 0.4 秒内的跳变算同一镜
dur = len(fr) / 10; L = np.diff([0] + cuts + [dur])
print(f'       片长 {dur:.1f} 秒，检测到 {len(L)} 段（含关机段）')
chk('均镜长（秒，检测切点）', float(L.mean()), 1.0, 2.6)
chk('最长镜（秒）', float(L.max()), 3.5, 8.0)
if a.切点:
    ev = json.load(open(a.切点, encoding='utf-8')); allpts = 场景点(0.08); 误差 = []; 未检出 = []
    for c0 in ev.get('切点', []):
        near = min(allpts, key=lambda x: abs(x - c0['秒'])) if allpts else None
        if near is not None and abs(near - c0['秒']) < 0.2: 误差.append((c0['镜'], (near - c0['秒']) * 1000))
        else: 未检出.append(c0['镜'])
    if 误差:
        m = max(abs(e) for _, e in 误差); flag('卡点', m <= 50, f'检出 {len(误差)}/{len(ev["切点"])} 个设计切点，最大误差 {m:.0f} ms（要求 ≤ 50）')
    if 未检出: print(f'       提示：这些镜头的切点没检出来（画面相近或很暗），人工看一眼：{未检出}')

print()
if 失败:
    print(f'验收不通过：{len(失败)} 项不达标 → {"、".join(失败)}'); sys.exit(1)
print('验收全部通过（人工清单另外逐条看）')
