// 剪影人：一块深色形状 + 朝光一侧的亮描边和外发光。0 五官、0 衣褶、0 肤色、0 分指
// 外形（6.5 头身、头发、耳朵、领口、斜肩、肩粗腕细、连指手、外套下摆、裤脚、鞋）全部来自系列共用组件 剪影人体.mjs，这里只写姿态表、微动和锚点
// 组件的位置：先找本目录的 剪影人体.mjs（复制到别处开工时放这里），再从上级目录一级级找 组件/剪影人体.mjs（在包里直接跑时）
// 接口：draw(ctx, t, params)
//   params { x, y（脚底中点像素；坐姿是椅子脚）, h（站直时的身高 px）, pose（见下表）, flip（1 朝右 / -1 朝左）,
//            temp:'cold'|'warm', light（弧度，从人指向光源：0 = 光在右，-PI/2 = 光在上）, backlit（逆光，整圈细描边）,
//            time（秒；给了就自动算 3.6 秒一次呼吸、5 秒一次衣摆微晃）, breath 0–1, sway 0–1（不给 time 时手动给相位）,
//            nod 0–1（点头相位）, shoulder -1–1（负 = 肩微沉，正 = 肩微抬）, headTilt（度，正 = 低头，建议 ≤ 8）,
//            hair:'short'|'quiff'|'bun'|'pony'|'long'|'bob'（默认 short）, hat:'cap'|null, outfit:'jacket'|'coat'|'tee'|'skirt',
//            shot:'mid'（中景：x, y 改成腰的位置，h 改成腰到头顶的像素高，腰以下自然出画）,
//            lod:'low'（远处小人：细描边、不做外发光；h < 100 时自动）, rim:false（连描边都不要，成排的路人用）, alpha }
// 姿态表（pose）：动作只做定格大姿态 + 微动，不做大幅度肢体摆动
//   正面    stand 一腿放松的站立      half_raise 一只手举到肩高停住      raise 一只手举过头顶
//   四分之三侧 stand_34 站立          speak_34 站着说话、前手摊开        frozen 僵住：肩微耸、双臂贴身
//   侧面    side_stand 侧面站立      walk 定格步姿      bow 低头弯腰 35°      sit_side 坐直（自带一把椅子）      push 伸手向前（递、推）
//   背面    stand_back 背影站立
// 另导出：headPos / handPos(t, params) → 头心、前手掌心的像素坐标；POSES 姿态名列表
// 本文件属于公共层，各分片不许改。缺姿态时在自己的 美术/分片N/ 里用 加姿态(名, 定义) 登记，定义照下面姿态表的写法
// （角度：0 = 垂直向下，90 = 水平朝前，180 = 向上；正背面的角度是向身体外侧张开的量）
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
const require = createRequire(import.meta.url);
const { createCanvas } = require('@napi-rs/canvas');

function 找组件() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  if (fs.existsSync(path.join(here, '剪影人体.mjs'))) return path.join(here, '剪影人体.mjs');
  let d = here;
  for (let i = 0; i < 8; i++) {
    const p = path.join(d, '组件', '剪影人体.mjs');
    if (fs.existsSync(p)) return p;
    const up = path.dirname(d); if (up === d) break; d = up;
  }
  throw new Error('找不到 剪影人体.mjs：把包里的 组件/剪影人体.mjs 复制到 美术/ 下');
}
export const 组件路径 = 找组件();
const 体 = await import(pathToFileURL(组件路径).href);
体.接画布(createCanvas);

const PI = Math.PI, D = PI / 180, TAU = PI * 2;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const wave = ph => 0.5 - 0.5 * Math.cos((ph ?? 0) * TAU);
const B = 体.比例, HEAD = B.头高, HIP = B.胯高, SEAT = 0.27;
const 色 = { cold: { fill: 'rgb(4,6,10)', rim: 'rgb(236,240,246)' }, warm: { fill: 'rgb(14,8,6)', rim: 'rgb(255,220,160)' } };

const 姿态 = {
  stand:      { view: 'front', 重心: 1, aF: [5, 3], aB: [9, 5], lF: [-3, -1], lB: [9, 4] },
  half_raise: { view: 'front', 重心: -1, aF: [20, 166], aB: [6, 3], lF: [8, 3], lB: [-3, -1] },
  raise:      { view: 'front', 重心: -1, aF: [158, 178], aB: [6, 3], lF: [8, 3], lB: [-3, -1] },
  stand_34:   { view: 'q', lean: 1, head: 0, aF: [4, 12], aB: [-5, 4], lF: [9, -3], lB: [-4, -4] },
  speak_34:   { view: 'q', lean: 2, head: -2, aF: [24, 118], aB: [-4, 8], lF: [9, -3], lB: [-4, -4] },
  frozen:     { view: 'q', lean: 0, head: 1, aF: [1, 5], aB: [-2, 3], lF: [2, 0], lB: [-2, -2], shrug: 1 },
  side_stand: { view: 'side', lean: 1.5, head: 0, aF: [4, 13], aB: [-8, 2], lF: [11, -2], lB: [-5, -5] },
  walk:       { view: 'side', lean: 3, head: 0, aF: [-16, 2], aB: [18, 34], lF: [20, 8], lB: [-14, -32], fF: 14, fB: -24, dip: 0.012 },
  bow:        { view: 'side', lean: 35, head: 10, aF: [10, 16], aB: [4, 10], lF: [4, -1], lB: [-4, -6] },
  push:       { view: 'side', lean: 4, head: 3, aF: [38, 84], aB: [-8, 3], lF: [12, 2], lB: [-8, -12], fB: -8 },
  sit_side:   { view: 'side', hy: SEAT, lean: 2, head: 0, aF: [12, 62], aB: [8, 57], lF: [92, 4], lB: [90, -5], seat: 1 },
  stand_back: { view: 'back', 重心: -1, aF: [8, 4], aB: [5, 3], lF: [9, 4], lB: [-3, -1] },
};
export const POSES = Object.keys(姿态);
// 没写 hy（胯高）的站姿：按腿的角度算，让较低的那只脚踩在地面
function 补胯高(P) { if (P.hy == null) { const leg = l => Math.cos(l[0] * D) * B.大腿 + Math.cos(l[1] * D) * B.小腿; P.hy = Math.max(leg(P.lF), leg(P.lB)) + B.踝高 - (P.dip ?? 0); } return P; }
for (const P of Object.values(姿态)) 补胯高(P);
// 各分片要新姿态时，在自己的 美术/分片N/ 文件里调 加姿态('分片3_举杯', {...})，不改本文件（本文件属于公共层）。名字带上分片号，免得几路重名
export function 加姿态(名, P) { if (姿态[名]) throw new Error(`剪影人：姿态 ${名} 已经有了，换个名字`); 姿态[名] = 补胯高({ ...P }); POSES.push(名); }

function micro(p, t) {
  const time = p.time;
  const breath = p.breath ?? (time != null ? (time / 3.6) % 1 : (t ?? 0));
  const sway = p.sway ?? (time != null ? (time / 5) % 1 : (t ?? 0) * 0.6);
  return { b: wave(breath), s: Math.sin(sway * TAU), nod: wave(p.nod ?? 0) * 4, sh: clamp(p.shoulder ?? 0, -1, 1) * 0.008, tilt: clamp(p.headTilt ?? 0, -12, 15) };
}
function poseOf(p, t) {
  const base = 姿态[p.pose ?? 'stand'];
  if (!base) throw new Error('剪影人：没有这个姿态 ' + p.pose + '（可用：' + POSES.join(' ') + '）');
  const m = micro(p, t);
  return { lean: 0, seat: 0, shrug: 0, ...base, head: (base.head ?? 0) + m.nod + m.tilt, up: 0.007 * m.b + m.sh, m };
}
const add = (p, d, l) => [p[0] + d[0] * l, p[1] + d[1] * l];
function joints(P) {
  const J = 体.关节(P);
  for (const k of ['F', 'B']) { const e = J['e' + k], w = J['w' + k], L = Math.hypot(w[0] - e[0], w[1] - e[1]) || 1; J['h' + k] = add(w, [(w[0] - e[0]) / L, (w[1] - e[1]) / L], 0.03); }
  return J;
}
function body(c, P, J, o) {
  const m = P.m, H = J.H;
  体.画轮廓(c, J, { ox: o.ox, oy: o.oy, h: o.h, flip: o.flip, grow: o.grow, color: o.color, hair: o.hair, hat: o.hat, outfit: o.outfit,
    坐: !!P.seat, 胸: 1 + 0.03 * m.b, 摆: m.s * 0.005,
    附加: (st, T) => {
      if (st !== '底' || !P.seat) return; // 坐姿自带一把椅子：座面 + 两条椅腿 + 一根细椅背
      T.poly([[H[0] - 0.09, H[1] - 0.04], [H[0] + 0.1, H[1] - 0.04], [H[0] + 0.1, H[1] - 0.062], [H[0] - 0.09, H[1] - 0.062]]);
      T.cap([H[0] - 0.08, H[1] - 0.055], 0.008, [H[0] - 0.087, 0], 0.007); T.cap([H[0] + 0.085, H[1] - 0.055], 0.008, [H[0] + 0.09, 0], 0.007);
      T.cap([H[0] - 0.085, H[1] - 0.045], 0.009, [H[0] - 0.125, H[1] + 0.21], 0.008);
    } });
}
function norm(t, params) {
  const P = poseOf(params, t), mid = params.shot === 'mid';
  const h = mid ? (params.h ?? 600) / (1 - HIP) : (params.h ?? 130);
  return { P, h, mid, x: params.x ?? 960, y: mid ? (params.y ?? 900) + P.hy * h : (params.y ?? 860) };
}
const toPx = (v, n, p) => ({ x: n.x + (p.flip ?? 1) * v[0] * n.h, y: n.y - v[1] * n.h });
export function headPos(t, params) { const n = norm(t, params); return { ...toPx(joints(n.P).head, n, params), r: n.h * HEAD / 2 }; }
export function handPos(t, params) { const n = norm(t, params); return toPx(joints(n.P).hF, n, params); }

export function draw(ctx, t, params = {}) {
  const N = norm(t, params), h = N.h, flip = params.flip ?? 1, C = 色[params.temp === 'warm' ? 'warm' : 'cold'];
  const P = N.P, J = joints(P), low = params.lod === 'low' || h < 100;
  const base = { h, flip, hair: params.hair ?? 'short', hat: params.hat, outfit: params.outfit };
  const paint = (c, ox, oy, grow, color) => body(c, P, J, { ...base, ox, oy, grow, color });
  体.描边画(ctx, paint, { x: N.x, y: N.y, h, fill: params.fill ?? C.fill, rim: params.rimColor ?? C.rim, alpha: params.alpha ?? 1,
    light: params.light ?? -PI / 2, backlit: params.backlit, mode: params.rim === false ? 'fill' : low ? 'thin' : 'full',
    rimWidth: params.rimWidth ?? (low ? 1.6 : N.mid || h > 420 ? clamp(h * 0.0045, 3.5, 6) : clamp(h * 0.014, 2.2, 3.6)),
    ring: low ? 0.55 : 0.45, ringGrow: low ? 0.8 : h > 420 ? 1.6 : 1.1, glow: params.glow ?? 1, blur: clamp(h * 0.1, 12, 18), glowAlpha: 0.7 });
}
