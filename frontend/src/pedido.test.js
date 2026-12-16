// node src/pedido.test.js
import assert from 'node:assert'
import { mensajePedido } from './pedido.js'
const p = { nombre: 'Cable', precio: 8 }
const m = mensajePedido([{ p, cant: 2 }], 16, { nombre: ' Ana ', ciudad: '' })
assert.match(m, /2 × Cable: \$16,00/)
assert.doesNotMatch(m, /—/) // R-02: sin rayas en el texto
assert.match(m, /Total: \$16,00/)
assert.match(m, /Nombre: Ana\n\n¿Está/) // sin sector no queda línea vacía extra
assert.doesNotMatch(m, /Envío a/)
assert.match(mensajePedido([{ p, cant: 1 }], 8, { numero: 7 }), /pedido #7:/) // pedido ya registrado en la tienda
console.log('OK')
