// Alfa y Omega Backend: API de productos + estado + panel de administración
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const FILE_PRODUCTOS = process.env.PRODUCTOS_FILE || path.join(DATA_DIR, 'productos.json');
const FILE_CATEGORIAS = process.env.CATEGORIAS_FILE || path.join(DATA_DIR, 'categorias.json');
const FILE_ESTADO = process.env.ESTADO_FILE || path.join(DATA_DIR, 'estado.json');
const IMG_DIR = process.env.IMG_DIR || path.join(DATA_DIR, 'productos');
const USER = process.env.ADMIN_USER || 'Lander';
const PASS = process.env.ADMIN_PASSWORD;
if (!PASS) { console.error('Falta ADMIN_PASSWORD'); process.exit(1); } // la clave solo vive en el .env del servidor
const ORIGINS = [
  'https://alfayomegastore.com',
  'https://www.alfayomegastore.com',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5174' // si 5173 está ocupado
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

// Un producto sin nombre o sin precio rompe la tienda y el panel: se rechaza aquí. Al editar, solo se revisa lo que llega.
function errorProducto(f, nuevo) {
  if ((nuevo || f.nombre !== undefined) && (typeof f.nombre !== 'string' || !f.nombre.trim() || f.nombre.length > 120)) return 'Falta el nombre del producto.';
  if ((nuevo || f.precio !== undefined) && !(Number(f.precio) > 0 && Number.isFinite(Number(f.precio)))) return 'El precio debe ser un número mayor que 0.';
  if ((nuevo || f.categoria !== undefined) && !leerCategorias().some((c) => c.id === f.categoria)) return 'Elige una categoría.';
  if (f.stock != null && !(Number.isInteger(f.stock) && f.stock >= 0 && f.stock < 1e6)) return 'El stock debe ser un número entero desde 0, o vacío para no llevar la cuenta.';
  return null;
}

// Productos viejos tienen solo "imagen"; los nuevos, "imagenes" (hasta 5, la primera es la portada).
// Cada foto puede tener su original sin recortar y su encuadre, para volver a acomodarla en el panel.
const fotosDe = (p) => p.imagenes || (p.imagen ? [p.imagen] : []);
const archivosDe = (p) => [...fotosDe(p), ...(p.originales || []).filter(Boolean)];
const ENTRE = (v, a, b) => typeof v === 'number' && v >= a && v <= b;
const validarEncuadres = (l, n) => Array.from({ length: n }, (_, i) => {
  const e = Array.isArray(l) ? l[i] : null;
  return e && ENTRE(e.cx, 0, 1) && ENTRE(e.cy, 0, 1) && ENTRE(e.z, 1, 4) ? { cx: e.cx, cy: e.cy, z: e.z } : null;
});
function validarOriginales(l, n) {
  if (l === undefined) return Array(n).fill(null);
  if (!Array.isArray(l) || l.length !== n) throw Object.assign(new Error('Originales inválidos.'), { status: 400 });
  return l.map((x) => (x == null ? null : validarFotos([x])[0]));
}
const borrarFotos = (nombres) => nombres.forEach((n) => { try { fs.unlinkSync(path.join(IMG_DIR, n)); } catch {} });
function validarFotos(lista) {
  if (lista === undefined) return undefined;
  const ok = Array.isArray(lista) && lista.length <= 5 &&
    lista.every((n) => typeof n === 'string' && /^[\w-]+\.(webp|jpg)$/.test(n) && fs.existsSync(path.join(IMG_DIR, n)));
  if (!ok) throw Object.assign(new Error('Fotos inválidas: hasta 5, subidas desde el panel.'), { status: 400 });
  return [...new Set(lista)];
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

// Las etiquetas viven en data/categorias.json y se administran desde el panel (/admin/etiquetas).
const leerCategorias = () => {
  const l = leerJSON(FILE_CATEGORIAS, CATEGORIAS_DEFAULT);
  return Array.isArray(l) && l.length ? l : CATEGORIAS_DEFAULT;
};
const guardarCategorias = (l) => guardarJSON(FILE_CATEGORIAS, l);
const slugCategoria = (nombre) => nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
const nombreCategoria = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');

const hash = (s) => crypto.createHash('sha256').update(s).digest();
const FILE_ADMINS = process.env.ADMINS_FILE || path.join(DATA_DIR, 'usuarios.json');
const FILE_TIENDA = process.env.TIENDA_FILE || path.join(DATA_DIR, 'tienda.json');

// Administradores: el del .env es el dueño (no se borra, su clave se cambia en el servidor: nunca te quedas fuera).
// Los demás viven en usuarios.json con la clave en scrypt (incluido en Node, sin dependencias).
const leerAdmins = () => leerJSON(FILE_ADMINS, []);
const scrypt = (clave, sal) => new Promise((ok, mal) => crypto.scrypt(clave, sal, 32, (e, k) => (e ? mal(e) : ok(k))));
const cifrar = async (clave) => { const sal = crypto.randomBytes(16).toString('hex'); return 'scrypt$' + sal + '$' + (await scrypt(clave, sal)).toString('hex'); };
async function verificar(usuario, clave) {
  if (usuario === USER) return crypto.timingSafeEqual(hash(clave), hash(PASS));
  const a = leerAdmins().find((x) => x.usuario === usuario);
  if (!a) { await scrypt(clave, 'relleno'); return false; } // mismo tiempo exista o no el usuario
  const [, sal, h] = a.hash.split('$');
  return crypto.timingSafeEqual(await scrypt(clave, sal), Buffer.from(h, 'hex'));
}
// Huella de la clave actual: va dentro de la firma, así cambiar o borrar un admin cierra sus sesiones.
const huella = (usuario) => {
  if (usuario === USER) return hash(PASS).toString('hex');
  return leerAdmins().find((x) => x.usuario === usuario)?.hash || null;
};

// Sesión: cookie "usuario.vence.firma" (HMAC). Nada en disco; cambiar ADMIN_PASSWORD cierra todas las sesiones.
// Sin Basic auth: así todo intento pasa por el límite de /api/login.
const LLAVE = crypto.createHmac('sha256', 'ayo-sesion').update(USER + ':' + PASS).digest();
const DURACION_S = 30 * 24 * 3600;
const firma = (u64, vence, h) => crypto.createHmac('sha256', LLAVE).update(u64 + '.' + vence + '.' + h).digest('base64url');
const crearSesion = (usuario) => {
  const u64 = Buffer.from(usuario).toString('base64url'), vence = Date.now() + DURACION_S * 1000;
  return u64 + '.' + vence + '.' + firma(u64, vence, huella(usuario));
};
const cookieSesion = (valor, maxAge) => `ayo_sesion=${valor}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
// Devuelve el usuario de la sesión o null.
const autorizado = (req) => {
  const m = (req.headers.cookie || '').match(/(?:^|;\s*)ayo_sesion=([\w-]+)\.(\d+)\.([\w-]+)/);
  if (!m) return null;
  const [, u64, vence, dada] = m;
  const usuario = Buffer.from(u64, 'base64url').toString();
  const h = huella(usuario);
  if (!h || Number(vence) < Date.now()) return null;
  const esperada = Buffer.from(firma(u64, vence, h)), recibida = Buffer.from(dada);
  return esperada.length === recibida.length && crypto.timingSafeEqual(esperada, recibida) ? usuario : null;
};
const leerCuerpo = (req, max = 1e4) => new Promise((ok) => {
  let body = '';
  req.on('data', (c) => { body += c; if (body.length > max) req.destroy(); });
  req.on('end', () => { try { ok(JSON.parse(body)); } catch { ok({}); } });
});

// Datos editables de la tienda. Los textos por defecto son los que la tienda trae en el código.
const TIENDA_DEFAULT = {
  whatsapp: '09xxxxxxxx', correo: 'xxxxx@alfayomegastore.com', instagram: 'xxxxx',
  titular: 'Tecnología para tu casa y tu trabajo.',
  bajada: 'Pide en línea, te confirmamos por WhatsApp y te lo enviamos a cualquier ciudad del Ecuador. Antes de venderte algo, te decimos si de verdad lo necesitas.',
  promesa: 'Si hay una opción más barata que te sirve igual, te la decimos.',
  promesaNota: 'Preferimos que vuelvas a que te lleves algo que no usas.',
  cierreTitulo: 'Cuéntanos qué estás buscando.',
  cierreTexto: 'Te decimos precio, disponibilidad y cuánto tarda en llegar a tu ciudad.',
};
const LIMITES_TIENDA = { titular: 80, bajada: 300, promesa: 140, promesaNota: 200, cierreTitulo: 80, cierreTexto: 200 };
function validarTienda(d) {
  const t = {};
  for (const k of Object.keys(TIENDA_DEFAULT)) {
    if (typeof d[k] !== 'string') return { error: 'Faltan datos de la tienda.' };
    t[k] = d[k].trim();
  }
  t.whatsapp = t.whatsapp.replace(/[\s-]/g, '');
  t.instagram = t.instagram.replace(/^@/, '');
  if (!/^0?9\d{8}$/.test(t.whatsapp)) return { error: 'El WhatsApp debe ser un celular de Ecuador, por ejemplo 0991234567.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t.correo) || t.correo.length > 100) return { error: 'Revisa el correo, por ejemplo ventas@alfayomegastore.com.' };
  if (!/^[A-Za-z0-9._]{1,30}$/.test(t.instagram)) return { error: 'El usuario de Instagram solo lleva letras, números, punto y guion bajo.' };
  for (const [k, max] of Object.entries(LIMITES_TIENDA)) if (!t[k] || t[k].length > max) return { error: `Cada texto debe tener entre 1 y ${max} caracteres (${k}).` };
  return { tienda: t };
}

// --- Pedidos (ERP) y clientes (CRM) ---
const FILE_PEDIDOS = process.env.PEDIDOS_FILE || path.join(DATA_DIR, 'pedidos.json');
const FILE_CLIENTES = process.env.CLIENTES_FILE || path.join(DATA_DIR, 'clientes.json');
const ESTADOS_PEDIDO = ['nuevo', 'confirmado', 'enviado', 'entregado', 'cancelado'];
const DESCONTADO = ['confirmado', 'enviado', 'entregado']; // en estos estados el pedido ya salió del stock
const texto = (v) => (typeof v === 'string' ? v.trim() : '');

// El pedido llega del público: precios y nombres salen del catálogo, nunca del navegador.
function armarPedido(d, productos) {
  const c = d.cliente || {};
  const nombre = texto(c.nombre), ciudad = texto(c.ciudad), telefono = texto(c.telefono).replace(/[\s-]/g, '');
  if (!nombre || nombre.length > 60) return { error: 'Escribe tu nombre.' };
  if (!/^0?9\d{8}$/.test(telefono)) return { error: 'Escribe tu WhatsApp, por ejemplo 0991234567.' };
  if (!ciudad || ciudad.length > 120) return { error: 'Escribe la ciudad y dirección de entrega.' };
  // El correo es de respaldo por si el WhatsApp está mal. Se pide en la tienda; aquí se acepta vacío
  // solo para que un carrito viejo abierto en un navegador no se quede trabado.
  const correo = texto(c.correo).toLowerCase();
  if (correo && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo) || correo.length > 100)) return { error: 'Revisa tu correo, por ejemplo ana@gmail.com.' };
  if (!Array.isArray(d.lineas) || !d.lineas.length || d.lineas.length > 30) return { error: 'El carrito está vacío.' };
  const lineas = [];
  for (const l of d.lineas) {
    const p = productos.find((x) => x.id === l?.id);
    if (!p || lineas.some((x) => x.id === p.id)) return { error: 'Uno de los productos ya no está en el catálogo. Recarga la página.' };
    if (!Number.isInteger(l.cant) || l.cant < 1 || l.cant > 20) return { error: 'Revisa las cantidades del carrito.' };
    if (!p.disponible) return { error: `${p.nombre} está agotado. Quítalo del carrito para seguir.` };
    lineas.push({ id: p.id, nombre: p.nombre, precio: p.precio, cant: l.cant });
  }
  const total = Math.round(lineas.reduce((s, l) => s + l.precio * l.cant, 0) * 100) / 100;
  return { pedido: { cliente: { nombre, telefono: '0' + telefono.slice(-9), correo, ciudad }, lineas, total } };
}

// Mueve el stock al pasar un pedido de "no descontado" a "descontado" o al revés. stock null = sin control.
function moverStock(productos, pedido, antes, despues) {
  const signo = (DESCONTADO.includes(despues) ? 1 : 0) - (DESCONTADO.includes(antes) ? 1 : 0);
  if (!signo) return false;
  for (const l of pedido.lineas) {
    const p = productos.find((x) => x.id === l.id);
    if (!p || typeof p.stock !== 'number') continue;
    p.stock = Math.max(0, p.stock - signo * l.cant);
    p.disponible = p.stock > 0;
  }
  return true;
}

// Clientes: se arman desde los pedidos (por teléfono); en clientes.json solo viven las notas.
function listaClientes() {
  const notas = leerJSON(FILE_CLIENTES, {}), mapa = new Map();
  for (const p of leerJSON(FILE_PEDIDOS, [])) {
    const t = p.cliente.telefono;
    const c = mapa.get(t) || { telefono: t, pedidos: 0, total: 0, notas: notas[t]?.notas || '' };
    Object.assign(c, { nombre: p.cliente.nombre, ciudad: p.cliente.ciudad, correo: p.cliente.correo || c.correo || '', ultimo: p.creado }); // datos del pedido más reciente
    c.pedidos++;
    if (p.estado !== 'cancelado') c.total = Math.round((c.total + p.total) * 100) / 100;
    mapa.set(t, c);
  }
  return [...mapa.values()].sort((a, b) => b.ultimo.localeCompare(a.ultimo));
}

// Solo la tienda (y el dev server local) puede leer la API con la cookie del panel.
const corsPara = (origin) => ORIGINS.includes(origin)
  ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin', 'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' }
  : {};

// Máximo 10 intentos fallidos por IP cada 15 min: la clave es corta y el panel está en internet.
const VENTANA = 15 * 60 * 1000;
const fallos = new Map();
const pedidosPorIp = new Map(); // máximo 10 pedidos por IP cada 15 min: el formulario es público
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
    // CORS abierto: las fotos son públicas y el panel las vuelve a abrir en un canvas para reacomodarlas.
    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'public, max-age=31536000, immutable', 'Access-Control-Allow-Origin': '*' });
    res.end(data);
  });
};

// --- Datos iniciales ---
// Catálogo real: cargadores para laptops, MacBook y equipos USB-C, y cables USB-C.
const PRODUCTOS_DEFAULT = [
  { id: 'cargador-ugreen-100w', categoria: 'cargadores', nombre: 'Cargador UGREEN Uno 100W GaN USB-C 4 puertos con pantalla', precio: 75, disponible: true,
    descripcion: 'Cargador de 100W con tecnología GaN para cargar hasta 4 equipos a la vez: laptop, celular y tablet.',
    detalles: ['100W de potencia máxima', '4 puertos: 3 USB-C y 1 USB-A', 'Tecnología GaN'], imagen: null },
  { id: 'cargador-dell-65w', categoria: 'cargadores', nombre: 'Cargador USB-C 65W para laptop Dell HA65NM170', precio: 21.9, disponible: true,
    descripcion: 'Cargador alternativo USB-C de 65W para laptops Dell.',
    detalles: ['65W por USB-C', 'Entrada 100 a 240V'], imagen: null },
  { id: 'cable-ugreen-240w', categoria: 'cables', nombre: 'Cable UGREEN USB-C a USB-C 240W trenzado 2 m', precio: 22, disponible: true,
    descripcion: 'Cable trenzado USB-C a USB-C de 240W para laptops, tablets y celulares de alta gama.',
    detalles: ['240W de carga rápida', '2 metros', 'Recubrimiento trenzado'], imagen: null },
];

const CATEGORIAS_DEFAULT = [
  { id: 'cargadores', nombre: 'Cargadores', icon: 'plug' },
  { id: 'cables', nombre: 'Cables', icon: 'cable' },
];

// Inicializar archivos si no existen
if (!fs.existsSync(FILE_PRODUCTOS)) {
  guardarJSON(FILE_PRODUCTOS, PRODUCTOS_DEFAULT);
}
if (!fs.existsSync(FILE_CATEGORIAS)) {
  guardarCategorias(CATEGORIAS_DEFAULT);
}
if (!fs.existsSync(FILE_ESTADO)) {
  guardarJSON(FILE_ESTADO, { abierta: false, actualizado: new Date().toISOString() });
}
if (!fs.existsSync(IMG_DIR)) {
  fs.mkdirSync(IMG_DIR, { recursive: true });
}

// El panel es parte de la app React de la tienda (alfayomegastore.com/admin); aquí solo vive la API.
const PANEL_URL = process.env.PANEL_URL || 'https://alfayomegastore.com/admin';

// --- Servidor HTTP ---
const server = http.createServer(async (req, res) => {
  res.setHeader('X-Robots-Tag', 'noindex'); // la API no es para Google: lo público es alfayomegastore.com
  const url = req.url.split('?')[0];
  const method = req.method;
  const origin = req.headers.origin;
  const cors = corsPara(origin);

  // CORS preflight
  if (method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }

  // --- PÚBLICO: Catálogo ---
  if (url === '/api/productos' && method === 'GET') {
    const data = leerJSON(FILE_PRODUCTOS, PRODUCTOS_DEFAULT);
    return json(req, res, 200, { productos: data, categorias: leerCategorias() }, cors);
  }

  if (url === '/api/categorias' && method === 'GET') {
    return json(req, res, 200, { categorias: leerCategorias() }, cors);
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
    const d = await leerCuerpo(req);
    const usuario = typeof d.usuario === 'string' ? d.usuario.trim() : '';
    if (!usuario || typeof d.clave !== 'string' || !(await verificar(usuario, d.clave))) {
      const g = f && Date.now() - f.desde < VENTANA ? f : { n: 0, desde: Date.now() };
      g.n++; fallos.set(ip, g);
      return json(req, res, 401, { error: 'Usuario o clave incorrectos.' }, cors);
    }
    fallos.delete(ip);
    return json(req, res, 200, { ok: true }, { ...cors, 'Set-Cookie': cookieSesion(crearSesion(usuario), DURACION_S) });
  }
  if (url === '/api/logout' && method === 'POST') return json(req, res, 200, { ok: true }, { ...cors, 'Set-Cookie': cookieSesion('', 0) });

  if (url === '/' && method === 'GET') { res.writeHead(302, { Location: PANEL_URL }); return res.end(); }
  if (url === '/api/tienda' && method === 'GET') return json(req, res, 200, { ...TIENDA_DEFAULT, ...leerJSON(FILE_TIENDA, {}) }, cors);

  if (url === '/api/pedidos' && method === 'POST') {
    const ip = ipDe(req);
    const v = pedidosPorIp.get(ip);
    const g = v && Date.now() - v.desde < VENTANA ? v : { n: 0, desde: Date.now() };
    if (g.n >= 10) return json(req, res, 429, { error: 'Demasiados pedidos seguidos. Escríbenos directo por WhatsApp.' }, cors);
    const { pedido, error } = armarPedido(await leerCuerpo(req, 2e4), leerJSON(FILE_PRODUCTOS, PRODUCTOS_DEFAULT));
    if (error) return json(req, res, 400, { error }, cors);
    g.n++; pedidosPorIp.set(ip, g);
    const pedidos = leerJSON(FILE_PEDIDOS, []);
    const nuevo = { numero: pedidos.reduce((m, p) => Math.max(m, p.numero), 0) + 1, creado: new Date().toISOString(), estado: 'nuevo', ...pedido };
    pedidos.push(nuevo);
    guardarJSON(FILE_PEDIDOS, pedidos);
    return json(req, res, 200, { numero: nuevo.numero, total: nuevo.total }, cors);
  }

  // --- AUTENTICADO ---
  const yo = autorizado(req);
  if (url === '/api/sesion' && method === 'GET') return json(req, res, yo ? 200 : 401, { ok: !!yo, usuario: yo, dueno: yo === USER }, cors);
  if (!yo) return json(req, res, 401, { error: 'Tu sesión terminó. Vuelve a entrar.' }, cors);

  // --- ETIQUETAS (categorías del catálogo) ---
  if (url === '/api/categorias' && method === 'POST') {
    const nombre = nombreCategoria((await leerCuerpo(req)).nombre);
    if (!nombre || nombre.length > 30) return json(req, res, 400, { error: 'La etiqueta debe tener entre 1 y 30 caracteres.' }, cors);
    const id = slugCategoria(nombre);
    if (!id) return json(req, res, 400, { error: 'Escribe una etiqueta con letras o números.' }, cors);
    const categorias = leerCategorias();
    if (categorias.some((c) => c.id === id || c.nombre.toLowerCase() === nombre.toLowerCase())) {
      return json(req, res, 409, { error: 'Ya existe una etiqueta con ese nombre.' }, cors);
    }
    const nueva = { id, nombre, icon: 'box' };
    categorias.push(nueva);
    guardarCategorias(categorias);
    return json(req, res, 200, nueva, cors);
  }
  if (url.startsWith('/api/categorias/') && method === 'POST') {
    const id = decodeURIComponent(url.slice('/api/categorias/'.length));
    const categorias = leerCategorias();
    const categoria = categorias.find((c) => c.id === id);
    if (!categoria) return json(req, res, 404, { error: 'Esa etiqueta no existe.' }, cors);
    const nombre = nombreCategoria((await leerCuerpo(req)).nombre);
    if (!nombre || nombre.length > 30) return json(req, res, 400, { error: 'La etiqueta debe tener entre 1 y 30 caracteres.' }, cors);
    if (categorias.some((c) => c.id !== id && c.nombre.toLowerCase() === nombre.toLowerCase())) {
      return json(req, res, 409, { error: 'Ya existe una etiqueta con ese nombre.' }, cors);
    }
    categoria.nombre = nombre;
    guardarCategorias(categorias);
    return json(req, res, 200, categoria, cors);
  }
  if (url.startsWith('/api/categorias/') && method === 'DELETE') {
    const id = decodeURIComponent(url.slice('/api/categorias/'.length));
    const categorias = leerCategorias();
    const idx = categorias.findIndex((c) => c.id === id);
    if (idx === -1) return json(req, res, 404, { error: 'Esa etiqueta no existe.' }, cors);
    if (categorias.length <= 1) return json(req, res, 400, { error: 'Debe quedar al menos una etiqueta.' }, cors);
    const usados = leerJSON(FILE_PRODUCTOS, PRODUCTOS_DEFAULT).filter((p) => p.categoria === id).length;
    if (usados) return json(req, res, 400, { error: `No se puede borrar: ${usados} producto${usados === 1 ? '' : 's'} usan esta etiqueta.` }, cors);
    categorias.splice(idx, 1);
    guardarCategorias(categorias);
    return json(req, res, 200, { ok: true }, cors);
  }

  if (url === '/api/tienda' && method === 'POST') {
    const { tienda, error } = validarTienda(await leerCuerpo(req));
    if (error) return json(req, res, 400, { error }, cors);
    guardarJSON(FILE_TIENDA, tienda);
    return json(req, res, 200, tienda, cors);
  }

  // --- ADMINISTRADORES ---
  const listaAdmins = () => [{ usuario: USER, dueno: true }, ...leerAdmins().map(({ usuario, creado, creadoPor }) => ({ usuario, creado, creadoPor }))];
  if (url === '/api/admins' && method === 'GET') return json(req, res, 200, listaAdmins(), cors);
  if (url === '/api/admins' && method === 'POST') {
    const d = await leerCuerpo(req);
    const usuario = typeof d.usuario === 'string' ? d.usuario.trim() : '';
    if (!/^[\w.-]{3,30}$/.test(usuario)) return json(req, res, 400, { error: 'El usuario debe tener de 3 a 30 letras, números, punto, guion o guion bajo, sin espacios.' }, cors);
    if (typeof d.clave !== 'string' || d.clave.length < 5 || d.clave.length > 200) return json(req, res, 400, { error: 'La clave debe tener al menos 5 caracteres.' }, cors);
    const admins = leerAdmins();
    if (usuario === USER || admins.some((a) => a.usuario === usuario)) return json(req, res, 409, { error: 'Ese usuario ya existe.' }, cors);
    admins.push({ usuario, hash: await cifrar(d.clave), creado: new Date().toISOString(), creadoPor: yo });
    guardarJSON(FILE_ADMINS, admins);
    return json(req, res, 200, listaAdmins(), cors);
  }
  if (url.startsWith('/api/admins/') && method === 'DELETE') {
    const usuario = decodeURIComponent(url.slice('/api/admins/'.length));
    if (usuario === USER) return json(req, res, 400, { error: 'El dueño no se puede borrar.' }, cors);
    if (usuario === yo) return json(req, res, 400, { error: 'No puedes borrarte a ti mismo. Pídeselo a otro administrador.' }, cors);
    const admins = leerAdmins();
    if (!admins.some((a) => a.usuario === usuario)) return json(req, res, 404, { error: 'Ese usuario no existe.' }, cors);
    guardarJSON(FILE_ADMINS, admins.filter((a) => a.usuario !== usuario));
    return json(req, res, 200, listaAdmins(), cors);
  }
  if (url === '/api/clave' && method === 'POST') {
    if (yo === USER) return json(req, res, 400, { error: 'La clave del dueño se cambia en el .env del servidor.' }, cors);
    const d = await leerCuerpo(req);
    if (typeof d.actual !== 'string' || !(await verificar(yo, d.actual))) return json(req, res, 400, { error: 'Tu clave actual no es esa.' }, cors);
    if (typeof d.nueva !== 'string' || d.nueva.length < 5 || d.nueva.length > 200) return json(req, res, 400, { error: 'La clave nueva debe tener al menos 5 caracteres.' }, cors);
    const admins = leerAdmins();
    admins.find((a) => a.usuario === yo).hash = await cifrar(d.nueva);
    guardarJSON(FILE_ADMINS, admins);
    // la huella cambió: la sesión vieja ya no vale, se entrega una nueva
    return json(req, res, 200, { ok: true }, { ...cors, 'Set-Cookie': cookieSesion(crearSesion(yo), DURACION_S) });
  }

  // --- PEDIDOS Y CLIENTES ---
  // shortcut: se devuelven todos los pedidos de una vez; paginar si algún día pasan de unos miles.
  if (url === '/api/pedidos' && method === 'GET') return json(req, res, 200, leerJSON(FILE_PEDIDOS, []).reverse(), cors);
  if (url.startsWith('/api/pedidos/') && method === 'POST') {
    const numero = Number(url.split('/')[3]);
    const { estado } = await leerCuerpo(req);
    if (!ESTADOS_PEDIDO.includes(estado)) return json(req, res, 400, { error: 'Estado de pedido inválido.' }, cors);
    const pedidos = leerJSON(FILE_PEDIDOS, []);
    const p = pedidos.find((x) => x.numero === numero);
    if (!p) return json(req, res, 404, { error: 'Ese pedido no existe.' }, cors);
    const productos = leerJSON(FILE_PRODUCTOS, PRODUCTOS_DEFAULT);
    if (moverStock(productos, p, p.estado, estado)) guardarJSON(FILE_PRODUCTOS, productos);
    Object.assign(p, { estado, actualizado: new Date().toISOString(), por: yo });
    guardarJSON(FILE_PEDIDOS, pedidos);
    return json(req, res, 200, p, cors);
  }
  if (url === '/api/clientes' && method === 'GET') return json(req, res, 200, listaClientes(), cors);
  if (url.startsWith('/api/clientes/') && method === 'POST') {
    const tel = decodeURIComponent(url.split('/')[3]);
    const { notas } = await leerCuerpo(req);
    if (typeof notas !== 'string' || notas.length > 1000) return json(req, res, 400, { error: 'Las notas van hasta 1000 caracteres.' }, cors);
    if (!listaClientes().some((c) => c.telefono === tel)) return json(req, res, 404, { error: 'Ese cliente no existe.' }, cors);
    const todas = leerJSON(FILE_CLIENTES, {});
    todas[tel] = { notas: notas.trim() };
    guardarJSON(FILE_CLIENTES, todas);
    return json(req, res, 200, { telefono: tel, notas: notas.trim() }, cors);
  }

  // --- PRODUCTOS (CRUD) ---
  // Cada foto se sube sola (ya recortada y comprimida en el panel) y el producto guarda la lista de nombres.
  // shortcut: una foto subida cuyo producto nunca se guarda queda huérfana en disco; limpiar si algún día pesa.
  if (url === '/api/imagenes' && method === 'POST') {
    const chunks = [];
    let total = 0;
    for await (const c of req) {
      total += c.length;
      if (total > MAX_IMG) return json(req, res, 413, { error: 'La foto pesa más de 2 MB.' }, cors);
      chunks.push(c);
    }
    try { return json(req, res, 200, { imagen: guardarImagen(Buffer.concat(chunks), 'foto') }, cors); }
    catch (e) { return json(req, res, e.status || 500, { error: e.status ? e.message : 'Error interno' }, cors); }
  }

  if (url === '/api/productos' && method === 'POST') {
    try { return await handleProductoCreate(await leerCuerpo(req, 1e5), res, cors); }
    catch (e) { return json(req, res, e.status || 500, { error: e.status ? e.message : 'Error interno' }, cors); }
  }

async function handleProductoCreate(fields, res, cors) {
    const productos = leerJSON(FILE_PRODUCTOS, PRODUCTOS_DEFAULT);
    const id = fields.id || 'prod-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    if (!/^[\w-]{1,60}$/.test(id)) return json(req, res, 400, { error: 'ID inválido: solo letras, números, - y _' }, cors);
    if (fields.id && productos.find(p => p.id === id)) {
      return json(req, res, 409, { error: 'El ID ya existe' }, cors);
    }
    const error = errorProducto(fields, true);
    if (error) return json(req, res, 400, { error }, cors);
    const imagenes = validarFotos(fields.imagenes) || [];
    const originales = validarOriginales(fields.originales, imagenes.length);
    const nuevo = {
      id,
      categoria: fields.categoria,
      nombre: fields.nombre,
      precio: Number(fields.precio),
      disponible: fields.disponible === 'true' || fields.disponible === true,
      stock: fields.stock ?? null,
      descripcion: fields.descripcion || '',
      detalles: typeof fields.detalles === 'string' ? JSON.parse(fields.detalles) : (fields.detalles || []),
      imagenes,
      originales,
      encuadres: validarEncuadres(fields.encuadres, imagenes.length),
      imagen: imagenes[0] || null // tiendas con la versión vieja en caché leen solo esta
    };
    productos.push(nuevo);
    guardarJSON(FILE_PRODUCTOS, productos);
    return json(req, res, 200, nuevo, cors);
  }

  if (url.startsWith('/api/productos/') && method === 'POST') {
    try { return await handleProductoUpdate(url.split('/')[3], await leerCuerpo(req, 1e5), res, cors); }
    catch (e) { return json(req, res, e.status || 500, { error: e.status ? e.message : 'Error interno' }, cors); }
  }

async function handleProductoUpdate(id, fields, res, cors) {
    const productos = leerJSON(FILE_PRODUCTOS, PRODUCTOS_DEFAULT);
    const idx = productos.findIndex(p => p.id === id);
    if (idx === -1) return json(req, res, 404, { error: 'No encontrado' }, cors);
    const error = errorProducto(fields, false);
    if (error) return json(req, res, 400, { error }, cors);
    const antes = archivosDe(productos[idx]);
    const nuevas = validarFotos(fields.imagenes);
    const imagenes = nuevas ?? fotosDe(productos[idx]);
    const originales = nuevas ? validarOriginales(fields.originales, imagenes.length) : (productos[idx].originales || Array(imagenes.length).fill(null));
    const encuadres = nuevas ? validarEncuadres(fields.encuadres, imagenes.length) : (productos[idx].encuadres || Array(imagenes.length).fill(null));
    const actualizado = {
      ...productos[idx],
      categoria: fields.categoria ?? productos[idx].categoria,
      nombre: fields.nombre ?? productos[idx].nombre,
      precio: fields.precio !== undefined ? Number(fields.precio) : productos[idx].precio,
      disponible: fields.disponible !== undefined ? (fields.disponible === 'true' || fields.disponible === true) : productos[idx].disponible,
      stock: fields.stock !== undefined ? fields.stock : (productos[idx].stock ?? null),
      descripcion: fields.descripcion ?? productos[idx].descripcion,
      detalles: fields.detalles ? (typeof fields.detalles === 'string' ? JSON.parse(fields.detalles) : fields.detalles) : productos[idx].detalles,
      imagenes,
      originales,
      encuadres,
      imagen: imagenes[0] || null
    };
    productos[idx] = actualizado;
    guardarJSON(FILE_PRODUCTOS, productos);
    const quedan = archivosDe(actualizado);
    borrarFotos(antes.filter(n => !quedan.includes(n))); // después de guardar: si algo falla antes, no se pierde ninguna foto
    return json(req, res, 200, actualizado, cors);
  }

  if (url.startsWith('/api/productos/') && method === 'DELETE') {
    const id = url.split('/')[3];
    const productos = leerJSON(FILE_PRODUCTOS, PRODUCTOS_DEFAULT);
    const idx = productos.findIndex(p => p.id === id);
    if (idx === -1) return json(req, res, 404, { error: 'No encontrado' }, cors);
    const [p] = productos.splice(idx, 1);
    guardarJSON(FILE_PRODUCTOS, productos);
    borrarFotos(archivosDe(p));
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

const PORT = process.env.PORT || 8080;
server.listen(PORT, () => console.log(`Backend Alfa y Omega en :${PORT}`));