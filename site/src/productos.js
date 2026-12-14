// CATÁLOGO DE EJEMPLO: reemplaza con tus productos reales (nombre, precio, foto).
// Más adelante esta lista puede venir de la API de inventario del VPS sin tocar el diseño.
// imagen: ruta en /public/productos/... (opcional; sin foto se muestra el ícono de la categoría)
export const CATEGORIAS = [
  { id: 'celulares', nombre: 'Celulares', icon: 'phone' },
  { id: 'accesorios', nombre: 'Accesorios', icon: 'plug' },
  { id: 'audio', nombre: 'Audio', icon: 'audio' },
  { id: 'oficina', nombre: 'Casa y oficina', icon: 'desk' },
]

export const PRODUCTOS = [
  { id: 'cel-basico-64', categoria: 'celulares', nombre: 'Celular 6,5" · 64 GB', precio: 129, disponible: true,
    descripcion: 'Para WhatsApp, redes y llamadas sin complicarte. Batería para todo el día.',
    detalles: ['Pantalla 6,5"', '64 GB / 4 GB RAM', 'Batería 5000 mAh', 'Doble SIM'] },
  { id: 'cel-medio-128', categoria: 'celulares', nombre: 'Celular 6,7" · 128 GB', precio: 219, disponible: true,
    descripcion: 'Buena cámara y espacio de sobra para fotos y apps.',
    detalles: ['Pantalla 6,7" 90 Hz', '128 GB / 6 GB RAM', 'Cámara 50 MP', 'Carga rápida 33 W'] },
  { id: 'cel-alto-256', categoria: 'celulares', nombre: 'Celular 6,8" · 256 GB', precio: 449, disponible: false,
    descripcion: 'Rendimiento alto para juegos, video y trabajo.',
    detalles: ['Pantalla AMOLED 6,8"', '256 GB / 8 GB RAM', 'Cámara 108 MP', 'Carga rápida 67 W'] },
  { id: 'cargador-33w', categoria: 'accesorios', nombre: 'Cargador rápido USB-C 33 W', precio: 18, disponible: true,
    descripcion: 'Carga tu celular en la mitad del tiempo. Incluye cable.',
    detalles: ['Salida USB-C 33 W', 'Cable USB-C 1 m', 'Protección de temperatura'] },
  { id: 'cable-usbc-2m', categoria: 'accesorios', nombre: 'Cable USB-C reforzado 2 m', precio: 8, disponible: true,
    descripcion: 'Trenzado, para que no se rompa en la punta al mes.',
    detalles: ['2 metros', 'Carga y datos', 'Recubrimiento trenzado'] },
  { id: 'powerbank-10k', categoria: 'accesorios', nombre: 'Batería portátil 10 000 mAh', precio: 25, disponible: true,
    descripcion: 'Dos cargas completas de celular en el bolsillo.',
    detalles: ['10 000 mAh', 'USB-C + USB-A', 'Indicador de carga'] },
  { id: 'audifonos-bt', categoria: 'audio', nombre: 'Audífonos inalámbricos in-ear', precio: 29, disponible: true,
    descripcion: 'Para el bus o el gym. Estuche con carga extra.',
    detalles: ['Bluetooth 5.3', 'Hasta 24 h con estuche', 'Micrófono para llamadas'] },
  { id: 'audifonos-diadema', categoria: 'audio', nombre: 'Audífonos de diadema con cancelación de ruido', precio: 79, disponible: true,
    descripcion: 'Silencio para trabajar o estudiar donde sea.',
    detalles: ['Cancelación activa de ruido', 'Hasta 30 h', 'Plegables'] },
  { id: 'parlante-portatil', categoria: 'audio', nombre: 'Parlante portátil resistente al agua', precio: 45, disponible: true,
    descripcion: 'Sonido fuerte, aguanta salpicaduras y lluvia.',
    detalles: ['Bluetooth', 'Resistente al agua IPX7', 'Hasta 12 h'] },
  { id: 'mouse-inalambrico', categoria: 'oficina', nombre: 'Mouse inalámbrico silencioso', precio: 14, disponible: true,
    descripcion: 'Clic silencioso para la oficina o la casa.',
    detalles: ['Receptor USB', 'Clic silencioso', 'Pila incluida'] },
  { id: 'teclado-combo', categoria: 'oficina', nombre: 'Combo teclado y mouse inalámbrico', precio: 32, disponible: true,
    descripcion: 'Teclado en español con ñ y mouse, un solo receptor.',
    detalles: ['Distribución en español', 'Un receptor USB', 'Resistente a salpicaduras'] },
  { id: 'webcam-1080', categoria: 'oficina', nombre: 'Cámara web Full HD con micrófono', precio: 35, disponible: false,
    descripcion: 'Para clases y reuniones con imagen clara.',
    detalles: ['1080p', 'Micrófono integrado', 'Clip para monitor'] },
]

export const precio = (n) => `$${n.toFixed(2).replace('.', ',')}`
