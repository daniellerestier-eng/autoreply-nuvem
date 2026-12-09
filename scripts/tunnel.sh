#!/bin/bash
# Endereco HTTPS gratis (Cloudflare) sem abrir portas; avisa o servidor antigo (ponte) do endereco novo.
cloudflared tunnel --no-autoupdate --url http://127.0.0.1:${PORT:-8080} 2>&1 | while IFS= read -r line; do
  echo "$line"
  url=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' <<< "$line" || true)
  if [ -n "$url" ]; then
    echo "$url" > /var/lib/arn/url.txt
    for i in 1 2 3 4 5 6 7 8 9 10; do
      curl -fsS -m 60 -H 'Content-Type: application/json' -d "{\"code\":\"$MIGRATE_CODE\",\"url\":\"$url\"}" "$MIGRATE_FROM/api/migrate/where" && break
      sleep 15
    done
  fi
done
