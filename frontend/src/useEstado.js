import { useEffect, useState } from 'react'
import { ESTADO_URL } from './config'

// 'cargando' | 'abierta' | 'cerrada' | 'desconocido' (servidor apagado o sin red)
export function useEstado() {
  const [estado, setEstado] = useState('cargando')

  useEffect(() => {
    let vivo = true
    const leer = async () => {
      try {
        const r = await fetch(ESTADO_URL, { cache: 'no-store', signal: AbortSignal.timeout(5000) /* el parpadeo de carga no pasa de 5 s (R-39) */ })
        if (!r.ok) throw new Error(r.status)
        const { abierta } = await r.json()
        if (vivo) setEstado(abierta ? 'abierta' : 'cerrada')
      } catch {
        if (vivo) setEstado((e) => (e === 'cargando' ? 'desconocido' : e))
      }
    }
    leer()
    const id = setInterval(leer, 60_000)
    const alVolver = () => document.visibilityState === 'visible' && leer()
    document.addEventListener('visibilitychange', alVolver)
    return () => { vivo = false; clearInterval(id); document.removeEventListener('visibilitychange', alVolver) }
  }, [])

  return estado
}

// Solo los estados que sabemos de verdad; 'cargando' y 'desconocido' no muestran texto.
export const TEXTO_ESTADO = {
  abierta: 'Abierto ahora',
  cerrada: 'Cerrado ahora',
}
