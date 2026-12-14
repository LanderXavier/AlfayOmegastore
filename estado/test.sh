#!/bin/sh
# Prueba rápida local: sh test.sh
# Requiere: node, curl, jq (opcional para pretty-print)
set -e

# Usar puerto aleatorio para evitar conflictos
TEST_PORT=${PORT:-$((8080 + RANDOM % 1000))}

D=$(mktemp -d)
export PRODUCTOS_FILE=$D/productos.json
export ESTADO_FILE=$D/estado.json
export IMG_DIR=$D/productos
export ADMIN_USER=Lander
export ADMIN_PASSWORD=clave-de-prueba ADMIN_USER=Lander
export PORT=$TEST_PORT

mkdir -p "$IMG_DIR"

# Matar cualquier proceso en el puerto de prueba
lsof -ti:$TEST_PORT | xargs kill -9 2>/dev/null || true

node server.js & P=$!
sleep 2

# Helper para curl con auth
auth() { curl -sf -u "Lander:clave-de-prueba" "$@"; }
BASE="http://localhost:$TEST_PORT"

echo "→ Probando GET /api/estado (público) en puerto $TEST_PORT..."
curl -sf $BASE/api/estado | grep -q '"abierta":false' && echo "  ✓ Estado inicial cerrado" || { echo "  ✗ Falló"; kill $P; exit 1; }

echo "→ Probando POST /api/estado sin auth (debe dar 401)..."
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST $BASE/api/estado -H 'Content-Type: application/json' -d '{"abierta":true}')
[ "$code" = "401" ] && echo "  ✓ 401 sin auth" || { echo "  ✗ Esperaba 401, got $code"; kill $P; exit 1; }

echo "→ Probando POST /api/estado con auth (abrir)..."
auth -X POST $BASE/api/estado -H 'Content-Type: application/json' -d '{"abierta":true}' >/dev/null
curl -sf $BASE/api/estado | grep -q '"abierta":true' && echo "  ✓ Estado abierto" || { echo "  ✗ Falló"; kill $P; exit 1; }

echo "→ Probando GET /api/productos (público)..."
curl -sf $BASE/api/productos | grep -q '"productos"' && echo "  ✓ Catálogo carga" || { echo "  ✗ Falló"; kill $P; exit 1; }

echo "→ Probando POST /api/productos (crear con auth)..."
NUEVO=$(auth -X POST $BASE/api/productos \
  -H 'Content-Type: application/json' \
  -d '{"id":"test-1","categoria":"celulares","nombre":"Test Phone","precio":199,"disponible":true,"descripcion":"Test","detalles":["6 GB RAM","128 GB"]}')
echo "$NUEVO" | grep -q '"id":"test-1"' && echo "  ✓ Producto creado" || { echo "  ✗ Falló creando"; kill $P; exit 1; }

echo "→ Probando GET /api/productos/test-1..."
auth $BASE/api/productos/test-1 | grep -q '"nombre":"Test Phone"' && echo "  ✓ Producto individual" || { echo "  ✗ Falló"; kill $P; exit 1; }

echo "→ Probando POST /api/productos/test-1 (actualizar)..."
auth -X POST $BASE/api/productos/test-1 \
  -H 'Content-Type: application/json' \
  -d '{"precio":249,"disponible":false}' >/dev/null
auth $BASE/api/productos/test-1 | grep -q '"precio":249' && echo "  ✓ Producto actualizado" || { echo "  ✗ Falló actualizando"; kill $P; exit 1; }

echo "→ Probando DELETE /api/productos/test-1..."
auth -X DELETE $BASE/api/productos/test-1 >/dev/null
# sin -f: un 404 esperado no debe cortar el script por set -e
code=$(curl -s -o /dev/null -w '%{http_code}' -u "Lander:clave-de-prueba" $BASE/api/productos/test-1)
[ "$code" = "404" ] && echo "  ✓ Producto eliminado" || { echo "  ✗ Esperaba 404, got $code"; kill $P; exit 1; }

echo "→ Probando subida de imagen (WebP)..."
# WebP 1x1 real (el panel convierte en el navegador; el servidor solo valida) y un PNG que debe rechazarse
echo 'UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=' | base64 -d > $D/test.webp
printf '\211PNG\r\n\032\nnopngdata' > $D/test.png
printf '\377\330\377\340jpegdata' > $D/test.jpg
curl -sf -u "Lander:clave-de-prueba" -F id=test-jpg -F categoria=audio -F nombre=x -F precio=1 -F "imagen=@$D/test.jpg" $BASE/api/productos | grep -q '"imagen":"test-jpg.jpg"' && echo "  ✓ JPEG aceptado (Safari)" || { echo "  ✗ JPEG rechazado"; kill $P; exit 1; }
[ "$(curl -s -o /dev/null -w '%{content_type}' $BASE/api/imagen/test-jpg.jpg)" = image/jpeg ] && echo "  ✓ JPEG servido como image/jpeg" || { echo "  ✗ tipo JPEG"; kill $P; exit 1; }
auth -X DELETE $BASE/api/productos/test-jpg >/dev/null
[ "$(curl -s -o /dev/null -w '%{http_code}' -u "Lander:clave-de-prueba" -F id=test-png -F categoria=audio -F nombre=x -F precio=1 -F "imagen=@$D/test.png" $BASE/api/productos)" = 400 ] && echo "  ✓ PNG rechazado" || { echo "  ✗ PNG aceptado"; kill $P; exit 1; }
NUEVO_IMG=$(curl -sf -u "Lander:clave-de-prueba" -F "id=test-img" -F "categoria=celulares" -F "nombre=Con Foto" -F "precio=99" -F "disponible=true" -F "descripcion=Test con imagen" -F "detalles=[\"Test\"]" -F "imagen=@$D/test.webp" $BASE/api/productos)
echo "$NUEVO_IMG" | grep -q '"imagen":"test-img.webp"' && echo "  ✓ Imagen WebP guardada" || { echo "  ✗ Falló subida imagen"; echo "$NUEVO_IMG"; kill $P; exit 1; }

# Verificar que la imagen se sirve como WebP
curl -sf -o /dev/null -w '%{http_code}' $BASE/api/imagen/test-img.webp | grep -q '200' && echo "  ✓ Imagen servida" || { echo "  ✗ Imagen no servida"; kill $P; exit 1; }

# Nombres de archivo e ids raros se rechazan
[ "$(curl -s -o /dev/null -w '%{http_code}' --path-as-is $BASE/api/imagen/..)" = 404 ] && echo "  ✓ /api/imagen/.. rechazado" || { echo "  ✗ imagen sin validar"; kill $P; exit 1; }
[ "$(curl -s -o /dev/null -w '%{http_code}' -u "Lander:clave-de-prueba" -H 'Content-Type: application/json' -d '{"id":"../x","nombre":"x","precio":1,"categoria":"audio"}' $BASE/api/productos)" = 400 ] && echo "  ✓ id con ../ rechazado" || { echo "  ✗ id sin validar"; kill $P; exit 1; }

# Limpiar test-img
auth -X DELETE $BASE/api/productos/test-img >/dev/null

kill $P 2>/dev/null || true
wait $P 2>/dev/null || true
echo ""
echo "✓  Todas las pruebas pasaron"