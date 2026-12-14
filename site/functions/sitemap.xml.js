// Sitemap armado al vuelo con los productos del backend: cuando el dueño carga uno nuevo, Google lo encuentra solo.
// Si el servidor casero está apagado, sale solo la portada (Google lo vuelve a pedir más tarde).
const SITIO = 'https://alfayomegastore.com'
const esc = (s) => s.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`)

export async function onRequest() {
  let productos = []
  try {
    const r = await fetch('https://estado.alfayomegastore.com/api/productos', { signal: AbortSignal.timeout(5000) })
    if (r.ok) productos = (await r.json()).productos.filter((p) => typeof p?.id === 'string')
  } catch { /* sin servidor: solo la portada */ }
  const urls = ['/', ...productos.map((p) => `/p/${encodeURIComponent(p.id)}`)]
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${esc(SITIO + u)}</loc></url>`).join('\n')}
</urlset>`
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } })
}
