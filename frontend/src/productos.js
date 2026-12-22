// CATÁLOGO DE RESPALDO: se usa si el servidor no responde y el navegador no tiene uno guardado.
// La verdad vive en la API (productos.json) y esta lista solo evita que la tienda quede vacía.
export const CATEGORIAS = [
  { id: 'cargadores', nombre: 'Cargadores', icon: 'plug' },
  { id: 'cables', nombre: 'Cables', icon: 'cable' },
]

export const PRODUCTOS = [
  { id: 'prod-mxnu5wlm2m0s', categoria: 'cargadores', nombre: 'Cargador UGREEN Uno 100W GaN USB-C 4 puertos con pantalla', precio: 75, disponible: true,
    descripcion: 'Cargador de 100W con tecnología GaN para cargar hasta 4 equipos a la vez: laptop, celular y tablet.',
    detalles: ['100W de potencia máxima', '4 puertos: 3 USB-C y 1 USB-A', 'Tecnología GaN'] },
  { id: 'prod-mxp113j3vmgf', categoria: 'cargadores', nombre: 'Cargador USB-C 65W para laptop Dell HA65NM170', precio: 21.9, disponible: true,
    descripcion: 'Cargador alternativo USB-C de 65W para laptops Dell.',
    detalles: ['65W por USB-C', 'Entrada 100 a 240V'] },
  { id: 'prod-mxpdfqke1h0m', categoria: 'cargadores', nombre: 'Cargador USB-C 65W para laptop HP EliteBook, ProBook y Pavilion', precio: 22.9, disponible: true,
    descripcion: 'Cargador USB-C de 65W tipo original para laptops HP.',
    detalles: ['65W por USB-C', 'Salida 19,5V y 3,33A'] },
  { id: 'prod-mxphcucdu90h', categoria: 'cables', nombre: 'Cable UGREEN USB-C a USB-C 100W trenzado con pantalla LED', precio: 18, disponible: true,
    descripcion: 'Cable trenzado USB-C a USB-C de 100W con pantalla que muestra la potencia de carga.',
    detalles: ['USB-C en los dos extremos', 'Hasta 100W de carga rápida', 'Pantalla digital'] },
  { id: 'prod-mxqcw9q4feou', categoria: 'cargadores', nombre: 'Cargador Anker 140W GaN USB-C, 4 puertos con pantalla', precio: 78, disponible: false,
    descripcion: 'Cargador Anker de 140W con tecnología GaN, 4 puertos y pantalla inteligente.',
    detalles: ['140W de potencia máxima, USB-C PD 3.1', '4 puertos', 'Pantalla inteligente'] },
  { id: 'prod-mxqo3ois0pwn', categoria: 'cables', nombre: 'Cable UGREEN USB-C a USB-C 240W trenzado 2 m', precio: 22, disponible: true,
    descripcion: 'Cable trenzado USB-C a USB-C de 240W para laptops, tablets y celulares de alta gama.',
    detalles: ['240W de carga rápida', '2 metros', 'Recubrimiento trenzado'] },
  { id: 'prod-mxqxowdt5vog', categoria: 'cables', nombre: 'Cable UGREEN USB-C a USB-C 240W con pantalla digital 1 m', precio: 18, disponible: true,
    descripcion: 'Cable trenzado USB-C a USB-C de 240W con pantalla digital.',
    detalles: ['240W de carga rápida', 'Pantalla digital', '1 metro'] },
  { id: 'prod-mxry03j0bjps', categoria: 'cargadores', nombre: 'Cargador USB-C 61W para MacBook Pro y MacBook Air', precio: 55, disponible: true,
    descripcion: 'Cargador USB-C de 61W para MacBook Pro y MacBook Air.', detalles: ['61W por USB-C'] },
  { id: 'prod-mxs1muidlal3', categoria: 'cargadores', nombre: 'Cargador Apple USB-C 96W para MacBook Pro 14" y 16" e iPhone', precio: 65, disponible: true,
    descripcion: 'Cargador Apple USB-C de 96W para MacBook Pro de 14 y 16 pulgadas.', detalles: ['96W por USB-C', 'Apple original'] },
  { id: 'prod-mxs2wbej3zhs', categoria: 'cargadores', nombre: 'Cargador MagSafe 2 60W para MacBook Pro y MacBook Air', precio: 24, disponible: true,
    descripcion: 'Cargador MagSafe 2 de 60W para MacBook Pro y MacBook Air.', detalles: ['60W MagSafe 2'] },
  { id: 'prod-mxtafpfhx2vs', categoria: 'cargadores', nombre: 'Cargador Lenovo USB-C 65W para IdeaPad, ThinkPad y Yoga', precio: 22, disponible: true,
    descripcion: 'Cargador Lenovo de 65W con entrada USB-C para IdeaPad, ThinkPad y Yoga.', detalles: ['65W por USB-C'] },
  { id: 'prod-mxtb87lz915m', categoria: 'cargadores', nombre: 'Cargador Lenovo 65W punta redonda 4.0 x 1.7 mm IdeaPad y Yoga', precio: 18, disponible: true,
    descripcion: 'Cargador Lenovo de 65W con punta redonda de 4.0 x 1.7 mm.', detalles: ['65W', 'Punta redonda 4.0 x 1.7 mm'] },
  { id: 'prod-mxytkdordyny', categoria: 'cargadores', nombre: 'Cargador MagSafe 2 85W tipo T para MacBook Pro Retina 13" y 15"', precio: 25, disponible: true,
    descripcion: 'Cargador MagSafe 2 de 85W tipo T para MacBook Pro Retina de 13 y 15 pulgadas.', detalles: ['85W MagSafe 2', 'Conector tipo T'] },
  { id: 'prod-mxyugnqqz9i0', categoria: 'cargadores', nombre: 'Cargador USB-C 87W PD para MacBook Pro y MacBook Air', precio: 26, disponible: true,
    descripcion: 'Cargador USB-C de 87W con carga rápida PD para MacBook Pro y MacBook Air.', detalles: ['87W USB-C PD'] },
]

export const precio = (n) => `$${n.toFixed(2).replace('.', ',')}`
