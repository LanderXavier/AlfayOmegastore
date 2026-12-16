// Datos de la tienda: se editan desde el panel (/admin/datos). Estos son el respaldo si el servidor no responde.
// useTienda() los reemplaza en este mismo objeto con lo que diga la API.
export const TIENDA = {
  whatsapp: '09xxxxxxxx', // número local, se convierte a wa.me/593...
  correo: 'xxxxx@alfayomegastore.com',
  instagram: 'xxxxx', // usuario sin @
  titular: 'Tecnología para tu casa y tu trabajo.',
  bajada: 'Pide en línea, te confirmamos por WhatsApp y te lo enviamos a cualquier ciudad del Ecuador. Antes de venderte algo, te decimos si de verdad lo necesitas.',
  promesa: 'Si hay una opción más barata que te sirve igual, te la decimos.',
  promesaNota: 'Preferimos que vuelvas a que te lleves algo que no usas.',
  cierreTitulo: 'Cuéntanos qué estás buscando.',
  cierreTexto: 'Te decimos precio, disponibilidad y cuánto tarda en llegar a tu ciudad.',
}

export const API = import.meta.env.VITE_API || 'https://estado.alfayomegastore.com' // backend en debian-lander (backend/); VITE_API para probar en local
export const ESTADO_URL = `${API}/api/estado`

export const waLink = (texto = '') =>
  `https://wa.me/593${TIENDA.whatsapp.replace(/\D/g, '').replace(/^0/, '')}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`
