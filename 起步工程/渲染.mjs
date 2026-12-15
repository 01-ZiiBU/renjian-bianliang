// 人间变量 逐帧渲染引擎（Node + @napi-rs/canvas 画 1920×1080、30 fps，ffmpeg 编码）。本文件属于公共层，各分片不许改
// 「渲什么」分两处：节拍表.mjs（配置 + 分片表，总控写）和 镜头/分片N.mjs（每一路只写自己那一个文件，美术放 美术/分片N/）
// 渲染器启动时自动读 镜头/ 下所有 分片N.mjs，汇总成全片镜头表、音效表、砸字表
// 每帧顺序：内容（含镜头运动）→ bloom → 色温 → 高光肩部 → 字层（画内大字、翻牌）→ 暗角 → 底部压暗 → 飘尘 → 颗粒 → 字幕和顶部小字
// 关机拍之后不再画内容：冻住关机前一帧，做显像管关机，余光里亮出 ID「人间变量」（关机段属于最后一个分片）
//
// 用法（工作目录：本目录）：
//   node 渲染.mjs 表                       列出分片表和每镜的拍、帧、秒（缺哪个分片文件会标出来）
//   node 渲染.mjs 静帧 <秒> [<秒> ...]      出静帧到 _缓存/静帧/，并打印暗部、高光占比（只要这一秒所在的分片文件在就行）
//   node 渲染.mjs 分片 <N>                  渲第 N 路的帧区间（1080p 无声）→ 输出/分段/分片N.mp4 + 分片N.json，再跑这一段的构图总表
//   node 渲染.mjs 总装 <成片名>             检查各段首尾相接、不重不漏 → 无损拼接 → 拼接处逐帧比对 → 整首配乐混音 → 1080p 成品 + 720p 预览 → 自动验收
//   node 渲染.mjs 事件                      音效事件和设计切点的 JSON（混音.py、验收.py --切点 用）
//   node 渲染.mjs 校验                      核对公共层文件有没有被改（分片和总装开工前自动核）
//   node 渲染.mjs 锁定                      重新登记公共层的指纹（只有维护配方的人改了公共层后才用，分片不许跑）
// 换节拍表：环境变量 RJ_BEATS=<节拍表.mjs 路径>（镜头/ 文件夹跟着它找）
// 小机器：环境变量 RJ_JOBS=1 只开一个渲染进程（默认最多 8 个、不超过 CPU 核数减 1）
// ffmpeg / ffprobe 从 PATH 找，或用环境变量 FFMPEG、FFPROBE 指定；验收和构图总表工具从 RJ_TOOLS 或上级目录的 工具/ 找
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { spawn, spawnSync } from 'child_process';
import { fileURLToPath, pathToFileURL } from 'url';
import { ensureFonts, 粗宋, 找字体 } from './美术/字体.mjs';
import { W, H, PI, clamp, lerp, ease, easeOut, rng, 设呼吸, 设环境光 } from './美术/场景.mjs';
import { 组件路径 } from './美术/剪影人.mjs';
const require = createRequire(import.meta.url);
const { createCanvas } = require('@napi-rs/canvas');
const here = path.dirname(fileURLToPath(import.meta.url));
const CACHE = path.join(here, '_缓存'), OUT = path.join(here, '输出'), SEG = path.join(OUT, '分段');
const FF = process.env.FFMPEG || 'ffmpeg', FP = process.env.FFPROBE || 'ffprobe';
const [cmd, ...args] = process.argv.slice(2);
ensureFonts();

// ---------- 公共层指纹：这些文件各分片不许改 ----------
const 公共层文件 = () => ({
  '渲染.mjs': path.join(here, '渲染.mjs'), '混音.py': path.join(here, '混音.py'), '出片.sh': path.join(here, '出片.sh'),
  '美术/场景.mjs': path.join(here, '美术/场景.mjs'), '美术/剪影人.mjs': path.join(here, '美术/剪影人.mjs'), '美术/大字.mjs': path.join(here, '美术/大字.mjs'),
  '美术/翻牌.mjs': path.join(here, '美术/翻牌.mjs'), '美术/字体.mjs': path.join(here, '美术/字体.mjs'),
  '剪影人体.mjs': 组件路径, 'NotoSerifSC-Black.otf': 找字体(),
});
const 指纹 = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const 锁文件 = path.join(here, '公共层.json');
function 校验公共层(严格 = true) {
  if (!fs.existsSync(锁文件)) { if (严格) { console.error('缺 公共层.json'); process.exit(1); } return; }
  const 锁 = JSON.parse(fs.readFileSync(锁文件, 'utf8')), 改了 = [];
  for (const [k, p] of Object.entries(公共层文件())) if (锁[k] !== 指纹(p)) 改了.push(k);
  if (改了.length) { console.error(`公共层被改动，不能继续：${改了.join('、')}\n各分片只许新建 镜头/分片N.mjs 和 美术/分片N/；公共层要改，先找维护配方的人`); process.exit(1); }
}
if (cmd === '锁定') {
  const 锁 = Object.fromEntries(Object.entries(公共层文件()).map(([k, p]) => [k, 指纹(p)]));
  fs.writeFileSync(锁文件, JSON.stringify(锁, null, 1) + '\n'); console.log('已登记公共层指纹 →', 锁文件); process.exit(0);
}
if (cmd === '校验') { 校验公共层(); console.log('公共层没有被改动'); process.exit(0); }

// ---------- 读节拍表和各分片 ----------
const 表路径 = path.resolve(process.env.RJ_BEATS ?? path.join(here, '节拍表.mjs'));
const { 配置, 分片表 } = await import(pathToFileURL(表路径).href);
const 镜头目录 = path.join(path.dirname(表路径), '镜头');
const 已有分片 = new Map();
for (const f of fs.existsSync(镜头目录) ? fs.readdirSync(镜头目录) : []) {
  const m = /^分片(\d+)\.mjs$/.exec(f); if (!m) continue;
  已有分片.set(+m[1], await import(pathToFileURL(path.join(镜头目录, f)).href));
}
const 镜 = [], 砸字拍 = [], 音效表 = [];
for (const [n, mod] of [...已有分片].sort((a, b) => a[0] - b[0])) {
  for (const m of mod.镜 ?? []) 镜.push({ ...m, 分片: n });
  for (const z of mod.砸字 ?? []) 砸字拍.push(z);
  for (const e of mod.音效 ?? []) 音效表.push({ ...e, 分片: n });
}
镜.sort((a, b) => a.b0 - b.b0);

// ---------- 时间网格 ----------
const FPS = 30;
const BEAT = 60 / 配置.BPM, B0 = 配置.B0;
const B = k => (k === 0 ? 0 : B0 + BEAT * k);   // 第 k 拍的秒数（第 0 拍算 0 秒，片头从 0 开始）
const F = k => Math.round(B(k) * FPS);
const OFF = F(配置.关机拍);                       // 关机起始帧
const 总秒 = 配置.总秒 ?? B(配置.关机拍) + 2.6;
const TOTAL = Math.ceil(总秒 * FPS);
const ID_OUT0 = Math.round((配置.ID停到 ?? B(配置.关机拍) + 1.9) * FPS), ID_OUT1 = Math.round((配置.ID淡完 ?? B(配置.关机拍) + 2.4) * FPS);
for (const m of 镜) { m.f0 = F(m.b0); m.f1 = F(m.b1); }
// 第 n 路的帧区间：[F(b0), F(b1))；最后一路连关机段一起，止于 TOTAL
const 分片帧 = p => [F(p.b0), p === 分片表.at(-1) ? TOTAL : F(p.b1)];

// ---------- 自检（不通过直接报错，不渲） ----------
// 分片表首尾相接、从 B0 到关机拍；每个在场的分片文件，镜头正好铺满自己的拍区间（推镜、字幕都不能跨分片）
// 全片模式（表、事件、总装）还要求所有分片文件都在、全片镜头首尾相接
// 字幕区间按帧算、左闭右开：[F(起拍), F(止拍))，相邻两句在换句那一帧只画新的一句
const 全片命令 = ['表', '事件', '总装'].includes(cmd);
{
  const 错 = [];
  if (!分片表?.length) 错.push('节拍表.mjs 里缺 分片表');
  else {
    if (分片表[0].b0 !== 0) 错.push('分片表要从 B0 开始');
    分片表.forEach((p, i) => { if (p.n !== i + 1) 错.push(`分片表第 ${i + 1} 项编号要是 ${i + 1}`); if (p.b1 <= p.b0) 错.push(`分片${p.n} 止拍要大于起拍`); if (i && p.b0 !== 分片表[i - 1].b1) 错.push(`分片${p.n} 起拍 B${p.b0} 和上一路止拍 B${分片表[i - 1].b1} 不相接`); });
    if (分片表.at(-1).b1 !== 配置.关机拍) 错.push(`最后一路要止于关机拍 B${配置.关机拍}`);
  }
  for (const n of 已有分片.keys()) {
    const p = 分片表?.find(q => q.n === n); if (!p) { 错.push(`镜头/分片${n}.mjs 在分片表里没有`); continue; }
    const ms = 镜.filter(m => m.分片 === n);
    if (!ms.length) { 错.push(`分片${n} 没有镜头`); continue; }
    if (ms[0].b0 !== p.b0) 错.push(`分片${n} 第一镜要从 B${p.b0} 开始（现在是 B${ms[0].b0}）`);
    if (ms.at(-1).b1 !== p.b1) 错.push(`分片${n} 最后一镜要止于 B${p.b1}（现在是 B${ms.at(-1).b1}）`);
    ms.forEach((m, i) => { if (m.b1 <= m.b0) 错.push(`S${m.id} 止拍要大于起拍`); if (i && m.b0 !== ms[i - 1].b1) 错.push(`S${ms[i - 1].id} 止于 B${ms[i - 1].b1}，S${m.id} 却从 B${m.b0} 开始`); });
    for (const [k] of 已有分片.get(n).砸字 ?? []) if (k < p.b0 || k >= p.b1) 错.push(`分片${n} 的砸字拍 B${k} 不在本路区间内`);
    for (const e of 已有分片.get(n).音效 ?? []) { const k = Array.isArray(e.拍) ? e.拍[1] : e.拍; if (k < p.b0 || k > (n === 分片表.at(-1).n ? Infinity : p.b1)) 错.push(`分片${n} 的音效拍 ${JSON.stringify(e.拍)} 不在本路区间内`); }
  }
  const ids = 镜.map(m => m.id); if (new Set(ids).size !== ids.length) 错.push('镜头编号有重复（各路的 id 要全片唯一）');
  if (全片命令 && 分片表) for (const p of 分片表) if (!已有分片.has(p.n)) 错.push(`缺 镜头/分片${p.n}.mjs`);
  for (const m of 镜) {
    m.subF = (m.sub ?? []).map(([a, b, t]) => [F(m.b0 + a), F(m.b0 + b), t]).sort((p, q) => p[0] - q[0]);
    m.subF.forEach(([a, b, t], i) => { if (b <= a) 错.push(`S${m.id} 字幕「${t}」止拍要大于起拍`); if (b > m.f1) 错.push(`S${m.id} 字幕「${t}」超出本镜（跨镜请在下一镜接着写）`); if (i && a < m.subF[i - 1][1]) 错.push(`S${m.id} 字幕「${m.subF[i - 1][2]}」和「${t}」时间重叠`); });
  }
  if (错.length) { console.error('节拍表自检不通过：\n  ' + 错.join('\n  ')); process.exit(1); }
}

// ---------- 后期层 ----------
const 色温表 = { // multiply 一层主色 + screen 一层抬暗部
  cold: { mul: [212, 228, 255], lift: [3, 7, 15] },
  warm: { mul: [250, 228, 198], lift: [15, 9, 4] },
  gold: { mul: [255, 230, 190], lift: [18, 10, 3] },
  black: { mul: [236, 236, 236], lift: [2, 2, 2] },
};
const mixC = (a, b, k) => a.map((v, i) => Math.round(lerp(v, b[i], k)));
function grade(ctx, g, x = 0, w = W) {
  const c = Array.isArray(g) ? { mul: mixC(色温表[g[0]].mul, 色温表[g[1]].mul, g[2]), lift: mixC(色温表[g[0]].lift, 色温表[g[1]].lift, g[2]) } : 色温表[g];
  ctx.save();
  ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = `rgb(${c.mul})`; ctx.fillRect(x, 0, w, H);
  ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = `rgb(${c.lift})`; ctx.fillRect(x, 0, w, H);
  ctx.restore();
}
const q = createCanvas(W / 4, H / 4), qg = q.getContext('2d');
const q2 = createCanvas(W / 4, H / 4), q2g = q2.getContext('2d');
const q3 = createCanvas(W / 4, H / 4), q3g = q3.getContext('2d');
// bloom：降采样到 1/4 → 自乘三次压掉暗部 → 三层模糊（折合全分辨率约 12 / 40 / 120 px）screen 回贴
function bloom(c, k = 1) {
  const ctx = c.getContext('2d');
  qg.globalCompositeOperation = 'copy'; qg.drawImage(c, 0, 0, W / 4, H / 4);
  q2g.globalCompositeOperation = 'copy'; q2g.drawImage(q, 0, 0); q2g.globalCompositeOperation = 'multiply'; q2g.drawImage(q, 0, 0); q2g.drawImage(q, 0, 0);
  for (const [blur, a] of [[3, 0.45], [10, 0.4], [30, 0.3]]) {
    q3g.globalCompositeOperation = 'copy'; q3g.filter = `blur(${blur}px)`; q3g.drawImage(q2, 0, 0); q3g.filter = 'none';
    ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = a * k; ctx.drawImage(q3, 0, 0, W, H); ctx.restore();
  }
}
// 暗角：中心透明，角落 alpha 0.8
function vignette(ctx) {
  const g = ctx.createRadialGradient(W / 2, H * 0.48, H * 0.26, W / 2, H * 0.48, Math.hypot(W, H) / 2);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.6, 'rgba(0,0,0,0.36)'); g.addColorStop(1, 'rgba(0,0,0,0.8)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}
// 底部 18% 压暗，给字幕让位
function bottomDark(ctx) {
  const g = ctx.createLinearGradient(0, H * 0.82, 0, H); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.6)'); ctx.fillStyle = g; ctx.fillRect(0, H * 0.82, W, H * 0.18);
}
// 飘尘：固定种子，每粒的位置是时间的函数（缓慢上升 + 正弦漂移），帧间连续；镜头给了 dust 光柱框时框里再加一群，密度约 6 倍
const 尘 = (() => { const r = rng(777), a = [];
  for (let i = 0; i < 48; i++) a.push({ x: r() * W, y: r() * H, v: 3 + r() * 9, amp: 6 + r() * 18, ph: r() * 6.28, sz: 1 + r() * 2, al: 0.12 + r() * 0.35, big: false });
  for (let i = 0; i < 5; i++) a.push({ x: r() * W, y: r() * H, v: 2 + r() * 5, amp: 10 + r() * 20, ph: r() * 6.28, sz: 8 + r() * 12, al: 0.1 + r() * 0.08, big: true });
  const box = []; for (let i = 0; i < 160; i++) box.push({ u: r(), y: r(), v: 4 + r() * 10, amp: 4 + r() * 10, ph: r() * 6.28, sz: 1 + r() * 2.2, al: 0.25 + r() * 0.45 });
  return { a, box }; })();
function dust(ctx, T, box, warm) {
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const p of 尘.a) {
    const x = p.x + Math.sin(T * 0.6 + p.ph) * p.amp, y = ((p.y - p.v * T) % H + H) % H;
    if (p.big) { const g = ctx.createRadialGradient(x, y, 0, x, y, p.sz); g.addColorStop(0, `rgba(235,225,205,${p.al})`); g.addColorStop(1, 'rgba(235,225,205,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, p.sz, 0, PI * 2); ctx.fill(); }
    else { ctx.fillStyle = `rgba(232,226,214,${p.al})`; ctx.fillRect(x, y, p.sz, p.sz); }
  }
  if (box) { const [bx, by, bw, bh] = box, col = warm ? '255,222,170' : '220,232,250';
    for (const p of 尘.box) { const yy = by + (((p.y * bh - p.v * T) % bh) + bh) % bh, spread = bw * (0.35 + 0.65 * (yy - by) / bh);
      const x = bx + bw / 2 + (p.u - 0.5) * spread + Math.sin(T * 0.7 + p.ph) * p.amp;
      ctx.fillStyle = `rgba(${col},${p.al})`; ctx.fillRect(x, yy, p.sz, p.sz); } }
  ctx.restore();
}
// 颗粒：预生成 6 张 512×512 噪声图，每帧按帧号选一张、随机偏移平铺，overlay 叠
const 颗粒 = (() => { const out = [];
  for (let k = 0; k < 6; k++) { const c = createCanvas(512, 512), g = c.getContext('2d'), id = g.createImageData(512, 512), r = rng(900 + k);
    for (let i = 0; i < id.data.length; i += 4) { const u = r() + r() + r() - 1.5, v = clamp(128 + u * 90, 0, 255); id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255; }
    g.putImageData(id, 0, 0); out.push(c); }
  return out; })();
function grain(ctx, f) {
  const r = rng(f * 7 + 3), c = 颗粒[Math.floor(r() * 颗粒.length)], ox = Math.floor(r() * 512), oy = Math.floor(r() * 512);
  ctx.save(); ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = 0.16;
  ctx.translate(-ox, -oy); ctx.fillStyle = ctx.createPattern(c, 'repeat'); ctx.fillRect(0, 0, W + 512, H + 512); ctx.restore();
  ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = 0.022; ctx.translate(-((ox + 200) % 512), -oy); ctx.fillStyle = ctx.createPattern(c, 'repeat'); ctx.fillRect(0, 0, W + 512, H + 512); ctx.restore();
}
// 高光肩部：亮于 130 的部分往上拉（发光体的芯吃满），暗部和中间调不动
const 曲线表 = (() => { const t = new Uint8ClampedArray(256), TH = 130; for (let v = 0; v < 256; v++) t[v] = v < TH ? v : Math.min(255, v + (v - TH) * 1.1); return t; })();
function 肩部曲线(ctx) {
  const id = ctx.getImageData(0, 0, W, H), d = id.data;
  for (let i = 0; i < d.length; i += 4) { const l = (54 * d[i] + 183 * d[i + 1] + 19 * d[i + 2]) >> 8; if (l < 130) continue; const k = 曲线表[l] / Math.max(l, 1); d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; }
  ctx.putImageData(id, 0, 0);
}

// ---------- 字幕和顶部小字 ----------
// 字幕：思源宋体 Black 66 px、奶白 #F7F1E6，【】里是琥珀关键词 #F7BE6A，字距 +0.08em，单行居中，中心 y = 970（画高 90%）
// 中文标点和右括号、右引号前插 U+2060，避免标点落到行首
const 避头 = s => s.replace(/([，。！？：、；）」』”])/g, '\u2060$1');
const SUB = 66;
function subtitle(ctx, text, a = 1) {
  const parts = 避头(text).split(/(【[^】]*】)/).filter(Boolean).map(s => (s[0] === '【' ? [s.slice(1, -1), 1] : [s, 0]));
  ctx.save(); ctx.font = `900 ${SUB}px ${粗宋}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.globalAlpha = a;
  const sp = SUB * 0.08, chars = []; for (const [s, k] of parts) for (const ch of s) chars.push([ch, k]);
  const wOf = ch => (ch === '\u2060' ? 0 : ctx.measureText(ch).width + sp);
  let x = W / 2 - (chars.reduce((a2, [ch]) => a2 + wOf(ch), 0) - sp) / 2;
  for (const [ch, k] of chars) { if (ch === '\u2060') continue;
    ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 8; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(8,5,4,0.85)'; ctx.strokeText(ch, x, 970);
    ctx.shadowBlur = 0; ctx.fillStyle = k ? 'rgb(247,190,106)' : 'rgb(247,241,230)'; ctx.fillText(ch, x, 970); x += wOf(ch); }
  ctx.restore();
}
// 顶部：系列标（翻牌段，40 px，字距 0.4em）或出处（30 px，作者 + 年份 + 期刊，带一条顶部压暗）
function topText(ctx, text, isLabel, a = 1) {
  ctx.save(); ctx.textBaseline = 'middle'; ctx.textAlign = 'center'; ctx.globalAlpha = a;
  if (isLabel) { ctx.font = `900 40px ${粗宋}`; ctx.fillStyle = 'rgba(247,226,180,0.85)'; ctx.letterSpacing = '16px'; ctx.fillText(text, W / 2 + 8, 74); }
  else { const g = ctx.createLinearGradient(0, 20, 0, 110); g.addColorStop(0, 'rgba(0,0,0,0.6)'); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, 110);
    ctx.font = `900 30px ${粗宋}`; ctx.fillStyle = 'rgba(240,232,220,0.78)'; ctx.letterSpacing = '1px'; ctx.fillText(text, W / 2, 62); }
  ctx.restore();
}

// ---------- 字层：画内大字和翻牌单独画，不吃主画面的 bloom 和高光肩部；合成时压亮度、往琥珀金靠，字芯封顶不爆白 ----------
const 字层 = createCanvas(W, H), 字层ctx = 字层.getContext('2d'); let 字层用 = false;
function 字上(ctx, fn) { 字层ctx.setTransform(ctx.getTransform()); const r = fn(字层ctx); 字层ctx.setTransform(1, 0, 0, 1, 0, 0); 字层用 = true; return r; }
const 琥珀 = t => (t < 0.55 ? [124, 70, 32].map((v, i) => lerp(v, [212, 166, 97][i], t / 0.55)) : [212, 166, 97].map((v, i) => lerp(v, [246, 222, 176][i], (t - 0.55) / 0.45)));
const 字小 = createCanvas(W / 4, H / 4), 字小ctx = 字小.getContext('2d');
function 合字层(ctx) {
  if (!字层用) return;
  const id = 字层ctx.getImageData(0, 0, W, H), d = id.data;
  for (let i = 0; i < d.length; i += 4) { if (!d[i + 3]) continue;
    const r = d[i], g = d[i + 1], b = d[i + 2], t = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    if (r > b + 12) { const A = 琥珀(Math.min(1, t * 1.05)); d[i] = lerp(r, A[0], 0.5) * 0.95; d[i + 1] = lerp(g, A[1], 0.5) * 0.93; d[i + 2] = lerp(b, A[2], 0.5) * 0.9; } // 金：压饱和、压亮
    else { d[i] *= 0.88; d[i + 1] *= 0.88; d[i + 2] *= 0.88; } // 冰：只压亮
    const m = Math.max(d[i], d[i + 1], d[i + 2]); if (m > 236) { const k = 236 / m; d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; } }
  字层ctx.putImageData(id, 0, 0);
  字小ctx.globalCompositeOperation = 'copy'; 字小ctx.drawImage(字层, 0, 0, W / 4, H / 4);
  ctx.save(); ctx.globalCompositeOperation = 'screen';
  for (const [blur, a] of [[2, 0.22], [6, 0.12]]) { ctx.filter = `blur(${blur}px)`; ctx.globalAlpha = a; ctx.drawImage(字小, 0, 0, W, H); }
  ctx.restore();
  ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.drawImage(字层, 0, 0); ctx.restore();
}

// ---------- 一帧 ----------
const main = createCanvas(W, H), mctx = main.getContext('2d');
function 镜头(f) { for (const m of 镜) if (f >= m.f0 && f < m.f1) return m; throw new Error(`第 ${f} 帧不属于任何一镜`); }
function content(ctx, f) {
  字层ctx.setTransform(1, 0, 0, 1, 0, 0); 字层ctx.clearRect(0, 0, W, H); 字层用 = false;
  const T = f / FPS, m = 镜头(f), n = f - m.f0;
  const b = Math.max(0, (T - B0) / BEAT - m.b0);
  设呼吸(1 + 0.04 * Math.sin(2 * PI * T / (4 * BEAT)));
  const s = { T, τ: Math.max(0, T - m.f0 / FPS), b, n, t: clamp(n / Math.max(1, m.f1 - m.f0 - 1)), B, BEAT, 字上 };
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; ctx.filter = 'none';
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  // 镜头：cam = [支点 x, 支点 y, 每拍放大量, 起始倍数]，缓推就是每拍放大 0.6–1.2%；pan = [起 dx, 止 dx] 横移；砸字拍 5 帧抖动
  const [cx, cy, per = 0, z0 = 1] = m.cam ?? [960, 540, 0], z = z0 * (1 + per * b);
  let sx = 0, sy = 0;
  for (const [k, A] of 砸字拍) { const d = f - F(k); if (d >= 0 && d < 5) { const r = rng(k * 17 + d), amp = A * (1 - d / 5); sx += (r() - 0.5) * 2 * amp; sy += (r() - 0.5) * 2 * amp; } }
  if (m.pan) sx += lerp(m.pan[0], m.pan[1], ease(s.t));
  ctx.translate(cx + sx, cy + sy); ctx.scale(z, z); ctx.translate(-cx, -cy);
  设环境光((m.amb ?? 1) * 1.6, m.ambPos);
  m.draw(ctx, s);
  ctx.restore();
  return { m, s };
}
function post(c, f, m, s) {
  const ctx = c.getContext('2d');
  bloom(c, 1.5);
  const g = typeof m.grade === 'function' ? m.grade(s) : (m.grade ?? 'cold');
  if (g === 'split') { grade(ctx, 'cold', 0, W / 2); grade(ctx, 'warm', W / 2, W / 2); } else grade(ctx, g);
  肩部曲线(ctx);
  合字层(ctx);
  vignette(ctx); bottomDark(ctx);
  if (!m.nodust) dust(ctx, s.T, m.dust, g !== 'cold');
  grain(ctx, f);
}
function texts(ctx, m, s) {
  const f = Math.round(s.T * FPS), 本帧 = m.subF.filter(([a, b]) => f >= a && f < b);
  if (本帧.length > 1) throw new Error(`第 ${f} 帧同时有 ${本帧.length} 句字幕`); // 自检断言：每帧至多一句
  if (本帧.length) subtitle(ctx, 本帧[0][2]);
  const fade = m.topFade ? ease(s.n / 6) : 1;
  if (m.系列标) topText(ctx, 配置.系列标, true, fade);
  if (m.出处) topText(ctx, m.出处, false, fade);
}
// 电视关机：k = 关机起始后的帧。过曝 2 帧 → 6 帧压扁成亮横线（扫描线 + 色散，四周变黑）→ 4 帧收成中心亮点
//   → 亮点约 0.4 秒慢慢暗下，同时 ID「人间变量」在原位淡入（64 px，奶白，一点辉光）→ 停到 ID停到 → 淡到黑
let 冻结帧 = null;
function tvOff(c, f) {
  const k = f - OFF, ctx = c.getContext('2d');
  if (!冻结帧) { 冻结帧 = createCanvas(W, H); const fctx = 冻结帧.getContext('2d'); const { m, s } = content(fctx, OFF - 1); post(冻结帧, OFF - 1, m, s); texts(fctx, m, s); }
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.filter = 'none'; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  const cx = W / 2, cy = H / 2;
  if (k < 2) { // 过曝
    ctx.drawImage(冻结帧, 0, 0); ctx.globalCompositeOperation = 'screen'; ctx.drawImage(冻结帧, 0, 0);
    ctx.fillStyle = `rgba(255,250,240,${0.25 + 0.2 * k})`; ctx.fillRect(0, 0, W, H);
  } else if (k < 8) { // 垂直压扁成亮横线
    const e = easeOut((k - 1) / 7), hh = H * Math.max(0.006, 1 - e), off = 3 + 9 * e;
    for (const [dx, col] of [[-off, 'rgba(255,60,60,1)'], [off, 'rgba(60,120,255,1)'], [0, null]]) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = col ? 0.5 : 1;
      ctx.drawImage(冻结帧, 0, 0, W, H, dx, cy - hh / 2, W, hh);
      if (col) { ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = col; ctx.fillRect(dx, cy - hh / 2, W, hh); }
      ctx.restore();
    }
    ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = `rgba(235,242,255,${0.35 + 0.65 * e})`; ctx.fillRect(0, cy - hh / 2, W, hh); ctx.restore();
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; for (let y = cy - hh / 2; y < cy + hh / 2; y += 4) ctx.fillRect(0, y, W, 1.5); // 扫描线
    const g = ctx.createRadialGradient(cx, cy, W * (0.5 - 0.3 * e), cx, cy, W * 0.62); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; const lg = ctx.createLinearGradient(0, cy - 40, 0, cy + 40); lg.addColorStop(0, 'rgba(160,200,255,0)'); lg.addColorStop(0.5, `rgba(200,225,255,${0.5 * e})`); lg.addColorStop(1, 'rgba(160,200,255,0)'); ctx.fillStyle = lg; ctx.fillRect(0, cy - 40, W, 80); ctx.restore();
  } else if (k < 12) { // 横线收成中心亮点
    const e = easeOut((k - 7) / 5), lw = lerp(W * 0.95, 10, e), lh = lerp(6, 8, e);
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.shadowColor = 'rgba(190,220,255,1)'; ctx.shadowBlur = 30; ctx.fillStyle = 'rgb(250,252,255)';
    ctx.beginPath(); ctx.ellipse(cx, cy, lw / 2, lh / 2, 0, 0, PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,90,90,0.35)'; ctx.fillRect(cx - lw / 2 - 6, cy - 1, lw, 2); ctx.fillStyle = 'rgba(90,140,255,0.35)'; ctx.fillRect(cx - lw / 2 + 6, cy - 1, lw, 2);
    ctx.restore();
  } else { // 余光 + ID
    const dot = clamp(1 - (k - 12) / 12), idIn = ease((k - 12) / 14), idOut = 1 - ease((f - ID_OUT0) / Math.max(1, ID_OUT1 - ID_OUT0));
    if (dot > 0) { ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const r = 7 + 26 * (1 - dot), g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 4); g.addColorStop(0, `rgba(250,252,255,${dot})`); g.addColorStop(0.25, `rgba(190,220,255,${0.6 * dot})`); g.addColorStop(1, 'rgba(120,170,255,0)');
      ctx.fillStyle = g; ctx.fillRect(cx - r * 4, cy - r * 4, r * 8, r * 8); ctx.restore(); }
    const a = idIn * idOut;
    if (a > 0) { ctx.save(); ctx.font = `900 64px ${粗宋}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.letterSpacing = '19px';
      ctx.globalAlpha = a; ctx.shadowColor = 'rgba(255,236,200,0.55)'; ctx.shadowBlur = 18; ctx.fillStyle = 'rgb(247,241,230)'; ctx.fillText('人间变量', cx + 10, cy);
      ctx.shadowBlur = 0; ctx.fillText('人间变量', cx + 10, cy); ctx.restore(); }
  }
  ctx.restore();
  bloom(c, 0.8);
  if (f < ID_OUT1 + 6) grain(ctx, f);
}
export function renderFrame(f) {
  if (f >= OFF) { tvOff(main, f); return main; }
  const { m, s } = content(mctx, f);
  post(main, f, m, s);
  texts(mctx, m, s);
  return main;
}
function 统计(c) {
  const d = c.getContext('2d').getImageData(0, 0, W, H).data; let dark = 0, hi = 0, n = 0;
  for (let i = 0; i < d.length; i += 16) { const l = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; if (l < 0.15) dark++; if (l > 0.8) hi++; n++; }
  return `暗部 ${(dark / n * 100).toFixed(0)}%  高光 ${(hi / n * 100).toFixed(1)}%`;
}

// ---------- 命令行 ----------
function 查ffmpeg() {
  const r = spawnSync(FF, ['-version']);
  if (r.error || r.status !== 0) { console.error(`找不到 ffmpeg（${FF}）：先安装（Ubuntu: sudo apt install ffmpeg），或用环境变量 FFMPEG 指定路径`); process.exit(1); }
}
function ffmpegOut(out) { // 分段一律 1080p、libx264 同一组参数，总装时才能无损拼接
  return spawn(FF, ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-pix_fmt', 'yuv420p', '-r', String(FPS), out], { stdio: ['pipe', 'inherit', 'inherit'] });
}
async function writeFrame(p, buf) { if (!p.stdin.write(buf)) await new Promise(r => p.stdin.once('drain', r)); }
function 帧数(p) { return +spawnSync(FP, ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', p], { encoding: 'utf8' }).stdout.trim(); }
function 拼接(parts, out, dir) {
  fs.writeFileSync(path.join(dir, 'list.txt'), parts.map(p => `file '${p.replace(/'/g, "'\\''")}'`).join('\n'));
  const r = spawnSync(FF, ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(dir, 'list.txt'), '-c', 'copy', out], { stdio: 'inherit' });
  if (r.status !== 0) { console.error('拼接失败：' + out); process.exit(1); }
}
async function 多进程渲(a, b, out, tag) { // 帧区间 [a, b) 分给几个进程渲，再无损拼成一个文件
  const dir = path.join(CACHE, tag); fs.mkdirSync(dir, { recursive: true });
  const N = Math.max(1, Math.min(+(process.env.RJ_JOBS || 8), os.cpus().length - 1, Math.ceil((b - a) / 60))), seg = Math.ceil((b - a) / N), parts = [];
  await Promise.all(Array.from({ length: N }, (_, i) => { const x = a + i * seg, y = Math.min(b, x + seg), o = path.join(dir, `p${i}.mp4`); parts.push(o);
    return new Promise((ok, bad) => { spawn(process.execPath, [fileURLToPath(import.meta.url), '片段', x, y, o], { stdio: 'inherit', env: process.env }).on('close', c => (c ? bad(new Error('片段失败 ' + i)) : ok())); }); }));
  拼接(parts, out, dir);
}
function 找工具(name) { // RJ_TOOLS，再从本目录一级级往上找 工具/<name>
  if (process.env.RJ_TOOLS && fs.existsSync(path.join(process.env.RJ_TOOLS, name))) return path.join(process.env.RJ_TOOLS, name);
  let d = here; for (let i = 0; i < 8; i++) { const p = path.join(d, '工具', name); if (fs.existsSync(p)) return p; const up = path.dirname(d); if (up === d) break; d = up; }
  return null;
}
function 跑Python(script, argv) {
  const uv = spawnSync('uv', ['--version']).status === 0;
  return spawnSync(uv ? 'uv' : 'python3', uv ? ['run', '-q', '--with', 'numpy', '--with', 'pillow', 'python', script, ...argv] : [script, ...argv], { stdio: 'inherit', env: process.env }).status;
}
function 跑Python存(script, argv, file) { // 同上，另把输出存进文件（交付要附验收输出）
  const uv = spawnSync('uv', ['--version']).status === 0;
  const r = spawnSync(uv ? 'uv' : 'python3', uv ? ['run', '-q', '--with', 'numpy', '--with', 'pillow', 'python', script, ...argv] : [script, ...argv], { encoding: 'utf8', env: process.env, maxBuffer: 1 << 26 });
  process.stdout.write(r.stdout); process.stderr.write(r.stderr); fs.appendFileSync(file, r.stdout + r.stderr); return r.status;
}
function 解一帧(video, n) { // 从视频里解出第 n 帧（从 0 数），RGB
  const r = spawnSync(FF, ['-v', 'error', '-i', video, '-vf', `select=eq(n\\,${n})`, '-vsync', '0', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 });
  return r.stdout.length === W * H * 3 ? r.stdout : null;
}
function 帧差(rgb, rgba) { let s = 0, n = 0; for (let i = 0, j = 0; i < rgb.length; i += 12, j += 16) { s += Math.abs(rgb[i] - rgba[j]) + Math.abs(rgb[i + 1] - rgba[j + 1]) + Math.abs(rgb[i + 2] - rgba[j + 2]); n += 3; } return s / n; }
function 均值(buf, ch, step) { const c = [0, 0, 0]; let n = 0; for (let i = 0; i < buf.length; i += step * ch) { c[0] += buf[i]; c[1] += buf[i + 1]; c[2] += buf[i + 2]; n++; } return c.map(v => v / n); }

if (cmd === '静帧') {
  const dir = path.join(CACHE, '静帧'); fs.mkdirSync(dir, { recursive: true });
  for (const a of args) { const f = Math.round(parseFloat(a) * FPS), t0 = Date.now(), c = renderFrame(f);
    const p = path.join(dir, `t${parseFloat(a).toFixed(2).padStart(6, '0')}_S${f >= OFF ? '关机' : 镜头(f).id}.jpg`);
    fs.writeFileSync(p, c.toBuffer('image/jpeg', 88)); console.log('静帧', a, '秒 帧', f, f >= OFF ? '关机段' : '镜 S' + 镜头(f).id, 统计(c), Date.now() - t0, 'ms →', p); }
} else if (cmd === '片段') { // 内部用：片段 <起帧> <止帧> <输出.mp4>
  const [a, b, out] = [+args[0], +args[1], args[2]], p = ffmpegOut(out), t0 = Date.now();
  for (let f = a; f < b; f++) await writeFrame(p, renderFrame(f).data());
  p.stdin.end(); const code = await new Promise(r => p.on('close', r));
  if (code !== 0) { console.error(`编码失败（ffmpeg 退出码 ${code}）：${out}`); process.exit(1); }
  console.log(`片段 ${a}-${b} 完成 ${((Date.now() - t0) / 1000).toFixed(0)} 秒`);
} else if (cmd === '分片') {
  查ffmpeg(); 校验公共层();
  const n = +args[0], p = 分片表.find(q => q.n === n);
  if (!p) { console.error(`分片表里没有第 ${n} 路`); process.exit(1); }
  if (!已有分片.has(n)) { console.error(`缺 镜头/分片${n}.mjs`); process.exit(1); }
  const [a, b] = 分片帧(p), out = path.join(SEG, `分片${n}.mp4`); fs.mkdirSync(SEG, { recursive: true });
  console.log(`分片${n}：拍 B${p.b0}–B${p.b1}${p === 分片表.at(-1) ? ' + 关机段' : ''}，帧 ${a}–${b}（${b - a} 帧，1080p 无声）`);
  const t0 = Date.now(); await 多进程渲(a, b, out, `分片${n}`);
  const got = 帧数(out); if (got !== b - a) { console.error(`分片${n} 帧数 ${got}，应为 ${b - a}`); process.exit(1); }
  fs.writeFileSync(path.join(SEG, `分片${n}.json`), JSON.stringify({ 分片: n, 拍: [p.b0, p.b1], 帧起: a, 帧止: b, 帧数: got, 公共层: fs.existsSync(锁文件) ? 指纹(锁文件) : null, 镜: 镜.filter(m => m.分片 === n).map(m => m.id) }, null, 1));
  console.log(`分片${n} → ${out}（${got} 帧，用时 ${((Date.now() - t0) / 1000).toFixed(0)} 秒）`);
  const tool = 找工具('构图总表.py');
  if (tool) 跑Python(tool, [out, path.join(SEG, `分片${n}_构图总表.jpg`)]); else console.log('没找到 构图总表.py（设 RJ_TOOLS=<包>/工具），这一段的构图总表请手动跑');
} else if (cmd === '总装') {
  查ffmpeg(); 校验公共层();
  const name = args[0]; if (!name) { console.error('用法：node 渲染.mjs 总装 <成片名>'); process.exit(1); }
  // 1. 各段帧区间首尾相接、不重不漏，帧数对得上，公共层一致
  const segs = 分片表.map(p => { const j = path.join(SEG, `分片${p.n}.json`), v = path.join(SEG, `分片${p.n}.mp4`);
    if (!fs.existsSync(j) || !fs.existsSync(v)) { console.error(`缺第 ${p.n} 路的分段：先跑 node 渲染.mjs 分片 ${p.n}`); process.exit(1); }
    return { p, j: JSON.parse(fs.readFileSync(j, 'utf8')), v }; });
  let at = 0; const 错 = [];
  for (const { p, j, v } of segs) {
    const [a, b] = 分片帧(p);
    if (j.帧起 !== at) 错.push(`分片${p.n} 从第 ${j.帧起} 帧开始，应接在第 ${at} 帧（${j.帧起 > at ? '漏帧' : '重帧'}）`);
    if (j.帧起 !== a || j.帧止 !== b) 错.push(`分片${p.n} 渲的是 ${j.帧起}–${j.帧止}，分片表要求 ${a}–${b}（节拍表改过，要重渲）`);
    const got = 帧数(v); if (got !== j.帧止 - j.帧起) 错.push(`分片${p.n} 实际 ${got} 帧，应为 ${j.帧止 - j.帧起}`);
    if (fs.existsSync(锁文件) && j.公共层 !== 指纹(锁文件)) 错.push(`分片${p.n} 渲染时的公共层和现在不一致`);
    at = j.帧止;
  }
  if (at !== TOTAL) 错.push(`各段合计到第 ${at} 帧，全片应为 ${TOTAL} 帧`);
  for (const m of 镜.filter(m => m.占位)) 错.push(`S${m.id} 还是占位镜（分片${m.分片}），正式总装前要做完`);
  if (错.length) { console.error('总装检查不通过：\n  ' + 错.join('\n  ')); process.exit(1); }
  console.log(`分段检查通过：${segs.length} 路，帧 0–${TOTAL} 首尾相接、不重不漏`);
  // 2. 无损拼接
  fs.mkdirSync(OUT, { recursive: true });
  const 画面 = path.join(OUT, '画面_无声_1080p.mp4'); 拼接(segs.map(s => s.v), 画面, SEG);
  if (帧数(画面) !== TOTAL) { console.error(`拼接后 ${帧数(画面)} 帧，应为 ${TOTAL}`); process.exit(1); }
  // 3. 拼接处逐帧比对：每个接缝前后各 2 帧，从拼好的视频里解出来，和重新渲染的同一帧比：
  //    差值（只有压缩误差，要 < 5）→ 没有闪烁、坏帧；平均色差（YUV 转换本身约 1.5–2，要 < 4）→ 没有色差；
  //    再和重新渲染的上一帧比，不能比和本帧更像 → 没有跳帧、错位（画面静止时两者一样，不算）
  const 接缝 = segs.slice(1).map(s => s.j.帧起); let 坏 = 0;
  for (const c of 接缝) for (const f of [c - 2, c - 1, c, c + 1]) {
    const dec = 解一帧(画面, f), ref = Buffer.from(renderFrame(f).data()), prev = Buffer.from(renderFrame(f - 1).data());
    const d = dec ? 帧差(dec, ref) : Infinity, dp = dec ? 帧差(dec, prev) : Infinity;
    const md = dec ? (() => { const x = 均值(dec, 3, 64), y = 均值(ref, 4, 64); return Math.max(...x.map((v, i) => Math.abs(v - y[i]))); })() : Infinity;
    const ok = d < 5 && md < 4 && !(dp < d - 0.3); if (!ok) 坏++;
    console.log(`  接缝第 ${c} 帧附近 · 第 ${f} 帧：和重渲本帧差 ${d.toFixed(2)}（< 5），和重渲上一帧差 ${dp.toFixed(2)}，平均色差 ${md.toFixed(2)}（< 4）${ok ? '' : '  ← 不对'}`);
  }
  if (坏) { console.error(`拼接处有 ${坏} 帧对不上（跳帧、闪烁或色差），不出成品`); process.exit(1); }
  console.log('拼接处逐帧比对通过：没有跳帧、闪烁、色差');
  // 4. 整首配乐从 0 秒铺满 + 统一混音（音效由各分片的列表合并）→ 1080p 成品
  const 成品 = path.join(OUT, `${name}_1080p成品.mp4`), 预览 = path.join(OUT, `${name}_720p预览.mp4`);
  const mix = 跑Python(path.join(here, '混音.py'), [画面, 成品, '--正式']);
  if (mix !== 0) { console.error('混音没通过，没有生成成品'); process.exit(1); }
  // 配乐不断：关机前不许有 0.5 秒以上的静音
  const sd = spawnSync(FF, ['-hide_banner', '-i', 成品, '-t', String(B(配置.关机拍)), '-af', 'silencedetect=noise=-50dB:d=0.5', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const 静音 = [...sd.matchAll(/silence_start: ([0-9.]+)/g)].map(m => +m[1]);
  if (静音.length) { console.error(`配乐在 ${静音.map(t => t.toFixed(2)).join('、')} 秒处断了（0.5 秒以上静音），检查配乐`); process.exit(1); }
  console.log('配乐检查：从 0 秒到关机没有断');
  // 5. 720p 预览从成品缩出来（声音原样拷贝）
  const r = spawnSync(FF, ['-y', '-v', 'error', '-i', 成品, '-vf', 'scale=1280:720:flags=lanczos', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'copy', 预览], { stdio: 'inherit' });
  if (r.status !== 0) { console.error('720p 预览转码失败'); process.exit(1); }
  // 6. 自动验收（两条都验）
  const 事件 = path.join(OUT, '事件.json'); fs.writeFileSync(事件, JSON.stringify(事件数据()));
  const tool = 找工具('验收.py'); if (!tool) { console.error('没找到 验收.py（设 RJ_TOOLS=<包>/工具）'); process.exit(1); }
  let fail = 0; const 验收文 = path.join(OUT, `${name}_验收输出.txt`); fs.writeFileSync(验收文, '');
  for (const [v, size] of [[成品, '1920x1080'], [预览, '1280x720']]) {
    const h = `\n===== 验收 ${path.basename(v)} =====\n`; process.stdout.write(h); fs.appendFileSync(验收文, h);
    const code = 跑Python存(tool, [v, '--分辨率', size, '--切点', 事件], 验收文); if (code !== 0) fail++;
  }
  // 7. 全片构图总表（交付要附）
  const 总表 = path.join(OUT, `${name}_构图总表.jpg`), ct = 找工具('构图总表.py');
  if (ct) 跑Python(ct, [成品, 总表]);
  console.log(`\n成品：${成品}\n预览：${预览}\n验收输出：${验收文}\n构图总表：${总表}`);
  if (fail) { console.error('验收有不达标项（见上），按 SKILL.md 改完重渲对应分片再总装'); process.exit(1); }
} else if (cmd === '事件') {
  process.stdout.write(JSON.stringify(事件数据()));
} else if (cmd === '表') {
  for (const p of 分片表) { const [a, b] = 分片帧(p); console.log(`分片${p.n}  拍 B${p.b0}–B${p.b1}${p === 分片表.at(-1) ? ' + 关机段' : ''}  帧 ${a}–${b}  ${(a / FPS).toFixed(2)}–${(b / FPS).toFixed(2)} 秒  ${p.内容 ?? ''}`);
    for (const m of 镜.filter(m => m.分片 === p.n)) console.log(`    S${m.id}  拍 B${m.b0}–B${m.b1}  帧 ${m.f0}–${m.f1}  ${B(m.b0).toFixed(2)}–${B(m.b1).toFixed(2)} 秒`); }
  console.log(`关机 B${配置.关机拍} = ${B(配置.关机拍).toFixed(2)} 秒（帧 ${OFF}），文件总长 ${总秒.toFixed(2)} 秒（${TOTAL} 帧）`);
} else {
  console.log('用法：node 渲染.mjs 表 | 静帧 <秒...> | 分片 <N> | 总装 <成片名> | 事件 | 校验 | 锁定');
}
function 事件数据() {
  const 事件 = 音效表.map(e => Array.isArray(e.拍) ? { ...e, 起秒: B(e.拍[0]), 止秒: B(e.拍[1]) } : { ...e, 秒: B(e.拍) });
  const 切点 = 镜.slice(1).map(m => ({ 镜: m.id, 拍: m.b0, 秒: B(m.b0) })).concat([{ 镜: '关机', 拍: 配置.关机拍, 秒: B(配置.关机拍) }]); // 秒 = 拍网格时刻
  return { 总秒, 帧数: TOTAL, 关机秒: B(配置.关机拍), 事件, 切点 };
}
