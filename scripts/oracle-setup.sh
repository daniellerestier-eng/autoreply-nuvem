#!/bin/bash
# Instala o AutoReply Nuvem num servidor Ubuntu (Oracle Cloud gratis, ARM ou x86).
# Uso (script de inicializacao da maquina):  MIGRATE_CODE=codigo curl -fsSL .../scripts/oracle-setup.sh | bash
set -euxo pipefail
exec > >(tee -a /var/log/arn-setup.log) 2>&1
export DEBIAN_FRONTEND=noninteractive
REPO=https://github.com/daniellerestier-eng/autoreply-nuvem.git
FROM=${MIGRATE_FROM:-https://autoreply-nuvem.onrender.com}

# memoria extra de seguranca
if [ ! -f /swapfile ]; then fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile && echo '/swapfile none swap sw 0 0' >> /etc/fstab; fi

apt-get update -y
apt-get install -y git curl ca-certificates redis-server
if ! command -v node >/dev/null || ! node -v | grep -q '^v22'; then curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt-get install -y nodejs; fi
systemctl enable --now redis-server

ARCH=$(dpkg --print-architecture)
if ! command -v cloudflared >/dev/null; then curl -fsSL -o /tmp/cf.deb "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-$ARCH.deb" && dpkg -i /tmp/cf.deb; fi

id arn >/dev/null 2>&1 || useradd -r -m -d /var/lib/arn -s /usr/sbin/nologin arn
mkdir -p /var/lib/arn/data && chown -R arn:arn /var/lib/arn
if [ ! -d /opt/arn/.git ]; then git clone --depth 30 "$REPO" /opt/arn; fi
chown -R arn:arn /opt/arn
sudo -u arn -H bash -c 'cd /opt/arn && npm ci --omit=dev --no-audit --no-fund'

if [ ! -f /etc/arn.env ]; then
  cat > /etc/arn.env <<ENV
REDIS_URL=redis://127.0.0.1:6379
PORT=8080
DATA_DIR=/var/lib/arn/data
BIG_RAM=1
CALL_PTHREADS=12
MALLOC_ARENA_MAX=2
MIGRATE_FROM=$FROM
MIGRATE_CODE=${MIGRATE_CODE:-}
ENV
  chmod 600 /etc/arn.env
fi

cat > /etc/systemd/system/arn.service <<'U'
[Unit]
Description=AutoReply Nuvem
After=network-online.target redis-server.service
Wants=network-online.target
[Service]
User=arn
WorkingDirectory=/opt/arn
EnvironmentFile=/etc/arn.env
ExecStart=/usr/bin/node src/main.js
Restart=always
RestartSec=2
[Install]
WantedBy=multi-user.target
U
cat > /etc/systemd/system/arn-tunnel.service <<'U'
[Unit]
Description=AutoReply Nuvem - endereco HTTPS (Cloudflare)
After=network-online.target arn.service
[Service]
User=arn
EnvironmentFile=/etc/arn.env
ExecStart=/bin/bash /opt/arn/scripts/tunnel.sh
Restart=always
RestartSec=5
[Install]
WantedBy=multi-user.target
U
cat > /etc/systemd/system/arn-update.service <<'U'
[Unit]
Description=AutoReply Nuvem - atualizar do GitHub
[Service]
Type=oneshot
ExecStart=/bin/bash /opt/arn/scripts/update.sh
U
cat > /etc/systemd/system/arn-update.timer <<'U'
[Unit]
Description=AutoReply Nuvem - procura atualizacao a cada 20 s
[Timer]
OnBootSec=60
OnUnitActiveSec=20
AccuracySec=1
[Install]
WantedBy=timers.target
U
systemctl daemon-reload
systemctl enable --now arn arn-tunnel arn-update.timer
echo "PRONTO"
