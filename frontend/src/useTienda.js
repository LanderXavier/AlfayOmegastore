import { useEffect, useState } from 'react'
import { API, TIENDA } from './config'

const CLAVE = 'ayo-tienda'
// Solo se aceptan las claves conocidas y como texto: lo que venga raro de la API se ignora.
const aplicar = (d) => {
  for (const k of Object.keys(TIENDA)) if (typeof d?.[k] === 'string' && d[k].trim()) TIENDA[k] = d[k]
}
try { aplicar(JSON.parse(localStorage.getItem(CLAVE))) } catch { /* sin caché */ }

// shortcut: TIENDA es un objeto compartido que se actualiza en sitio (waLink lo lee); el hook solo fuerza
// el re-render. Si la tienda crece, pasarlo por contexto.
export function useTienda() {
  const [, setVersion] = useState(0)
  useEffect(() => {
    fetch(`${API}/api/tienda`, { cache: 'no-store', signal: AbortSignal.timeout(5000) })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
      .then((d) => { aplicar(d); localStorage.setItem(CLAVE, JSON.stringify(TIENDA)); setVersion((v) => v + 1) })
      .catch(() => {}) // sin servidor: se queda lo guardado o el respaldo
  }, [])
  return TIENDA
}
