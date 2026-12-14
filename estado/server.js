// Alfa y Omega Backend: API de productos + estado + panel de administración
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const FILE_PRODUCTOS = process.env.PRODUCTOS_FILE || path.join(DATA_DIR, 'productos.json');
const FILE_ESTADO = process.env.ESTADO_FILE || path.join(DATA_DIR, 'estado.json');
const IMG_DIR = process.env.IMG_DIR || path.join(DATA_DIR, 'productos');
const USER = process.env.ADMIN_USER || 'Lander';
const PASS = process.env.ADMIN_PASSWORD;
if (!PASS) { console.error('Falta ADMIN_PASSWORD'); process.exit(1); } // la clave solo vive en el .env del servidor
const ORIGINS = [
  'https://alfayomegastore.com',
  'https://www.alfayomegastore.com',
  'http://localhost:5173',
  'http://127.0.0.1:5173'
];

// --- Utilidades ---
// El CPU de debian-lander (AMD E1, sin SSE4.2) no puede correr sharp: el panel convierte en el navegador
// (WebP, o JPEG en Safari, que no codifica WebP) y aquí solo se comprueba el formato real y se guarda.
const MAX_IMG = 2 * 1024 * 1024;
const TIPOS_IMG = { webp: 'image/webp', jpg: 'image/jpeg' };
function guardarImagen(buf, id) {
  const ext = buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP' ? 'webp'
    : buf.length > 3 && buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF ? 'jpg' : null;
  if (!ext || buf.length > MAX_IMG) throw Object.assign(new Error('La imagen debe ser WebP o JPEG de 2 MB o menos'), { status: 400 });
  fs.mkdirSync(IMG_DIR, { recursive: true });
  fs.writeFileSync(path.join(IMG_DIR, id + '.' + ext), buf);
  return id + '.' + ext;
}

const leerJSON = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { return fallback; }
};

const guardarJSON = (file, data) => {
  const dir = path.dirname(file);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify(data, null, 2));
  fs.renameSync(file + '.tmp', file);
};

const hash = (s) => crypto.createHash('sha256').update(s).digest();
const autorizado = (req) => {
  const [tipo, b64] = (req.headers.authorization || '').split(' ');
  if (tipo !== 'Basic' || !b64) return false;
  const dato = Buffer.from(b64, 'base64').toString();
  return crypto.timingSafeEqual(hash(dato), hash(USER + ':' + PASS));
};

const json = (req, res, code, obj, extra = {}) => {
  const origin = req?.headers?.origin;
  const cors = ORIGINS.includes(origin) || /^http:\/\/localhost:\d+$/.test(origin || '')
    ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin', 'Access-Control-Allow-Credentials': 'true' }
    : {};
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra, ...cors });
  res.end(JSON.stringify(obj));
};

const enviarArchivo = (res, filepath, mime) => {
  fs.readFile(filepath, (err, data) => {
    if (err) { res.writeHead(404); return res.end('No encontrado'); }
    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'public, max-age=31536000, immutable' });
    res.end(data);
  });
};

// --- Datos iniciales ---
const PRODUCTOS_DEFAULT = [
  { id: 'cel-basico-64', categoria: 'celulares', nombre: 'Celular 6,5" \u00b7 64 GB', precio: 129, disponible: true,
    descripcion: 'Para WhatsApp, redes y llamadas sin complicarte. Bater\u00eda para todo el d\u00eda.',
    detalles: ['Pantalla 6,5"', '64 GB / 4 GB RAM', 'Bater\u00eda 5000 mAh', 'Doble SIM'], imagen: null },
  { id: 'cel-medio-128', categoria: 'celulares', nombre: 'Celular 6,7" \u00b7 128 GB', precio: 219, disponible: true,
    descripcion: 'Buena c\u00e1mara y espacio de sobra para fotos y apps.',
    detalles: ['Pantalla 6,7" 90 Hz', '128 GB / 6 GB RAM', 'C\u00e1mara 50 MP', 'Carga r\u00e1pida 33 W'], imagen: null },
  { id: 'cel-alto-256', categoria: 'celulares', nombre: 'Celular 6,8" \u00b7 256 GB', precio: 449, disponible: false,
    descripcion: 'Rendimiento alto para juegos, video y trabajo.',
    detalles: ['Pantalla AMOLED 6,8"', '256 GB / 8 GB RAM', 'C\u00e1mara 108 MP', 'Carga r\u00e1pida 67 W'], imagen: null },
  { id: 'cargador-33w', categoria: 'accesorios', nombre: 'Cargador r\u00e1pido USB-C 33 W', precio: 18, disponible: true,
    descripcion: 'Carga tu celular en la mitad del tiempo. Incluye cable.',
    detalles: ['Salida USB-C 33 W', 'Cable USB-C 1 m', 'Protecci\u00f3n de temperatura'], imagen: null },
  { id: 'cable-usbc-2m', categoria: 'accesorios', nombre: 'Cable USB-C reforzado 2 m', precio: 8, disponible: true,
    descripcion: 'Trenzado, para que no se rompa en la punta al mes.',
    detalles: ['2 metros', 'Carga y datos', 'Recubrimiento trenzado'], imagen: null },
  { id: 'powerbank-10k', categoria: 'accesorios', nombre: 'Bater\u00eda port\u00e1til 10 000 mAh', precio: 25, disponible: true,
    descripcion: 'Dos cargas completas de celular en el bolsillo.',
    detalles: ['10 000 mAh', 'USB-C + USB-A', 'Indicador de carga'], imagen: null },
  { id: 'audifonos-bt', categoria: 'audio', nombre: 'Aud\u00edfonos inal\u00e1mbricos in-ear', precio: 29, disponible: true,
    descripcion: 'Para el bus o el gym. Estuche con carga extra.',
    detalles: ['Bluetooth 5.3', 'Hasta 24 h con estuche', 'Micr\u00f3fono para llamadas'], imagen: null },
  { id: 'audifonos-diadema', categoria: 'audio', nombre: 'Aud\u00edfonos de diadema con cancelaci\u00f3n de ruido', precio: 79, disponible: true,
    descripcion: 'Silencio para trabajar o estudiar donde sea.',
    detalles: ['Cancelaci\u00f3n activa de ruido', 'Hasta 30 h', 'Plegables'], imagen: null },
  { id: 'parlante-portatil', categoria: 'audio', nombre: 'Parlante port\u00e1til resistente al agua', precio: 45, disponible: true,
    descripcion: 'Sonido fuerte, aguanta salpicaduras y lluvia.',
    detalles: ['Bluetooth', 'Resistente al agua IPX7', 'Hasta 12 h'], imagen: null },
  { id: 'mouse-inalambrico', categoria: 'oficina', nombre: 'Mouse inal\u00e1mbrico silencioso', precio: 14, disponible: true,
    descripcion: 'Clic silencioso para la oficina o la casa.',
    detalles: ['Receptor USB', 'Clic silencioso', 'Pila incluida'], imagen: null },
  { id: 'teclado-combo', categoria: 'oficina', nombre: 'Combo teclado y mouse inal\u00e1mbrico', precio: 32, disponible: true,
    descripcion: 'Teclado en espa\u00f1ol con \u00f1 y mouse, un solo receptor.',
    detalles: ['Distribuci\u00f3n en espa\u00f1ol', 'Un receptor USB', 'Resistente a salpicaduras'], imagen: null },
  { id: 'webcam-1080', categoria: 'oficina', nombre: 'C\u00e1mara web Full HD con micr\u00f3fono', precio: 35, disponible: false,
    descripcion: 'Para clases y reuniones con imagen clara.',
    detalles: ['1080p', 'Micr\u00f3fono integrado', 'Clip para monitor'], imagen: null },
];

const CATEGORIAS = [
  { id: 'celulares', nombre: 'Celulares', icon: 'phone' },
  { id: 'accesorios', nombre: 'Accesorios', icon: 'plug' },
  { id: 'audio', nombre: 'Audio', icon: 'audio' },
  { id: 'oficina', nombre: 'Casa y oficina', icon: 'desk' },
];

// Inicializar archivos si no existen
if (!fs.existsSync(FILE_PRODUCTOS)) {
  guardarJSON(FILE_PRODUCTOS, PRODUCTOS_DEFAULT);
}
if (!fs.existsSync(FILE_ESTADO)) {
  guardarJSON(FILE_ESTADO, { abierta: false, actualizado: new Date().toISOString() });
}
if (!fs.existsSync(IMG_DIR)) {
  fs.mkdirSync(IMG_DIR, { recursive: true });
}

// --- Panel de administración HTML (como función para evitar problemas con template literals anidados) ---
function getAdminHTML() {
  return `<!doctype html>
<html lang="es"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Panel \u00b7 Alfa y Omega</title>
<meta name="robots" content="noindex">
<link rel="icon" href="https://alfayomegastore.com/favicon.svg" type="image/svg+xml">
<style>
  @font-face{font-family:'Manrope';src:url('https://alfayomegastore.com/fonts/manrope.woff2') format('woff2');font-weight:200 800;font-display:swap}
  :root{--naranja:#FF5A1F;--naranja-hover:#FF7240;--carbon:#0D0D0F;--carbon-2:#18181B;--carbon-3:#26262B;--blanco:#FFF;--gris:#F2F2F0;--gris-texto:#6E6E73;--linea:#E3E3E0;--verde:#22C55E;--rojo:#EF4444;--radio:6px;--radio-ctrl:4px;--wrap:1180px}
  *, *::before, *::after{box-sizing:border-box}
  body{margin:0;min-height:100dvh;background:var(--carbon);color:var(--blanco);font:400 16px/1.5 'Manrope',system-ui,sans-serif}
  .skip{position:absolute;left:-9999px}.skip:focus{left:16px;top:16px;z-index:100;background:var(--blanco);color:var(--carbon);padding:10px 16px;border-radius:var(--radio-ctrl)}
  header{position:sticky;top:0;z-index:50;background:rgba(13,13,15,.94);backdrop-filter:saturate(1.4) blur(14px);border-bottom:1px solid var(--carbon-3)}
  .top{display:flex;align-items:center;gap:16px;min-height:72px;max-width:var(--wrap);margin-inline:auto;padding-inline:clamp(16px,4vw,32px)}
  .logo{border-radius:var(--radio-ctrl);flex:none;margin-right:auto}.logo img{width:140px}
  .user{display:flex;align-items:center;gap:12px;font-size:.9rem;color:var(--gris-texto)}
  .btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:48px;padding:0 20px;border-radius:var(--radio-ctrl);background:var(--naranja);color:var(--carbon);font:800 1rem 'Manrope',sans-serif;letter-spacing:-.01em;text-decoration:none;border:0;cursor:pointer;transition:background .2s,transform .15s}
  .btn:hover{background:var(--naranja-hover)}.btn:active{transform:scale(.98)}
  .btn--ghost{background:transparent;color:var(--blanco);box-shadow:inset 0 0 0 1.5px var(--carbon-3)}.btn--ghost:hover{background:var(--carbon-2)}
  .btn--rojo{background:var(--rojo);color:var(--blanco)}.btn--rojo:hover{background:#DC2626}
  main{max-width:var(--wrap);margin-inline:auto;padding:clamp(24px,4vw,40px) clamp(16px,4vw,32px)}
  h1{font-weight:800;letter-spacing:-.04em;line-height:1.02;font-size:clamp(1.8rem,4vw,2.6rem);margin-bottom:8px}
  .sub{color:var(--gris-texto);margin-bottom:32px}
  .tabs{display:flex;gap:8px;margin-bottom:24px;border-bottom:1px solid var(--carbon-3);padding-bottom:8px;overflow-x:auto}
  .tab{padding:10px 16px;border-radius:var(--radio-ctrl);background:transparent;color:var(--gris-texto);font:700 .95rem 'Manrope',sans-serif;border:0;cursor:pointer;white-space:nowrap;transition:background .2s,color .2s}
  .tab:hover{background:var(--carbon-2);color:var(--blanco)}.tab[aria-selected="true"]{background:var(--naranja);color:var(--carbon)}
  .panel{display:none}.panel[aria-hidden="false"]{display:block;animation:fade .2s}@keyframes fade{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:16px}
  .card{display:flex;flex-direction:column;border-radius:var(--radio);background:var(--carbon-2);border:1px solid var(--carbon-3);overflow:hidden;transition:border-color .2s,box-shadow .2s}
  .card:hover{border-color:var(--naranja);box-shadow:0 0 0 1px var(--naranja)}
  .card-img{aspect-ratio:4/3;background:var(--carbon-3);display:grid;place-items:center;overflow:hidden}
  .card-img img{width:100%;height:100%;object-fit:cover}
  .card-img .placeholder{font:800 2rem/1 'Manrope',sans-serif;color:var(--gris-texto);text-wrap:balance;max-width:9ch;padding:16px}
  .card-body{padding:16px;display:flex;flex-direction:column;gap:8px;flex:1}
  .card-cat{font-size:.8rem;font-weight:600;color:var(--gris-texto);text-transform:uppercase;letter-spacing:.08em}
  .card-title{font-weight:800;letter-spacing:-.02em;line-height:1.2;font-size:1.05rem}
  .card-price{font-weight:800;font-size:1.25rem;color:var(--naranja);font-variant-numeric:tabular-nums}
  .card-status{display:inline-flex;align-items:center;gap:6px;font-size:.8rem;font-weight:700;padding:4px 10px;border-radius:var(--radio-ctrl)}
  .card-status.on{background:rgba(34,197,94,.15);color:var(--verde)}.card-status.off{background:rgba(239,68,68,.15);color:var(--rojo)}
  .card-actions{display:flex;gap:8px;margin-top:auto;padding-top:8px;border-top:1px solid var(--carbon-3)}
  .card-actions .btn{flex:1;font-size:.9rem;min-height:42px}
  .empty{text-align:center;padding:60px 20px;color:var(--gris-texto)}.empty svg{width:64px;height:64px;margin-bottom:16px;opacity:.5}
  .modal-overlay{position:fixed;inset:0;background:rgba(13,13,15,.7);backdrop-filter:blur(3px);z-index:100;display:none;align-items:center;justify-content:center;padding:24px}
  .modal-overlay[aria-hidden="false"]{display:flex}
  .modal{width:100%;max-width:560px;max-height:90vh;overflow-y:auto;background:var(--carbon-2);border:1px solid var(--carbon-3);border-radius:var(--radio);animation:slideUp .3s cubic-bezier(.16,1,.3,1)}
  @keyframes slideUp{from{transform:translateY(20px);opacity:0}to{transform:none;opacity:1}}
  .modal-head{display:flex;align-items:center;justify-content:space-between;padding:20px 24px;border-bottom:1px solid var(--carbon-3)}
  .modal-head h2{font-size:1.3rem;margin:0}.modal-close{width:40px;height:40px;border-radius:var(--radio-ctrl);background:transparent;color:var(--gris-texto);border:0;cursor:pointer;display:grid;place-items:center;transition:background .2s,color .2s}.modal-close:hover{background:var(--carbon-3);color:var(--blanco)}
  .modal-body{padding:24px}
  .form-group{margin-bottom:20px}
  .form-label{display:block;font-weight:700;font-size:.9rem;margin-bottom:6px;color:var(--blanco)}
  .form-input,.form-select,.form-textarea{width:100%;height:48px;padding:0 14px;border-radius:var(--radio-ctrl);border:1px solid var(--carbon-3);background:var(--carbon);color:var(--blanco);font:500 1rem 'Manrope',sans-serif;caret-color:var(--naranja);transition:border-color .2s,box-shadow .2s}
  .form-input:focus,.form-select:focus,.form-textarea:focus{outline:none;border-color:var(--naranja);box-shadow:0 0 0 3px rgba(255,90,31,.35)}
  .form-input::placeholder{color:var(--gris-texto)}
  .form-select{appearance:none;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%23B4B4BA' stroke-width='2' stroke-linecap='round'%3E%3Cpath d='m4 6 4 4 4-4'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 14px center;padding-right:40px}
  .form-textarea{min-height:100px;resize:vertical;padding:12px 14px}
  .form-row{display:grid;grid-template-columns:1fr 1fr;gap:16px}
  .image-preview{margin-top:12px;border-radius:var(--radio);overflow:hidden;background:var(--carbon-3);aspect-ratio:4/3;display:grid;place-items:center}
  .image-preview img{width:100%;height:100%;object-fit:cover}
  .image-preview .ph{color:var(--gris-texto);font-size:.9rem}
  .dropzone{border:2px dashed var(--carbon-3);border-radius:var(--radio);padding:32px;text-align:center;cursor:pointer;transition:border-color .2s,background .2s}
  .dropzone:hover,.dropzone.drag{border-color:var(--naranja);background:rgba(255,90,31,.05)}
  .dropzone input{display:none}
  .modal-foot{display:flex;justify-content:flex-end;gap:12px;padding:20px 24px;border-top:1px solid var(--carbon-3)}
  .estado-badge{display:inline-flex;align-items:center;gap:8px;font-weight:600;font-size:.9rem;padding:8px 16px;border-radius:999px}
  .estado-badge.on{background:rgba(34,197,94,.15);color:var(--verde)}.estado-badge.off{background:rgba(239,68,68,.15);color:var(--rojo)}
  .estado-toggle{display:flex;align-items:center;gap:16px;padding:16px 24px;border-bottom:1px solid var(--carbon-3)}
  .toggle{position:relative;width:56px;height:32px;border-radius:999px;background:var(--carbon-3);border:0;cursor:pointer;transition:background .2s}.toggle.on{background:var(--verde)}.toggle::after{content:'';position:absolute;top:3px;left:3px;width:26px;height:26px;border-radius:50%;background:var(--blanco);transition:transform .2s;box-shadow:0 2px 4px rgba(0,0,0,.2)}.toggle.on::after{transform:translateX(24px)}
  @media (max-width:640px){.form-row{grid-template-columns:1fr}.top{gap:10px;min-height:64px}.logo img{width:112px}}
  @media (prefers-reduced-motion:reduce){*, *::before, *::after{animation:none !important;transition:none !important}}
</style></head>
<body>
<a class="skip" href="#main">Saltar al contenido</a>
<header><div class="top">
  <a href="https://alfayomegastore.com/" class="logo" target="_blank" rel="noopener" aria-label="Ver tienda"><img src="https://alfayomegastore.com/logo-horizontal-negativo.svg" alt="" width="140" height="46"></a>
  <div class="user">Conectado como <strong>Lander</strong><button class="btn btn--ghost" onclick="logout()">Salir</button></div>
</div></header>
<main id="main">
  <h1>Panel de administraci\u00f3n</h1>
  <p class="sub">Gesti\u00f3n de cat\u00e1logo y estado de la tienda. Los cambios se publican al instante.</p>
  <div class="tabs" role="tablist" aria-label="Secciones del panel">
    <button class="tab" role="tab" aria-selected="true" aria-controls="panel-productos" onclick="showTab('productos')">Productos</button>
    <button class="tab" role="tab" aria-selected="false" aria-controls="panel-estado" onclick="showTab('estado')">Estado de la tienda</button>
  </div>
  <section class="panel" id="panel-productos" role="tabpanel" aria-labelledby="tab-productos" aria-hidden="false">
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:20px">
      <span id="productos-count" style="color:var(--gris-texto);font-size:.9rem">Cargando\u2026</span>
      <button class="btn" onclick="abrirModalProducto()"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg> Nuevo producto</button>
    </div>
    <div class="grid" id="productos-grid" role="list"></div>
  </section>
  <section class="panel" id="panel-estado" role="tabpanel" aria-labelledby="tab-estado" aria-hidden="true" style="max-width:480px">
    <div class="estado-toggle">
      <span style="font-weight:700">Tienda</span>
      <span class="estado-badge" id="estado-badge"><span class="dot"></span><span id="estado-texto">Cargando\u2026</span></span>
      <button class="toggle" id="estado-toggle" aria-label="Cambiar estado" onclick="toggleEstado()"></button>
    </div>
    <div style="padding:16px 24px;color:var(--gris-texto);font-size:.9rem">\u00daltima actualizaci\u00f3n: <span id="estado-actualizado">\u2014</span></div>
  </section>
</main>
<div class="modal-overlay" id="modal-overlay" aria-hidden="true" role="dialog" aria-modal="true" aria-labelledby="modal-title" onclick="if(event.target===this) cerrarModal()">
  <div class="modal">
    <div class="modal-head"><h2 id="modal-title">Nuevo producto</h2><button class="modal-close" onclick="cerrarModal()" aria-label="Cerrar"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg></button></div>
    <form class="modal-body" id="form-producto" enctype="multipart/form-data">
      <input type="hidden" name="id" id="field-id">
      <div class="form-group"><label class="form-label" for="field-nombre">Nombre *</label><input class="form-input" type="text" name="nombre" id="field-nombre" required maxlength="100" placeholder="Ej.: Celular 6,5\u201d \u00b7 128 GB"></div>
      <div class="form-group"><label class="form-label" for="field-categoria">Categor\u00eda *</label><select class="form-select" name="categoria" id="field-categoria" required></select></div>
      <div class="form-row">
        <div class="form-group"><label class="form-label" for="field-precio">Precio (USD) *</label><input class="form-input" type="number" name="precio" id="field-precio" step="0.01" min="0" max="99999" required placeholder="129.00"></div>
        <div class="form-group"><label class="form-label" for="field-disponible">Disponible</label><select class="form-select" name="disponible" id="field-disponible"><option value="true">S\u00ed</option><option value="false">No</option></select></div>
      </div>
      <div class="form-group"><label class="form-label" for="field-descripcion">Descripci\u00f3n</label><textarea class="form-textarea" name="descripcion" id="field-descripcion" maxlength="500" placeholder="Breve descripci\u00f3n para la ficha del producto"></textarea></div>
      <div class="form-group"><label class="form-label" for="field-detalles">Detalles (uno por l\u00ednea)</label><textarea class="form-textarea" name="detalles" id="field-detalles" maxlength="1000" placeholder="Pantalla 6,5\u201d&#10;128 GB / 6 GB RAM&#10;C\u00e1mara 50 MP&#10;Carga r\u00e1pida 33 W"></textarea></div>
      <div class="form-group"><label class="form-label">Imagen (se guarda como WebP, m\u00e1x 2 MB)</label>
        <div class="dropzone" id="dropzone" onclick="document.getElementById('field-imagen').click()">
          <input type="file" id="field-imagen" name="imagen" accept="image/*" onchange="previewImagen(this)">
          <div id="dropzone-content"><svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="color:var(--gris-texto);margin-bottom:12px"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg><p style="color:var(--gris-texto);margin:0">Haz clic o arrastra una imagen<br><small>JPG, PNG, WebP \u00b7 m\u00e1x 15 MB</small></p></div>
        </div>
        <div class="image-preview" id="preview-imagen" style="display:none"><img id="preview-img" alt="Vista previa"><div class="ph" id="preview-ph">Vista previa</div></div>
      </div>
      <div id="form-error" style="color:var(--rojo);min-height:24px;margin-top:12px;font-size:.9rem"></div>
    </form>
    <div class="modal-foot"><button type="button" class="btn btn--ghost" onclick="cerrarModal()">Cancelar</button><button type="button" class="btn" onclick="guardarProducto()">Guardar</button></div>
  </div>
</div>
<script>
// --- Config ---
const API = '';
// Sin clave en el HTML: tras el login Basic, el navegador la reenvía solo en cada fetch al mismo origen.

// --- Estado UI ---
let productos = [];
let estadoTienda = { abierta: false, actualizado: null };
let productoEditando = null;

// --- Utils ---
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);
const fmtFecha = (iso) => iso ? new Date(iso).toLocaleString('es-EC', { dateStyle: 'medium', timeStyle: 'short' }) : '\u2014';
const precioFmt = (n) => '$' + n.toFixed(2).replace('.', ',');
const CATEGORIAS_JS = [
  { id: 'celulares', nombre: 'Celulares', icon: 'phone' },
  { id: 'accesorios', nombre: 'Accesorios', icon: 'plug' },
  { id: 'audio', nombre: 'Audio', icon: 'audio' },
  { id: 'oficina', nombre: 'Casa y oficina', icon: 'desk' },
];

// --- Pesta\u00f1as ---
function showTab(name) {
  $$('.tab').forEach(b => { b.setAttribute('aria-selected', b.dataset.tab === name); });
  $$('.panel').forEach(p => { p.setAttribute('aria-hidden', p.id !== 'panel-' + name); });
  if (name === 'productos') cargarProductos();
  if (name === 'estado') cargarEstado();
}
$$('.tab').forEach(b => { b.dataset.tab = b.textContent.toLowerCase(); });

// --- API ---
async function api(path, options = {}) {
  const res = await fetch(API + path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    credentials: 'include'
  });
  if (res.status === 401) { logout(); throw new Error('Sesi\u00f3n expirada'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error ' + res.status);
  return data;
}

async function apiForm(path, formData) {
  const res = await fetch(API + path, {
    method: 'POST',
    
    body: formData,
    credentials: 'include'
  });
  if (res.status === 401) { logout(); throw new Error('Sesi\u00f3n expirada'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error ' + res.status);
  return data;
}

// --- Productos ---
async function cargarProductos() {
  try {
    const data = await api('/api/productos');
    productos = data.productos || [];
    renderProductos();
    $('#productos-count').textContent = productos.length + ' producto' + (productos.length !== 1 ? 's' : '');
  } catch (e) { $('#productos-count').textContent = 'Error al cargar'; console.error(e); }
}

function renderProductos() {
  const grid = $('#productos-grid');
  if (!productos.length) {
    grid.innerHTML = '<div class="empty" style="grid-column:1/-1"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="2"></rect><path d="M9 9h6v6H9z"></path></svg><p>No hay productos a\u00fan</p><button class="btn" style="margin-top:16px" onclick="abrirModalProducto()">Crear el primero</button></div>';
    return;
  }
  grid.innerHTML = productos.map(p => {
    const cat = CATEGORIAS_JS.find(c => c.id === p.categoria);
    const catNombre = cat ? cat.nombre : p.categoria;
    const imgHtml = p.imagen
      ? '<img src="/api/imagen/' + p.imagen + '" alt="" loading="lazy">'
      : '<div class="placeholder">' + (p.detalles?.[0] || '\u2014') + '</div>';
    const onclickEdit = 'abrirModalProducto(' + JSON.stringify(p).replace(/'/g, '&amp;#39;') + ')';
    return '<article class="card" role="listitem">' +
      '<div class="card-img">' + imgHtml + '</div>' +
      '<div class="card-body">' +
        '<span class="card-cat">' + catNombre + '</span>' +
        '<h3 class="card-title">' + escapeHtml(p.nombre) + '</h3>' +
        '<span class="card-price">' + precioFmt(p.precio) + '</span>' +
        '<span class="card-status ' + (p.disponible ? 'on' : 'off') + '">' + (p.disponible ? 'Disponible' : 'Agotado') + '</span>' +
        '<div class="card-actions">' +
          '<button class="btn btn--ghost" onclick="' + onclickEdit + '">Editar</button>' +
          '<button class="btn btn--rojo" onclick="eliminarProducto(\\'' + p.id + '\\')">Eliminar</button>' +
        '</div>' +
      '</div>' +
    '</article>';
  }).join('');
}

function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

function abrirModalProducto(p = null) {
  productoEditando = p;
  const title = p ? 'Editar producto' : 'Nuevo producto';
  $('#modal-title').textContent = title;
  $('#field-id').value = p?.id || '';
  $('#field-nombre').value = p?.nombre || '';
  $('#field-categoria').innerHTML = CATEGORIAS_JS.map(c => '<option value="' + c.id + '"' + (p?.categoria === c.id ? ' selected' : '') + '>' + c.nombre + '</option>').join('');
  $('#field-precio').value = p?.precio ?? '';
  $('#field-disponible').value = p?.disponible ? 'true' : 'false';
  $('#field-descripcion').value = p?.descripcion || '';
  $('#field-detalles').value = p?.detalles?.join('\\n') || '';
  $('#field-imagen').value = '';
  $('#preview-imagen').style.display = 'none';
  $('#dropzone-content').style.display = 'block';
  if (p?.imagen) {
    $('#preview-img').src = '/api/imagen/' + p.imagen;
    $('#preview-imagen').style.display = 'grid';
    $('#dropzone-content').style.display = 'none';
  }
  $('#form-error').textContent = '';
  $('#modal-overlay').setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  setTimeout(() => $('#field-nombre').focus(), 100);
}

function cerrarModal() {
  $('#modal-overlay').setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
  productoEditando = null;
}

$('#dropzone').addEventListener('dragover', e => { e.preventDefault(); e.currentTarget.classList.add('drag'); });
$('#dropzone').addEventListener('dragleave', e => { e.currentTarget.classList.remove('drag'); });
$('#dropzone').addEventListener('drop', e => { e.preventDefault(); e.currentTarget.classList.remove('drag'); const f = e.dataTransfer.files[0]; if (f) { $('#field-imagen').files = e.dataTransfer.files; previewImagen($('#field-imagen')); } });

function previewImagen(input) {
  const file = input.files?.[0];
  if (!file) return;
  if (file.size > 15 * 1024 * 1024) { $('#form-error').textContent = 'La imagen supera 15 MB'; input.value = ''; return; }
  if (!file.type.startsWith('image/')) { $('#form-error').textContent = 'El archivo no es una imagen'; input.value = ''; return; }
  const url = URL.createObjectURL(file);
  $('#preview-img').src = url;
  $('#preview-imagen').style.display = 'grid';
  $('#dropzone-content').style.display = 'none';
  $('#form-error').textContent = '';
}

// Conversión en el navegador: el servidor no puede convertir (CPU sin SSE4.2). Lado mayor 1600 px, calidad 0,82.
// Safari no codifica WebP desde canvas y devuelve PNG: ahí se usa JPEG.
async function aWebp(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const enc = (t) => new Promise(r => c.toBlob(r, t, 0.82));
  let b = await enc('image/webp');
  if (!b || b.type !== 'image/webp') b = await enc('image/jpeg');
  if (!b || b.size > 2 * 1024 * 1024) throw new Error('No se pudo preparar la imagen (máx 2 MB tras convertir)');
  return b;
}

async function guardarProducto() {
  const btn = $('#modal-overlay .btn:not(.btn--ghost)');
  btn.disabled = true; btn.textContent = 'Guardando\u2026';
  $('#form-error').textContent = '';
  try {
    const formData = new FormData($('#form-producto'));
    const detalles = formData.get('detalles').split('\\n').map(s => s.trim()).filter(Boolean);
    formData.set('detalles', JSON.stringify(detalles));
    formData.set('disponible', formData.get('disponible') === 'true');
    formData.set('precio', parseFloat(formData.get('precio')));
    const foto = formData.get('imagen');
    if (foto && foto.size) formData.set('imagen', await aWebp(foto), 'foto'); else formData.delete('imagen');
    const id = formData.get('id');
    const path = id ? '/api/productos/' + id : '/api/productos';
    await apiForm(path, formData);
    cerrarModal();
    cargarProductos();
  } catch (e) {
    $('#form-error').textContent = e.message;
    btn.disabled = false; btn.textContent = 'Guardar';
  }
}

async function eliminarProducto(id) {
  if (!confirm('Eliminar este producto? No se puede deshacer.')) return;
  try {
    await api('/api/productos/' + id, { method: 'DELETE' });
    cargarProductos();
  } catch (e) { alert('Error: ' + e.message); }
}

// --- Estado ---
async function cargarEstado() {
  try {
    const data = await api('/api/estado');
    estadoTienda = data;
    renderEstado();
  } catch (e) { console.error(e); }
}

function renderEstado() {
  const abierta = estadoTienda.abierta;
  $('#estado-badge').className = 'estado-badge ' + (abierta ? 'on' : 'off');
  $('#estado-badge .dot').style.cssText = 'width:8px;height:8px;border-radius:50%;background:' + (abierta ? 'var(--verde)' : 'var(--rojo)');
  $('#estado-texto').textContent = abierta ? 'Abierta' : 'Cerrada';
  $('#estado-toggle').className = 'toggle ' + (abierta ? 'on' : '');
  $('#estado-toggle').setAttribute('aria-label', abierta ? 'Cerrar tienda' : 'Abrir tienda');
  $('#estado-actualizado').textContent = fmtFecha(estadoTienda.actualizado);
}

async function toggleEstado() {
  const btn = $('#estado-toggle');
  btn.disabled = true;
  try {
    const data = await api('/api/estado', { method: 'POST', body: JSON.stringify({ abierta: !estadoTienda.abierta }) });
    estadoTienda = data;
    renderEstado();
  } catch (e) { alert('Error: ' + e.message); }
  btn.disabled = false;
}

function logout() {
  window.location.href = 'https://httpbin.org/basic-auth/user/pass';
}

// --- Init ---
cargarProductos();
cargarEstado();

document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#modal-overlay').getAttribute('aria-hidden') === 'false') cerrarModal(); });
</script>
</body></html>`;
}

// --- Servidor HTTP ---
const server = http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  const method = req.method;
  const origin = req.headers.origin;
  const cors = ORIGINS.includes(origin) || /^http:\/\/localhost:\d+$/.test(origin || '')
    ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin', 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization' }
    : {};

  // CORS preflight
  if (method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }

  // --- PÚBLICO: Catálogo ---
  if (url === '/api/productos' && method === 'GET') {
    const data = leerJSON(FILE_PRODUCTOS, PRODUCTOS_DEFAULT);
    return json(req, res, 200, { productos: data, categorias: CATEGORIAS }, cors);
  }

  if (url.startsWith('/api/productos/') && method === 'GET') {
    const id = url.split('/')[3];
    const data = leerJSON(FILE_PRODUCTOS, PRODUCTOS_DEFAULT);
    const p = data.find(x => x.id === id);
    if (!p) return json(req, res, 404, { error: 'No encontrado' }, cors);
    return json(req, res, 200, p, cors);
  }

  // Imágenes
  if (url.startsWith('/api/imagen/') && method === 'GET') {
    const filename = url.split('/')[3];
    const filepath = path.join(IMG_DIR, filename);
    const ext = (filename.match(/^[\w-]+\.(webp|jpg)$/) || [])[1];
    if (!ext || !fs.existsSync(filepath)) return json(req, res, 404, { error: 'No encontrada' }, cors);
    return enviarArchivo(res, filepath, TIPOS_IMG[ext]);
  }

  // --- PÚBLICO: Estado ---
  if (url === '/api/estado' && method === 'GET') {
    const data = leerJSON(FILE_ESTADO, { abierta: false, actualizado: null });
    return json(req, res, 200, data, cors);
  }

  // --- AUTENTICADO ---
  if (!autorizado(req)) {
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Alfa y Omega Admin"', ...cors });
    return res.end('Credenciales requeridas');
  }

  // Panel admin
  if (url === '/' && method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...cors });
    return res.end(getAdminHTML());
  }

  // Panel admin - favicon
  if (url === '/favicon.svg' && method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=31536000', ...cors });
    return res.end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#FF5A1F"/><text x="50%" y="55%" dominant-baseline="middle" text-anchor="middle" font-family="system-ui" font-weight="800" font-size="18" fill="#0D0D0F">A\u03a9</text></svg>');
  }

  // --- PRODUCTOS (CRUD) ---
  if (url === '/api/productos' && method === 'POST') {
    const contentType = req.headers['content-type'] || '';
    if (contentType.includes('multipart/form-data')) {
      return handleUpload(req, res, cors, async (fields, file) => {
        await handleProductoCreate(fields, file, res, cors);
      });
    } else {
      // JSON body
      let body = '';
      req.on('data', c => { body += c; if (body.length > 1e5) req.destroy(); });
      req.on('end', async () => {
        try {
          const fields = JSON.parse(body);
          await handleProductoCreate(fields, null, res, cors);
        } catch (e) {
          json(req, res, 400, { error: 'JSON inválido' }, cors);
        }
      });
    }
    return;
  }

async function handleProductoCreate(fields, file, res, cors) {
    const productos = leerJSON(FILE_PRODUCTOS, PRODUCTOS_DEFAULT);
    const id = fields.id || 'prod-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    if (!/^[\w-]{1,60}$/.test(id)) return json(req, res, 400, { error: 'ID inválido: solo letras, números, - y _' }, cors); // el id se usa como nombre de archivo
    if (fields.id && productos.find(p => p.id === id)) {
      return json(req, res, 409, { error: 'El ID ya existe' }, cors);
    }
    let imagen = null;
    if (file) {
      imagen = guardarImagen(file, id);
    }
    const nuevo = {
      id,
      categoria: fields.categoria,
      nombre: fields.nombre,
      precio: Number(fields.precio),
      disponible: fields.disponible === 'true' || fields.disponible === true,
      descripcion: fields.descripcion || '',
      detalles: typeof fields.detalles === 'string' ? JSON.parse(fields.detalles) : (fields.detalles || []),
      imagen
    };
    const idx = productos.findIndex(p => p.id === id);
    if (idx >= 0) productos[idx] = nuevo; else productos.push(nuevo);
    guardarJSON(FILE_PRODUCTOS, productos);
    return json(req, res, 200, nuevo, cors);
  }

  if (url.startsWith('/api/productos/') && method === 'POST') {
    const id = url.split('/')[3];
    const contentType = req.headers['content-type'] || '';
    if (contentType.includes('multipart/form-data')) {
      return handleUpload(req, res, cors, async (fields, file) => {
        await handleProductoUpdate(id, fields, file, res, cors);
      });
    } else {
      let body = '';
      req.on('data', c => { body += c; if (body.length > 1e5) req.destroy(); });
      req.on('end', async () => {
        try {
          const fields = JSON.parse(body);
          await handleProductoUpdate(id, fields, null, res, cors);
        } catch (e) {
          json(req, res, 400, { error: 'JSON inválido' }, cors);
        }
      });
    }
    return;
  }

async function handleProductoUpdate(id, fields, file, res, cors) {
    const productos = leerJSON(FILE_PRODUCTOS, PRODUCTOS_DEFAULT);
    const idx = productos.findIndex(p => p.id === id);
    if (idx === -1) return json(req, res, 404, { error: 'No encontrado' }, cors);
    let imagen = productos[idx].imagen;
    if (file) {
      const nueva = guardarImagen(file, id); // valida antes de tocar la foto anterior
      if (imagen && imagen !== nueva) { try { fs.unlinkSync(path.join(IMG_DIR, imagen)); } catch {} }
      imagen = nueva;
    }
    const actualizado = {
      ...productos[idx],
      categoria: fields.categoria ?? productos[idx].categoria,
      nombre: fields.nombre ?? productos[idx].nombre,
      precio: fields.precio !== undefined ? Number(fields.precio) : productos[idx].precio,
      disponible: fields.disponible !== undefined ? (fields.disponible === 'true' || fields.disponible === true) : productos[idx].disponible,
      descripcion: fields.descripcion ?? productos[idx].descripcion,
      detalles: fields.detalles ? (typeof fields.detalles === 'string' ? JSON.parse(fields.detalles) : fields.detalles) : productos[idx].detalles,
      imagen
    };
    productos[idx] = actualizado;
    guardarJSON(FILE_PRODUCTOS, productos);
    return json(req, res, 200, actualizado, cors);
  }

  if (url.startsWith('/api/productos/') && method === 'DELETE') {
    const id = url.split('/')[3];
    const productos = leerJSON(FILE_PRODUCTOS, PRODUCTOS_DEFAULT);
    const idx = productos.findIndex(p => p.id === id);
    if (idx === -1) return json(req, res, 404, { error: 'No encontrado' }, cors);
    const p = productos[idx];
    if (p.imagen) { try { fs.unlinkSync(path.join(IMG_DIR, p.imagen)); } catch {} }
    productos.splice(idx, 1);
    guardarJSON(FILE_PRODUCTOS, productos);
    return json(req, res, 200, { ok: true }, cors);
  }

  // --- ESTADO (POST) ---
  if (url === '/api/estado' && method === 'POST') {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 1e4) req.destroy(); });
    req.on('end', () => {
      try {
        const { abierta } = JSON.parse(body);
        if (typeof abierta !== 'boolean') throw 0;
        const e = { abierta, actualizado: new Date().toISOString() };
        guardarJSON(FILE_ESTADO, e);
        json(req, res, 200, e, cors);
      } catch { json(req, res, 400, { error: 'Se espera {"abierta": true|false}' }, cors); }
    });
    return;
  }

  // 404
  json(req, res, 404, { error: 'No existe' }, cors);
});

// --- Manejo multipart (subida de imagen) ---
// Se parsea sobre Buffers, no strings, para no corromper los bytes binarios de la imagen.
async function handleUpload(req, res, cors, handler) {
  const boundary = req.headers['content-type']?.match(/boundary=(?:"([^"]+)"|([^;]+))/);
  const sep = boundary ? '--' + (boundary[1] || boundary[2]).trim() : null;
  if (!sep) return json(req, res, 400, { error: 'Falta boundary' }, cors);

  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 5 * 1024 * 1024) return json(req, res, 413, { error: 'Archivo demasiado grande' }, cors);
    chunks.push(chunk);
  }
  const buffer = Buffer.concat(chunks);

  const fields = {};
  let fileBuffer = null;

  // Separar por el delimitador usando Buffers
  const sepBuf = Buffer.from('\r\n' + sep);
  let start = buffer.indexOf(Buffer.from(sep));
  while (start !== -1) {
    // avanzar tras el separador
    let partStart = start + sep.length;
    // puede haber \r\n tras el separador
    if (buffer.slice(partStart, partStart + 2).toString() === '\r\n') partStart += 2;
    // el final de esta parte es el siguiente delimitador (con \r\n previo)
    const next = buffer.indexOf(sepBuf, partStart);
    if (next === -1) break;
    const part = buffer.slice(partStart, next);

    // separar cabeceras del cuerpo en el primer \r\n\r\n
    const headerEnd = part.indexOf(Buffer.from('\r\n\r\n'));
    if (headerEnd !== -1) {
      const headersRaw = part.slice(0, headerEnd).toString('utf8');
      const body = part.slice(headerEnd + 4);
      const disp = headersRaw.split('\r\n').find(h => h.toLowerCase().startsWith('content-disposition:'));
      if (disp) {
        const nameMatch = disp.match(/name="([^"]+)"/);
        const filenameMatch = disp.match(/filename="([^"]+)"/);
        if (filenameMatch) {
          fileBuffer = body; // bytes crudos intactos
        } else if (nameMatch) {
          fields[nameMatch[1]] = body.toString('utf8');
        }
      }
    }
    start = next;
  }

  try {
    await handler(fields, fileBuffer);
  } catch (e) {
    if (!e.status) console.error(e);
    if (!res.writableEnded) json(req, res, e.status || 500, { error: e.status ? e.message : 'Error interno' }, cors);
  }
}

const PORT = process.env.PORT || 8080;
server.listen(PORT, () => console.log(`Backend Alfa y Omega en :${PORT}`));