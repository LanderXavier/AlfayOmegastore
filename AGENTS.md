# Alfa y Omega · guía para agentes

Tienda tecnológica en Quito con envíos a todo Ecuador. Los pedidos se cierran por WhatsApp. Detalle del negocio y tono en `PRODUCT.md`; marca en `Alfa y Omega - Kit de marca/09-textos/guia-de-marca.md`.

Este repositorio es **público**: nunca subas `.env`, tokens del túnel ni la clave del panel.

## Estructura

| Carpeta | Qué es |
|---|---|
| `site/` | Tienda: React 19 + Vite, sin router (rutas por hash `#/` y `#/p/<id>`). Se publica en Cloudflare Pages. |
| `estado/` | App de abierto/cerrado: Node sin dependencias + cloudflared en docker compose. Corre en el servidor casero `debian-lander`, carpeta `~/alfayomega-estado`. |
| `anti-slop/` | Auditorías de diseño y su seguimiento. |
| `Alfa y Omega - Kit de marca/` | Logos, tipografía (Manrope), plantillas, guía de marca. |

Archivos clave de `site/src/`: `App.jsx` (toda la UI), `index.css` (todo el estilo), `productos.js` (catálogo), `config.js` (contactos y URL del estado), `useEstado.js` (lee el estado), `useCarrito.js` (carrito en localStorage), `pedido.js` (+ test: arma el mensaje de WhatsApp).

## Comandos

```sh
cd site
npm install
npx vite                        # local en http://localhost:5173
npx oxlint src                  # lint (1 aviso conocido: new Date() en el pie)
node --test src/pedido.test.js  # test del mensaje de pedido
npm run build && npx wrangler pages deploy dist --project-name alfayomega-tienda --branch main   # publicar
```

`estado/`: `sh test.sh` prueba el servidor local. En el servidor: `docker compose up -d` con `ADMIN_USER`, `ADMIN_PASSWORD` y `TUNNEL_TOKEN` en `.env` (solo allí).

## Cómo está montado

- Dominio `alfayomegastore.com` (y `www`) en Cloudflare Pages, proyecto `alfayomega-tienda`. La tienda debe seguir en línea aunque el servidor casero se apague; no la muevas al servidor.
- `https://estado.alfayomegastore.com/api/estado` (GET público) devuelve `{"abierta": bool, "actualizado": iso}`. El panel `/` pide usuario y clave (basic auth). El dueño cambia el estado **a mano**; no hay horario automático.
- Si el servidor está apagado, la API da error 1033 de Cloudflare y la cabecera de la tienda simplemente no muestra estado. Es lo esperado.
- Futuro: inventario + CRM como API en el servidor que la tienda lea; el front no debe depender de ella para cargar.

## Decisiones de diseño (pedidas por el dueño, 2026-12-14)

- El estado abierto/cerrado va **solo en la cabecera**, como texto con punto ("Abierto ahora" / "Cerrado ahora"). Si no se conoce (cargando o sin red) no se muestra nada. No repetirlo en el hero, el pie ni otras tarjetas.
- **Esquinas casi rectas**: `--radio: 6px` (superficies) y `--radio-ctrl: 4px` (controles). Nada de píldoras salvo el contador del carrito. El dueño prefiere esto aunque la guía de marca use esquinas más redondas.
- Evitar el aspecto "hecho por IA": sin tarjetas de relleno, sin elevación con sombra al pasar el mouse, sin etiquetas en mayúsculas espaciadas, sin caja dentro de caja, sin rayas (—) en los textos, sin cifras ni testimonios inventados.
- Colores: naranja `#FF5A1F` como relleno (texto carbón encima), carbón `#0D0D0F`, Manrope. Nunca azul + rojo juntos.
- Hero: titular a la izquierda y texto a la derecha en escritorio; apilado en móvil.

## Pendiente

1. **Catálogo real**: `site/src/productos.js` tiene 12 productos de ejemplo. Fotos en `site/public/productos/` con el campo `imagen`; sin foto, la tarjeta muestra el primer `detalle` en grande.
2. **Contactos reales**: `site/src/config.js` tiene marcadores (`09xxxxxxxx`, `xxxxx@…`, `xxxxx`). Hasta cambiarlos, los botones de WhatsApp no abren un chat real.
3. `site/public/bloque.svg` ya no lo usa ningún archivo del repo; puede borrarse si nada externo lo enlaza.
4. `site/README.md` es el de la plantilla de Vite.

No presentes la tienda como terminada hasta cerrar 1 y 2. Al publicar cambios: build, deploy a Pages, `git push` a `main`.
