#!/usr/bin/env bash
# AVIX keep-alive launcher — restarts the game server if it ever crashes.
# Usage:  bash start.sh        (or: setsid nohup bash start.sh & )
cd "$(dirname "$0")"
mkdir -p data
echo "[$(date '+%F %T')] AVIX watchdog starting" >> /tmp/avix.log
while true; do
  node server.js >> /tmp/avix.log 2>&1
  echo "[$(date '+%F %T')] server exited (code $?), restarting in 2s" >> /tmp/avix.log
  sleep 2
done
