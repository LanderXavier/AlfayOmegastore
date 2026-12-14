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
  // Nombre nuevo en cada subida: la imagen se sirve con caché inmutable, así cambiar la foto no deja la vieja en caché.
  const nombre = id + '-' + Date.now().toString(36) + '.' + ext;
  fs.mkdirSync(IMG_DIR, { recursive: true });
  fs.writeFileSync(path.join(IMG_DIR, nombre), buf);
  return nombre;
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
const credencialesOk = (usuario, clave) => crypto.timingSafeEqual(hash(usuario + ':' + clave), hash(USER + ':' + PASS));

// Sesión: cookie "vence.firma" con HMAC cuya llave sale de la clave. Nada en disco;
// cambiar ADMIN_PASSWORD cierra todas las sesiones. Sin Basic auth: así todo intento pasa por el límite de /api/login.
const LLAVE = crypto.createHmac('sha256', 'ayo-sesion').update(USER + ':' + PASS).digest();
const DURACION_S = 30 * 24 * 3600;
const firmar = (vence) => vence + '.' + crypto.createHmac('sha256', LLAVE).update(String(vence)).digest('base64url');
const cookieSesion = (valor, maxAge) => `ayo_sesion=${valor}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
const autorizado = (req) => {
  const m = (req.headers.cookie || '').match(/(?:^|;\s*)ayo_sesion=([\w.-]+)/);
  if (!m) return false;
  const vence = Number(m[1].split('.')[0]);
  const esperado = Buffer.from(firmar(vence)), dado = Buffer.from(m[1]);
  return vence > Date.now() && esperado.length === dado.length && crypto.timingSafeEqual(esperado, dado);
};

// Solo la tienda (y el dev server local) puede leer la API con la cookie del panel.
const corsPara = (origin) => ORIGINS.includes(origin)
  ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin', 'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' }
  : {};

// Máximo 10 intentos fallidos por IP cada 15 min: la clave es corta y el panel está en internet.
const VENTANA = 15 * 60 * 1000;
const fallos = new Map();
const ipDe = (req) => req.headers['cf-connecting-ip'] || req.socket.remoteAddress;

const json = (req, res, code, obj, extra = {}) => {
  const origin = req?.headers?.origin;
  const cors = corsPara(origin);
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

// El panel es parte de la app React de la tienda (alfayomegastore.com/#/admin); aquí solo vive la API.
const PANEL_URL = process.env.PANEL_URL || 'https://alfayomegastore.com/#/admin';

// --- Servidor HTTP ---
const server = http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  const method = req.method;
  const origin = req.headers.origin;
  const cors = corsPara(origin);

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

  // --- Sesión ---
  if (url === '/api/login' && method === 'POST') {
    const ip = ipDe(req);
    const f = fallos.get(ip);
    if (f && f.n >= 10 && Date.now() - f.desde < VENTANA) return json(req, res, 429, { error: 'Demasiados intentos. Espera 15 minutos y vuelve a probar.' }, cors);
    let body = '';
    req.on('data', c => { body += c; if (body.length > 1e4) req.destroy(); });
    req.on('end', () => {
      let d = {};
      try { d = JSON.parse(body); } catch {}
      if (typeof d.usuario !== 'string' || typeof d.clave !== 'string' || !credencialesOk(d.usuario.trim(), d.clave)) {
        const g = f && Date.now() - f.desde < VENTANA ? f : { n: 0, desde: Date.now() };
        g.n++; fallos.set(ip, g);
        return json(req, res, 401, { error: 'Usuario o clave incorrectos.' }, cors);
      }
      fallos.delete(ip);
      json(req, res, 200, { ok: true }, { ...cors, 'Set-Cookie': cookieSesion(firmar(Date.now() + DURACION_S * 1000), DURACION_S) });
    });
    return;
  }
  if (url === '/api/logout' && method === 'POST') return json(req, res, 200, { ok: true }, { ...cors, 'Set-Cookie': cookieSesion('', 0) });

  if (url === '/' && method === 'GET') { res.writeHead(302, { Location: PANEL_URL }); return res.end(); }
  if (url === '/api/sesion' && method === 'GET') return json(req, res, autorizado(req) ? 200 : 401, { ok: autorizado(req) }, cors);

  // --- AUTENTICADO ---
  if (!autorizado(req)) return json(req, res, 401, { error: 'Tu sesión terminó. Vuelve a entrar.' }, cors);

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
      if (imagen) { try { fs.unlinkSync(path.join(IMG_DIR, imagen)); } catch {} }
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