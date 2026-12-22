#!/bin/sh
# Prueba rápida local usando Docker (Python 3.12): sh test.sh
set -e

# Si estamos dentro del contenedor de test, ejecutar tests directamente
if [ -f /app/test.sh ] && [ "$1" != "--in-container" ]; then
    echo "→ Ejecutando tests en contenedor Docker..."
    docker build -t alfayomega-test -f Dockerfile.test . >/dev/null 2>&1
    docker run --rm alfayomega-test sh /app/test.sh --in-container
    exit $?
fi

# Tests directos (dentro del contenedor)
cd /app
export ADMIN_USER=Lander
export ADMIN_PASSWORD=clave-de-prueba
export PANEL_URL=http://localhost:8080/admin
export DATA_DIR=/data
export DB_FILE=/data/alfayomega.db

D=/tmp/testdata
mkdir -p "$D/productos" /data/productos

# Matar cualquier proceso en el puerto
lsof -ti:8080 | xargs kill -9 2>/dev/null || true

echo "→ Iniciando servidor..."
ADMIN_USER=Lander ADMIN_PASSWORD=clave-de-prueba PANEL_URL=http://localhost:8080/admin DATA_DIR=/data DB_FILE=/data/alfayomega.db \
python3 -m uvicorn app.main:app --host 0.0.0.0 --port 8080 >/tmp/server.log 2>&1 &
P=$!
sleep 3

BASE="http://localhost:8080"
J=/tmp/cookies
auth() { curl -sf -b $J "$@"; }

# Crear archivos de prueba para subida de imágenes
echo 'UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=' | base64 -d > "$D/test.webp"
printf '\211PNG\r\n\032\nnopngdata' > "$D/test.png"
printf '\377\330\377\340jpegdata' > "$D/test.jpg"

echo "→ Probando login..."
[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{"usuario":"Lander","clave":"mala"}' $BASE/api/login)" = 401 ] && echo "  ✓ clave mala: 401" || { echo "  ✗ login con clave mala"; kill $P; exit 1; }
[ "$(curl -s -o /dev/null -w '%{http_code}' $BASE/api/sesion)" = 401 ] && echo "  ✓ sin sesión: /api/sesion 401" || { echo "  ✗ sesión sin login"; kill $P; exit 1; }
curl -sf -c $J -X POST -H 'Content-Type: application/json' -d '{"usuario":"Lander","clave":"clave-de-prueba"}' $BASE/api/login >/dev/null && grep -q ayo_sesion $J && echo "  ✓ login correcto deja cookie" || { echo "  ✗ login"; kill $P; exit 1; }
auth $BASE/api/sesion | grep -q '"ok":true' && echo "  ✓ con sesión: /api/sesion ok" || { echo "  ✗ sesión"; kill $P; exit 1; }
curl -s -H 'Origin: https://evil.example' -I $BASE/api/productos | grep -qi 'access-control-allow-origin' && { echo "  ✗ CORS abierto"; kill $P; exit 1; } || echo "  ✓ CORS cerrado a otros sitios"
[ "$(curl -s -o /dev/null -w '%{http_code}' -b 'ayo_sesion=9999999999999.falsa' -X DELETE $BASE/api/productos/x)" = 401 ] && echo "  ✓ cookie falsa: 401" || { echo "  ✗ cookie falsa aceptada"; kill $P; exit 1; }

echo "→ Probando GET /api/estado..."
curl -sf $BASE/api/estado | grep -q '"abierta":false' && echo "  ✓ Estado inicial cerrado" || { echo "  ✗ Falló"; kill $P; exit 1; }

echo "→ Probando POST /api/estado sin auth..."
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST $BASE/api/estado -H 'Content-Type: application/json' -d '{"abierta":true}')
[ "$code" = 401 ] && echo "  ✓ 401 sin auth" || { echo "  ✗ Esperaba 401, got $code"; kill $P; exit 1; }

echo "→ Probando POST /api/estado con auth..."
auth -X POST $BASE/api/estado -H 'Content-Type: application/json' -d '{"abierta":true}' >/dev/null
curl -sf $BASE/api/estado | grep -q '"abierta":true' && echo "  ✓ Estado abierto" || { echo "  ✗ Falló"; kill $P; exit 1; }

echo "→ Probando GET /api/productos..."
curl -sf $BASE/api/productos | grep -q '"productos"' && echo "  ✓ Catálogo carga" || { echo "  ✗ Falló"; kill $P; exit 1; }
curl -sf $BASE/api/productos | grep -q '"categorias"' && curl -sf $BASE/api/categorias | grep -q '"cargadores"' && echo "  ✓ Etiquetas desde DB" || { echo "  ✗ etiquetas"; kill $P; exit 1; }

echo "→ Probando etiquetas CRUD..."
CAT=$(auth -X POST $BASE/api/categorias -H 'Content-Type: application/json' -d '{"nombre":"Etiquetas de prueba"}')
echo "$CAT" | grep -q '"id":"etiquetas-de-prueba"' && echo "  ✓ Etiqueta creada" || { echo "  ✗ crear etiqueta"; kill $P; exit 1; }
auth -X POST $BASE/api/categorias/etiquetas-de-prueba -H 'Content-Type: application/json' -d '{"nombre":"Prueba renombrada"}' | grep -q '"nombre":"Prueba renombrada"' && echo "  ✓ Etiqueta renombrada" || { echo "  ✗ renombrar etiqueta"; kill $P; exit 1; }
[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST $BASE/api/categorias -H 'Content-Type: application/json' -d '{"nombre":"Sin sesión"}')" = 401 ] && echo "  ✓ Etiquetas piden sesión" || { echo "  ✗ etiquetas sin sesión"; kill $P; exit 1; }
auth -X DELETE $BASE/api/categorias/etiquetas-de-prueba >/dev/null && ! curl -sf $BASE/api/categorias | grep -q 'etiquetas-de-prueba' && echo "  ✓ Etiqueta vacía eliminada" || { echo "  ✗ borrar etiqueta"; kill $P; exit 1; }
[ "$(curl -s -o /dev/null -w '%{http_code}' -b $J -X DELETE $BASE/api/categorias/cargadores)" = 400 ] && echo "  ✓ No borra etiqueta en uso" || { echo "  ✗ etiqueta en uso se borró"; kill $P; exit 1; }

echo "→ Probando POST /api/productos..."
NUEVO=$(auth -X POST $BASE/api/productos -H 'Content-Type: application/json' -d '{"id":"test-1","categoria":"cargadores","nombre":"Test Phone","precio":199,"disponible":true,"descripcion":"Test","detalles":["6 GB RAM","128 GB"]}')
echo "$NUEVO" | grep -q '"id":"test-1"' && echo "  ✓ Producto creado" || { echo "  ✗ Falló creando"; kill $P; exit 1; }

echo "→ Probando GET /api/productos/test-1..."
auth $BASE/api/productos/test-1 | grep -q '"nombre":"Test Phone"' && echo "  ✓ Producto individual" || { echo "  ✗ Falló"; kill $P; exit 1; }

echo "→ Probando POST /api/productos/test-1..."
auth -X POST $BASE/api/productos/test-1 -H 'Content-Type: application/json' -d '{"precio":249,"disponible":false}' >/dev/null
auth $BASE/api/productos/test-1 | grep -q '"precio":249' && echo "  ✓ Producto actualizado" || { echo "  ✗ Falló actualizando"; kill $P; exit 1; }

echo "→ Probando DELETE /api/productos/test-1..."
auth -X DELETE $BASE/api/productos/test-1 >/dev/null
code=$(curl -s -o /dev/null -w '%{http_code}' -b $J $BASE/api/productos/test-1)
[ "$code" = 404 ] && echo "  ✓ Producto eliminado" || { echo "  ✗ Esperaba 404, got $code"; kill $P; exit 1; }

echo "→ Probando subida de imagen..."
sube() { curl -s -b $J -H "Content-Type: application/octet-stream" --data-binary "@$1" $BASE/api/imagenes; }
JPG=$(sube $D/test.jpg | grep -o 'foto-[a-z0-9-]*\.jpg') && echo "  ✓ JPEG aceptado (Safari)" || { echo "  ✗ JPEG rechazado"; kill $P; exit 1; }
[ "$(curl -s -o /dev/null -w '%{content_type}' $BASE/api/imagen/$JPG)" = "image/jpeg" ] && echo "  ✓ JPEG servido como image/jpeg" || { echo "  ✗ tipo JPEG"; kill $P; exit 1; }
sube $D/test.png | grep -q 'detail' && echo "  ✓ PNG rechazado" || { echo "  ✗ PNG aceptado"; kill $P; exit 1; }
[ "$(curl -s -o /dev/null -w '%{http_code}' -H "Content-Type: application/octet-stream" --data-binary @"$D/test.webp" $BASE/api/imagenes)" = 401 ] && echo "  ✓ subir foto pide sesión" || { echo "  ✗ subida sin sesión"; kill $P; exit 1; }
W1=$(sube $D/test.webp | grep -o 'foto-[a-z0-9-]*\.webp'); W2=$(sube $D/test.webp | grep -o 'foto-[a-z0-9-]*\.webp')
[ "$W1" != "$W2" ] || { echo "  ✗ nombres repetidos"; kill $P; exit 1; }
NUEVO_IMG=$(auth -H 'Content-Type: application/json' -d "{\"id\":\"test-img\",\"categoria\":\"cargadores\",\"nombre\":\"Con Foto\",\"precio\":99,\"disponible\":true,\"detalles\":[\"Test\"],\"imagenes\":[\"$W1\",\"$W2\",\"$JPG\"]}" $BASE/api/productos)
echo "$NUEVO_IMG" | grep -q "\"imagenes\":\[\"$W1\",\"$W2\",\"$JPG\"\]" && echo "$NUEVO_IMG" | grep -q "\"imagen\":\"$W1\"" && echo "  ✓ producto con 3 fotos, la primera es la portada" || { echo "  ✗ varias fotos"; echo "$NUEVO_IMG"; kill $P; exit 1; }
[ "$(curl -s -o /dev/null -w '%{http_code}' -b $J -H 'Content-Type: application/json' -d '{"imagenes":["a.webp","b.webp","c.webp","d.webp","e.webp","f.webp"]}' $BASE/api/productos/test-img)" = 400 ] && echo "  ✓ más de 5 fotos rechazado" || { echo "  ✗ más de 5"; kill $P; exit 1; }
[ "$(curl -s -o /dev/null -w '%{http_code}' -b $J -H 'Content-Type: application/json' -d '{"imagenes":["no-existe.webp"]}' $BASE/api/productos/test-img)" = 400 ] && echo "  ✓ foto que no se subió rechazada" || { echo "  ✗ foto inexistente"; kill $P; exit 1; }
auth -H 'Content-Type: application/json' -d "{\"imagenes\":[\"$W2\"]}" $BASE/api/productos/test-img >/dev/null
[ "$(curl -s -o /dev/null -w '%{http_code}' $BASE/api/imagen/$W1)" = 404 ] && [ "$(curl -s -o /dev/null -w '%{http_code}' $BASE/api/imagen/$W2)" = 200 ] && echo "  ✓ quitar fotos borra solo las quitadas" || { echo "  ✗ borrar fotos quitadas"; kill $P; exit 1; }
O1=$(sube $D/test.webp | grep -o 'foto-[a-z0-9-]*\.webp')
auth -H 'Content-Type: application/json' -d "{\"imagenes\":[\"$W2\"],\"originales\":[\"$O1\"],\"encuadres\":[{\"cx\":0.4,\"cy\":0.3,\"z\":1.5}]}" $BASE/api/productos/test-img | grep -q "\"originales\":\[\"$O1\"\"]" && auth $BASE/api/productos/test-img | grep -q 'encuadres' && echo "  ✓ guarda original y encuadre" || { echo "  ✗ original/encuadre"; kill $P; exit 1; }
[ "$(curl -s -D - -o /dev/null $BASE/api/imagen/$O1 | grep -ci 'access-control-allow-origin: \*')" = 1 ] && echo "  ✓ fotos con CORS" || { echo "  ✗ CORS fotos"; kill $P; exit 1; }
[ "$(curl -s -o /dev/null -w '%{http_code}' -b $J -H 'Content-Type: application/json' -d "{\"imagenes\":[\"$W2\"],\"originales\":[]}" $BASE/api/productos/test-img)" = 400 ] && echo "  ✓ originales que no calzan rechazados" || { echo "  ✗ originales sin validar"; kill $P; exit 1; }

[ "$(curl -s -o /dev/null -w '%{http_code}' -b $J -H 'Content-Type: application/json' -d '{}' $BASE/api/productos)" = 400 ] && echo "  ✓ producto vacío rechazado" || { echo "  ✗ producto vacío aceptado"; kill $P; exit 1; }

[ "$(curl -s -o /dev/null -w '%{http_code}' --path-as-is $BASE/api/imagen/..)" = 404 ] && echo "  ✓ /api/imagen/.. rechazado" || { echo "  ✗ imagen sin validar"; kill $P; exit 1; }
[ "$(curl -s -o /dev/null -w '%{http_code}' -b $J -H 'Content-Type: application/json' -d '{"id":"../x","nombre":"x","precio":1,"categoria":"cargadores"}' $BASE/api/productos)" = 400 ] && echo "  ✓ id con ../ rechazado" || { echo "  ✗ id sin validar"; kill $P; exit 1; }

auth -X DELETE $BASE/api/productos/test-img >/dev/null
[ "$(curl -s -o /dev/null -w '%{http_code}' $BASE/api/imagen/$W2)" = 404 ] && [ "$(curl -s -o /dev/null -w '%{http_code}' $BASE/api/imagen/$O1)" = 404 ] && echo "  ✓ eliminar producto borra sus fotos" || { echo "  ✗ fotos huérfanas"; kill $P; exit 1; }

echo "→ Probando datos de la tienda..."
curl -sf $BASE/api/tienda | grep -q 'titular' && echo "  ✓ GET /api/tienda público" || { echo "  ✗ tienda"; kill $P; exit 1; }
T='{"whatsapp":"099 123 4567","correo":"ventas@alfayomegastore.com","instagram":"@alfayomega","titular":"Hola","bajada":"b","promesa":"p","promesaNota":"n","cierreTitulo":"c","cierreTexto":"t"}'
[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d "$T" $BASE/api/tienda)" = 401 ] && echo "  ✓ sin sesión no se edita" || { echo "  ✗ tienda sin sesión"; kill $P; exit 1; }
auth -X POST -H 'Content-Type: application/json' -d "$T" $BASE/api/tienda | grep -q '"whatsapp":"0991234567"' && echo "  ✓ guarda y limpia WhatsApp" || { echo "  ✗ guardar tienda"; kill $P; exit 1; }
curl -sf $BASE/api/tienda | grep -q '"instagram":"alfayomega"' && echo "  ✓ la tienda lee lo guardado" || { echo "  ✗ leer tienda"; kill $P; exit 1; }
[ "$(curl -s -o /dev/null -w '%{http_code}' -b $J -X POST -H 'Content-Type: application/json' -d "$(echo "$T" | sed 's/099 123 4567/123/')" $BASE/api/tienda)" = 400 ] && echo "  ✓ WhatsApp inválido rechazado" || { echo "  ✗ validación tienda"; kill $P; exit 1; }

echo "→ Probando administradores..."
[ "$(curl -s -o /dev/null -w '%{http_code}' -b $J -X POST -H 'Content-Type: application/json' -d '{"usuario":"ana","clave":"cort"}' $BASE/api/admins)" = 400 ] && echo "  ✓ clave corta rechazada" || { echo "  ✗ clave corta"; kill $P; exit 1; }
auth -X POST -H 'Content-Type: application/json' -d '{"usuario":"ana","clave":"una-clave-larga"}' $BASE/api/admins | grep -q '"usuario":"ana"' && echo "  ✓ admin creado" || { echo "  ✗ crear admin"; kill $P; exit 1; }
sqlite3 /data/alfayomega.db "SELECT hash FROM admins WHERE usuario='ana';" | grep -q '^\$2b\$' && echo "  ✓ clave guardada cifrada (bcrypt)" || { echo "  ✗ clave en texto plano"; kill $P; exit 1; }
JA=/tmp/ana
curl -sf -c $JA -X POST -H 'Content-Type: application/json' -d '{"usuario":"ana","clave":"una-clave-larga"}' $BASE/api/login >/dev/null && curl -sf -b $JA $BASE/api/sesion | grep -q '"usuario":"ana"' && echo "  ✓ ana entra con su clave" || { echo "  ✗ login ana"; kill $P; exit 1; }
cp $JA /tmp/ana-vieja
curl -sf -b $JA -c $JA -X POST -H 'Content-Type: application/json' -d '{"actual":"una-clave-larga","nueva":"otra-clave-larga"}' $BASE/api/clave >/dev/null && curl -sf -b $JA $BASE/api/sesion | grep -q '"ok":true' && echo "  ✓ cambia su clave y sigue dentro" || { echo "  ✗ cambiar clave"; kill $P; exit 1; }
[ "$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/ana-vieja $BASE/api/sesion)" = 401 ] && echo "  ✓ sesión vieja ya no vale" || { echo "  ✗ sesión vieja sigue"; kill $P; exit 1; }
[ "$(curl -s -o /dev/null -w '%{http_code}' -b $JA -X DELETE $BASE/api/admins/ana)" = 400 ] && echo "  ✓ no puede borrarse a sí misma" || { echo "  ✗ autoborrado"; kill $P; exit 1; }
[ "$(curl -s -o /dev/null -w '%{http_code}' -b $JA -X DELETE $BASE/api/admins/Lander)" = 400 ] && echo "  ✓ nadie borra al dueño" || { echo "  ✗ borrar dueño"; kill $P; exit 1; }
auth -X DELETE $BASE/api/admins/ana >/dev/null && [ "$(curl -s -o /dev/null -w '%{http_code}' -b $JA $BASE/api/sesion)" = 401 ] && echo "  ✓ borrar a ana cierra su sesión" || { echo "  ✗ borrar admin"; kill $P; exit 1; }

echo "→ Probando pedidos, stock y clientes..."
falla() { echo "  ✗ $1"; kill $P; exit 1; }
auth -X POST $BASE/api/productos -H 'Content-Type: application/json' -d '{"id":"st-1","categoria":"cargadores","nombre":"Parlante","precio":10,"disponible":true,"stock":3}' | grep -q '"stock":3' && echo "  ✓ producto con stock" || falla "stock"
[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST $BASE/api/productos -H 'Content-Type: application/json' -d '{"id":"st-2","categoria":"cargadores","nombre":"x","precio":1,"stock":-1}' -b $J)" = 400 ] && echo "  ✓ stock negativo: 400" || falla "stock negativo"
PED='{"cliente":{"nombre":"Ana","telefono":"099 123 4567","correo":"Ana@Gmail.com","ciudad":"Cuenca"},"lineas":[{"id":"st-1","cant":3}]}'
curl -sf -X POST $BASE/api/pedidos -H 'Content-Type: application/json' -d "$PED" | grep -q '"numero":1,"total":30' && echo "  ✓ pedido público con precio del catálogo" || falla "crear pedido"
[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST $BASE/api/pedidos -H 'Content-Type: application/json' -d '{"cliente":{"nombre":"A","telefono":"123","ciudad":"Q"},"lineas":[{"id":"st-1","cant":1}]}')" = 400 ] && echo "  ✓ teléfono inválido: 400" || falla "teléfono"
[ "$(curl -s -o /dev/null -w '%{http_code}' $BASE/api/pedidos)" = 401 ] && echo "  ✓ ver pedidos pide sesión" || falla "pedidos públicos"
auth -X POST $BASE/api/pedidos/1 -H 'Content-Type: application/json' -d '{"estado":"confirmado"}' >/dev/null && auth $BASE/api/productos/st-1 | grep -q '"disponible":false' && auth $BASE/api/productos/st-1 | grep -q '"stock":0' && echo "  ✓ confirmar descuenta stock y agota" || falla "descontar"
auth -X POST $BASE/api/pedidos/1 -H 'Content-Type: application/json' -d '{"estado":"enviado"}' >/dev/null && auth $BASE/api/productos/st-1 | grep -q '"stock":0' && echo "  ✓ enviar no descuenta dos veces" || falla "doble descuento"
auth -X POST $BASE/api/pedidos/1 -H 'Content-Type: application/json' -d '{"estado":"cancelado"}' >/dev/null && auth $BASE/api/productos/st-1 | grep -q '"disponible":true' && auth $BASE/api/productos/st-1 | grep -q '"stock":3' && echo "  ✓ cancelar devuelve el stock" || falla "devolver"
auth $BASE/api/clientes | grep -q '"telefono":"0991234567","pedidos":1,"total":0' && echo "  ✓ cliente armado desde el pedido (cancelado no suma)" || falla "clientes"
[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST $BASE/api/pedidos -H 'Content-Type: application/json' -d '{"cliente":{"nombre":"A","telefono":"0991234567","correo":"sin-arroba","ciudad":"Q"},"lineas":[{"id":"st-1","cant":1}]}')" = 400 ] && echo "  ✓ correo inválido: 400" || falla "correo"
auth $BASE/api/clientes | grep -q '"correo":"ana@gmail.com"' && echo "  ✓ correo del cliente guardado" || falla "correo cliente"
auth -X POST $BASE/api/clientes/0991234567 -H 'Content-Type: application/json' -d '{"notas":"Prefiere Servientrega"}' >/dev/null && auth $BASE/api/clientes | grep -q 'Prefiere Servientrega' && echo "  ✓ notas del cliente" || falla "notas"

echo "→ Probando límite de intentos..."
for i in 1 2 3 4 5 6 7 8 9 10; do curl -s -o /dev/null -X POST -H 'Content-Type: application/json' -d '{"usuario":"Lander","clave":"mala"}' $BASE/api/login; done
[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{"usuario":"Lander","clave":"clave-de-prueba"}' $BASE/api/login)" = 429 ] && echo "  ✓ tras 10 fallos, bloqueado (429)" || { echo "  ✗ sin límite"; kill $P; exit 1; }

kill $P 2>/dev/null || true
wait $P 2>/dev/null || true
echo ""
echo "✓  Todas las pruebas pasaron"