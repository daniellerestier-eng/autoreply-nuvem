#!/usr/bin/env bash
# =====================================================================
#  AutoReply Nuvem - instalador (Ubuntu/Debian: Google Cloud, Oracle, Hostinger VPS...)
#  Uso:  sudo bash instalar-autoreply-nuvem.sh
#  Rodar de novo = atualiza o programa (seus dados e a conexao do WhatsApp ficam).
# =====================================================================
set -euo pipefail
[ "$(id -u)" = 0 ] || exec sudo -E bash "$0" "$@"
PORT="${PORT:-80}"
APP=/opt/autoreply-nuvem
DATA=/var/lib/autoreply/data
SVC=autoreply-nuvem
say() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }

say "Instalando AutoReply Nuvem"

# Maquinas de 1 GB (e2-micro): cria 1 GB de memoria extra (swap) para nao travar.
if [ ! -f /swapfile ] && [ "$(free -m | awk '/Mem:/{print $2}')" -lt 1500 ]; then
  say "Criando memória extra (swap 1 GB)"
  fallocate -l 1G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=1024 status=none
  chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

if ! command -v node >/dev/null 2>&1 || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 20 ]; then
  say "Instalando Node.js 22"
  apt-get update -y -qq
  apt-get install -y -qq curl ca-certificates >/dev/null
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
echo "Node $(node -v)"

id autoreply >/dev/null 2>&1 || useradd -r -m -d /var/lib/autoreply -s /usr/sbin/nologin autoreply
mkdir -p "$APP" "$DATA"

say "Copiando o programa"
rm -rf "$APP/src" "$APP/public"
sed -n '/^__PAYLOAD_BELOW__$/,$p' "$0" | tail -n +2 | base64 -d | tar xz -C "$APP"
cd "$APP"
say "Baixando dependências (1-3 minutos)"
npm ci --omit=dev --no-audit --no-fund --loglevel=error
chown -R autoreply:autoreply "$APP" /var/lib/autoreply

if [ "${SKIP_SYSTEMD:-0}" = 1 ]; then echo "SKIP_SYSTEMD=1 - instalação de teste concluída"; exit 0; fi

say "Criando o serviço (liga sozinho e reinicia se cair)"
cat > /etc/systemd/system/$SVC.service <<UNIT
[Unit]
Description=AutoReply Nuvem (WhatsApp 24h)
After=network-online.target
Wants=network-online.target

[Service]
User=autoreply
WorkingDirectory=$APP
Environment=NODE_ENV=production DATA_DIR=$DATA PORT=$PORT
ExecStart=$(command -v node) --max-old-space-size=384 src/main.js
Restart=always
RestartSec=5
AmbientCapabilities=CAP_NET_BIND_SERVICE
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
UNIT

# Firewall da propria maquina (Oracle vem com bloqueio; ufw se estiver ativo)
if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then ufw allow "$PORT"/tcp >/dev/null; fi
if command -v iptables >/dev/null 2>&1 && iptables -S INPUT 2>/dev/null | grep -q REJECT && ! iptables -C INPUT -p tcp --dport "$PORT" -j ACCEPT 2>/dev/null; then
  iptables -I INPUT 1 -p tcp --dport "$PORT" -j ACCEPT
  command -v netfilter-persistent >/dev/null 2>&1 && netfilter-persistent save >/dev/null 2>&1 || true
fi

systemctl daemon-reload
systemctl enable "$SVC" >/dev/null 2>&1
systemctl restart "$SVC"

for i in $(seq 1 30); do [ -s "$DATA/token.txt" ] && break; sleep 1; done
TOKEN="$(cat "$DATA/token.txt" 2>/dev/null || echo '?')"
IP="$(curl -s -4 --max-time 5 https://api.ipify.org || hostname -I | awk '{print $1}')"
URL="http://$IP"; [ "$PORT" = 80 ] || URL="$URL:$PORT"

printf '\n\033[1;32m╔══════════════════════════════════════════════════════════╗\033[0m\n'
printf '\033[1;32m║  ✅ AutoReply Nuvem instalado e rodando 24h              ║\033[0m\n'
printf '\033[1;32m╚══════════════════════════════════════════════════════════╝\033[0m\n\n'
echo   "  No app AutoReply → Mais → ☁️ Nuvem, cole este CÓDIGO:"
printf '\n      \033[1;33m%s#%s\033[0m\n\n' "$URL" "$TOKEN"
echo   "  Ou abra no navegador:  $URL/?token=$TOKEN"
echo
echo   "  Comandos úteis:"
echo   "    ver o que o robô está fazendo:  sudo journalctl -u $SVC -f"
echo   "    reiniciar:                      sudo systemctl restart $SVC"
echo   "    ver a senha de novo:            sudo cat $DATA/token.txt"
echo
exit 0
__PAYLOAD_BELOW__
