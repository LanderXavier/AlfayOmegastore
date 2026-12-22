# Backend + panel (Alfa y Omega)

Última actualización: 2026-12-14. **Desplegado y funcionando** en `debian-lander` (`~/alfayomega-estado`), público en https://estado.alfayomegastore.com.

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
| `GET /api/productos` | público | `{productos, categorias}` |
| `GET /api/categorias` | público | `{categorias}` (etiquetas del catálogo) |
| `POST /api/categorias` | sesión | `{nombre}` crea una etiqueta y devuelve `{id, nombre, icon}` |
| `POST /api/categorias/<id>` | sesión | `{nombre}` renombra la etiqueta sin cambiar su id (los productos la conservan) |
| `DELETE /api/categorias/<id>` | sesión | borra una etiqueta solo si ningún producto la usa |
| `GET /api/productos/<id>` | sesión | un producto |
| `POST /api/imagenes` | sesión | cuerpo = bytes de una foto WebP/JPEG (≤ 2 MB, ya recortada 4:3 en el panel); devuelve `{imagen}` |
| `POST /api/productos` | sesión | crear (JSON; `imagenes`: hasta 5 nombres devueltos por `/api/imagenes`, la primera es la portada y se copia en `imagen`; `originales` y `encuadres` en paralelo para volver a acomodar cada foto) |
| `POST /api/productos/<id>` | sesión | actualizar |
| `DELETE /api/productos/<id>` | sesión | borrar producto y sus fotos (al editar, las fotos quitadas también se borran) |
| `POST /api/pedidos` | público | `{cliente:{nombre,telefono,ciudad}, lineas:[{id,cant}]}` → `{numero,total}`. Precios del catálogo, no del navegador. Máx 10 por IP cada 15 min. |
| `GET /api/pedidos` | sesión | todos los pedidos, el más nuevo primero |
| `POST /api/pedidos/<numero>` | sesión | `{estado}`: nuevo, confirmado, enviado, entregado, cancelado. Pasar a confirmado/enviado/entregado descuenta `stock`; volver a nuevo o cancelado lo devuelve. En 0 el producto queda agotado. |
| `GET /api/clientes` | sesión | clientes armados desde los pedidos (por WhatsApp), con total comprado y notas |
| `POST /api/clientes/<telefono>` | sesión | `{notas}` (≤ 1000) |
| `GET /api/imagen/<id>.webp\|.jpg` | público | imagen |
| `GET /` | público | redirige a `PANEL_URL` (por defecto el panel en la tienda) |

Si `productos.json` no existe, la API devuelve unos productos de ejemplo (`PRODUCTOS_DEFAULT`). Las etiquetas viven aparte en `categorias.json` y se crean, renombran o borran desde `/admin/etiquetas`.

## Imágenes: sin sharp, a propósito

El CPU del servidor (AMD E1-1500) no tiene SSE4.2, y los binarios de `sharp` mueren con "illegal instruction" (exit 132). Por eso:

- El **panel convierte en el navegador** (canvas): lado mayor 1600 px, WebP calidad 0,82; Safari no codifica WebP y ahí sale JPEG.
- El **servidor solo valida** por los bytes de cabecera (WebP o JPEG, máx 2 MB) y guarda `<id>.webp` o `<id>.jpg`. Subida total máx 5 MB.
- No agregues dependencias nativas al backend sin probarlas en ese CPU.

## Archivos

| Archivo | Qué es |
|---|---|
| `server.js` | Todo el backend + HTML del panel embebido. Sin dependencias. |
| `docker-compose.yml` | `app` (`node:20-alpine`, usuario 1000, healthcheck) + `tunnel` (cloudflared). |
| `test.sh` | Pruebas con curl: `sh test.sh` (usa una clave de prueba, no la real). |
| `.env.example` | Variables del `.env` del servidor. |
| `data/` | `productos.json` (con `stock` opcional), `categorias.json` (etiquetas), `pedidos.json`, `clientes.json` (notas), `estado.json`, `tienda.json`, `usuarios.json`, `productos/` (imágenes). Ignorado por git; en el servidor es un volumen. |

## Credenciales

Dueño del panel: `ADMIN_USER` del `.env` (`Lander`), no se puede borrar ni cambiar desde el panel, así nunca quedas fuera. Otros administradores viven en `data/usuarios.json` con la clave en scrypt (sin dependencias). La clave **solo** está en el `.env` del servidor y en `backend/CREDENCIALES.local.md` (ignorado por git). El repo es público: nunca pongas la clave en el código.

Sesión: cookie `HttpOnly; Secure; SameSite=Strict` con "usuario.vence.firma"; la firma incluye la huella de la clave del usuario, así cambiarla o borrar al admin cierra sus sesiones (HMAC con llave derivada de la clave; nada en disco). Cambiar `ADMIN_PASSWORD` cierra todas las sesiones. No hay Basic auth: todo intento pasa por el límite de `/api/login`. CORS con credenciales solo para los orígenes de la tienda (y `localhost:5173` para desarrollo).

Las imágenes se guardan como `<id>-<marca>.webp|jpg`, un nombre nuevo en cada subida, porque se sirven con caché inmutable de un año.

## Desplegar cambios

```sh
sh backend/deploy.sh   # pruebas, respaldo completo en el servidor, sube server.js, reinicia y comprueba
```

Usa siempre el script (corre en `sh`): en zsh, `scp server.js $H:alfayomega-estado/` falla porque `$H:a` es un modificador de zsh. Solo cambia `server.js`; `data/` y `.env` del servidor no se tocan.

El túnel `alfayomega-debian-lander` ya existe (token en el `.env` del servidor); no hay que configurarlo. Copia previa al cambio de hoy: `~/alfayomega-estado.bak-20261214` en el servidor.

## Pendiente

- Cargar el catálogo real desde el panel (hoy son los 12 de ejemplo).
- La clave del panel es corta (9 dígitos). Hay límite de intentos, pero conviene una más larga.
