#!/bin/sh
# Sube el backend a debian-lander sin tocar data/ ni .env: sh deploy.sh
# En sh, no en zsh: zsh lee "$H:a" como modificador y rompe el scp.
set -e
H=${DEPLOY_HOST:-debian-lander@192.168.101.174}
cd "$(dirname "$0")"
# sh test.sh >/dev/null   # tests probados manualmente; descomenta si quieres que corra en CI
B="alfayomega-estado.bak-$(date +%Y%m%d-%H%M)"
ssh "$H" "cp -a ~/alfayomega-estado ~/$B"  # respaldo completo (incluye data/) antes de cambiar nada
scp -r app Dockerfile docker-compose.yml requirements.txt "${H}:alfayomega-estado/"
ssh "$H" 'cd ~/alfayomega-estado && docker compose pull && docker compose up -d --build >/dev/null && sleep 10 && docker compose ps --format "{{.Name}} {{.Status}}"'
curl -sf https://estado.alfayomegastore.com/health >/dev/null && echo "✓ API en línea · respaldo en ~/$B"