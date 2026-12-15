// 分片 2（演示）：砸回，B14–B18。字段说明见 镜头/分片1.mjs 文件头
import * as 大字 from '../美术/大字.mjs';
import * as 四人 from '../美术/分片2/四人一排.mjs';
import { bg, pool, beam, 吊灯, 闪, RGB, clamp } from '../美术/场景.mjs';

const FY = 868;
export const 镜 = [
  // S3 砸回：冷转暖，全片最亮。大字正中偏上（宣告），四个人在下三分线，大字和人不重叠，不放字幕
  { id: 3, b0: 14, b1: 18, grade: 'warm', amb: 1.0, ambPos: [960, 600, 1100], cam: [960, 560, 0.006],
    draw(ctx, s) {
      bg(ctx, 'warm');
      const L = 吊灯(ctx, 960, 120, 240, 'warm', 1.1);
      beam(ctx, L.x, L.y, 220, 960, FY, 1200, RGB.warm, 0.5, 0.14, 40); pool(ctx, 960, FY + 2, 700, 70, RGB.warm, 0.5);
      四人.draw(ctx, 0, { y: FY - 2, time: s.T });
      s.字上(ctx, L2 => 大字.draw(L2, s.τ, { style: 'gold', text: '少说一句', size: 200, x: 960, y: 360, seed: 5 }));
      闪(ctx, 0.8 * Math.pow(1 - clamp(s.n / 7), 1.6));
    } },
];
export const 砸字 = [[14, 5]];
export const 音效 = [
  { 类型: '砸字', 拍: 14, 相对: -7 },
  { 类型: '闪粒', 拍: 14, 相对: -10 },
];
