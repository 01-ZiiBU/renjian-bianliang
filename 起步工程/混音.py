# 混音并和画面合成：整首配乐原样放（不剪、不拼、不加淡出，只整体调增益）+ 合成音效，整体做到 −13.5 LUFS、真峰值 ≤ −1 dBTP
# 音效只放三类时刻：东西出现（闪粒；翻牌发牌的闷响也算这一类）、碎裂、砸字（低频冲击）；另有撤鼓末尾的上升扫频、关机的「啪」+ 电流嘶声下滑
# 音效全部用代码合成，不用外部素材；每个音效按「比当地音乐低多少 dB」放（节拍表 配置.音效 里的 相对，一般 −6 ~ −10）
#
# 用法（在本目录下）：uv run --with numpy python 混音.py <画面.mp4> <成片.mp4> [--bgm <曲子路径>] [--正式]
#                      uv run --with numpy python 混音.py --只检查 [--bgm <曲子路径>]     正式出片前先核配乐，不混音
#                      uv run --with numpy python 混音.py --生成测试音 <输出.wav>           演示用：按节拍表的拍网格和总长生成一段测试音（鼓点 + 和声垫底），代替配乐
#   一般不直接调：node 渲染.mjs 总装 会调用它（带 --正式）。本文件属于公共层，各分片不许改
#   （没有 uv 时：pip install numpy，再 python3 混音.py ...）
#   --bgm 不写时用 素材/Chaikovsky - Anthony El Mejor.m4a（也可以用环境变量 RJ_BGM 指定）
#   --正式：配乐缺失、解码失败、配乐时长和节拍表 总秒 相差超过 0.5 秒，直接报错退出，不生成成片
#   不加 --正式 就是演示模式：找不到曲子照样出片（只有音效、不做响度归一），曲子比画面长就截到画面长度
# 音效事件从 node 渲染.mjs 事件 读（和画面同一份节拍表）；换节拍表用环境变量 RJ_BEATS，和渲染时保持一致
# 依赖：numpy、node、ffmpeg（从 PATH 找；也可以用环境变量 FFMPEG 指定路径）
import json, os, re, shutil, subprocess, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
FF = os.environ.get('FFMPEG') or shutil.which('ffmpeg')
if not FF:
    sys.exit('找不到 ffmpeg：先安装（Ubuntu: sudo apt install ffmpeg），或用环境变量 FFMPEG 指定路径')
args = [a for a in sys.argv[1:]]
正式 = '--正式' in args; 只检查 = '--只检查' in args
测试音 = None
if '--生成测试音' in args:
    i = args.index('--生成测试音'); 测试音 = args[i + 1]; del args[i:i + 2]
args = [a for a in args if a not in ('--正式', '--只检查')]
if 只检查: 正式 = True
bgm = os.environ.get('RJ_BGM') or os.path.join(HERE, '素材', 'Chaikovsky - Anthony El Mejor.m4a')
if '--bgm' in args:
    i = args.index('--bgm'); bgm = args[i + 1]; del args[i:i + 2]
if len(args) < 2 and not 只检查 and not 测试音:
    sys.exit('用法：python 混音.py <画面.mp4> <成片.mp4> [--bgm <曲子路径>] [--正式]')
video, out = (args + [None, None])[:2]
OUTD = os.path.join(HERE, '_缓存'); os.makedirs(OUTD, exist_ok=True)
SR = 44100
rng = np.random.default_rng(21)

ev = json.loads(subprocess.run(['node', os.path.join(HERE, '渲染.mjs'), '事件'], capture_output=True, text=True, check=True, cwd=HERE).stdout)
N = int(round(ev['总秒'] * SR)); TOTAL = N / SR   # 和画面同长（画面帧数就是按 总秒 算的）

if 测试音:  # 132 BPM 的鼓点 + 一个和声垫底，长度正好等于 总秒；拍网格从节拍表的切点反推不了，这里直接用 0.071 + i × 60/132
    t = np.arange(N) / SR; y = np.zeros(N)
    for f0 in (110, 165, 220, 277): y += 0.05 * np.sin(2 * np.pi * f0 * t)
    beat = 60 / 132; k = 0
    while True:
        at = 0.071 + k * beat
        if at >= TOTAL: break
        i0 = int(at * SR); L = min(int(0.25 * SR), N - i0); tt = np.arange(L) / SR
        y[i0:i0 + L] += 0.6 * np.sin(2 * np.pi * (50 + 70 * np.exp(-tt * 30)) * tt) * np.exp(-tt * 14)
        k += 1
    y = np.stack([y, y], 1) * 0.5
    subprocess.run([FF, '-y', '-v', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-c:a', 'pcm_s16le', 测试音], input=y.astype(np.float32).tobytes(), check=True)
    print(f'测试音 → {测试音}（{TOTAL:.2f} 秒，只用于演示）'); sys.exit(0)

def decode(path):
    r = subprocess.run([FF, '-v', 'error', '-xerror', '-i', path, '-vn', '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'], capture_output=True)
    if r.returncode != 0 or len(r.stdout) < SR * 8:
        return None, (r.stderr.decode('utf-8', 'replace').strip() or '解码出来是空的')
    return np.frombuffer(r.stdout, np.float32).reshape(-1, 2).astype(np.float64), ''
def 停(msg):
    sys.exit(f'【正式模式，已停止，没有生成成片】{msg}')

# ---------- 1. 配乐：整首原样 ----------
有配乐 = os.path.exists(bgm)
if 正式:
    if not 有配乐: 停(f'找不到配乐：{bgm}。把曲子放到 素材/，或用 --bgm 指定')
    music, err = decode(bgm)
    if music is None: 停(f'配乐解码失败：{bgm}\n  {err}')
    差 = len(music) / SR - ev['总秒']
    if abs(差) > 0.5: 停(f'配乐 {len(music) / SR:.2f} 秒，节拍表 总秒 {ev["总秒"]:.2f} 秒，相差 {差:+.2f} 秒（允许 ±0.5）。多半是曲子版本不对，先用 节拍分析.mjs 核对')
    print(f'配乐检查通过：{bgm}，{len(music) / SR:.2f} 秒，节拍表 {ev["总秒"]:.2f} 秒')
    if 只检查: sys.exit(0)
    music = music[:N] if len(music) >= N else np.vstack([music, np.zeros((N - len(music), 2))])
elif 有配乐:
    music, err = decode(bgm)
    if music is None: sys.exit(f'配乐解码失败：{bgm}\n  {err}')
    if len(music) > N + SR:
        print(f'提示：曲子 {len(music) / SR:.2f} 秒，画面只有 {TOTAL:.2f} 秒，配乐截到画面长度。正式一期画面要盖满整首（约 109.78 秒），这里只是演示')
    music = music[:N] if len(music) >= N else np.vstack([music, np.zeros((N - len(music), 2))])
else:
    print(f'【演示模式】没找到配乐：{bgm}\n  → 照样出片：只有音效、没有配乐，不做响度归一。正式出片必须有配乐，获取方法见 README.md')
    music = np.zeros((N, 2))

# ---------- 2. 音效（全部合成） ----------
def t_(dur): return np.arange(int(dur * SR)) / SR
def bandnoise(dur, lo, hi):
    n = int(dur * SR); X = np.fft.rfft(rng.standard_normal(n)); f = np.fft.rfftfreq(n, 1 / SR)
    X[(f < lo) | (f > hi)] = 0; y = np.fft.irfft(X, n); return y / (np.abs(y).max() + 1e-9)
def 低频冲击(dur=0.9):  # 砸字：90→38 Hz 下滑正弦 + 一声短促的起音咔
    t = t_(dur); fq = 38 + 52 * np.exp(-t * 9); ph = 2 * np.pi * np.cumsum(fq) / SR
    y = np.sin(ph) * np.exp(-t * 4.2) * np.minimum(1, t / 0.003)
    y += 0.35 * bandnoise(dur, 80, 2500) * np.exp(-t * 60)
    return y
def 闪粒(dur=0.9, n=26):  # 出现：一串 4–10 kHz 的小亮点，快速衰减
    t = t_(dur); y = np.zeros_like(t)
    for _ in range(n):
        st = rng.uniform(0, dur * 0.55); f = rng.uniform(4000, 10000); i0 = int(st * SR); tt = t[: len(t) - i0]
        y[i0:] += np.sin(2 * np.pi * f * tt) * np.exp(-tt * rng.uniform(18, 40)) * rng.uniform(0.3, 1)
    y += 0.25 * bandnoise(dur, 6000, 14000) * np.exp(-t * 5) * np.minimum(1, t / 0.02)
    return y / np.abs(y).max()
def 玻璃裂(dur=0.6):  # 碎裂：一声脆裂 + 几粒碎响
    t = t_(dur); y = bandnoise(dur, 1800, 11000) * np.exp(-t * 14) * np.minimum(1, t / 0.002)
    for _ in range(14):
        st = rng.uniform(0.01, 0.3) ** 1.3; i0 = int(st * SR); L = int(0.01 * SR)
        if i0 + L < len(t): y[i0:i0 + L] += bandnoise(0.01, 3000, 12000) * np.exp(-np.arange(L) / SR * 400) * rng.uniform(0.3, 1.0)
    return y / np.abs(y).max()
def 上升扫频(dur):  # 撤鼓末尾：带通噪声中心频率从 300 Hz 扫到 6 kHz，渐强，到砸回拍正好收住
    n = int(dur * SR); fr, hop = 2048, 512; x = rng.standard_normal(n + fr); win = np.hanning(fr); y = np.zeros(n + fr)
    f = np.fft.rfftfreq(fr, 1 / SR)
    for i in range(0, n, hop):
        p = i / n; c = 300 * (20 ** p)
        X = np.fft.rfft(x[i:i + fr] * win) * np.exp(-((np.log(f + 1) - np.log(c)) ** 2) / 0.12)
        y[i:i + fr] += np.fft.irfft(X, fr) * win
    y = y[:n]; prog = np.arange(n) / n
    y = y / (np.abs(y).max() + 1e-9) * (prog ** 2.2)
    k = int(0.006 * SR); y[-k:] *= np.linspace(1, 0, k)
    return y
def 关机():  # 「啪」：短促宽带脉冲 + 低频顿击；随后高频电流嘶声，音高往下滑并衰减
    dur = 1.0; t = t_(dur)
    pa = bandnoise(dur, 200, 12000) * np.exp(-t * 140)
    thump = np.sin(2 * np.pi * np.cumsum(55 + 60 * np.exp(-t * 30)) / SR) * np.exp(-t * 18) * 0.8
    fq = 14500 * np.exp(-t * 2.2) + 1500; whine = np.sin(2 * np.pi * np.cumsum(fq) / SR) * 0.22
    hiss = bandnoise(dur, 5000, 15000) * 0.5
    tail = (whine + hiss) * np.exp(-t * 3.2) * np.minimum(1, t / 0.01)
    y = pa + thump + tail; return y / np.abs(y).max()
def 闷响():  # 翻牌发牌：每落一张牌一声短促的闷响（短的低频顿击 + 一点纸面摩擦）
    dur = 0.3; t = t_(dur); fq = 70 + 40 * np.exp(-t * 25)
    y = np.sin(2 * np.pi * np.cumsum(fq) / SR) * np.exp(-t * 22) * np.minimum(1, t / 0.002)
    y += 0.25 * bandnoise(dur, 300, 3000) * np.exp(-t * 80)
    return y / np.abs(y).max()
合成 = {'砸字': 低频冲击, '闪粒': 闪粒, '碎裂': 玻璃裂, '关机': 关机, '闷响': 闷响}

def rms_db(x): return 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-12)
music_mono = music.mean(1)
def 当地音乐db(t0, win=0.9):  # 事件前后音乐的 RMS；撤鼓里很静时按 −30 dBFS 兜底；没有配乐时按 −24 dBFS 算
    if not 有配乐: return -24
    a, b = int(max(0, t0 - win / 2) * SR), int(min(TOTAL, t0 + win / 2) * SR)
    return max(rms_db(music_mono[a:b]), -30)

sfx = np.zeros(N); 记录 = []
for e in ev['事件']:
    name, rel = e['类型'], e.get('相对', -8)
    if name == '扫频':
        t0, t1 = e['起秒'], e['止秒']; y = 上升扫频(t1 - t0); at = t0; ref = 当地音乐db(t1 - 0.3, 0.6); loud = y[-int(0.4 * SR):]
    else:
        if name not in 合成: sys.exit(f'不认识的音效类型：{name}（可用：砸字 闪粒 碎裂 扫频 关机 闷响）')
        at = e['秒']; y = 合成[name](); ref = 当地音乐db(at - 0.2 if name == '关机' else at); loud = y[: int(0.25 * SR)]
    target = ref + rel
    g = 10 ** ((target - rms_db(loud)) / 20); i0 = int(round(at * SR))
    if i0 >= N: continue
    L = min(len(y), N - i0); sfx[i0:i0 + L] += y[:L] * g
    记录.append({'音效': name, '拍': e['拍'], '秒': round(at, 3), '当地音乐dBFS': round(float(ref), 1), '音效dBFS': round(float(target), 1)})
mix = music + sfx[:, None]

# ---------- 3. 响度：整体增益到 −13.5 LUFS，限幅器只压真峰值 ----------
tmp = os.path.join(OUTD, '混音_未归一.wav'); out_wav = os.path.join(OUTD, '混音.wav')
def write_wav(path, x):
    subprocess.run([FF, '-y', '-v', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-c:a', 'pcm_f32le', path], input=np.clip(x, -4, 4).astype(np.float32).tobytes(), check=True)
def 量(path):
    return subprocess.run([FF, '-hide_banner', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True).stderr
def I_of(e):
    v = re.findall(r'I:\s+(-?[0-9.]+) LUFS', e); return float(v[-1]) if v else -70.0
write_wav(tmp, mix)
g = (-13.5 - I_of(量(tmp))) if 有配乐 else 0.0
for _ in range(4):
    subprocess.run([FF, '-y', '-v', 'error', '-i', tmp, '-af', f'volume={g:.2f}dB,alimiter=limit=0.82:attack=2:release=50:level=false,aresample={SR}', '-c:a', 'pcm_s24le', out_wav], check=True)
    if not 有配乐: break
    d = -13.5 - I_of(量(out_wav))
    if abs(d) < 0.08: break
    g += d
lu = 量(out_wav)
I = I_of(lu); TP = (re.findall(r'Peak:\s+(-?[0-9.]+) dBFS', lu) or ['?'])[-1]
print(f'混音：{"有配乐" if 有配乐 else "无配乐（只有音效）"}，增益 {g:+.2f} dB，综合响度 {I} LUFS，真峰值 {TP} dBTP，时长 {TOTAL:.2f} 秒')
for r in 记录: print('  ', r)

# ---------- 4. 和画面合成 ----------
os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
subprocess.run([FF, '-y', '-v', 'error', '-i', video, '-i', out_wav, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-shortest', out], check=True)
print('成片 →', out)
