#!/usr/bin/env bash
# build.sh — 打包 TBExchange 为 XPI
# 用法: ./build.sh
# 产出: dist/tbexchange-<version>.xpi
set -euo pipefail

cd "$(dirname "$0")"

VERSION=$(grep -o '"version": *"[^"]*"' manifest.json | head -1 | sed 's/.*"version": *"\([^"]*\)".*/\1/')
OUT_DIR="dist"
XPI="${OUT_DIR}/tbexchange-${VERSION}.xpi"

mkdir -p "${OUT_DIR}"
rm -f "${XPI}"

# 排除 test/ docs/ dist/ .git/ 等非运行时文件
zip -r -q "${XPI}" . \
  -x "test/*" \
  -x "docs/*" \
  -x "dist/*" \
  -x ".git/*" \
  -x "*.md" \
  -x "build.sh" \
  -x ".gitignore" \
  -x "docs/superpowers/*"

echo "构建完成: ${XPI}"
echo "安装: Thunderbird -> 附加组件 -> 齿轮 -> 从文件安装附加组件 -> 选择 ${XPI}"
