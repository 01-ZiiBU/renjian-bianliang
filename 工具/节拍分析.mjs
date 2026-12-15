// 节拍分析：测一首曲子的 BPM、第一拍，列出拍网格，并按低频能量找出「撤鼓」段和「砸回」拍
// 用法：node 节拍分析.mjs <音频文件> [--bpm 120-140] [--json 输出.json]
//   音频文件：m4a / mp3 / wav / mp4 都行，用 PATH 里的 ffmpeg 解码（也可以用环境变量 FFMPEG 指定 ffmpeg 路径）
//   --bpm：梳状拟合的搜索范围，默认 120-140
// 输出：
//   1. BPM、第一拍 B0、拍网格公式 t(Bi) = B0 + i × 60/BPM
//   2. 四种小节相位（i mod 4）各自的低频起音总和，最大的那个通常就是小节重拍
//   3. 撤鼓段：连续 ≥ 4 拍、低频能量比全曲中位低 12 dB 以上；撤鼓结束后的第一拍记为砸回
//   4. 逐拍表：拍号、秒、低频 dB（相对全曲中位）、全频 dB、起音强度
// 依赖：Node 18+、ffmpeg。不需要 npm 包。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const args = process.argv.slice(2);
if (!args[0] || args[0].startsWith('--')) { console.error('用法：node 节拍分析.mjs <音频文件> [--bpm 120-140] [--json 输出.json]'); process.exit(1); }
const opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const [lo, hi] = (opt('--bpm') ?? '120-140').split('-').map(Number);
const FF = process.env.FFMPEG || 'ffmpeg';
const SR = 22050;
const dec = spawnSync(FF, ['-v', 'error', '-i', args[0], '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
if (dec.status !== 0) { console.error('ffmpeg 解码失败：', dec.stderr?.toString() || dec.error?.message); process.exit(1); }
const buf = dec.stdout, x = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4));
const DUR = x.length / SR;

// ---------- 频谱通量（起音）、低频通量、低频能量、全频能量 ----------
const N = 1024, HOP = 128, fr = SR / HOP;
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len;
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const c = Math.cos(a * k), s = Math.sin(a * k), p = i + k, q = p + len / 2;
      const vr = re[q] * c - im[q] * s, vi = re[q] * s + im[q] * c;
      re[q] = re[p] - vr; im[q] = im[p] - vi; re[p] += vr; im[p] += vi;
    }
  }
}
const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
const frames = Math.max(0, Math.floor((x.length - N) / HOP));
const flux = new Float32Array(frames), lowFlux = new Float32Array(frames), lowE = new Float32Array(frames), allE = new Float32Array(frames);
let prev = new Float32Array(N / 2);
const kLow = Math.round(150 * N / SR);
for (let f = 0; f < frames; f++) {
  const re = new Float32Array(N), im = new Float32Array(N);
  for (let i = 0; i < N; i++) re[i] = x[f * HOP + i] * win[i];
  fft(re, im);
  let s = 0, sl = 0, el = 0, ea = 0; const mag = new Float32Array(N / 2);
  for (let k = 1; k < N / 2; k++) {
    const m2 = re[k] * re[k] + im[k] * im[k]; ea += m2; if (k <= kLow) el += m2;
    mag[k] = Math.log1p(100 * Math.sqrt(m2)); const d = mag[k] - prev[k];
    if (d > 0) { s += d; if (k <= kLow) sl += d; }
  }
  flux[f] = s; lowFlux[f] = sl; lowE[f] = el; allE[f] = ea; prev = mag;
}
const maxOf = a => { let m = 0; for (const v of a) if (v > m) m = v; return m || 1; };
const F = flux.map(v => v / maxOf(flux)), FL = lowFlux.map(v => v / maxOf(lowFlux));
const at = (a, t) => { const i = t * fr, i0 = Math.floor(i); return i0 < 0 || i0 + 1 >= a.length ? 0 : a[i0] * (1 - (i - i0)) + a[i0 + 1] * (i - i0); };

// ---------- 梳状拟合 BPM 和第一拍 ----------
let best = { s: -1, bpm: lo, ph: 0 };
for (let bpm = lo; bpm <= hi + 1e-9; bpm += 0.01) {
  const p = 60 / bpm;
  for (let ph = 0; ph < p; ph += 0.002) { let s = 0; for (let t = ph; t < DUR; t += p) s += at(F, t); if (s > best.s) best = { s, bpm, ph }; }
}
const BEAT = 60 / best.bpm, B0 = best.ph, Bt = k => B0 + k * BEAT, NB = Math.floor((DUR - B0) / BEAT);
console.log(`时长 ${DUR.toFixed(2)} 秒`);
console.log(`BPM ${best.bpm.toFixed(2)}  第一拍 B0 = ${B0.toFixed(3)} 秒  拍长 ${BEAT.toFixed(4)} 秒`);
console.log(`拍网格：t(Bi) = ${B0.toFixed(3)} + i × ${BEAT.toFixed(5)} 秒，共 ${NB + 1} 拍（B0–B${NB}）`);

// ---------- 逐拍统计 ----------
const dB = v => 10 * Math.log10(v + 1e-12);
const rows = [];
for (let k = 0; k <= NB; k++) {
  const a = Math.floor(Bt(k) * fr), b = Math.min(frames, Math.floor(Bt(k + 1) * fr));
  let sl = 0, sa = 0, n = 0; for (let f = Math.max(0, a); f < b; f++) { sl += lowE[f]; sa += allE[f]; n++; }
  let on = 0; for (let d = -0.05; d <= 0.05; d += 1 / fr) on = Math.max(on, at(F, Bt(k) + d));
  let onL = 0; for (let d = -0.05; d <= 0.05; d += 1 / fr) onL = Math.max(onL, at(FL, Bt(k) + d));
  rows.push({ 拍: k, 秒: +Bt(k).toFixed(3), 低频: dB(sl / Math.max(n, 1)), 全频: dB(sa / Math.max(n, 1)), 起音: on, 低频起音: onL });
}
const med = a => { const s = [...a].sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
const mL = med(rows.map(r => r.低频)), mA = med(rows.map(r => r.全频));
for (const r of rows) { r.低频 = +(r.低频 - mL).toFixed(1); r.全频 = +(r.全频 - mA).toFixed(1); r.起音 = +r.起音.toFixed(2); r.低频起音 = +r.低频起音.toFixed(2); }

// 小节相位
const phase = [0, 1, 2, 3].map(p => rows.filter(r => r.拍 % 4 === p).reduce((s, r) => s + r.低频起音, 0));
const pBest = phase.indexOf(Math.max(...phase));
console.log(`小节相位（i mod 4 的低频起音总和）：${phase.map((v, i) => `${i}:${v.toFixed(1)}`).join('  ')}  → 小节重拍多半在 i ≡ ${pBest} (mod 4)，砸回拍落在哪个相位就取哪个`);

// 撤鼓段与砸回
const drops = []; let st = -1;
for (const r of rows) {
  const isDrop = r.低频 < -12;
  if (isDrop && st < 0) st = r.拍;
  if (!isDrop && st >= 0) { if (r.拍 - st >= 4) drops.push([st, r.拍]); st = -1; }
}
if (st >= 0 && NB + 1 - st >= 4) drops.push([st, NB + 1]);
console.log('撤鼓段（低频比全曲中位低 12 dB 以上、连续 ≥ 4 拍；按阈值判定，前一两拍可能已经开始往下掉，看逐拍表）：');
if (!drops.length) console.log('  没找到');
for (const [a, b] of drops) console.log(`  B${a}–B${b - 1}  ${Bt(a).toFixed(2)}–${Bt(b).toFixed(2)} 秒（${(Bt(b) - Bt(a)).toFixed(1)} 秒）  → ` + (b <= NB ? `砸回 B${b} = ${Bt(b).toFixed(2)} 秒，低频回到 ${rows[b].低频} dB` : '一直到曲尾，是曲子自己的淡出，不算撤鼓'));

console.log('\n拍号   秒       低频dB  全频dB  起音');
for (const r of rows) console.log(`B${String(r.拍).padEnd(4)} ${r.秒.toFixed(3).padStart(8)}  ${String(r.低频).padStart(6)}  ${String(r.全频).padStart(6)}  ${r.起音.toFixed(2)}${r.起音 > 0.5 ? ' 强' : ''}`);
const jo = opt('--json');
if (jo) { fs.writeFileSync(jo, JSON.stringify({ bpm: best.bpm, B0, beat: BEAT, 时长: DUR, 小节重拍相位: pBest, 撤鼓: drops.map(([a, b]) => ({ 起拍: a, 止拍: b - 1, 起秒: Bt(a), 止秒: Bt(b), 砸回拍: b <= NB ? b : null, 砸回秒: b <= NB ? Bt(b) : null, 曲尾淡出: b > NB })), 逐拍: rows }, null, 1)); console.log('已写', jo); }
