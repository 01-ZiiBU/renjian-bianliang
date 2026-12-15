// 剪影人体（人间变量系列共用）：正常成人剪影的外形，各期的 剪影人.mjs 只管姿态表和锚点，外形都从这里画
// 为什么要统一：代码画人最容易跑偏成「外星人」（蛋头无发、平肩、管状手臂、椭圆手垂到大腿、正面立正、脚太小），外形集中在这一个文件里维护
// 本文件不 import 任何东西；描边要用的离屏画布由调用方用 接画布(createCanvas) 递进来
// 外形要点：6.5 头身；头发剪影 + 耳朵 + 领口；斜方肌从颈斜到肩；手臂肩粗腕细，手腕垂在胯高，手是「掌 + 拇指方向」的连指轮廓；
//           外套下摆、裤脚、带鞋跟鞋尖的鞋；0 五官、0 衣褶、0 分指
// 单位 = 身高（脚底 0，头顶 1，不含头发蓬起的那一点）。x 朝人物面向的前方（正背面是画面右），y 朝上
//
// 导出：
//   比例                      常量表（各段长度，姿态表按它算胯高）
//   关节(P) → J               由角度姿态算各关节坐标。P { view:'side'|'q'|'front'|'back', hy（胯高）, lean（躯干前倾度）, head（头相对躯干的俯仰度，正 = 低头）,
//                             aF / aB:[上臂角, 前臂角], lF / lB:[大腿角, 小腿角]（0 = 垂直向下，90 = 水平朝前，180 = 向上；正背面是向外张开的量）,
//                             fF / fB（脚的俯仰度，正 = 脚尖翘起）, up（肩线升降）, shrug 0–1（耸肩）, q 0–1（四分之三侧的转出量，view:'q' 默认 1）,
//                             重心 -1–1（正背面：重心压在哪条腿，胯线肩线反向倾斜）, headSide（正面身体 + 侧脸）}
//                             J { H 胯心, S 肩线中点, neck, head 头心, th 头的俯仰弧度, td 躯干方向, sF eF wF / sB eB wB 肩肘腕, pF kF aF / pB kB aB 胯膝踝 }
//                             也可以不用这个函数，自己给一份同样字段的 J（各关节坐标）
//   画轮廓(c, J, o)           把整个人画成一块同色轮廓。o { ox, oy（脚底原点像素）, h（身高 px）, flip, sx（横向压扁，转身用）, grow（外扩 px）, color,
//                             hair:'short'|'quiff'|'bun'|'pony'|'long'|'bob'|'botched'|'none', hat:'cap'|null,
//                             outfit:'jacket'|'coat'|'tee'|'skirt', coat（下摆到胯下的长度，单位身高）, 坐（坐着或抱膝：不画下摆）, 无腿（只画腰以上）,
//                             胸（胸腔缩放，呼吸用，1 ± 0.03）, 摆（下摆横移，单位身高）, 最细（四肢最细半径 px，默认 1.1）,
//                             附加(阶段, 工具)（'底' 最先、'前' 画前手之前、'顶' 最后；工具 { X, Y, cap, poly, smooth, disc, c, done }，给椅子、手里的东西用）}
//   画头(c, o)                只画头的侧影（镜子里的倒影用）。o { cx, cy（头心像素）, u（头高 px）, th, flip, hair, hat, color, grow }
//   接画布(createCanvas)      描边要用离屏画布；本文件不自己找依赖，由各期把 @napi-rs/canvas 的 createCanvas 递进来
//   描边画(ctx, paint, o)     填充 + 朝光一侧的亮描边 + 外发光。paint(c, ox, oy, grow, color) 由调用方包一层 画轮廓；
//                             o { x, y, h, fill, rim, glowColor, light, backlit, rimWidth, ring, ringGrow, glow, blur, glowAlpha, mode:'full'|'thin'|'fill', alpha, round }
const D = Math.PI / 180, TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const dir = a => [Math.sin(a * D), -Math.cos(a * D)];
const add = (p, d, l = 1) => [p[0] + d[0] * l, p[1] + d[1] * l];

export const 比例 = { 头身: 6.5, 头高: 1 / 6.5, 胯高: 0.515, 躯干: 0.295, 颈: 0.113, 上臂: 0.155, 前臂: 0.13, 手长: 0.08, 大腿: 0.245, 小腿: 0.235, 踝高: 0.035, 肩半宽: 0.086, 胯半宽: 0.043 };
const HEAD = 比例.头高, TORSO = 比例.躯干, NECK = 比例.颈, UA = 比例.上臂, FA = 比例.前臂, TH = 比例.大腿, SH = 比例.小腿, FOOT = 比例.踝高;

export function 关节(P) {
  const view = P.view ?? 'side', up = P.up ?? 0, shrug = P.shrug ?? 0;
  const J = { view, H: [0, P.hy ?? 比例.胯高], fF: P.fF ?? 0, fB: P.fB ?? 0, headSide: !!P.headSide };
  if (view === 'side' || view === 'q') {
    const q = P.q ?? (view === 'q' ? 1 : 0), lean = P.lean ?? 0;
    const td = [Math.sin(lean * D), Math.cos(lean * D)], nf = [td[1], -td[0]];
    J.td = td; J.q = q;
    J.S = add(add(J.H, td, TORSO), [0, 1], up + 0.01 * shrug);
    const ha = (lean * 0.55 + (P.head ?? 0)) * D; J.th = ha;
    J.neck = add(add(J.S, td, 0.03 - 0.008 * shrug), nf, 0.006);
    J.head = add(J.neck, [Math.sin(ha), Math.cos(ha)], NECK - 0.03);
    const sj = add(J.S, td, -0.026);
    for (const [k, so, po] of [['F', 0.032 * q, 0.014 * q], ['B', -0.04 * q, -0.018 * q]]) {
      const a = P['a' + k], l = P['l' + k];
      const s = add(sj, nf, so), e = add(s, dir(a[0]), UA), w = add(e, dir(a[1]), FA);
      const p = [J.H[0] + po, J.H[1]], kn = add(p, dir(l[0]), TH), an = add(kn, dir(l[1]), SH);
      J['s' + k] = s; J['e' + k] = e; J['w' + k] = w; J['p' + k] = p; J['k' + k] = kn; J['a' + k] = an;
    }
  } else {
    const g = clamp(P.重心 ?? 0, -1, 1);
    J.td = [0, 1]; J.q = 0; J.th = 0; J.g = g;
    J.S = [-0.006 * g, J.H[1] + TORSO + up + 0.01 * shrug];
    J.neck = [J.S[0], J.S[1] + 0.03 - 0.008 * shrug];
    J.head = [J.S[0] + 0.003 * g, J.S[1] + NECK - 0.008 * shrug - (P.head ?? 0) * 0.0011];
    J.drop = P.head ?? 0;
    for (const [k, s] of [['F', 1], ['B', -1]]) {
      const a = P['a' + k], l = P['l' + k], fx = v => [v[0] * s, v[1]];
      const sj = [J.S[0] + s * 比例.肩半宽, J.S[1] - 0.022 - 0.007 * g * s], pj = [s * 比例.胯半宽, J.H[1] + 0.006 * g * s];
      const e = add(sj, fx(dir(a[0])), UA), w = add(e, fx(dir(a[1])), FA), kn = add(pj, fx(dir(l[0])), TH), an = add(kn, fx(dir(l[1])), SH);
      J['s' + k] = sj; J['e' + k] = e; J['w' + k] = w; J['p' + k] = pj; J['k' + k] = kn; J['a' + k] = an;
    }
  }
  return J;
}

// ---------- 画图工具 ----------
function 工具(c, o) {
  const { ox, oy, h, grow = 0, color } = o, fl = (o.flip ?? 1) * (o.sx ?? 1);
  const X = v => ox + fl * v[0] * h, Y = v => oy - v[1] * h;
  const mp = (o.最细 ?? 1.1) / h;
  c.fillStyle = color; c.strokeStyle = color; c.lineJoin = 'round'; c.lineWidth = grow * 2;
  const done = () => { c.fill(); if (grow > 0) c.stroke(); };
  const cap = (p0, r0, p1, r1) => { // 两头粗细不同的圆头条
    r0 = Math.max(r0, mp); r1 = Math.max(r1, mp);
    const x0 = X(p0), y0 = Y(p0), x1 = X(p1), y1 = Y(p1), a = Math.atan2(y1 - y0, x1 - x0);
    c.beginPath(); c.arc(x0, y0, r0 * h, a + Math.PI / 2, a - Math.PI / 2); c.arc(x1, y1, r1 * h, a - Math.PI / 2, a + Math.PI / 2); c.closePath(); done();
  };
  const disc = (p, r) => { c.beginPath(); c.arc(X(p), Y(p), Math.max(r, mp) * h, 0, TAU); done(); };
  const poly = pts => { c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(X(p), Y(p)) : c.moveTo(X(p), Y(p)))); c.closePath(); done(); };
  // 过各点中点的二次曲线；点的第三项为 1 表示这里是硬角（下摆角、鞋跟、碎发尖）
  const smooth = pts => {
    const n = pts.length, m = i => [(pts[i % n][0] + pts[(i + 1) % n][0]) / 2, (pts[i % n][1] + pts[(i + 1) % n][1]) / 2];
    c.beginPath(); const s0 = m(n - 1); c.moveTo(X(s0), Y(s0));
    for (let i = 0; i < n; i++) {
      const q = m(i), p = pts[i];
      if (p[2]) { c.lineTo(X(p), Y(p)); c.lineTo(X(q), Y(q)); } else c.quadraticCurveTo(X(p), Y(p), X(q), Y(q));
    }
    c.closePath(); done();
  };
  return { X, Y, cap, disc, poly, smooth, mp, c, done };
}

// ---------- 头 ----------
// 侧脸，单位 = 头高（下巴 -0.5 到头顶 +0.5），脸朝 +x，连着脖子：额、眉骨、鼻、唇、下巴、喉。只是一条轮廓线，不是五官
const 侧脸 = [[-0.27, -0.95], [-0.27, -0.42], [-0.42, -0.2], [-0.48, 0.08], [-0.41, 0.35], [-0.2, 0.5], [0.08, 0.53], [0.29, 0.46], [0.39, 0.3], [0.4, 0.16],
  [0.435, 0.09], [0.41, 0.03], [0.45, -0.05], [0.53, -0.12], [0.445, -0.17], [0.44, -0.24], [0.425, -0.29], [0.4, -0.36], [0.415, -0.43], [0.32, -0.51], [0.13, -0.46], [0.07, -0.55], [0.1, -0.66], [0.06, -0.95]];
const 贴头 = [[-0.47, -0.08], [-0.54, 0.24], [-0.39, 0.54], [-0.02, 0.64], [0.31, 0.58], [0.47, 0.41], [0.42, 0.29], [0.12, 0.41], [-0.2, 0.3]]; // 贴着头皮的一层头发，扎发、长发的底
const 侧发 = {
  // 短发碎边：头顶一层，额前、后颈、发旋各有几个碎尖
  short: { s: [[[-0.46, -0.12], [-0.53, 0.2], [-0.4, 0.53], [-0.04, 0.65], [0.3, 0.61], [0.48, 0.44], [0.44, 0.3], [0.16, 0.42], [-0.2, 0.3]],
    [[-0.3, 0.1], [-0.5, 0.05], [-0.52, -0.2], [-0.42, -0.3, 1], [-0.3, -0.24]],
    [[0.22, 0.6], [0.44, 0.53], [0.52, 0.42, 1], [0.46, 0.39], [0.47, 0.32, 1], [0.38, 0.33], [0.24, 0.4]],
    [[-0.3, 0.58], [-0.2, 0.685, 1], [-0.1, 0.65], [0.0, 0.67, 1], [0.1, 0.62], [-0.1, 0.55]]] },
  // 往后梳起的整齐短发：额前抬起一块，后颈收干净
  quiff: { s: [[[-0.46, -0.12], [-0.54, 0.2], [-0.42, 0.53], [-0.1, 0.66], [0.28, 0.68], [0.54, 0.58], [0.53, 0.44], [0.42, 0.32], [0.1, 0.42], [-0.2, 0.3]],
    [[-0.3, 0.05], [-0.5, 0.0], [-0.51, -0.25], [-0.34, -0.3]]] },
  // 扎发：贴头一层 + 后脑上方一个发髻 + 额前一点刘海
  bun: { s: [贴头, [[0.2, 0.56], [0.46, 0.46], [0.5, 0.3], [0.38, 0.3], [0.2, 0.4]], [[-0.3, 0.0], [-0.48, -0.02], [-0.46, -0.22], [-0.32, -0.24]]], d: [[-0.47, 0.5, 0.21]] },
  // 马尾：贴头一层 + 后脑垂下的一束
  pony: { s: [贴头, [[0.2, 0.56], [0.47, 0.46], [0.5, 0.28], [0.38, 0.3], [0.2, 0.4]],
    [[-0.38, 0.36], [-0.6, 0.34], [-0.75, 0.08], [-0.74, -0.4], [-0.63, -0.8, 1], [-0.57, -0.42], [-0.52, -0.05], [-0.4, 0.1]]] },
  // 长发：从头顶沿后背垂到肩胛
  long: { s: [贴头, [[0.2, 0.58], [0.48, 0.47], [0.52, 0.24], [0.4, 0.27], [0.2, 0.4]],
    [[-0.3, 0.52], [-0.57, 0.3], [-0.63, -0.1], [-0.62, -0.7], [-0.56, -1.2, 1], [-0.3, -1.24, 1], [-0.17, -0.9], [-0.2, -0.4], [-0.22, 0.0]]] },
  // 齐下巴的短发
  bob: { s: [贴头, [[0.2, 0.58], [0.48, 0.47], [0.53, 0.22], [0.42, 0.24], [0.2, 0.4]],
    [[-0.3, 0.52], [-0.57, 0.3], [-0.62, -0.1], [-0.6, -0.5, 1], [-0.1, -0.44, 1], [-0.16, -0.1], [-0.2, 0.2]]] },
  // 剪坏的头发：后脑被推秃一块直角缺口，刘海剪成两级台阶，头顶翘一撮
  botched: { s: [[[-0.3, 0.2], [-0.52, 0.36], [-0.4, 0.58], [-0.05, 0.68], [0.3, 0.62], [0.48, 0.46], [0.44, 0.34], [0.2, 0.42], [-0.1, 0.4]]],
    p: [[[-0.36, 0.5], [-0.6, 0.36], [-0.64, 0.14], [-0.5, 0.14], [-0.5, -0.04], [-0.63, -0.04], [-0.6, -0.3], [-0.42, -0.38], [-0.3, -0.2], [-0.3, 0.3]],
      [[0.2, 0.56], [0.44, 0.48], [0.53, 0.4], [0.53, 0.31], [0.465, 0.31], [0.465, 0.24], [0.4, 0.24], [0.3, 0.3], [0.2, 0.36]],
      [[-0.2, 0.6], [-0.26, 0.76], [-0.06, 0.65]]] },
  none: {},
};
const 帽 = { s: [[[-0.5, 0.1], [-0.52, 0.36], [-0.3, 0.6], [0.05, 0.67], [0.34, 0.6], [0.5, 0.4], [0.5, 0.2], [0.0, 0.17]],
  [[0.3, 0.34], [0.62, 0.27], [0.97, 0.07], [0.99, 0.0], [0.9, 0.0], [0.6, 0.12], [0.3, 0.16]],
  [[-0.5, 0.1], [-0.52, -0.2], [-0.4, -0.3], [-0.3, -0.1]]], d: [[-0.02, 0.665, 0.035]] };
// 正背面的头：下颌收窄的头形 + 两只耳朵 + 头发。back = 背面（后颈有头发）
const 正脸 = [[0, 0.5], [0.24, 0.47], [0.36, 0.24], [0.355, -0.04], [0.3, -0.28], [0.17, -0.45], [0, -0.5], [-0.17, -0.45], [-0.3, -0.28], [-0.355, -0.04], [-0.36, 0.24], [-0.24, 0.47]];
const 顶发 = [[-0.4, 0.0], [-0.42, 0.3], [-0.27, 0.56], [0, 0.62], [0.27, 0.56], [0.42, 0.3], [0.4, 0.0], [0.3, 0.2], [-0.3, 0.2]];
const 正发 = {
  short: { s: [顶发], p: [[[-0.1, 0.58], [-0.04, 0.66], [0.03, 0.615], [0.1, 0.655], [0.15, 0.57]]],
    b: { p: [[[-0.33, 0.0], [-0.34, -0.3], [-0.22, -0.4], [-0.16, -0.52], [-0.05, -0.44], [0.04, -0.54], [0.14, -0.43], [0.24, -0.47], [0.34, -0.28], [0.33, 0.0]]] } },
  quiff: { s: [[[-0.4, 0.0], [-0.42, 0.3], [-0.3, 0.58], [-0.05, 0.7], [0.25, 0.66], [0.43, 0.36], [0.4, 0.0], [0.3, 0.2], [-0.3, 0.2]]],
    b: { s: [[[-0.33, 0.0], [-0.33, -0.36], [0, -0.46], [0.33, -0.36], [0.33, 0.0]]] } },
  bun: { s: [顶发], d: [[0.0, 0.66, 0.2]], b: { s: [[[-0.33, 0.0], [-0.32, -0.34], [0, -0.42], [0.32, -0.34], [0.33, 0.0]]] } },
  pony: { s: [顶发], b: { s: [[[-0.33, 0.0], [-0.32, -0.34], [0, -0.42], [0.32, -0.34], [0.33, 0.0]], [[-0.12, 0.3], [-0.17, -0.3], [-0.1, -0.8], [0.02, -0.98, 1], [0.12, -0.75], [0.17, -0.3], [0.12, 0.3]]] } },
  long: { s: [[[0, 0.63], [0.3, 0.57], [0.44, 0.3], [0.48, -0.4], [0.52, -1.1, 1], [0.3, -1.18, 1], [0.26, -0.5], [0, -0.3], [-0.26, -0.5], [-0.3, -1.18, 1], [-0.52, -1.1, 1], [-0.48, -0.4], [-0.44, 0.3], [-0.3, 0.57]]],
    b: { s: [[[0, 0.63], [0.3, 0.57], [0.44, 0.3], [0.48, -0.4], [0.5, -1.15, 1], [-0.5, -1.15, 1], [-0.48, -0.4], [-0.44, 0.3], [-0.3, 0.57]]] } },
  bob: { s: [[[0, 0.63], [0.3, 0.57], [0.45, 0.3], [0.48, -0.2], [0.46, -0.52, 1], [0.28, -0.5, 1], [0.27, -0.1], [-0.27, -0.1], [-0.28, -0.5, 1], [-0.46, -0.52, 1], [-0.48, -0.2], [-0.45, 0.3], [-0.3, 0.57]]],
    b: { s: [[[0, 0.63], [0.3, 0.57], [0.45, 0.3], [0.48, -0.2], [0.46, -0.52, 1], [-0.46, -0.52, 1], [-0.48, -0.2], [-0.45, 0.3], [-0.3, 0.57]]] } },
  botched: { s: [[[-0.41, 0.0], [-0.43, 0.32], [-0.15, 0.6], [0.2, 0.55], [0.2, 0.36], [-0.08, 0.3]]], p: [[[-0.13, 0.55], [-0.17, 0.76], [-0.04, 0.64], [0.03, 0.73], [0.09, 0.53]]] },
  none: {},
};

function 画发(T, hp, set) {
  if (!set) return;
  for (const s of set.s ?? []) T.smooth(s.map(([x, y, k]) => [...hp(x, y), k]));
  for (const p of set.p ?? []) T.poly(p.map(([x, y]) => hp(x, y)));
}
// 头的侧影（单位坐标里画）：c0 头心，u 头高，th 俯仰弧度
function 侧头(T, c0, u, th, o) {
  const cs = Math.cos(th), sn = Math.sin(th);
  const hp = (x, y) => { x *= 0.9; return [c0[0] + (x * cs + y * sn) * u, c0[1] + (-x * sn + y * cs) * u]; }; // 头的前后径收到 0.9 个头高
  T.smooth(侧脸.map(([x, y]) => hp(x, y)));
  const set = o.hat === 'cap' ? 帽 : 侧发[o.hair ?? 'short'] ?? 侧发.short;
  画发(T, hp, set);
  for (const [x, y, r] of set.d ?? []) T.disc(hp(x, y), r * u);
  return hp;
}
function 正头(T, c0, u, back, o) {
  const hp = (x, y) => [c0[0] + x * u, c0[1] + y * u];
  T.smooth(正脸.map(([x, y]) => hp(x, y)));
  for (const s of [-1, 1]) T.smooth([[s * 0.33, 0.1], [s * 0.42, 0.08], [s * 0.425, -0.1], [s * 0.36, -0.19], [s * 0.32, -0.1]].map(([x, y]) => hp(x, y))); // 耳朵
  if (o.hat === 'cap') {
    T.smooth([[-0.4, 0.12], [-0.42, 0.38], [-0.26, 0.6], [0, 0.66], [0.26, 0.6], [0.42, 0.38], [0.4, 0.12]].map(([x, y]) => hp(x, y)));
    if (!back) T.smooth([[-0.5, 0.2], [0.5, 0.2], [0.52, 0.1], [0, 0.04], [-0.52, 0.1]].map(([x, y]) => hp(x, y)));
    return hp;
  }
  const set = 正发[o.hair ?? 'short'] ?? 正发.short;
  画发(T, hp, set); if (back) 画发(T, hp, set.b);
  for (const [x, y, r] of [...(set.d ?? []), ...((back && set.b?.d) || [])]) T.disc(hp(x, y), r * u);
  return hp;
}
export function 画头(c, o) {
  const u = o.u, T = 工具(c, { ox: o.cx, oy: o.cy, h: u, flip: o.flip ?? 1, grow: o.grow ?? 0, color: o.color, 最细: 0.5 });
  侧头(T, [0, 0], 1, o.th ?? 0, o);
}

// ---------- 手、脚 ----------
// 连指的手：掌 + 拇指方向的一个小突起。w 手腕，d 前臂方向，nu 拇指所在一侧的法线，tk 拇指突起的量（0 = 手侧对着看的人）
const 手形 = [[0, -0.0125], [0.03, -0.0175], [0.058, -0.0155], [0.078, -0.008], [0.081, 0.002], [0.068, 0.0115], [0.05, 0.0155]];
const 拇指 = [[0.047, 0.027], [0.038, 0.031], [0.025, 0.02]];
function 手(T, w, d, nu, tk = 1, k = 1, kv = 1) {
  const pt = ([u, v]) => [w[0] + (d[0] * u + nu[0] * v * kv) * k, w[1] + (d[1] * u + nu[1] * v * kv) * k];
  const th = tk > 0.05 ? 拇指.map(([u, v]) => [u, 0.0155 + (v - 0.0155) * tk]) : [];
  T.smooth([...手形, ...th, [0, 0.0125]].map(pt));
}
function 拇指侧(d, pref) { // 拇指朝 pref 方向的那一侧
  const n = [-d[1], d[0]]; return n[0] * pref[0] + n[1] * pref[1] >= 0 ? n : [d[1], -d[0]];
}
function 臂(T, J, k, o, front) {
  const s = J['s' + k], e = J['e' + k], w = J['w' + k], f = o.臂粗 ?? 1;
  const L = Math.hypot(w[0] - e[0], w[1] - e[1]) || 1, d = [(w[0] - e[0]) / L, (w[1] - e[1]) / L];
  T.cap(s, 0.03 * f, e, 0.0215 * f); T.cap(e, 0.0215 * f, add(w, d, -0.004), 0.0165 * f); // 肩粗、肘细、袖口更细
  const hk = Math.max(1, T.mp / 0.012);
  if (front) { // 正背面：垂着的手侧对着人，拇指基本看不见；抬起来的手掌心朝外
    const sd = k === 'F' ? 1 : -1, raised = d[1] > 0.2;
    手(T, w, d, 拇指侧(d, raised ? [-sd, 0.2] : [-sd, 0]), raised ? 1 : 0.2, hk * (raised ? 1 : 0.92), raised ? 1 : 0.78);
  } else 手(T, w, d, 拇指侧(d, [0.75, 0.66]), 1, hk);
}
// 侧面的鞋：有鞋跟、鞋面、鞋尖。a 脚踝，ang 脚尖翘起的角度
function 侧鞋(T, a, ang = 0) {
  const cs = Math.cos(ang * D), sn = Math.sin(ang * D), F = FOOT;
  const pt = ([x, y, k]) => [a[0] + x * cs - y * sn, a[1] + x * sn + y * cs, k];
  T.smooth([[-0.026, 0.014], [-0.034, -0.012], [-0.033, -F, 1], [0.05, -F], [0.08, -F, 1], [0.085, -F + 0.012], [0.072, -F + 0.024], [0.048, -F + 0.034], [0.024, 0.014]].map(pt));
}
function 正鞋(T, a, s, out, back) { // 正背面的鞋：脚尖朝外撇得越多，露出来的鞋越长
  const F = FOOT, xi = -0.024 * s, xo = (0.027 + (back ? 0.016 : 0.036) * out) * s;
  T.smooth([[a[0] + xi * 0.85, a[1] + 0.012], [a[0] + xi, a[1] - F * 0.5], [a[0] + xi, a[1] - F, 1], [a[0] + xo, a[1] - F, 1], [a[0] + xo * 0.97, a[1] - F + 0.014], [a[0] + 0.022 * s, a[1] + 0.012]]);
}
function 腿(T, p, kn, an, o, r) {
  const sk = o.outfit === 'skirt' ? 0.78 : 1;
  T.cap(p, r[0], kn, r[1] * sk); T.cap(kn, r[1] * sk, an, r[2] * sk);
  if (sk === 1) { // 裤脚：脚踝上方一小截略宽的直边
    const L = Math.hypot(an[0] - kn[0], an[1] - kn[1]) || 1, d = [(an[0] - kn[0]) / L, (an[1] - kn[1]) / L], n = [-d[1], d[0]], w = r[2] + 0.004;
    const q0 = add(an, d, -0.03), q1 = add(an, d, 0.006);
    T.poly([add(q0, n, r[2]), add(q1, n, w), add(q1, n, -w), add(q0, n, -r[2])]);
  }
}

// ---------- 整个人 ----------
export function 画轮廓(c, J, o) {
  const T = 工具(c, o), { cap, poly, smooth } = T;
  const H = J.H, S = J.S, outfit = o.outfit ?? 'jacket', sit = !!o.坐, br = o.胸 ?? 1, sw = o.摆 ?? 0;
  const drop = sit ? 0.0 : outfit === 'coat' ? (o.coat ?? 0.2) : outfit === 'skirt' ? 0.21 : outfit === 'tee' ? 0.035 : (o.coat ?? 0.06);
  const flare = sit ? 0 : outfit === 'skirt' ? 0.034 : outfit === 'tee' ? 0.002 : 0.006 + drop * 0.02;
  const collar = outfit === 'jacket' || outfit === 'coat';
  const ext = st => o.附加?.(st, T);
  const u = HEAD;
  ext('底');
  if (J.view === 'side' || J.view === 'q') {
    const q = J.q ?? 0, td = J.td, nf = [td[1], -td[0]], ax = [S[0] - H[0], S[1] - H[1]];
    const Tq = (n, a) => [H[0] + ax[0] * a + nf[0] * n, H[1] + ax[1] * a + nf[1] * n];
    臂(T, J, 'B', o, false);
    if (!o.无腿) {
      腿(T, J.pB, J.kB, J.aB, o, [0.041, 0.028, 0.0215]); 侧鞋(T, J.aB, J.fB);
      腿(T, J.pF, J.kF, J.aF, o, [0.043, 0.029, 0.022]); 侧鞋(T, J.aF, J.fF);
    }
    // 躯干：背、肩胛、斜方肌斜到颈、胸、腹，下摆是硬角
    const hb = -drop / TORSO, vd = [-ax[0] * 0.25, 0]; // 下摆不跟着躯干前倾走太多，往竖直方向垂
    const hem = (n) => { const p = Tq(n, hb); return [p[0] + vd[0] * (-hb) + sw, p[1], 1]; };
    smooth([hem(-(0.06 + 0.012 * q) - flare), Tq(-(0.063 + 0.012 * q), 0.0), Tq(-(0.05 + 0.014 * q), 0.38), Tq(-(0.068 + 0.018 * q) * br, 0.76), Tq(-(0.058 + 0.014 * q), 0.95),
      Tq(-0.03, 1.07), Tq(0.016, 1.07), Tq(0.042 + 0.014 * q, 0.96), Tq((0.068 + 0.02 * q) * br, 0.78), Tq(0.056 + 0.02 * q, 0.42), Tq(0.053 + 0.016 * q, 0.0), hem(0.056 + 0.016 * q + flare)]);
    cap(J.neck, 0.027, J.head, 0.026);
    if (collar) smooth([Tq(-(0.05 + 0.01 * q), 0.94), [...Tq(-0.06, 1.09), 1], Tq(-0.02, 1.075), Tq(0.022, 1.055), [...Tq(0.054, 1.0), 1], Tq(0.036, 0.91)]);
    侧头(T, J.head, u, J.th, o);
    ext('前');
    臂(T, J, 'F', o, false);
  } else {
    const back = J.view === 'back';
    if (!o.无腿) for (const [k, s] of [['F', 1], ['B', -1]]) {
      const p = J['p' + k], kn = J['k' + k], an = J['a' + k];
      腿(T, p, kn, an, o, [0.042, 0.028, 0.0215]);
      正鞋(T, an, s, clamp(((an[0] - p[0]) * s) / 0.05), back);
    }
    // 躯干：斜方肌从颈斜到肩、肩头、腋下收、腰、胯、下摆（硬角）
    const half = (s, sy, hy) => { const cx = S[0]; return [[cx + s * 0.024, sy + 0.064], [cx + s * 0.05, sy + 0.04], [cx + s * 0.096, sy + 0.012], [cx + s * 0.108 * br, sy - 0.04], [cx + s * 0.09 * br, sy - 0.11],
      [cx * 0.5 + s * 0.071, hy + 0.115], [s * 0.081, hy], [s * (0.084 + flare) + sw, hy - drop, 1]]; };
    const R = half(1, J.sF[1] + 0.022, J.pF[1]), L = half(-1, J.sB[1] + 0.022, J.pB[1]).reverse();
    smooth([...R, [sw, Math.min(J.pF[1], J.pB[1]) - drop - 0.006], ...L]);
    cap(J.neck, 0.028, J.head, 0.027);
    if (collar) for (const s of [-1, 1]) poly([[S[0] + s * 0.014, S[1] + 0.03], [S[0] + s * 0.03, S[1] + 0.078], [S[0] + s * 0.052, S[1] + 0.062], [S[0] + s * 0.05, S[1] + 0.03]]);
    if (J.headSide) 侧头(T, [J.head[0] + 0.004, J.head[1]], u, (J.drop ?? 0) * D, o); else 正头(T, J.head, u, back, o);
    ext('前');
    臂(T, J, 'F', o, true); 臂(T, J, 'B', o, true);
  }
  ext('顶');
}

// ---------- 填充 + 亮描边 + 外发光 ----------
let 造布 = null;
export function 接画布(fn) { 造布 = fn; }
const 缓存 = new Map();
function scratch(w, hh) {
  if (!造布) throw new Error('剪影人体：先调 接画布(createCanvas)');
  const key = w + 'x' + hh;
  if (!缓存.has(key)) { if (缓存.size > 24) 缓存.clear(); 缓存.set(key, 造布(w, hh)); }
  return 缓存.get(key);
}
export function 描边画(ctx, paint, o) {
  const { x: px, y: py, h, fill, rim } = o, mode = o.mode ?? 'full';
  ctx.save();
  ctx.globalAlpha = o.alpha ?? 1;
  if (mode === 'fill') { paint(ctx, px, py, 0, fill); ctx.restore(); return; }
  // 描边层：把轮廓朝光源方向错开几像素再挖掉本体，只剩朝光一侧的月牙；另留一圈很淡的整圈细边，暗处也读得出外形
  const pad = 28, W = Math.ceil(h * 1.6 / 32) * 32 + pad * 2, Hh = Math.ceil(h * 1.45 / 32) * 32 + pad * 2;
  const oc = scratch(W, Hh), g = oc.getContext('2d');
  const ox = W / 2, oy = Hh - pad - 4;
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.clearRect(0, 0, W, Hh);
  const rw = o.rimWidth ?? 3;
  if (o.backlit) paint(g, ox, oy, 1.5, rim);
  else {
    const L = o.light ?? -Math.PI / 2;
    g.globalAlpha = o.ring ?? 0.5; paint(g, ox, oy, o.ringGrow ?? 1.1, rim);
    g.globalAlpha = 1; paint(g, ox + Math.cos(L) * rw, oy + Math.sin(L) * rw, 0.3, rim);
  }
  g.globalCompositeOperation = 'destination-out'; g.globalAlpha = 1;
  paint(g, ox, oy, 0, '#000');
  g.globalCompositeOperation = 'source-over';
  const rd = o.round === false ? v => v : Math.round, dx = rd(px - ox), dy = rd(py - oy), a0 = ctx.globalAlpha, k = o.glow ?? 1;
  if (mode === 'full' && k > 0) {
    ctx.shadowColor = o.glowColor ?? rim; ctx.shadowBlur = (o.blur ?? clamp(h * 0.1, 12, 18)) * k;
    ctx.globalAlpha = a0 * (o.glowAlpha ?? 0.7) * Math.min(1, k); ctx.drawImage(oc, dx, dy);
    ctx.shadowBlur = 0; ctx.shadowColor = 'transparent';
  } else if (mode === 'thin' && k > 0) { ctx.shadowColor = o.glowColor ?? rim; ctx.shadowBlur = 6 * k; }
  ctx.globalAlpha = a0; ctx.drawImage(oc, dx, dy);
  ctx.shadowBlur = 0; ctx.shadowColor = 'transparent';
  paint(ctx, dx + ox, dy + oy, 0, fill);
  ctx.restore();
}
