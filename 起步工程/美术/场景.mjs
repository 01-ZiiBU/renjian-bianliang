// 场景小工具：底色、环境空气光、体积光柱、地面光池、发光圆环、吊灯、黑场、闪白、海报字、画内标签
// 坐标一律按 1920×1080；节拍表里的 draw 直接调这些函数
// 主光呼吸（±4%，周期 4 拍）由渲染引擎每帧用 设呼吸() 写进来，光柱、光池、吊灯都会跟着起伏
// 本文件属于公共层，各分片不许改；各路自己的道具画在 美术/分片N/ 里
import { 粗宋 } from './字体.mjs';

export const W = 1920, H = 1080, PI = Math.PI;
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const ease = t => { t = clamp(t); return t * t * (3 - 2 * t); };
export const easeOut = t => 1 - Math.pow(1 - clamp(t), 3);
export function rng(seed) {
  let a = ((seed ?? 1) | 0) + 0x6d2b79f5 | 0;
  return () => { a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

let 呼吸 = 1;
export function 设呼吸(v) { 呼吸 = v; }
let 环境强度 = 1, 环境位置 = [960, 500, 1150];
export function 设环境光(k, pos) { 环境强度 = k; 环境位置 = pos ?? [960, 500, 1150]; }

// 光的颜色（r,g,b 字符串）
export const RGB = { cold: '205,226,250', warm: '255,196,120' };
// 底色：天空两段 + 地面两段，都压到亮度 2–20%
const 底色 = {
  cold: ['rgb(3,5,10)', 'rgb(12,20,36)', 'rgb(16,27,46)', 'rgb(2,3,6)'],
  warm: ['rgb(9,6,5)', 'rgb(36,23,15)', 'rgb(54,33,19)', 'rgb(6,4,3)'],
  amber: ['rgb(26,15,9)', 'rgb(82,48,22)', 'rgb(104,62,28)', 'rgb(10,6,3)'],
  black: ['rgb(1,1,2)', 'rgb(3,3,4)', 'rgb(5,5,6)', 'rgb(0,0,0)'],
};
const 环境色 = { cold: '52,74,104', warm: '124,90,60', amber: '150,98,50', black: '30,28,26' };

// 底：hz 是地平线 y；x0 / w 可以只铺半边（冷暖同框时用）
export function bg(ctx, temp, hz = 868, x0 = -200, w = W + 400) {
  const T = 底色[temp];
  let g = ctx.createLinearGradient(0, 0, 0, hz); g.addColorStop(0, T[0]); g.addColorStop(1, T[1]);
  ctx.fillStyle = g; ctx.fillRect(x0, -300, w, hz + 300);
  g = ctx.createLinearGradient(0, hz, 0, H); g.addColorStop(0, T[2]); g.addColorStop(1, T[3]);
  ctx.fillStyle = g; ctx.fillRect(x0, hz, w, H - hz + 300);
  // 环境空气光：中心亮、四周暗，亮度由每镜的 amb 调，用来把暗部占比控制在 40–75%
  const A = 环境色[temp], k = 环境强度;
  if (A && k > 0) {
    const [x, y, r] = 环境位置; ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.translate(x, y); ctx.scale(1, 0.62);
    const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, r); rg.addColorStop(0, `rgba(${A},${0.5 * k})`); rg.addColorStop(0.45, `rgba(${A},${0.3 * k})`); rg.addColorStop(1, `rgba(${A},0)`);
    ctx.fillStyle = rg; ctx.fillRect(-r, -r, r * 2, r * 2); ctx.restore();
  }
}
// 地面光池：扁椭圆，中心亮、往外衰减
export function pool(ctx, x, y, rx, ry, rgb, a) {
  a *= 呼吸;
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.translate(x, y); ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx); g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(0.5, `rgba(${rgb},${a * 0.35})`); g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g; ctx.fillRect(-rx, -rx, rx * 2, rx * 2); ctx.restore();
}
// 体积光柱：screen 叠的梯形渐变，从 (x0,y0) 宽 w0 打到 (x1,y1) 宽 w1，顶 alpha a0 → 底 a1，边缘羽化 blur px
export function beam(ctx, x0, y0, w0, x1, y1, w1, rgb, a0 = 0.55, a1 = 0.08, blur = 22) {
  const a = Math.atan2(y1 - y0, x1 - x0), nx = -Math.sin(a), ny = Math.cos(a);
  ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.filter = `blur(${blur}px)`;
  const g = ctx.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, `rgba(${rgb},${a0 * 呼吸})`); g.addColorStop(1, `rgba(${rgb},${a1 * 呼吸})`);
  ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x0 + nx * w0 / 2, y0 + ny * w0 / 2); ctx.lineTo(x1 + nx * w1 / 2, y1 + ny * w1 / 2); ctx.lineTo(x1 - nx * w1 / 2, y1 - ny * w1 / 2); ctx.lineTo(x0 - nx * w0 / 2, y0 - ny * w0 / 2); ctx.closePath(); ctx.fill();
  ctx.restore();
}
// 人脚下的发光圆环：2.5 px 描边 + 12 px 外发光
export function ring(ctx, x, y, rx, rgb, a = 1) {
  ctx.save(); ctx.globalAlpha = a; ctx.shadowColor = `rgba(${rgb},0.9)`; ctx.shadowBlur = 12; ctx.strokeStyle = 'rgb(250,248,242)'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.ellipse(x, y, rx, rx * 0.2, 0, 0, PI * 2); ctx.stroke(); ctx.restore();
}
// 吊灯：灯罩剪影 + 发光灯口（三层 bloom 12 / 40 / 120 px）。返回灯口坐标，用来接光柱
export function 吊灯(ctx, x, y, size, temp = 'warm', power = 1) {
  const col = temp === 'warm' ? '255,214,140' : '220,236,255', p = power * 呼吸;
  ctx.save();
  ctx.strokeStyle = 'rgb(10,10,12)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x, -20); ctx.lineTo(x, y - size * 0.45); ctx.stroke(); // 吊线
  ctx.fillStyle = temp === 'warm' ? 'rgb(14,8,6)' : 'rgb(4,6,10)';
  ctx.beginPath(); ctx.moveTo(x - size * 0.12, y - size * 0.45); ctx.lineTo(x + size * 0.12, y - size * 0.45); ctx.lineTo(x + size * 0.5, y); ctx.lineTo(x - size * 0.5, y); ctx.closePath(); ctx.fill(); // 灯罩
  for (const [b, a] of [[120, 0.25], [40, 0.5], [12, 0.9]]) { ctx.shadowColor = `rgba(${col},${a * p})`; ctx.shadowBlur = b; ctx.fillStyle = `rgba(${col},${Math.min(1, p)})`; ctx.beginPath(); ctx.ellipse(x, y, size * 0.46, size * 0.07, 0, 0, PI * 2); ctx.fill(); }
  ctx.restore();
  return { x, y: y + size * 0.04 };
}
// 整帧压黑 / 闪白（不受镜头运动影响）
export function 黑(ctx, a) { if (a <= 0) return; ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = `rgba(0,0,0,${clamp(a)})`; ctx.fillRect(0, 0, W, H); ctx.restore(); }
export function 闪(ctx, a, col = '255,232,190') { if (a <= 0) return; ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = `rgba(${col},${clamp(a)})`; ctx.fillRect(0, 0, W, H); ctx.restore(); }
// 海报字：宋体、奶白、字距 0.3em、带一点辉光，放在留白里（不是字幕条）。主句 ≥ 64 px，副句 ≥ 44 px
export function 海报字(ctx, text, x, y, a, size = 64) {
  if (a <= 0) return;
  ctx.save(); ctx.font = `900 ${size}px ${粗宋}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  ctx.fillStyle = `rgba(247,241,230,${a})`; ctx.shadowColor = `rgba(247,241,230,${0.35 * a})`; ctx.shadowBlur = 10;
  const sp = size * 0.3, chars = [...text].filter(c => c !== '⁠'), ws = chars.map(ch => ctx.measureText(ch).width), tw = ws.reduce((q, w) => q + w, 0) + sp * (ws.length - 1);
  let cx = x - tw / 2; chars.forEach((ch, i) => { ctx.fillText(ch, cx, y); cx += ws[i] + sp; }); ctx.restore();
}
// 画内标签（数字、名字）：发光的粗宋。信息字 ≥ 80 px，陪衬小字 ≥ 40 px，再小就别出字
export function 标签(ctx, text, x, y, size, col, align = 'center', a = 1) {
  ctx.save(); ctx.font = `900 ${size}px ${粗宋}`; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.globalAlpha = a;
  ctx.shadowColor = `rgba(${col},0.8)`; ctx.shadowBlur = 14; ctx.fillStyle = `rgb(${col})`; ctx.fillText(text, x, y);
  ctx.shadowBlur = 0; ctx.fillStyle = 'rgba(255,250,240,0.55)'; ctx.fillText(text, x, y); ctx.restore();
}
// 占位镜：还没做的镜头先用它把区间补满（小样阶段用），画面是近黑底 + 一行「待做 S<id>」。正式交付里不能留
export function 占位镜(id, b0, b1) {
  return { id, b0, b1, 占位: true, grade: 'black', amb: 0.3, nodust: true, draw(ctx) { bg(ctx, 'black'); 标签(ctx, `待做 S${id}`, W / 2, H / 2, 80, '200,200,200', 'center', 0.6); } };
}
