// 画内大字：冰蓝浮雕（ice，冷的一边）和金箔（gold，暖的一边、答案）两种材质，4–6 帧砸入 + 抖动 + 金尘 / 冰晶爆散
// 接口：draw(ctx, t, params)
//   t      这个大字出现后的秒数（< 0 不画）
//   params { style:'ice'|'gold', text（用 \n 换行；换行由调用方定，标点不落行首）,
//            x, y（文字块中心像素）, size（字高 px，140–260；信息字不小于 80）, seed,
//            slam（是否砸入，默认 true）, particles（爆散，默认跟 slam 走）,
//            reflect（ice 默认 true，地面倒影）, fps（默认 30，抖动按帧量化）, rot,
//            fadeIn（秒，slam:false 时的淡入时长）, rise（淡入时上浮的像素，默认 14）, boost（> 1 时多叠一层外发光，全片最亮的那个字用）, alpha }
// 大字要画在渲染引擎的「字层」上（节拍表里用 s.字上(ctx, L => 大字.draw(L, ...))），字层不吃主画面的 bloom，字芯封顶不爆白
import { createRequire } from 'module';
import { ensureFonts, 粗宋 } from './字体.mjs';
const require = createRequire(import.meta.url);
const { createCanvas } = require('@napi-rs/canvas');
export { ensureFonts, 粗宋 };

export function rng(seed) {
  let a = (seed | 0) + 0x6d2b79f5 | 0;
  return () => {
    a = a + 0x6d2b79f5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

// 颗粒图：材质表面的白点颗粒
const 噪声缓存 = {};
export function noise(kind) {
  if (噪声缓存[kind]) return 噪声缓存[kind];
  const c = createCanvas(256, 256), g = c.getContext('2d'), r = rng(kind === 'erode' ? 77 : 191);
  const n = kind === 'erode' ? 9000 : 2600;
  for (let i = 0; i < n; i++) {
    const s = kind === 'erode' ? 0.5 + r() * r() * 1.5 : 0.6 + r() * 1.2;
    g.fillStyle = kind === 'grainDark' ? `rgba(20,14,8,${0.25 + r() * 0.5})` : `rgba(255,255,255,${0.25 + r() * 0.6})`;
    g.fillRect(r() * 256, r() * 256, kind === 'erode' ? s * (1 + r() * 3) : s, s); // 侵蚀点带一点横向拉丝
  }
  return (噪声缓存[kind] = c);
}

function layout(text, size, font, spacing, lineGap) {
  const m = createCanvas(8, 8).getContext('2d');
  m.font = font;
  const lines = String(text).split('\n').map(line => {
    const chars = [...line].filter(c => c !== '⁠');
    const ws = chars.map(c => (c === ' ' ? size * 0.5 : m.measureText(c).width));
    const w = ws.reduce((a, b) => a + b, 0) + spacing * Math.max(0, chars.length - 1);
    return { chars, ws, w };
  });
  const W = Math.max(...lines.map(l => l.w)), H = lines.length * size * lineGap;
  const out = [];
  let idx = 0;
  lines.forEach((l, li) => {
    let x = -l.w / 2;
    const y = -H / 2 + (li + 0.5) * size * lineGap;
    l.chars.forEach((ch, i) => {
      out.push({ ch, x: x + l.ws[i] / 2, y, w: l.ws[i], line: li, idx: idx++ });
      x += l.ws[i] + spacing;
    });
  });
  return { chars: out, W, H, nLines: lines.length };
}

// ---------- 冰、金 ----------
const 材质 = {
  ice: {
    stops: [[0, 'rgb(240,249,255)'], [0.42, 'rgb(170,214,244)'], [0.62, 'rgb(104,164,216)'], [1, 'rgb(46,92,150)']],
    hi: 'rgba(255,255,255,0.9)', lo: 'rgba(10,30,62,0.6)', side: 'rgb(18,44,82)',
    glow: 'rgba(120,190,255,0.75)', glow2: 'rgba(90,160,240,0.45)', grain: 'grain', grainA: 0.22,
  },
  gold: {
    stops: [[0, 'rgb(255,250,230)'], [0.45, 'rgb(255,230,160)'], [1, 'rgb(236,178,88)']],
    hi: 'rgba(255,255,244,0.55)', lo: 'rgba(120,64,12,0.28)', side: 'rgb(150,90,28)', soft: 1,
    glow: 'rgba(255,214,130,1)', glow2: 'rgba(255,176,80,0.8)', grain: 'grain', grainA: 0.3,
  },
};

function crescent(mask, dx, dy, color) {
  const t = createCanvas(mask.width, mask.height), g = t.getContext('2d');
  g.drawImage(mask, 0, 0);
  g.globalCompositeOperation = 'destination-out'; g.drawImage(mask, dx, dy);
  g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, t.width, t.height);
  return t;
}
function tint(mask, color) {
  const t = createCanvas(mask.width, mask.height), g = t.getContext('2d');
  g.drawImage(mask, 0, 0);
  g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, t.width, t.height);
  return t;
}

const 字块缓存 = new Map();
function solidBlock(style, text, size, lineGap) {
  const key = [style, text, size, lineGap].join('|');
  if (字块缓存.has(key)) return 字块缓存.get(key);
  const M = 材质[style];
  const font = `900 ${Math.round(size)}px ${粗宋}`;
  const L = layout(text, size, font, size * 0.06, lineGap);
  const pad = Math.ceil(size * 0.3);
  const cw = Math.ceil(L.W + pad * 2), chh = Math.ceil(L.H + pad * 2);
  const c = createCanvas(cw, chh), g = c.getContext('2d');
  g.translate(cw / 2, chh / 2);
  g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineWidth = size * 0.018; g.lineJoin = 'round';
  for (const ch of L.chars) { g.fillText(ch.ch, ch.x, ch.y); g.strokeText(ch.ch, ch.x, ch.y); }
  g.setTransform(1, 0, 0, 1, 0, 0);
  const d = Math.max(2, size * 0.022);
  const hi = crescent(c, d, d, M.hi), lo = crescent(c, -d, -d, M.lo);
  const side = tint(c, M.side);
  g.globalCompositeOperation = 'source-atop';
  for (let li = 0; li < L.nLines; li++) {
    const y0 = chh / 2 - L.H / 2 + li * size * lineGap, y1 = y0 + size * lineGap;
    const gr = g.createLinearGradient(0, y0 + size * 0.1, 0, y1 - size * 0.08);
    M.stops.forEach(s => gr.addColorStop(s[0], s[1]));
    g.fillStyle = gr; g.fillRect(0, y0 - 1, cw, size * lineGap + 2);
  }
  if (M.soft) g.filter = `blur(${Math.max(1.5, size * 0.014)}px)`; // 金字的浮雕边柔一点，像发光的金粉
  g.globalAlpha = 0.8; g.drawImage(lo, 0, 0);
  g.globalAlpha = 1; g.drawImage(hi, 0, 0);
  g.filter = 'none';
  g.globalAlpha = M.grainA; g.fillStyle = g.createPattern(noise(M.grain), 'repeat'); g.fillRect(0, 0, cw, chh);
  g.globalAlpha = 1;
  const out = { c, side, cw, chh, L };
  字块缓存.set(key, out);
  if (字块缓存.size > 12) 字块缓存.delete(字块缓存.keys().next().value);
  return out;
}

function burst(ctx, t, o) {
  if (t <= 0 || t > 2.2) return;
  const r = rng(o.seed * 977 + 5), n = o.n ?? 110;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < n; i++) {
    const ang = r() * Math.PI * 2, rr = 0.75 + r() * 0.35;
    const v0 = 260 + r() * r() * 1300, life = 0.6 + r() * 1.4, sz = 1 + r() * r() * 4.2, ph = r() * 6.28, kd = 3.2;
    if (t > life) continue;
    const dist = v0 * (1 - Math.exp(-kd * t)) / kd;
    const x = Math.cos(ang) * (o.W / 2 * rr + dist), y = Math.sin(ang) * (o.H / 2 * rr + dist * 0.62) + o.grav * t * t;
    const a = Math.pow(1 - t / life, 1.4) * (0.65 + 0.35 * Math.sin(t * 22 + ph));
    ctx.globalAlpha = clamp(a) * (o.alpha ?? 1);
    ctx.fillStyle = o.color;
    if (o.kind === 'ice') { // 冰晶：小菱形
      ctx.beginPath(); ctx.moveTo(x, y - sz * 1.5); ctx.lineTo(x + sz, y); ctx.lineTo(x, y + sz * 1.5); ctx.lineTo(x - sz, y); ctx.fill();
    } else { ctx.beginPath(); ctx.arc(x, y, sz * 0.7, 0, 6.2832); ctx.fill(); }
  }
  ctx.restore();
}

export function draw(ctx, t, params = {}) {
  ensureFonts();
  const style = params.style ?? 'gold', size = params.size ?? 200, seed = params.seed ?? 1, fps = params.fps ?? 30;
  const x = params.x ?? 960, y = params.y ?? 480;
  const slam = params.slam ?? true;
  // 砸入：5 帧从 1.7 倍收回，随后 0.35 秒内抖动衰减
  const te = clamp(t / (5 / fps));
  const sc = slam ? 1 + 0.7 * Math.pow(1 - te, 2.2) : 1;
  const fk = !slam && params.fadeIn ? clamp(t / params.fadeIn) : 1, fe = fk * fk * (3 - 2 * fk); // 不砸的字：缓入缓出地淡入
  const al = (slam ? clamp(t / (2 / fps) + 0.35) : fe) * (params.alpha ?? 1);
  let shx = 0, shy = 0;
  if (slam && t >= 0 && t < 0.4) {
    const r = rng(seed * 31 + Math.floor(t * fps) * 13), amp = 6 * (1 - t / 0.4);
    shx = (r() - 0.5) * 2 * amp; shy = (r() - 0.5) * 2 * amp;
  }
  if (t < 0) return;
  const M = 材质[style];
  const B = solidBlock(style, String(params.text), size, params.lineGap ?? 1.16);
  const { c, side, cw, chh, L } = B;
  const depth = Math.max(2, Math.round(size * (M.soft ? 0.016 : 0.035)));
  ctx.save();
  ctx.translate(x + shx, y + shy + (1 - fe) * (params.rise ?? 14));
  if (params.rot) ctx.rotate(params.rot);
  ctx.scale(sc, sc);
  // 地面倒影（冰）
  if (style === 'ice' && params.reflect !== false) {
    const rc = createCanvas(cw, Math.ceil(size * 0.9)), rg = rc.getContext('2d');
    rg.filter = 'blur(2px)';
    rg.translate(0, chh - size * 0.24); rg.scale(1, -1); rg.drawImage(c, 0, 0);
    rg.setTransform(1, 0, 0, 1, 0, 0); rg.filter = 'none';
    rg.globalCompositeOperation = 'destination-in';
    const gr = rg.createLinearGradient(0, 0, 0, rc.height);
    gr.addColorStop(0, 'rgba(0,0,0,0.42)'); gr.addColorStop(0.75, 'rgba(0,0,0,0)');
    rg.fillStyle = gr; rg.fillRect(0, 0, cw, rc.height);
    ctx.globalAlpha = al; ctx.drawImage(rc, -cw / 2, L.H / 2 + size * 0.06 + depth);
  }
  ctx.globalAlpha = al;
  // 外发光（最内层，外层 bloom 由合成侧接）
  ctx.shadowColor = M.glow2; ctx.shadowBlur = size * (M.soft ? 0.5 : 0.32); ctx.drawImage(side, -cw / 2, -chh / 2 + depth);
  if (M.soft) { ctx.shadowBlur = size * 0.22; ctx.drawImage(side, -cw / 2, -chh / 2 + depth); }
  ctx.shadowColor = M.glow; ctx.shadowBlur = size * 0.1; ctx.drawImage(side, -cw / 2, -chh / 2 + depth);
  if ((params.boost ?? 1) > 1) { ctx.shadowColor = M.glow2; ctx.shadowBlur = size * 0.8 * (params.boost - 1) + size * 0.3; ctx.drawImage(side, -cw / 2, -chh / 2 + depth); }
  ctx.shadowBlur = 0; ctx.shadowColor = 'transparent';
  for (let k = depth; k >= 1; k--) ctx.drawImage(side, -cw / 2 + k * 0.35, -chh / 2 + k); // 浮雕厚度
  ctx.drawImage(c, -cw / 2, -chh / 2);
  // 高光扫过（金）
  if (style === 'gold') {
    const sp = (t - 0.25) / 0.9;
    if (sp > 0 && sp < 1) {
      const sw = createCanvas(cw, chh), sg = sw.getContext('2d');
      sg.drawImage(c, 0, 0); sg.globalCompositeOperation = 'source-in';
      const cx = -0.2 * cw + sp * 1.4 * cw, bw = size * 0.55;
      const gr = sg.createLinearGradient(cx - bw, 0, cx + bw, bw * 0.6);
      gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,244,0.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      sg.fillStyle = gr; sg.fillRect(0, 0, cw, chh);
      ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(sw, -cw / 2, -chh / 2); ctx.globalCompositeOperation = 'source-over';
    }
  }
  ctx.restore();
  if (style === 'gold') { // 字周围浮着的一层金粉，慢慢闪
    const r = rng(seed * 409 + 3);
    ctx.save(); ctx.translate(x, y); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = 'rgb(255,226,160)';
    for (let i = 0; i < 90; i++) {
      const px = (r() - 0.5) * (L.W + size * 0.7), py = (r() - 0.5) * (L.H + size * 0.5), sz = 0.8 + r() * r() * 2.6, ph = r() * 6.28, sp = 1.5 + r() * 3;
      ctx.globalAlpha = al * clamp(0.1 + 0.5 * Math.sin(t * sp + ph)) * clamp(t * 4);
      ctx.beginPath(); ctx.arc(px, py - t * 6 * (0.3 + r()), sz, 0, 6.2832); ctx.fill();
    }
    ctx.restore();
  }
  if (params.particles ?? slam) {
    ctx.save(); ctx.translate(x, y);
    burst(ctx, t - 3 / fps, style === 'ice'
      ? { seed, W: L.W, H: L.H, grav: 150, color: 'rgb(200,232,255)', kind: 'ice', n: 120 }
      : { seed, W: L.W, H: L.H, grav: 70, color: 'rgb(255,214,140)', kind: 'gold', n: 150 });
    ctx.restore();
  }
}
