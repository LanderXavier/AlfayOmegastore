import { useEffect, useState } from 'react'
import { PRODUCTOS } from './productos'

const CLAVE = 'ayo-carrito'

// Carrito { [id]: cantidad }, guardado en el navegador.
export function useCarrito() {
  const [items, setItems] = useState(() => {
    try { return JSON.parse(localStorage.getItem(CLAVE)) || {} } catch { return {} }
  })
  useEffect(() => { localStorage.setItem(CLAVE, JSON.stringify(items)) }, [items])

  const poner = (id, cant) => setItems((it) => {
    const n = { ...it }
    if (cant <= 0) delete n[id]; else n[id] = Math.min(cant, 20)
    return n
  })
  // Ignora ids que ya no existen en el catálogo (p. ej. tras cambiar productos).
  const lineas = Object.entries(items)
    .map(([id, cant]) => ({ p: PRODUCTOS.find((x) => x.id === id), cant }))
    .filter((l) => l.p)
  const total = lineas.reduce((s, l) => s + l.p.precio * l.cant, 0)
  const cantidad = lineas.reduce((s, l) => s + l.cant, 0)

  return {
    lineas, total, cantidad,
    agregar: (id) => poner(id, (items[id] || 0) + 1),
    poner,
    vaciar: () => setItems({}),
  }
}
