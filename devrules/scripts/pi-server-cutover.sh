#!/bin/bash
# 一次性切换：把 tmux 服务器搬进 systemd 用户管理器托管
#
# 为什么：当前 tmux 服务器是从 SSH 登录 shell 起的，cgroup 属于 ssh.service；
# sshd 重启会把它和里面的所有 pi 会话一起杀掉。切到 user@1001.service 之后
# 与 SSH 完全解耦。
#
# 代价：会关闭旧服务器 → 当前所有 pi 会话被中断；监督器会把 "pi" 会话用
# --continue 自动接回（对话不丢，只是当前那一轮的工作丢失）。请在方便时运行。
set -euo pipefail
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"

echo "== 切换前 =="
tmux ls 2>/dev/null || echo "(无会话)"
echo

echo "== 1/4 关闭旧服务器（会中断当前 pi）=="
tmux kill-server 2>/dev/null || true
sleep 2

echo "== 2/4 由 systemd 用户服务启动服务器 =="
systemctl --user restart tmux.service
sleep 2

echo "== 3/4 等待监督器接回 pi 会话 =="
sleep 5
tmux ls 2>/dev/null || echo "(会话尚未建立，监督器最多 30 秒内会创建)"

echo "== 4/4 校验 cgroup（应为 user@1001.service）=="
systemctl --user is-active tmux.service
PID="$(pgrep -f 'tmux: server' | head -1 || true)"
if [ -n "$PID" ]; then
  cat "/proc/$PID/cgroup"
else
  echo "(未找到 tmux 服务器进程)"
fi
echo
echo "完成。重新进入会话：piw   （或 tmux attach -t pi）"
