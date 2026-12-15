// 翻牌仪式（人间变量每期都用，动作线不改；本文件属于公共层，各分片不许改）
// 一叠真正的纸牌：卡背 1 张 → 2 张 → 摊开成一排五张并翻到正面 → 顶光扫过、在两张上犹豫 → 停在选中那张、它抬起
//   → 其余四张翻滚着飞出画面，选中那张旋转着推到镜头前 → 放大成金框横牌（中文招式名金字 + 一行英文副标题），金光迸发、撒金粉
// 每期能换的只有：牌面文字、选中第几张、顶光犹豫哪两张、出现的拍点。不换成翻页屏、转盘、对折牌之类别的道具
// 接口：draw(ctx, t, params)
//   传了 params.beats（9 个拍时刻，秒）时，t 是和 beats 同一时钟的秒数，动作落在拍上；
//   没传时按 params.phase（没有就用 t）0–1 均匀跑完 9 拍
//   节拍分工（第几拍，从 0 数）：0 卡背一张；1 卡背两张；2 五张排开并翻到正面；3 顶光停 hesitate[0]；4 停 hesitate[1]；
//     5 落到选中那张并抬起；6 其余散开、选中那张旋转飞到中央；7 横牌落定、金光迸发（配重击 + 闪粒）；8 保持
//   params { x, y（五张卡这一排的中心，默认 960, 520）, s（整体缩放，默认 1）, bannerY（横牌中心 y，默认 540）,
//            cards:[{cn,en}×5]（五张牌面：往期效应名 + 本期招式名，每张 1–6 个字，排法见 卡面排法；en 只用在横牌上，卡面上英文太小读不出，不画）,
//            pick（选中第几张，默认 2）, hesitate:[0, 4]（顶光犹豫的两张，从 0 数）, title:{cn,en}（横牌，默认取选中那张）,
//            beatSec（一拍秒数，默认 60/132，没传 beats 时给粒子计时用）, seed }
//   顶部系列标「人间变量 ◆ 第 N 期」和字幕「你将要使用：」由渲染引擎排版，这里不画
import { draw as 大字, ensureFonts, rng, 粗宋 } from './大字.mjs';

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const eo = k => 1 - Math.pow(1 - clamp(k), 3);
const eio = k => { k = clamp(k); return k * k * (3 - 2 * k); };
const mix = (c0, c1, k) => `rgb(${c0.map((v, i) => Math.round(lerp(v, c1[i], clamp(k)))).join(',')})`;
const 默认卡 = [ // 演示用的牌面；正式一期换成往期人间变量讲过的效应名 + 本期招式名
  { cn: '峰终定律', en: 'Peak-End Rule' }, { cn: '锚定效应', en: 'Anchoring Effect' },
  { cn: '演示招式', en: 'Demo Effect' }, { cn: '首因效应', en: 'Primacy Effect' }, { cn: '曝光效应', en: 'Mere Exposure Effect' },
];

function beatOf(t, p) {
  const B = p.beats;
  if (Array.isArray(B) && B.length >= 2) {
    const n = B.length;
    if (t <= B[0]) return Math.min(0, (t - B[0]) / (B[1] - B[0]));
    for (let i = 0; i < n - 1; i++) if (t < B[i + 1]) return i + (t - B[i]) / (B[i + 1] - B[i]);
    return n - 1 + (t - B[n - 1]) / (B[n - 1] - B[n - 2]);
  }
  return clamp(p.phase ?? t) * 9;
}
function rr(ctx, w, h, r) { ctx.beginPath(); ctx.moveTo(-w / 2 + r, -h / 2); ctx.arcTo(w / 2, -h / 2, w / 2, h / 2, r); ctx.arcTo(w / 2, h / 2, -w / 2, h / 2, r); ctx.arcTo(-w / 2, h / 2, -w / 2, -h / 2, r); ctx.arcTo(-w / 2, -h / 2, w / 2, -h / 2, r); ctx.closePath(); }
function diamond(ctx, x, y, w, h) { ctx.beginPath(); ctx.moveTo(x, y - h); ctx.lineTo(x + w, y); ctx.lineTo(x, y + h); ctx.lineTo(x - w, y); ctx.closePath(); }

// 卡面排法：1–3 字一行；4 字 2×2；5 字上 3 下 2；6 字两行各 3；7 字以上不支持（牌名改短）
// 字号 = 可用宽度 / 每行字数 和 可用高度 / 行数 取小，封顶 100；默认 300×410 的牌上 1–6 字都 ≥ 83 px
export function 卡面排法(n, w = 300, h = 410) {
  const perRow = n <= 3 ? [n] : n === 4 ? [2, 2] : n === 5 ? [3, 2] : n === 6 ? [3, 3] : null;
  if (!perRow) throw new Error(`翻牌：牌名 ${n} 个字太长，卡面最多 6 个字，请改短`);
  const cols = Math.max(...perRow), fs = Math.min(w * 0.86 / cols / 1.03, h * 0.56 / perRow.length / 1.12, 100);
  return { perRow, fs };
}
function card(ctx, o) {
  const { w, h, lit } = o;
  if (o.alpha <= 0) return;
  ctx.save();
  ctx.translate(o.x, o.y); ctx.rotate(o.rot ?? 0); ctx.scale((o.sc ?? 1) * Math.max(0.02, Math.abs(o.sx ?? 1)), o.sc ?? 1);
  ctx.globalAlpha = o.alpha ?? 1;
  ctx.shadowColor = `rgba(255,186,90,${0.22 + 0.6 * lit})`; ctx.shadowBlur = 12 + 46 * lit;
  const g = ctx.createRadialGradient(0, -h * 0.1, 0, 0, 0, h * 0.75);
  g.addColorStop(0, mix([26, 19, 13], [78, 52, 24], lit)); g.addColorStop(1, mix([14, 10, 8], [34, 23, 13], lit));
  ctx.fillStyle = g; rr(ctx, w, h, w * 0.07); ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowColor = 'transparent';
  const gold = mix([132, 98, 52], [255, 218, 146], lit);
  ctx.strokeStyle = gold; ctx.lineWidth = 2.5; rr(ctx, w, h, w * 0.07); ctx.stroke();
  ctx.globalAlpha = (o.alpha ?? 1) * 0.6; ctx.lineWidth = 1; rr(ctx, w * 0.89, h - w * 0.11, w * 0.04); ctx.stroke();
  ctx.globalAlpha = o.alpha ?? 1;
  if (o.back) { // 卡背：统一的菱格暗纹加中心菱形
    ctx.save(); rr(ctx, w * 0.89, h - w * 0.11, w * 0.04); ctx.clip();
    ctx.strokeStyle = gold; ctx.lineWidth = 1; ctx.globalAlpha = (o.alpha ?? 1) * 0.16;
    ctx.beginPath();
    for (let k = -h; k < h + w; k += w * 0.105) { ctx.moveTo(-w / 2, -h / 2 + k); ctx.lineTo(w / 2, -h / 2 + k - w * 1.2); ctx.moveTo(-w / 2, -h / 2 + k - w * 1.2); ctx.lineTo(w / 2, -h / 2 + k); }
    ctx.stroke(); ctx.restore();
    ctx.fillStyle = mix([18, 13, 9], [48, 32, 16], lit); diamond(ctx, 0, 0, w * 0.2, w * 0.3); ctx.fill();
    ctx.strokeStyle = gold; ctx.lineWidth = 1.5; diamond(ctx, 0, 0, w * 0.2, w * 0.3); ctx.stroke();
    ctx.fillStyle = gold; ctx.globalAlpha = (o.alpha ?? 1) * 0.85; diamond(ctx, 0, 0, w * 0.06, w * 0.09); ctx.fill();
  } else {
    const txt = mix([170, 144, 100], [255, 238, 196], lit), chars = [...o.cn];
    ctx.fillStyle = gold; diamond(ctx, 0, -h * 0.37, w * 0.025, w * 0.038); ctx.fill();
    const L = 卡面排法(chars.length, w, h), fs = L.fs;
    ctx.font = `900 ${fs}px ${粗宋}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = txt;
    if (lit > 0.5) { ctx.shadowColor = 'rgba(255,200,110,0.6)'; ctx.shadowBlur = 14 * lit; }
    let k = 0;
    L.perRow.forEach((m, r) => { for (let j = 0; j < m; j++) ctx.fillText(chars[k++], (j - (m - 1) / 2) * fs * 1.03, -h * 0.06 + (r - (L.perRow.length - 1) / 2) * fs * 1.12); });
    ctx.shadowBlur = 0; ctx.shadowColor = 'transparent';
    ctx.strokeStyle = gold; ctx.lineWidth = 1; ctx.globalAlpha = (o.alpha ?? 1) * 0.6;
    ctx.beginPath(); ctx.moveTo(-w * 0.22, h * 0.255); ctx.lineTo(w * 0.22, h * 0.255); ctx.stroke();
    // 卡面英文原本约 15 px，低于陪衬小字下限 40 px，所以不出字，只留分隔线下一颗小菱形
    ctx.globalAlpha = (o.alpha ?? 1) * 0.7; ctx.fillStyle = gold; diamond(ctx, 0, h * 0.33, w * 0.022, w * 0.033); ctx.fill();
  }
  ctx.restore();
}

function banner(ctx, o) {
  const { x, y, w, h, tb, s, title, seed, k } = o; // k：0–1 的成形程度
  ctx.save();
  ctx.translate(x, y); ctx.scale(o.sc, o.sc); ctx.globalAlpha = k;
  const pulse = 1 + 1.2 * Math.exp(-Math.max(0, tb) * 5);
  ctx.shadowColor = `rgba(255,186,90,${clamp(0.75 * pulse)})`; ctx.shadowBlur = 50 * s * pulse;
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, w * 0.6);
  g.addColorStop(0, 'rgb(92,60,26)'); g.addColorStop(0.6, 'rgb(46,31,17)'); g.addColorStop(1, 'rgb(24,17,12)');
  ctx.fillStyle = g; rr(ctx, w, h, 26 * s); ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgb(255,224,156)'; ctx.lineWidth = 4 * s; rr(ctx, w, h, 26 * s); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,214,140,0.55)'; ctx.lineWidth = 1.2 * s; rr(ctx, w - 44 * s, h - 44 * s, 14 * s); ctx.stroke();
  ctx.fillStyle = 'rgb(255,224,156)'; diamond(ctx, 0, -h / 2 + 62 * s, 9 * s, 14 * s); ctx.fill();
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) { ctx.beginPath(); ctx.arc(sx * (w / 2 - 40 * s), sy * (h / 2 - 40 * s), 3.5 * s, 0, 6.2832); ctx.fill(); }
  ctx.restore();
  if (k > 0.5) {
    大字(ctx, Math.max(0, tb), { style: 'gold', text: title.cn, x, y: y - 22 * s, size: Math.min(190, 880 / (Math.max(1, [...title.cn].length) * 1.06)) * s * o.sc, slam: false, particles: false, seed });
    ctx.save(); ctx.translate(x, y); ctx.scale(o.sc, o.sc); ctx.globalAlpha = clamp((k - 0.5) * 2);
    ctx.strokeStyle = 'rgba(255,214,140,0.7)'; ctx.lineWidth = 1.5 * s;
    ctx.beginPath(); ctx.moveTo(-170 * s, 118 * s); ctx.lineTo(170 * s, 118 * s); ctx.stroke();
    ctx.font = `600 ${44 * s}px ${粗宋}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgb(246,214,150)'; ctx.shadowColor = 'rgba(255,190,100,0.6)'; ctx.shadowBlur = 10;
    ctx.fillText(title.en, 0, 166 * s);
    ctx.restore();
  }
  if (tb > 0 && tb < 2.4) { // 金光迸发：一圈射线加金尘
    const r = rng(seed * 61 + 7);
    ctx.save(); ctx.translate(x, y); ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 44; i++) {
      const a = r() * 6.2832, ex = Math.cos(a), ey = Math.sin(a), edge = Math.min(w / 2 / Math.abs(ex || 1e-6), h / 2 / Math.abs(ey || 1e-6));
      const life = 0.35 + r() * 0.5, len = (60 + r() * 240) * s, v = (500 + r() * 900) * s;
      if (tb > life) continue;
      const d0 = edge + 10 + v * tb * 0.5, d1 = d0 + len * (1 - tb / life);
      ctx.strokeStyle = `rgba(255,220,150,${0.75 * (1 - tb / life)})`; ctx.lineWidth = (1 + r() * 1.6) * s;
      ctx.beginPath(); ctx.moveTo(ex * d0, ey * d0); ctx.lineTo(ex * d1, ey * d1); ctx.stroke();
    }
    for (let i = 0; i < 170; i++) {
      const a = r() * 6.2832, ex = Math.cos(a), ey = Math.sin(a), edge = Math.min(w / 2 / Math.abs(ex || 1e-6), h / 2 / Math.abs(ey || 1e-6));
      const life = 0.7 + r() * 1.6, v0 = (200 + r() * r() * 1200) * s, sz = (0.8 + r() * r() * 3.4) * s, ph = r() * 6.28;
      if (tb > life) continue;
      const d = edge + v0 * (1 - Math.exp(-3 * tb)) / 3;
      ctx.globalAlpha = Math.pow(1 - tb / life, 1.3) * (0.6 + 0.4 * Math.sin(tb * 20 + ph));
      ctx.fillStyle = 'rgb(255,216,140)'; ctx.beginPath(); ctx.arc(ex * d, ey * d + 60 * tb * tb, sz, 0, 6.2832); ctx.fill();
    }
    ctx.restore();
  }
}

export function draw(ctx, t, params = {}) {
  ensureFonts();
  const p = params, s = p.s ?? 1, cx = p.x ?? 960, cy = p.y ?? 520, seed = p.seed ?? 1;
  const cards = p.cards ?? 默认卡, pick = p.pick ?? 2, title = p.title ?? cards[pick], hes = p.hesitate ?? [0, 4];
  const b = beatOf(t, p);
  const B = p.beats, beatSec = Array.isArray(B) && B.length >= 2 ? (B[B.length - 1] - B[0]) / (B.length - 1) : (p.beatSec ?? 60 / 132);
  if (b < 0) return;
  const cw = 300 * s, ch = 410 * s, // 卡 300×410，五张一排宽 1644 px，左右各留 6% 以上
    step = cw + 36 * s;
  for (const c of cards) { const fs = 卡面排法([...c.cn].length, cw, ch).fs; if (fs < 80) throw new Error(`翻牌：「${c.cn}」卡面字只有 ${fs.toFixed(0)} px，低于 80 px（整体缩放 s 不要小于 1）`); }
  const slot = i => cx + (i - 2) * step, pair = [cx - step / 2, cx + step / 2];
  // 顶光：第 3 拍停第一张犹豫的牌，第 4 拍停第二张，第 5 拍落到选中那张
  const stops = [[2.75, slot(hes[0]) - step * 0.3], [3, slot(hes[0])], [4, slot(hes[1])], [5, slot(pick)]];
  let spotX = stops[0][1];
  for (let i = 1; i < stops.length; i++) if (b >= stops[i][0] - 0.25) spotX = lerp(stops[i - 1][1], stops[i][1], eio((b - (stops[i][0] - 0.25)) / 0.3));
  if (b > 3 && b < 5) spotX += Math.sin(b * Math.PI * 4) * 9 * s; // 犹豫时轻轻晃
  const spotA = clamp((b - 2.7) / 0.3) * (1 - clamp((b - 6) / 0.35));
  if (spotA > 0) {
    ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.filter = `blur(${Math.round(16 * s)}px)`;
    const g = ctx.createLinearGradient(0, cy - ch * 1.9, 0, cy + ch * 0.7);
    g.addColorStop(0, `rgba(255,206,130,${0.5 * spotA})`); g.addColorStop(1, `rgba(255,190,110,${0.07 * spotA})`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(spotX - 46 * s, cy - ch * 1.9); ctx.lineTo(spotX + 46 * s, cy - ch * 1.9); ctx.lineTo(spotX + cw * 0.8, cy + ch * 0.7); ctx.lineTo(spotX - cw * 0.8, cy + ch * 0.7); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  const fly = clamp(b - 6), land = b - 7;
  for (const i of [0, 4, 1, 3, 2]) {
    const c = cards[i]; let x, y = cy, sc = 1, alpha = 1, rot = 0, sx = 1, back = true, lit = 0.32;
    if (b < 2) {
      if (i !== 2 && i !== 3) continue;
      const born = i === 2 ? 0 : 1; if (b < born) continue;
      const k = eo((b - born) / 0.3); sc = lerp(1.35, 1, k); alpha = clamp((b - born) / 0.12);
      x = i === 2 ? lerp(cx, pair[0], eio((b - 1) / 0.35)) : pair[1];
    } else {
      x = lerp(i <= 2 ? pair[0] : pair[1], slot(i), eo((b - 2) / 0.4));
      const f = clamp((b - 2.3 - i * 0.07) / 0.35); sx = Math.cos(Math.PI * f); back = f < 0.5;
      if (spotA > 0 || b >= 5) lit = 0.14 + 0.86 * clamp(1 - Math.abs(spotX - slot(i)) / (cw * 0.85)) * Math.max(spotA, i === pick && b >= 5 ? 1 : 0);
      if (i === pick && b >= 5) { const up = eo((b - 5) / 0.4); y -= 26 * s * up; sc = 1 + 0.1 * up; lit = Math.max(lit, up); }
      if (fly > 0 && i !== pick) { // 其余四张翻滚着散开
        const d = i - pick, e = fly * fly;
        x += d * 520 * s * e; y += (-160 + Math.abs(d) * 90) * s * e * (i % 2 ? 1 : -1.4); rot = d * 0.9 * fly; sc = 1 - 0.35 * fly; alpha = 1 - clamp(fly * 1.15); sx *= Math.cos(fly * Math.PI * 1.5 * (i % 2 ? 1 : -1)); lit = 0.14;
      }
      if (fly > 0 && i === pick) {
        const e = eio(fly); x = lerp(slot(pick), cx, e); y = lerp(cy - 26 * s, p.bannerY ?? 540, e); sc = lerp(1.1, 2.1, e);
        const spin = Math.cos(Math.PI * 2 * Math.min(1, fly / 0.8)); sx = spin; back = spin < 0; lit = 1; alpha = 1 - clamp((fly - 0.8) / 0.2);
      }
    }
    card(ctx, { x, y, w: cw, h: ch, sc, sx, rot, alpha, back, lit, cn: c.cn, en: c.en });
  }
  if (fly > 0.72) {
    const k = clamp((fly - 0.72) / 0.28), sc = land >= 0 ? 1 + 0.09 * Math.exp(-land * 9) : lerp(0.55, 1.09, eo(k));
    banner(ctx, { x: cx, y: p.bannerY ?? 540, w: 1100 * s, h: 560 * s, s, sc, k, tb: land * beatSec, title, seed });
  }
}
