# Alfa y Omega · guía para agentes

Tienda tecnológica en Quito con envíos a todo Ecuador. Los pedidos se cierran por WhatsApp. Detalle del negocio y tono en `PRODUCT.md`; marca en `marca/09-textos/guia-de-marca.md`.

Este repositorio es **público**: nunca subas `.env`, tokens del túnel ni la clave del panel.

## Estructura

| Carpeta | Qué es |
|---|---|
| `frontend/` | Tienda: React 19 + Vite, sin router (rutas con history: `/`, `/p/<id>`, `/admin`; `#/` viejos se convierten). Se publica en Cloudflare Pages. |
| `backend/` | Backend + panel de admin (Node sin dependencias + cloudflared en docker). Catálogo, imágenes y abierto/cerrado. Corre en el servidor casero `debian-lander`, carpeta `~/alfayomega-estado`. Detalle en `backend/README.md`. |
| `docs/auditorias/` | Auditorías de diseño y su seguimiento. |
| `marca/` | Logos, tipografía (Manrope), plantillas, guía de marca. |

Archivos clave de `frontend/src/`: `App.jsx` (tienda y rutas), `Admin.jsx` + `admin.css` (panel del dueño en `/admin`, carga diferida), `index.css` (todo el estilo), `useCatalogo.js` (catálogo desde la API, con respaldo), `useTienda.js` (contactos y textos desde la API, con respaldo en `config.js`), `productos.js` (catálogo de respaldo), `config.js` (contactos y URL del estado), `useEstado.js` (lee el estado), `useCarrito.js` (carrito en localStorage), `pedido.js` (+ test: arma el mensaje de WhatsApp).

## Comandos

```sh
cd frontend
npm install
npx vite                        # local en http://localhost:5173
npx oxlint src                  # lint (1 aviso conocido: new Date() en el pie)
node --test src/pedido.test.js  # test del mensaje de pedido
npm run build && npx wrangler pages deploy dist --project-name alfayomega-tienda --branch main   # publicar
```

`backend/`: `sh test.sh` prueba el servidor local. En el servidor: `docker compose up -d` con `ADMIN_USER`, `ADMIN_PASSWORD` y `TUNNEL_TOKEN` en `.env` (solo allí). Detalle y deploy en `backend/README.md`.

Para probar la tienda contra un backend local: `VITE_API=http://localhost:8099 npx vite`.

## Cómo está montado

- Dominio `alfayomegastore.com` (y `www`) en Cloudflare Pages, proyecto `alfayomega-tienda`. La tienda debe seguir en línea aunque el servidor casero se apague; no la muevas al servidor.
- Panel del dueño: `https://alfayomegastore.com/admin` (React, login propio con cookie). Menú lateral: `/admin` (pedidos), `/admin/clientes`, `/admin/productos` (con stock), `/admin/datos` (contactos y textos de la tienda) y `/admin/admins` (administradores). El carrito registra el pedido en la API y luego abre WhatsApp con el número; si la API no responde, abre WhatsApp igual. Backend/API en `https://estado.alfayomegastore.com` (debian-lander): `GET /api/estado` y `GET /api/productos` públicos, el resto con sesión. El dueño cambia el estado y el catálogo **a mano** desde el panel.
- El servidor tiene un CPU viejo (AMD E1, sin SSE4.2): nada de dependencias nativas como `sharp`. Las fotos se convierten en el navegador del panel.
- Si el servidor está apagado, la API da error 1033 de Cloudflare y la cabecera de la tienda simplemente no muestra estado. Es lo esperado.
- La tienda lee el catálogo de la API y guarda el último en `localStorage`; si el servidor no responde usa ese o `productos.js`. Nunca bloquear la carga esperando al servidor.

## Decisiones de diseño (pedidas por el dueño, 2026-12-14)

- El estado abierto/cerrado va **solo en la cabecera**, como texto con punto ("Abierto ahora" / "Cerrado ahora"). Si no se conoce (cargando o sin red) no se muestra nada. No repetirlo en el hero, el pie ni otras tarjetas.
- **Esquinas casi rectas**: `--radio: 6px` (superficies) y `--radio-ctrl: 4px` (controles). Nada de píldoras salvo el contador del carrito. El dueño prefiere esto aunque la guía de marca use esquinas más redondas.
- Evitar el aspecto "hecho por IA": sin tarjetas de relleno, sin elevación con sombra al pasar el mouse, sin etiquetas en mayúsculas espaciadas, sin caja dentro de caja, sin rayas (—) en los textos, sin cifras ni testimonios inventados.
- Colores: naranja `#FF5A1F` como relleno (texto carbón encima), carbón `#0D0D0F`, Manrope. Nunca azul + rojo juntos.
- Hero: titular a la izquierda y texto a la derecha en escritorio; apilado en móvil.
- Panel (2026-12-16): mismo estilo que la tienda, se usa como app. Abrir/cerrar la tienda es un interruptor en la cabecera. En PC, menú lateral (Pedidos, Clientes, Productos y aparte Ajustes); en celular, barra fija abajo con Pedidos, Clientes, Productos y Más (ajustes, ver tienda, salir). Productos en filas (no tarjetas) con interruptor de disponible; editar en cajón lateral; eliminar con confirmación en línea (sin `confirm()`).

## Pendiente

1. **Catálogo real**: ya hay 5 productos reales (cargadores y cable, nombres y textos ajustados para SEO el 2026-12-16). Falta seguir cargando el resto desde el panel.
2. **Contactos reales**: se cargan desde el panel (`/admin/datos`). Hoy siguen los marcadores (`09xxxxxxxx`, `xxxxx@…`, `xxxxx`); hasta cambiarlos, los botones de WhatsApp no abren un chat real. `frontend/src/config.js` (`TIENDA`) es solo el respaldo.
3. Clave del panel más larga (hoy 9 dígitos; hay límite de 10 intentos por IP cada 15 min).
4. **Perfil de Empresa de Google** (para salir en el mapa con búsquedas como "cargadores ugreen quito"): esperando el WhatsApp real. Nombre `Alfa y Omega Tienda Tecnológica` sin palabras extra, categoría `Tienda de electrónica` (+ accesorios para celulares, celulares), web `https://alfayomegastore.com`. Falta saber si hay local que se pueda visitar o solo zona de servicio. Verificación por video.
5. `frontend/public/bloque.svg` no lo usa ningún archivo del repo; `frontend/README.md` es el de la plantilla de Vite.

No presentes la tienda como terminada hasta cerrar 1 y 2. Al publicar cambios: build, deploy a Pages, `git push` a `main`.

## Al publicar cambios de API

Sube el servidor (`backend/`) y la tienda (`frontend/`) **en el mismo momento**: un panel viejo abierto en un navegador puede mandar el formato anterior. El servidor valida cada producto (nombre, precio > 0, categoría) y el panel ignora productos dañados para no quedarse en blanco.

## SEO

`frontend/src/seo.js` pone título, descripción, canonical, Open Graph y schema.org (Store / Product) por página. `frontend/functions/sitemap.xml.js` (Pages Function, gratis) arma el sitemap con los productos de la API. `robots.txt` bloquea `/admin`; la API manda `X-Robots-Tag: noindex`. Search Console: propiedad de dominio `alfayomegastore.com`, sitemap `https://alfayomegastore.com/sitemap.xml`.
