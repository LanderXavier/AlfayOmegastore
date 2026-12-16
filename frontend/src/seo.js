// Título, descripción, canonical, Open Graph y datos estructurados (schema.org) de la página actual.
// Google ejecuta el JavaScript de la tienda y lee lo que esto deja en el <head>.
const SITIO = 'https://alfayomegastore.com'

const meta = (sel, attr, valor) => {
  let el = document.head.querySelector(sel)
  if (!el) {
    const [, k, v] = sel.match(/\[(\w+(?::\w+)?)="([^"]+)"\]/)
    el = Object.assign(document.createElement(sel.startsWith('link') ? 'link' : 'meta'))
    el.setAttribute(k, v)
    document.head.append(el)
  }
  el.setAttribute(attr, valor)
}

export function ponerSeo({ titulo, descripcion, ruta, imagen, datos }) {
  const url = SITIO + ruta
  document.title = titulo
  meta('meta[name="description"]', 'content', descripcion)
  meta('link[rel="canonical"]', 'href', url)
  meta('meta[property="og:title"]', 'content', titulo)
  meta('meta[property="og:description"]', 'content', descripcion)
  meta('meta[property="og:url"]', 'content', url)
  meta('meta[property="og:image"]', 'content', imagen || `${SITIO}/og.png`)
  let ld = document.getElementById('ld')
  if (!datos) return ld?.remove()
  if (!ld) ld = Object.assign(document.createElement('script'), { id: 'ld', type: 'application/ld+json' })
  ld.textContent = JSON.stringify(datos)
  document.head.append(ld)
}

export const tiendaLd = (descripcion) => ({
  '@context': 'https://schema.org',
  '@type': 'Store',
  name: 'Alfa y Omega · Tienda Tecnológica',
  url: SITIO + '/',
  logo: SITIO + '/apple-touch-icon.png',
  image: SITIO + '/og.png',
  description: descripcion,
  address: { '@type': 'PostalAddress', addressLocality: 'Quito', addressCountry: 'EC' },
  areaServed: { '@type': 'Country', name: 'Ecuador' },
  currenciesAccepted: 'USD',
})

// La marca sale de una línea "Marca: X" en los detalles del producto.
const marca = (p) => p.detalles.map((d) => d.match(/marca:\s*(.+)/i)?.[1].trim()).find(Boolean)

export const productoLd = (p, imagen) => ({
  '@context': 'https://schema.org',
  '@type': 'Product',
  name: p.nombre,
  description: p.descripcion || p.detalles.join('. '),
  image: imagen,
  category: p.categoria,
  ...(marca(p) && { brand: { '@type': 'Brand', name: marca(p) } }),
  offers: {
    '@type': 'Offer',
    url: `${SITIO}/p/${encodeURIComponent(p.id)}`,
    price: p.precio.toFixed(2),
    priceCurrency: 'USD',
    availability: p.disponible ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
    itemCondition: 'https://schema.org/NewCondition',
    areaServed: 'EC',
    seller: { '@type': 'Organization', name: 'Alfa y Omega' },
    // Política del dueño: 7 días, el cliente paga el envío de vuelta. Debe coincidir con el pie de la tienda.
    hasMerchantReturnPolicy: {
      '@type': 'MerchantReturnPolicy',
      applicableCountry: 'EC',
      returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
      merchantReturnDays: 7,
      returnMethod: 'https://schema.org/ReturnByMail',
      returnFees: 'https://schema.org/ReturnFeesCustomerResponsibility',
    },
  },
})
