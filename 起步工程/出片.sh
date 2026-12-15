#!/usr/bin/env bash
# 单机一条命令出片：依次渲完所有分片 → 总装（本文件属于公共层，各分片不许改）
# 多路并行时不用它：各路各自跑 node 渲染.mjs 分片 <N>，最后由总控跑 node 渲染.mjs 总装 <成片名>
# 用法（工作目录：本目录）：
#   bash 出片.sh 演示                 没有配乐时自动生成一段测试音代替；验收不达标只提示（演示片太短，不达标正常）
#   bash 出片.sh 正式 <成片名>         先核配乐（缺失、解码失败、时长和 总秒 相差超过 0.5 秒 → 报错停下，不渲染）；验收不达标以非 0 退出
set -euo pipefail
cd "$(dirname "$0")"
MODE="${1:-}"
if command -v uv >/dev/null 2>&1; then PY=(uv run -q --with numpy python); else PY=(python3); fi
NS=$(ls 镜头 | sed -n 's/^分片\([0-9]*\)\.mjs$/\1/p' | sort -n)
case "$MODE" in
  演示)
    NAME="演示"
    if [ -z "${RJ_BGM:-}" ] && [ ! -f "素材/Chaikovsky - Anthony El Mejor.m4a" ]; then
      mkdir -p _缓存; "${PY[@]}" 混音.py --生成测试音 _缓存/测试音.wav; export RJ_BGM=_缓存/测试音.wav
    fi;;
  正式)
    NAME="${2:-}"; [ -n "$NAME" ] || { echo "正式模式要写成片名：bash 出片.sh 正式 人间变量_第NN期_<题目>"; exit 2; }
    "${PY[@]}" 混音.py --只检查;;
  *) echo "用法：bash 出片.sh 演示  或  bash 出片.sh 正式 <成片名>"; exit 2;;
esac
for N in $NS; do node 渲染.mjs 分片 "$N"; done
if [ "$MODE" = "演示" ]; then
  node 渲染.mjs 总装 "$NAME" || echo "（演示片太短，验收里画面和节奏几项不达标是正常的；分段检查、接缝比对、成品检查要通过）"
else
  node 渲染.mjs 总装 "$NAME"
fi
