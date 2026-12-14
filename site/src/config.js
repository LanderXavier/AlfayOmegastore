// Datos de contacto: cámbialos aquí y vuelve a publicar.
export const CONTACTO = {
  whatsapp: '09xxxxxxxx',      // número local, se convierte a wa.me/593...
  correo: 'xxxxx@alfayomegastore.com',
  instagram: 'xxxxx',          // usuario sin @
}

export const ESTADO_URL = 'https://estado.alfayomegastore.com/api/estado'

// shortcut: con número de marcador el enlace no abre un chat real; se arregla solo al poner el número.
export const waLink = (texto = '') =>
  `https://wa.me/593${CONTACTO.whatsapp.replace(/\D/g, '').replace(/^0/, '')}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`
