#!/bin/bash
# Atualizacao rapida no Render: este script vira o processo principal (process.execve) e cuida do robo.
# A cada 20 s olha o GitHub; se houver commit novo (com as mesmas dependencias), baixa so o codigo e reinicia o robo
# em segundos, sem esperar o build do Render (6 min). Se o robo cair, ele sobe de novo na hora (os arquivos em /tmp ficam).
REPO=daniellerestier-eng/autoreply-nuvem
BASE=$(cd "$(dirname "$0")/.." && pwd)
LIVE=/tmp/arn-live
LOCKREF="$BASE/package-lock.json"; [ -f "$BASE/.lock.orig" ] && LOCKREF="$BASE/.lock.orig" # build enxuto (render-build.cjs) altera o lock
mkdir -p "$LIVE"
remote() { curl -fsS -m 15 "https://github.com/$REPO.git/info/refs?service=git-upload-pack" 2>/dev/null | grep -a -o '[0-9a-f]\{40\} refs/heads/main' | cut -c1-40; }
fetch() {
  local d="$LIVE/$1"; [ -d "$d/src" ] && return 0
  rm -rf "$d.tmp"; mkdir -p "$d.tmp"
  if curl -fsSL -m 120 "https://codeload.github.com/$REPO/tar.gz/$1" | tar -xz -C "$d.tmp" --strip-components=1 \
     && cmp -s "$d.tmp/package-lock.json" "$LOCKREF"; then
    ln -s "$BASE/node_modules" "$d.tmp/node_modules"; mv "$d.tmp" "$d"; return 0
  fi
  rm -rf "$d.tmp"; echo "[live] $1: dependências mudaram, esperando o build do Render"; return 1
}
cur=""; dir="$BASE"; pid=""
start() { ARN_LIVE=1 node --max-old-space-size=384 "$dir/src/main.js" & pid=$!; echo "[live] robô iniciado (${cur:0:7})"; }
stop() { [ -n "$pid" ] && kill -TERM "$pid" 2>/dev/null && wait "$pid" 2>/dev/null; pid=""; }
trap 'stop; exit 0' TERM INT
s=$(remote); if [ -n "$s" ] && fetch "$s"; then cur=$s; dir="$LIVE/$s"; fi
start
n=0
while true; do
  sleep 2 & wait $!
  if ! kill -0 "$pid" 2>/dev/null; then wait "$pid" 2>/dev/null; echo "[live] robô parou, subindo de novo"; start; continue; fi
  n=$((n + 1)); [ $((n % 8)) -ne 0 ] && continue
  s=$(remote); [ -z "$s" ] || [ "$s" = "$cur" ] && continue
  if fetch "$s"; then
    echo "[live] versão nova ${s:0:7}"; old="$dir"; stop; cur=$s; dir="$LIVE/$s"; start
    [ "$old" != "$BASE" ] && rm -rf "$old"
  else cur=$s; fi
done
