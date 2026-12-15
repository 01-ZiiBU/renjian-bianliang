// 分片 2 自己的美术（演示）：一排四个剪影人，各自朝中间。每一路的美术都放在自己的 美术/分片N/ 里，接口统一 draw(ctx, t, params)
// 需要新姿态时在这里用 人.加姿态('分片2_xxx', {...}) 登记，不改公共层的 美术/剪影人.mjs
import * as 人 from '../剪影人.mjs';

// params { y（脚底 y）, h（身高）, xs（四个人的 x）, time }
export function draw(ctx, t, { y = 866, h = 250, xs = [660, 860, 1060, 1260], time = 0 } = {}) {
  xs.forEach((x, i) => 人.draw(ctx, 0, { x, y, h, pose: i === 1 ? 'speak_34' : 'stand_34', flip: x < 960 ? 1 : -1, temp: 'warm', hair: ['short', 'bob', 'quiff', 'pony'][i], time: time + i }));
}
