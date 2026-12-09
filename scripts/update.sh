#!/bin/bash
# Atualizacao rapida: se o GitHub mudou, baixa e reinicia (npm so quando as dependencias mudam).
cd /opt/arn || exit 0
sudo -u arn git fetch -q --depth 30 origin main || exit 0
[ "$(sudo -u arn git rev-parse HEAD)" = "$(sudo -u arn git rev-parse origin/main)" ] && exit 0
old=$(sudo -u arn git rev-parse HEAD:package-lock.json)
sudo -u arn git reset -q --hard origin/main
[ "$old" != "$(sudo -u arn git rev-parse HEAD:package-lock.json)" ] && sudo -u arn -H npm ci --omit=dev --no-audit --no-fund
systemctl restart arn
