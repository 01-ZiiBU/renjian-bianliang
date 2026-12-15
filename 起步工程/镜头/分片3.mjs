// 分片 3（演示）：海报 + 关机，B18–B24，再加关机段（关机和 ID 由公共层画，本路只配关机音效提示）。字段说明见 镜头/分片1.mjs 文件头
import * as 人 from '../美术/剪影人.mjs';
import { bg, pool, beam, ring, 吊灯, 海报字, RGB, ease } from '../美术/场景.mjs';

const FY = 868;
export const 镜 = [
  // S4 海报一镜：冷暖对照放进同一个构图（不分屏）。左三分点冷光里僵住的人，右三分点暖光里站直的人，两人相对；
  //   字放在上方留白：主句 64 px、副句 44 px，两行分两次淡入；不放底部字幕；停住后接关机
  { id: 4, b0: 18, b1: 24, grade: ['cold', 'warm', 0.55], amb: 0.7, ambPos: [960, 640, 1100], cam: [960, 600, 0.003],
    draw(ctx, s) {
      bg(ctx, 'black', FY);
      const A = 吊灯(ctx, 560, 330, 130, 'cold', 0.7), Bw = 吊灯(ctx, 1360, 330, 150, 'warm', 1);
      beam(ctx, A.x, A.y, 110, 560, FY, 300, RGB.cold, 0.45, 0.1); pool(ctx, 560, FY + 2, 180, 32, RGB.cold, 0.45);
      beam(ctx, Bw.x, Bw.y, 130, 1360, FY, 380, RGB.warm, 0.6, 0.14); pool(ctx, 1360, FY + 2, 240, 42, RGB.warm, 0.6); ring(ctx, 1360, FY + 4, 140, RGB.warm);
      人.draw(ctx, 0, { x: 560, y: FY - 2, h: 260, pose: 'frozen', flip: 1, temp: 'cold', time: s.T });
      人.draw(ctx, 0, { x: 1360, y: FY - 2, h: 280, pose: 'stand_34', flip: -1, temp: 'warm', time: s.T + 1 });
      海报字(ctx, '越解释 越心虚', 960, 150, ease((s.b - 0.3) / 0.8), 64);
      海报字(ctx, '少说一句 反而可信', 960, 238, ease((s.b - 2) / 0.8) * 0.9, 44);
    } },
];
export const 砸字 = [];
export const 音效 = [{ 类型: '关机', 拍: 24, 相对: -7 }];
