# Backend + panel (Alfa y Omega)

Última actualización: 2026-12-14. **Desplegado y funcionando** en `debian-lander` (`~/alfayomega-estado`), público en https://estado.alfayomegastore.com.

## Qué hace

- `site/` (Cloudflare Pages) muestra catálogo y estado; los lee de esta API.
- `estado/` guarda productos, imágenes y el estado abierto/cerrado, y sirve el panel de admin.
- La tienda **nunca depende del backend para cargar**: si no responde, usa el último catálogo guardado en el navegador o `site/src/productos.js`, y la cabecera no muestra estado.

## API

| Ruta | Acceso | Qué hace |
|---|---|---|
| `GET /api/estado` | público | `{abierta, actualizado}` |
| `POST /api/estado` | Basic auth | `{"abierta": true/false}` |
| `GET /api/productos` | público | `{productos, categorias}` |
| `GET /api/productos/<id>` | Basic auth | un producto |
| `POST /api/productos` | Basic auth | crear (JSON o multipart con `imagen`) |
| `POST /api/productos/<id>` | Basic auth | actualizar |
| `DELETE /api/productos/<id>` | Basic auth | borrar producto e imagen |
| `GET /api/imagen/<id>.webp\|.jpg` | público | imagen |
| `GET /` | Basic auth | panel (pestañas Productos y Estado) |

Si `productos.json` no existe, la API devuelve los 12 productos de ejemplo (`PRODUCTOS_DEFAULT`).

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
| `data/` | `productos.json`, `estado.json`, `productos/` (imágenes). Ignorado por git; en el servidor es un volumen. |

## Credenciales

Usuario del panel `Lander`. La clave **solo** está en el `.env` del servidor y en `estado/CREDENCIALES.local.md` (ignorado por git). El repo es público: nunca pongas la clave en el código, ni como valor por defecto ni en el HTML del panel (el navegador reenvía el Basic auth solo).

## Desplegar cambios

```sh
cd estado && sh test.sh
scp server.js docker-compose.yml debian-lander@<ip-del-servidor>:alfayomega-estado/
ssh debian-lander@<ip-del-servidor> 'cd ~/alfayomega-estado && docker compose up -d'
```

El túnel `alfayomega-debian-lander` ya existe (token en el `.env` del servidor); no hay que configurarlo. Copia previa al cambio de hoy: `~/alfayomega-estado.bak-20261214` en el servidor.

## Pendiente

- Cargar el catálogo real desde el panel (hoy son los 12 de ejemplo).
- La clave del panel es corta (9 dígitos) y Basic auth no limita intentos: conviene una más larga.
