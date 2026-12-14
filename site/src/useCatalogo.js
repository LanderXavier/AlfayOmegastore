import { useEffect, useState } from 'react'
import { API } from './config'
import { CATEGORIAS, PRODUCTOS } from './productos'

const CLAVE = 'ayo-catalogo'
const valido = (p) => p && typeof p.id === 'string' && typeof p.nombre === 'string' && Number.isFinite(p.precio)
  && Array.isArray(p.detalles) && CATEGORIAS.some((c) => c.id === p.categoria)

// Catálogo del backend. Arranca con el último que se bajó (o productos.js) para que la tienda
// cargue aunque el servidor casero esté apagado, y sin parpadeo de productos viejos.
export function useCatalogo() {
  const [productos, setProductos] = useState(() => {
    try { return JSON.parse(localStorage.getItem(CLAVE)) || PRODUCTOS } catch { return PRODUCTOS }
  })
  useEffect(() => {
    fetch(`${API}/api/productos`, { cache: 'no-store', signal: AbortSignal.timeout(5000) })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
      .then((d) => {
        const l = (d.productos || []).filter(valido)
          .map((p) => {
            const imagenes = (Array.isArray(p.imagenes) ? p.imagenes : p.imagen ? [p.imagen] : [])
              .filter((n) => typeof n === 'string').map((n) => `${API}/api/imagen/${encodeURIComponent(n)}`)
            return { ...p, imagenes, imagen: imagenes[0] || null }
          })
        setProductos(l)
        localStorage.setItem(CLAVE, JSON.stringify(l))
      })
      .catch(() => {}) // sin servidor: se queda el catálogo guardado
  }, [])
  return productos
}
