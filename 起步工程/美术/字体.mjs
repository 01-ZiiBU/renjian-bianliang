// 字体：登记包里带的思源宋体 Black（Noto Serif SC Black，SIL OFL 1.1），所有绘字都用它
// 找字体的顺序：环境变量 RJ_FONT（字体文件的完整路径）→ 从本文件所在目录一级级往上找 字体/NotoSerifSC-Black.otf
// 所以起步工程放在包里直接能跑；复制到别处时，把包里的 字体/ 文件夹一起复制到工程目录里，或者设 RJ_FONT
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { GlobalFonts } = require('@napi-rs/canvas');

export const 粗宋 = '思源宋体';
let 已登记 = false;

export function 找字体() {
  if (process.env.RJ_FONT && fs.existsSync(process.env.RJ_FONT)) return process.env.RJ_FONT;
  let d = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i++) {
    const p = path.join(d, '字体', 'NotoSerifSC-Black.otf');
    if (fs.existsSync(p)) return p;
    const up = path.dirname(d); if (up === d) break; d = up;
  }
  return null;
}

export function ensureFonts() {
  if (已登记) return;
  const p = 找字体();
  if (!p) throw new Error('找不到字体 NotoSerifSC-Black.otf：把包里的 字体/ 文件夹放到工程目录或它的上级目录，或者设环境变量 RJ_FONT=<字体文件路径>');
  GlobalFonts.registerFromPath(p, 粗宋);
  已登记 = true;
}
