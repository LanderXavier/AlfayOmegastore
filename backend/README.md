# Backend + panel (Alfa y Omega) — FastAPI + SQLite

Última actualización: 2026-12-22. **Desplegado y funcionando** en `debian-lander` (`~/alfayomega-estado`), público en https://estado.alfayomegastore.com.

## Qué hace

- `frontend/` (Cloudflare Pages) muestra catálogo y estado; los lee de esta API.
- `backend/` es solo API: guarda productos, imágenes y el estado abierto/cerrado, y maneja la sesión del panel.
- El **panel** es parte de la app React de la tienda: `https://alfayomegastore.com/admin` (`frontend/src/Admin.jsx`, `frontend/src/admin.css`, se carga aparte). `https://estado.alfayomegastore.com/` redirige ahí.
- La tienda **nunca depende del backend para cargar**: si no responde, usa el último catálogo guardado en el navegador o `frontend/src/productos.js`, y la cabecera no muestra estado.

## API

| Ruta | Acceso | Qué hace |
|---|---|---|
| `POST /api/login` | público | `{usuario, clave}` → cookie `ayo_sesion` (30 días). Máx 10 fallos por IP cada 15 min (429). |
| `POST /api/logout` | público | borra la cookie |
| `GET /api/sesion` | sesión | `{ok, usuario, dueno}`; 401 si la cookie no vale |
| `GET /api/tienda` | público | contactos y textos de la tienda (`tienda.json` sobre los valores por defecto) |
| `POST /api/tienda` | sesión | guarda todos los campos, validados (WhatsApp celular EC, correo, Instagram, largos) |
| `GET /api/admins` | sesión | lista de administradores (el dueño primero) |
| `POST /api/admins` | sesión | `{usuario, clave}` (clave ≥ 5) crea un admin |
| `DELETE /api/admins/<usuario>` | sesión | quita un admin (nunca el dueño ni a uno mismo) |
| `POST /api/clave` | sesión | `{actual, nueva}` cambia la clave propia (el dueño la cambia en el `.env`) |
| `GET /api/estado` | público | `{abierta, actualizado}` |
| `POST /api/estado` | sesión | `{"abierta": true/false}` |
| `GET /api/productos` | público | `{productos, categorias}` (solo disponibles) |
| `GET /api/categorias` | público | `{categorias}` (etiquetas del catálogo) |
| `POST /api/categorias` | sesión | `{nombre}` crea una etiqueta y devuelve `{id, nombre, icon}` |
| `POST /api/categorias/<id>` | sesión | `{nombre}` renombra la etiqueta sin cambiar su id |
| `DELETE /api/categorias/<id>` | sesión | borra una etiqueta solo si ningún producto la usa |
| `GET /api/productos/<id>` | público | un producto |
| `POST /api/imagenes` | sesión | multipart `file` = bytes de una foto WebP/JPEG (≤ 2 MB); devuelve `{imagen}` |
| `POST /api/productos` | sesión | crear (JSON; `imagenes`: hasta 5 nombres devueltos por `/api/imagenes`) |
| `POST /api/productos/<id>` | sesión | actualizar |
| `DELETE /api/productos/<id>` | sesión | borrar producto y sus fotos |
| `POST /api/pedidos` | público | `{cliente:{nombre,telefono,ciudad}, lineas:[{id,cant}]}` → `{numero,total}`. Precios del catálogo. Máx 10 por IP cada 15 min. |
| `GET /api/pedidos` | sesión | todos los pedidos, el más nuevo primero |
| `POST /api/pedidos/<numero>` | sesión | `{estado}`: nuevo, confirmado, enviado, entregado, cancelado. Pasar a confirmado/enviado/entregado descuenta `stock`; volver a nuevo o cancelado lo devuelve. En 0 el producto queda agotado. |
| `GET /api/clientes` | sesión | clientes armados desde los pedidos (por WhatsApp), con total comprado y notas |
| `POST /api/clientes/<telefono>` | sesión | `{notas}` (≤ 1000) |
| `GET /api/imagen/<id>.webp\|.jpg` | público | imagen |
| `GET /` | público | redirige a `PANEL_URL` (por defecto el panel en la tienda) |
| `GET /health` | público | healthcheck para Docker/Cloudflare |

Si `productos.json` no existe, la API devuelve unos productos de ejemplo. Las etiquetas viven aparte en `categorias.json` y se crean, renombran o borran desde `/admin/etiquetas`.

## Imágenes: sin sharp, a propósito

El CPU del servidor (AMD E1-1500) no tiene SSE4.2. Por eso:

- El **panel convierte en el navegador** (canvas): lado mayor 1600 px, WebP calidad 0.82; Safari no codifica WebP y ahí sale JPEG.
- El **servidor solo valida** por los bytes de cabecera (WebP o JPEG, máx 2 MB) y guarda `<prefijo>-<timestamp>.webp|jpg`. Subida total máx 5 MB.
- Python usa `sqlite3` nativo (sin dependencias nativas extra).

## Archivos

| Archivo | Qué es |
|---|---|
| `app/main.py` | Todo el backend FastAPI. Sin dependencias nativas. |
| `Dockerfile` | Imagen Python 3.12 slim, usuario 1000, healthcheck. |
| `docker-compose.yml` | `app` + `tunnel` (cloudflared). |
| `test.sh` | Pruebas con curl: `sh test.sh` (usa una clave de prueba). |
| `requirements.txt` | Dependencias Python. |
| `.env.example` | Variables del `.env` del servidor. |
| `data/` | `alfayomega.db` (SQLite), `productos/` (imágenes). Ignorado por git; en el servidor es un volumen. |
| `deploy.sh` | Despliegue: tests, backup, scp, docker compose up. |

## Credenciales

Dueño del panel: `ADMIN_USER` del `.env` (`Lander`), no se puede borrar ni cambiar desde el panel, así nunca quedas fuera. Otros administradores viven en la tabla `admins` con la clave en **bcrypt**. La clave **solo** está en el `.env` del servidor y en `backend/CREDENCIALES.local.md` (ignorado por git). El repo es público: nunca pongas la clave en el código.

Sesión: cookie `HttpOnly; Secure; SameSite=Strict` con "usuario.vence.firma"; la firma incluye la huella de la clave del usuario, así cambiarla o borrar al admin cierra sus sesiones (HMAC con llave derivada de la clave; nada en disco). Cambiar `ADMIN_PASSWORD` cierra todas las sesiones. CORS con credenciales solo para los orígenes de la tienda (y `localhost:5173` para desarrollo).

Las imágenes se guardan con nombre único por subida, porque se sirven con caché inmutable de un año.

## Desarrollo local

```sh
cd backend
pip install -r requirements.txt
export ADMIN_PASSWORD=clave-de-prueba
python -m uvicorn app.main:app --reload --port 8080
```

Para probar la tienda contra el backend local:
```sh
cd ../frontend
VITE_API=http://localhost:8080 npx vite
```

## Tests

```sh
cd backend
sh test.sh
```

(Usa puerto aleatorio, crea DB temporal, no toca tus datos.)

## Desplegar cambios

```sh
sh backend/deploy.sh   # pruebas, respaldo completo en el servidor, sube código, reinicia y comprueba
```

Usa siempre el script (corre en `sh`): en zsh, `scp ... $H:a...` falla porque `$H:a` es un modificador de zsh. Solo cambia el código; `data/` y `.env` del servidor no se tocan.

El túnel `alfayomega-debian-lander` ya existe (token en el `.env` del servidor); no hay que configurarlo.

## Migración automática

Al arrancar, si la BD SQLite está vacía y existen los archivos JSON antiguos (`data/productos.json`, `data/categorias.json`, etc.), el backend los migra automáticamente a SQLite. Los JSON quedan intactos como respaldo.

## Pendiente

- Cargar el catálogo real desde el panel (hoy son los 3 de ejemplo + los que se vayan añadiendo).
- La clave del panel es corta (9 dígitos). Hay límite de intentos, pero conviene una más larga.