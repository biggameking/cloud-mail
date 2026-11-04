#!/bin/bash
# ============================================================================
# Clash Party / Mihomo Party 连接风暴防护 —— 一键检测与修复 (macOS / Linux)
# 用法:  bash fix-macos-linux.sh
# 幂等:  可重复执行; 已安装时会刷新 storm-guard.js 到最新版但不会重复注册。
# ============================================================================
set -u

TS=$(date +%Y%m%d-%H%M%S)
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
GUARD_SRC="$SCRIPT_DIR/../overrides/storm-guard.js"

# ---- 1. 定位数据目录 ----
DATA=""
for d in \
  "$HOME/Library/Application Support/mihomo-party" \
  "$HOME/Library/Application Support/clash-party" \
  "$HOME/.config/mihomo-party" \
  "$HOME/.config/clash-party"; do
  [ -d "$d" ] && DATA="$d" && break
done
if [ -z "$DATA" ]; then
  echo "[x] 未找到 Clash Party / Mihomo Party 数据目录，未做任何改动"; exit 1
fi
echo "[i] 数据目录: $DATA"

# ---- 2. 备份 ----
BK="$DATA/backup-storm-guard-$TS"
mkdir -p "$BK"
for f in override/override.yaml override.yaml config.yaml profile.yaml; do
  [ -f "$DATA/$f" ] && cp "$DATA/$f" "$BK/$(basename "$f")"
done
echo "[i] 已备份到: $BK"

# ---- 3. 写入覆写脚本 ----
[ -f "$GUARD_SRC" ] || { echo "[x] 找不到 $GUARD_SRC"; exit 1; }
mkdir -p "$DATA/override"
cp "$GUARD_SRC" "$DATA/override/storm-guard.js"
if command -v node >/dev/null 2>&1; then
  node --check "$DATA/override/storm-guard.js" && echo "[ok] 覆写脚本语法校验通过" \
    || { echo "[x] 语法校验失败，已中止"; exit 1; }
fi

# ---- 4. 注册为全局覆写 ----
OY="$DATA/override/override.yaml"
if [ -f "$OY" ] && grep -q "name: storm-guard" "$OY"; then
  echo "[i] storm-guard 已注册过，跳过注册"
else
  ID=$(head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n' | cut -c1-12)
  [ -f "$OY" ] || echo "items:" > "$OY"
  cat >> "$OY" <<EOF
  - id: $ID
    name: storm-guard
    type: local
    ext: js
    global: true
    updated: $(date +%s)000
EOF
  echo "[ok] 已注册为全局覆写 (id=$ID)"
fi

# ---- 5. 关闭订阅自动更新 ----
CFG="$DATA/config.yaml"
if [ -f "$CFG" ]; then
  sed 's/^autoUpdateProfileOnStart: true/autoUpdateProfileOnStart: false/' "$CFG" > "$CFG.tmp" && mv "$CFG.tmp" "$CFG"
  grep -q '^autoUpdateProfileOnStart: false' "$CFG" && echo "[ok] 启动时更新订阅已关闭"
fi
PF="$DATA/profile.yaml"
if [ -f "$PF" ]; then
  N=$(grep -c 'autoUpdate: true' "$PF" || true)
  if [ "${N:-0}" -gt 0 ]; then
    sed 's/autoUpdate: true/autoUpdate: false/g' "$PF" > "$PF.tmp" && mv "$PF.tmp" "$PF"
    echo "[ok] 已关闭 $N 个订阅的自动更新"
  else
    echo "[i] 订阅自动更新本就全关"
  fi
fi

# ---- 6. 收尾提示 ----
APP="Clash Party"; [ -d "/Applications/Mihomo Party.app" ] && APP="Mihomo Party" || true
echo ""
echo "=============================================================="
echo "[完成] 请重启 ${APP} （或侧栏「内核」页重启内核）使配置生效。"
echo "验收: 重启后运行配置中所有 url-test/fallback/load-balance 组"
echo "      应为 interval: 0 / timeout: 5000 / max-failed-times: 5"
echo "回滚: 恢复 $BK 下的备份文件并删除 override/storm-guard.js"
echo "=============================================================="
