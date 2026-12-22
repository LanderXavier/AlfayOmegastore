import { useEffect, useState } from 'react'
import { API } from './config'
import { CATEGORIAS, PRODUCTOS } from './productos'

// Se cambió la clave al pasar de las etiquetas viejas (Celulares, Audio...) a las reales:
// así un navegador con el catálogo viejo no intenta pintar productos con categorías que ya no existen.
const CLAVE = 'ayo-catalogo-v2'
const valido = (p) => p && typeof p.id === 'string' && typeof p.nombre === 'string' && Number.isFinite(p.precio)
  && Array.isArray(p.detalles) && CATEGORIAS.some((c) => c.id === p.categoria)

const leerGuardado = () => {
  try {
    const l = JSON.parse(localStorage.getItem(CLAVE))
    const validos = Array.isArray(l) ? l.filter(valido) : []
    return validos.length ? validos : PRODUCTOS
  } catch { return PRODUCTOS }
}

// Catálogo del backend. Arranca con el último que se bajó (o productos.js) para que la tienda
// cargue aunque el servidor casero esté apagado, y sin parpadeo de productos viejos.
export function useCatalogo() {
  const [productos, setProductos] = useState(leerGuardado)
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
