import { useEffect, useState } from 'react'
import { API } from './config'
import { CATEGORIAS, PRODUCTOS } from './productos'

// Se cambió la clave al pasar de las etiquetas viejas a las editables:
// así un navegador con el catálogo viejo no intenta pintar productos con categorías que ya no existen.
const CLAVE = 'ayo-catalogo-v3'

const normalizarCategorias = (l) => {
  const validas = Array.isArray(l)
    ? l.filter((c) => c && typeof c.id === 'string' && typeof c.nombre === 'string' && c.id && c.nombre.trim())
      .map((c) => ({ id: c.id, nombre: c.nombre, icon: typeof c.icon === 'string' ? c.icon : 'box' }))
    : []
  return validas.length ? validas : CATEGORIAS
}

const valido = (p, categorias) => p && typeof p.id === 'string' && typeof p.nombre === 'string' && Number.isFinite(p.precio)
  && Array.isArray(p.detalles) && categorias.some((c) => c.id === p.categoria)

const leerGuardado = () => {
  try {
    const d = JSON.parse(localStorage.getItem(CLAVE))
    const categorias = normalizarCategorias(d?.categorias)
    const validos = Array.isArray(d?.productos) ? d.productos.filter((p) => valido(p, categorias)) : []
    if (validos.length) return { productos: validos, categorias }
  } catch {}
  return { productos: PRODUCTOS, categorias: CATEGORIAS }
}

// Catálogo y etiquetas del backend. Arranca con el último que se bajó (o productos.js) para que la tienda
// cargue aunque el servidor casero esté apagado, y sin parpadeo de productos viejos.
export function useCatalogo() {
  const [{ productos, categorias }, setDatos] = useState(leerGuardado)
  useEffect(() => {
    fetch(`${API}/api/productos`, { cache: 'no-store', signal: AbortSignal.timeout(5000) })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
      .then((d) => {
        const cats = normalizarCategorias(d.categorias)
        const l = (d.productos || []).filter((p) => valido(p, cats))
          .map((p) => {
            const imagenes = (Array.isArray(p.imagenes) ? p.imagenes : p.imagen ? [p.imagen] : [])
              .filter((n) => typeof n === 'string').map((n) => `${API}/api/imagen/${encodeURIComponent(n)}`)
            return { ...p, imagenes, imagen: imagenes[0] || null }
          })
        setDatos({ productos: l, categorias: cats })
        localStorage.setItem(CLAVE, JSON.stringify({ productos: l, categorias: cats }))
      })
      .catch(() => {}) // sin servidor: se queda el catálogo guardado
  }, [])
  return { productos, categorias }
}
