#!/bin/sh
# Prueba rápida local: sh test.sh
set -e
D=$(mktemp -d); ESTADO_FILE=$D/e.json ADMIN_PASSWORD=x node server.js & P=$!; sleep 0.5
curl -sf localhost:8080/api/estado | grep -q '"abierta":false'
[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST localhost:8080/api/estado -d '{"abierta":true}')" = 401 ]
curl -sf -u admin:x -X POST localhost:8080/api/estado -d '{"abierta":true}' >/dev/null
curl -sf localhost:8080/api/estado | grep -q '"abierta":true'
[ "$(curl -s -o /dev/null -w '%{http_code}' -u admin:x -X POST localhost:8080/api/estado -d '{"abierta":"si"}')" = 400 ]
kill $P; echo OK
