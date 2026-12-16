# Seguimiento de la auditoría 001 · 2026-12-11

Aprobados: 3 al 16. Pendientes a pedido del dueño: 1 (catálogo de ejemplo) y 2 (contactos de marcador), hasta tener los datos reales.
Publicado en https://alfayomegastore.com (Pages, despliegue 828138cd) y en el panel https://estado.alfayomegastore.com.

| # | Estado | Qué se hizo |
|---|---|---|
| 1 | Pendiente | Productos reales en `site/src/productos.js` |
| 2 | Pendiente | WhatsApp, correo e Instagram reales en `site/src/config.js` |
| 3 | Hecho | Mensaje del pedido: "1 × Producto: $X". El test verifica que no haya rayas. |
| 4 | Hecho | El punto verde late una sola vez al abrir y queda fijo. El parpadeo de "Consultando" dura máximo 5 s (timeout). |
| 5 | Hecho | Botones +/− y "+" de tarjeta a 44 px (medido: 44). |
| 6 | Hecho | Placeholder del carrito en gris texto (5,07:1). |
| 7 | Hecho | Etiqueta visible "Buscar" y "Ordenar por"; `h1` oculto con los resultados cuando se busca (medido: 1 `h1`). |
| 8 | Hecho | Hover y presionado en la barra del carrito, las chips, el botón del carrito y los botones de cantidad. |
| 9 | Hecho | `fetchpriority="high"` en el bloque del hero; las fotos de producto llevan `width`/`height`. |
| 10 | Hecho | Fondo único gris claro; sin foto, la tarjeta muestra el dato clave del producto en Manrope 800. |
| 11 | Hecho | Íconos con trazo 2.25 y uniones rectas; chips de categoría solo con texto. |
| 12 | Hecho | Sin glow naranja en los botones; el hover sube y aclara, el presionado comprime. |
| 13 | Hecho | El panel usa Manrope (servida desde la tienda con CORS) y el logo real; agregados hover y presionado. |
| 14 | Hecho | Se quitó "Cómo comprar"; el proceso (WhatsApp, courier, tiempo) queda dicho en el hero y en el carrito. |
| 15 | Hecho | Radio de control 16 px (esquinas del bloque a escala); la píldora queda solo para estado y chips. |
| 16 | Hecho | Solo la píldora de la cabecera tiene `role="status"` (medido: 1). |

## Prueba de controles en el sitio real (R-35)

- Chip "Audio": muestra 3 productos, `aria-pressed=true`.
- Orden "menor a mayor": el primero es $8,00.
- Buscar "zzzz": aparece el estado vacío y el hero se oculta, sigue habiendo 1 `h1`. "Ver todo" vuelve a 12.
- "+" en una tarjeta: sube el contador del carrito y sale el aviso "Agregado: …".
- Botón del carrito: abre el diálogo. "+": de 2 a 3. "−": de 3 a 2. El cierre funciona.
- Tarjeta de producto: abre la ficha (h1 con el nombre). "Volver a la tienda": vuelve a `#/` con 12 productos.
- Consola: 0 errores. Móvil (500 px): sin desborde horizontal.
- Detector de impeccable: sin hallazgos.

## Gate (resumen)

- Hard Gate: todo en PASS salvo R-26 y R-38, que fallan solo por los puntos 1 y 2, aplazados por el dueño. No es entrega final mientras falten esos datos.
- Diales: ENERGY 2 / RHYTHM 2 / MOTION 1. Foco por pantalla: el titular del hero y luego el catálogo. Acento único: el naranja en botones y en la franja de la promesa. Motivo de identidad: tipografía Manrope 800 con tracking −0,04 (titulares, dato de producto y promesa).
- Razones de una línea: naranja y carbón por la guía de marca; Manrope por la guía de marca; etiquetas con tracking amplio por la guía (600 con 0,26em); tarjetas iguales porque los productos son contenido homogéneo; sombra solo en elementos que flotan (barra del carrito, aviso, tarjeta en hover).
