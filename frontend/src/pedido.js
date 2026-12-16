import { precio } from './productos.js'

// Arma el mensaje de WhatsApp con el pedido.
export function mensajePedido(lineas, total, { nombre = '', ciudad = '', numero = null } = {}) {
  const filas = lineas.map((l) => `• ${l.cant} × ${l.p.nombre}: ${precio(l.p.precio * l.cant)}`)
  return [
    numero ? `¡Hola! Te escribo por mi pedido #${numero}:` : '¡Hola! Quiero hacer este pedido:',
    '',
    ...filas,
    '',
    `Total: ${precio(total)}`,
    nombre.trim() ? `Nombre: ${nombre.trim()}` : null,
    ciudad.trim() ? `Envío a: ${ciudad.trim()}` : null,
    '',
    '¿Está disponible?',
  ].filter((x) => x !== null).join('\n')
}
