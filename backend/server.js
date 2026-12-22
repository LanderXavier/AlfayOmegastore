// Alfa y Omega Backend: API de productos + estado + panel de administración (SQLite)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Database = require('better-sqlite3');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = process.env.DB_FILE || path.join(DATA_DIR, 'alfayomega.db');
const IMG_DIR = process.env.IMG_DIR || path.join(DATA_DIR, 'productos');
const USER = process.env.ADMIN_USER || 'Lander';
const PASS = process.env.ADMIN_PASSWORD;
if (!PASS) { console.error('Falta ADMIN_PASSWORD'); process.exit(1); }
const ORIGINS = [
  'https://alfayomegastore.com',
  'https://www.alfayomegastore.com',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5174'
];

// --- Utilidades ---
const MAX_IMG = 2 * 1024 * 1024;
const TIPOS_IMG = { webp: 'image/webp', jpg: 'image/jpeg' };
function guardarImagen(buf, id) {
  const ext = buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP' ? 'webp'
    : buf.length > 3 && buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF ? 'jpg' : null;
  if (!ext || buf.length > MAX_IMG) throw Object.assign(new Error('La imagen debe ser WebP o JPEG de 2 MB o menos'), { status: 400 });
  const nombre = id + '-' + Date.now().toString(36) + '.' + ext;
  fs.mkdirSync(IMG_DIR, { recursive: true });
  fs.writeFileSync(path.join(IMG_DIR, nombre), buf);
  return nombre;
}

function errorProducto(fields, nuevo) {
  if ((nuevo || fields.nombre !== undefined) && (typeof fields.nombre !== 'string' || !fields.nombre.trim() || fields.nombre.length > 120)) return 'Falta el nombre del producto.';
  if ((nuevo || fields.precio !== undefined) && !(Number(fields.precio) > 0 && Number.isFinite(Number(fields.precio)))) return 'El precio debe ser un número mayor que 0.';
  if ((nuevo || fields.categoria !== undefined) && !db.prepare('SELECT 1 FROM categorias WHERE id = ?').get(fields.categoria)) return 'Elige una categoría.';
  if (fields.stock != null && !(Number.isInteger(fields.stock) && fields.stock >= 0 && fields.stock < 1e6)) return 'El stock debe ser un número entero desde 0, o vacío para no llevar la cuenta.';
  return null;
}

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

const hash = (s) => crypto.createHash('sha256').update(s).digest();
const scrypt = (clave, sal) => new Promise((ok, mal) => crypto.scrypt(clave, sal, 32, (e, k) => (e ? mal(e) : ok(k))));
const cifrar = async (clave) => { const sal = crypto.randomBytes(16).toString('hex'); return 'scrypt$' + sal + '$' + (await scrypt(clave, sal)).toString('hex'); };
async function verificar(usuario, clave) {
  if (usuario === USER) return crypto.timingSafeEqual(hash(clave), hash(PASS));
  const a = db.prepare('SELECT hash FROM admins WHERE usuario = ?').get(usuario);
  if (!a) { await scrypt(clave, 'relleno'); return false; }
  const [, sal, h] = a.hash.split('$');
  return crypto.timingSafeEqual(await scrypt(clave, sal), Buffer.from(h, 'hex'));
}
const huella = (usuario) => {
  if (usuario === USER) return hash(PASS).toString('hex');
  const a = db.prepare('SELECT hash FROM admins WHERE usuario = ?').get(usuario);
  return a?.hash || null;
}

// Sesión: cookie "usuario.vence.firma" (HMAC)
const LLAVE = crypto.createHmac('sha256', 'ayo-sesion').update(USER + ':' + PASS).digest();
const DURACION_S = 30 * 24 * 3600;
const firma = (u64, vence, h) => crypto.createHmac('sha256', LLAVE).update(u64 + '.' + vence + '.' + h).digest('base64url');
const crearSesion = (usuario) => {
  const u64 = Buffer.from(usuario).toString('base64url'), vence = Date.now() + DURACION_S * 1000;
  return u64 + '.' + vence + '.' + firma(u64, vence, huella(usuario));
};
const cookieSesion = (valor, maxAge) => `ayo_sesion=${valor}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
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

// --- Datos editables de la tienda ---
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
const ESTADOS_PEDIDO = ['nuevo', 'confirmado', 'enviado', 'entregado', 'cancelado'];
const DESCONTADO = ['confirmado', 'enviado', 'entregado'];
const texto = (v) => (typeof v === 'string' ? v.trim() : '');

// El pedido llega del público: precios y nombres salen del catálogo, nunca del navegador.
function armarPedido(d) {
  const c = d.cliente || {};
  const nombre = texto(c.nombre), ciudad = texto(c.ciudad), telefono = texto(c.telefono).replace(/[\s-]/g, '');
  if (!nombre || nombre.length > 60) return { error: 'Escribe tu nombre.' };
  if (!/^0?9\d{8}$/.test(telefono)) return { error: 'Escribe tu WhatsApp, por ejemplo 0991234567.' };
  if (!ciudad || ciudad.length > 120) return { error: 'Escribe la ciudad y dirección de entrega.' };
  const correo = texto(c.correo).toLowerCase();
  if (correo && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo) || correo.length > 100)) return { error: 'Revisa tu correo, por ejemplo ana@gmail.com.' };
  if (!Array.isArray(d.lineas) || !d.lineas.length || d.lineas.length > 30) return { error: 'El carrito está vacío.' };

  const productos = db.prepare('SELECT id, nombre, precio, disponible, stock FROM productos').all();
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

// Mueve el stock al pasar un pedido de "no descontado" a "descontado" o al revés.
function moverStock(pedido, antes, despues) {
  const signo = (DESCONTADO.includes(despues) ? 1 : 0) - (DESCONTADO.includes(antes) ? 1 : 0);
  if (!signo) return false;
  const updateStock = db.prepare('UPDATE productos SET stock = MAX(0, stock - ? * ?), disponible = CASE WHEN stock - ? * ? > 0 THEN 1 ELSE 0 END WHERE id = ? AND stock IS NOT NULL');
  for (const l of pedido.lineas) {
    updateStock.run(signo, l.cant, signo, l.cant, l.id);
  }
  return true;
}

// Clientes: se arman desde los pedidos (por teléfono); en clientes_notas solo viven las notas.
function listaClientes() {
  const notasMap = new Map(db.prepare('SELECT telefono, notas FROM clientes_notas').all().map(r => [r.telefono, r.notas]));
  const mapa = new Map();
  for (const p of db.prepare('SELECT * FROM pedidos ORDER BY creado').all()) {
    const t = p.cliente_telefono;
    const c = mapa.get(t) || { telefono: t, pedidos: 0, total: 0, notas: notasMap.get(t) || '' };
    Object.assign(c, { nombre: p.cliente_nombre, ciudad: p.cliente_ciudad, correo: p.cliente_correo || c.correo || '', ultimo: p.creado });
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

const VENTANA = 15 * 60 * 1000;
const fallos = new Map();
const pedidosPorIp = new Map();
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
    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'public, max-age=31536000, immutable', 'Access-Control-Allow-Origin': '*' });
    res.end(data);
  });
};

// --- Inicializar base de datos ---
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(IMG_DIR)) fs.mkdirSync(IMG_DIR, { recursive: true });

const db = new Database(DB_FILE);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Preparar statements frecuentes
const stmt = {
  // Categorías
  categoriasAll: db.prepare('SELECT id, nombre, icon FROM categorias ORDER BY nombre'),
  categoriaGet: db.prepare('SELECT id, nombre, icon FROM categorias WHERE id = ?'),
  categoriaInsert: db.prepare('INSERT INTO categorias (id, nombre, icon) VALUES (?, ?, ?)'),
  categoriaUpdate: db.prepare('UPDATE categorias SET nombre = ? WHERE id = ?'),
  categoriaDelete: db.prepare('DELETE FROM categorias WHERE id = ?'),
  categoriaCountProductos: db.prepare('SELECT COUNT(*) as c FROM productos WHERE categoria_id = ?'),

  // Productos
  productosAll: db.prepare('SELECT * FROM productos ORDER BY nombre'),
  productosPublic: db.prepare('SELECT id, categoria_id as categoria, nombre, precio, disponible, stock, descripcion, detalles, imagenes, imagen FROM productos WHERE disponible = 1 ORDER BY nombre'),
  productoGet: db.prepare('SELECT * FROM productos WHERE id = ?'),
  productoInsert: db.prepare(`
    INSERT INTO productos (id, categoria_id, nombre, precio, disponible, stock, descripcion, detalles, imagenes, originales, encuadres, imagen)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `),
  productoUpdate: db.prepare(`
    UPDATE productos SET
      categoria_id = COALESCE(?, categoria_id),
      nombre = COALESCE(?, nombre),
      precio = COALESCE(?, precio),
      disponible = COALESCE(?, disponible),
      stock = COALESCE(?, stock),
      descripcion = COALESCE(?, descripcion),
      detalles = COALESCE(?, detalles),
      imagenes = COALESCE(?, imagenes),
      originales = COALESCE(?, originales),
      encuadres = COALESCE(?, encuadres),
      imagen = COALESCE(?, imagen),
      actualizado = datetime('now')
    WHERE id = ?
  `),
  productoDelete: db.prepare('DELETE FROM productos WHERE id = ?'),
  productoUpdateStock: db.prepare('UPDATE productos SET stock = MAX(0, stock - ? * ?), disponible = CASE WHEN stock - ? * ? > 0 THEN 1 ELSE 0 END WHERE id = ? AND stock IS NOT NULL'),
  productoExists: db.prepare('SELECT 1 FROM productos WHERE id = ?'),

  // Estado
  estadoGet: db.prepare('SELECT abierta, actualizado FROM estado WHERE id = 1'),
  estadoSet: db.prepare('UPDATE estado SET abierta = ?, actualizado = datetime("now") WHERE id = 1'),

  // Tienda
  tiendaGet: db.prepare('SELECT whatsapp, correo, instagram, titular, bajada, promesa, promesaNota, cierreTitulo, cierreTexto FROM tienda WHERE id = 1'),
  tiendaSet: db.prepare(`
    UPDATE tienda SET
      whatsapp = ?, correo = ?, instagram = ?,
      titular = ?, bajada = ?, promesa = ?, promesaNota = ?,
      cierreTitulo = ?, cierreTexto = ?, actualizado = datetime('now')
    WHERE id = 1
  `),

  // Admins
  adminsAll: db.prepare('SELECT usuario, creado, creado_por FROM admins ORDER BY creado'),
  adminGet: db.prepare('SELECT hash FROM admins WHERE usuario = ?'),
  adminInsert: db.prepare('INSERT INTO admins (usuario, hash, creado, creado_por) VALUES (?, ?, datetime("now"), ?)'),
  adminDelete: db.prepare('DELETE FROM admins WHERE usuario = ?'),
  adminUpdateHash: db.prepare('UPDATE admins SET hash = ? WHERE usuario = ?'),

  // Pedidos
  pedidosAll: db.prepare('SELECT * FROM pedidos ORDER BY creado DESC'),
  pedidoGet: db.prepare('SELECT * FROM pedidos WHERE numero = ?'),
  pedidoInsert: db.prepare(`
    INSERT INTO pedidos (numero, cliente_nombre, cliente_telefono, cliente_correo, cliente_ciudad, lineas, total, estado, creado)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime("now"))
  `),
  pedidoUpdate: db.prepare('UPDATE pedidos SET estado = ?, actualizado = datetime("now"), por = ? WHERE numero = ?'),
  pedidoMaxNumero: db.prepare('SELECT MAX(numero) as max FROM pedidos'),

  // Clientes notas
  clienteNotasGet: db.prepare('SELECT notas FROM clientes_notas WHERE telefono = ?'),
  clienteNotasSet: db.prepare('INSERT INTO clientes_notas (telefono, notas, actualizado) VALUES (?, ?, datetime("now")) ON CONFLICT(telefono) DO UPDATE SET notas = excluded.notas, actualizado = datetime("now")'),

  // Imágenes (para validar existencia)
  imagenExists: db.prepare('SELECT 1 FROM productos WHERE imagenes LIKE ? OR imagen = ?'),
};

// --- Helpers para productos ---
function rowToProducto(row) {
  if (!row) return null;
  return {
    ...row,
    categoria: row.categoria_id,
    disponible: !!row.disponible,
    stock: row.stock ?? null,
    detalles: JSON.parse(row.detalles || '[]'),
    imagenes: JSON.parse(row.imagenes || '[]'),
    originales: JSON.parse(row.originales || '[]'),
    encuadres: JSON.parse(row.encuadres || '[]'),
  };
}

function rowToProductoPublic(row) {
  if (!row) return null;
  return {
    id: row.id,
    categoria: row.categoria_id,
    nombre: row.nombre,
    precio: row.precio,
    disponible: !!row.disponible,
    stock: row.stock ?? null,
    descripcion: row.descripcion,
    detalles: JSON.parse(row.detalles || '[]'),
    imagenes: JSON.parse(row.imagenes || '[]'),
    imagen: row.imagen,
  };
}

// El panel es parte de la app React de la tienda
const PANEL_URL = process.env.PANEL_URL || 'https://alfayomegastore.com/admin';

// --- Servidor HTTP ---
const server = http.createServer(async (req, res) => {
  res.setHeader('X-Robots-Tag', 'noindex');
  const url = req.url.split('?')[0];
  const method = req.method;
  const origin = req.headers.origin;
  const cors = corsPara(origin);

  if (method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }

  // --- PÚBLICO: Catálogo ---
  if (url === '/api/productos' && method === 'GET') {
    const productos = stmt.productosPublic.all().map(rowToProductoPublic);
    const categorias = stmt.categoriasAll.all();
    return json(req, res, 200, { productos, categorias }, cors);
  }

  if (url === '/api/categorias' && method === 'GET') {
    return json(req, res, 200, { categorias: stmt.categoriasAll.all() }, cors);
  }

  if (url.startsWith('/api/productos/') && method === 'GET') {
    const id = url.split('/')[3];
    const p = stmt.productoGet.get(id);
    if (!p) return json(req, res, 404, { error: 'No encontrado' }, cors);
    return json(req, res, 200, rowToProductoPublic(p), cors);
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
    const data = stmt.estadoGet.get() || { abierta: false, actualizado: null };
    return json(req, res, 200, { abierta: !!data.abierta, actualizado: data.actualizado }, cors);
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
  if (url === '/api/tienda' && method === 'GET') {
    const t = stmt.tiendaGet.get() || TIENDA_DEFAULT;
    return json(req, res, 200, t, cors);
  }

  if (url === '/api/pedidos' && method === 'POST') {
    const ip = ipDe(req);
    const v = pedidosPorIp.get(ip);
    const g = v && Date.now() - v.desde < VENTANA ? v : { n: 0, desde: Date.now() };
    if (g.n >= 10) return json(req, res, 429, { error: 'Demasiados pedidos seguidos. Escríbenos directo por WhatsApp.' }, cors);
    const { pedido, error } = armarPedido(await leerCuerpo(req, 2e4));
    if (error) return json(req, res, 400, { error }, cors);
    g.n++; pedidosPorIp.set(ip, g);
    const maxNum = stmt.pedidoMaxNumero.get();
    const numero = (maxNum?.max || 0) + 1;
    stmt.pedidoInsert.run(numero, pedido.cliente.nombre, pedido.cliente.telefono, pedido.cliente.correo, pedido.cliente.ciudad, JSON.stringify(pedido.lineas), pedido.total, 'nuevo');
    return json(req, res, 200, { numero, total: pedido.total }, cors);
  }

  // --- AUTENTICADO ---
  const yo = autorizado(req);
  if (url === '/api/sesion' && method === 'GET') return json(req, res, yo ? 200 : 401, { ok: !!yo, usuario: yo, dueno: yo === USER }, cors);
  if (!yo) return json(req, res, 401, { error: 'Tu sesión terminó. Vuelve a entrar.' }, cors);

  // --- ETIQUETAS (categorías del catálogo) ---
  if (url === '/api/categorias' && method === 'POST') {
    const nombre = (await leerCuerpo(req)).nombre?.trim().replace(/\s+/g, ' ') || '';
    if (!nombre || nombre.length > 30) return json(req, res, 400, { error: 'La etiqueta debe tener entre 1 y 30 caracteres.' }, cors);
    const id = nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
    if (!id) return json(req, res, 400, { error: 'Escribe una etiqueta con letras o números.' }, cors);
    if (stmt.categoriaGet.get(id)) return json(req, res, 409, { error: 'Ya existe una etiqueta con ese nombre.' }, cors);
    stmt.categoriaInsert.run(id, nombre, 'box');
    return json(req, res, 200, { id, nombre, icon: 'box' }, cors);
  }
  if (url.startsWith('/api/categorias/') && method === 'POST') {
    const id = decodeURIComponent(url.slice('/api/categorias/'.length));
    if (!stmt.categoriaGet.get(id)) return json(req, res, 404, { error: 'Esa etiqueta no existe.' }, cors);
    const nombre = (await leerCuerpo(req)).nombre?.trim().replace(/\s+/g, ' ') || '';
    if (!nombre || nombre.length > 30) return json(req, res, 400, { error: 'La etiqueta debe tener entre 1 y 30 caracteres.' }, cors);
    if (db.prepare('SELECT 1 FROM categorias WHERE id != ? AND LOWER(nombre) = LOWER(?)').get(id, nombre)) {
      return json(req, res, 409, { error: 'Ya existe una etiqueta con ese nombre.' }, cors);
    }
    stmt.categoriaUpdate.run(nombre, id);
    return json(req, res, 200, { id, nombre, icon: 'box' }, cors);
  }
  if (url.startsWith('/api/categorias/') && method === 'DELETE') {
    const id = decodeURIComponent(url.slice('/api/categorias/'.length));
    if (!stmt.categoriaGet.get(id)) return json(req, res, 404, { error: 'Esa etiqueta no existe.' }, cors);
    if (stmt.categoriasAll.all().length <= 1) return json(req, res, 400, { error: 'Debe quedar al menos una etiqueta.' }, cors);
    const usados = stmt.categoriaCountProductos.get(id).c;
    if (usados) return json(req, res, 400, { error: `No se puede borrar: ${usados} producto${usados === 1 ? '' : 's'} usan esta etiqueta.` }, cors);
    stmt.categoriaDelete.run(id);
    return json(req, res, 200, { ok: true }, cors);
  }

  if (url === '/api/tienda' && method === 'POST') {
    const { tienda, error } = validarTienda(await leerCuerpo(req));
    if (error) return json(req, res, 400, { error }, cors);
    stmt.tiendaSet.run(tienda.whatsapp, tienda.correo, tienda.instagram, tienda.titular, tienda.bajada, tienda.promesa, tienda.promesaNota, tienda.cierreTitulo, tienda.cierreTexto);
    return json(req, res, 200, tienda, cors);
  }

  // --- ADMINISTRADORES ---
  if (url === '/api/admins' && method === 'GET') {
    const lista = [{ usuario: USER, dueno: true }, ...stmt.adminsAll.all().map(({ usuario, creado, creado_por }) => ({ usuario, creado, creadoPor: creado_por }))];
    return json(req, res, 200, lista, cors);
  }
  if (url === '/api/admins' && method === 'POST') {
    const d = await leerCuerpo(req);
    const usuario = typeof d.usuario === 'string' ? d.usuario.trim() : '';
    if (!/^[\w.-]{3,30}$/.test(usuario)) return json(req, res, 400, { error: 'El usuario debe tener de 3 a 30 letras, números, punto, guion o guion bajo, sin espacios.' }, cors);
    if (typeof d.clave !== 'string' || d.clave.length < 5 || d.clave.length > 200) return json(req, res, 400, { error: 'La clave debe tener al menos 5 caracteres.' }, cors);
    if (usuario === USER || stmt.adminGet.get(usuario)) return json(req, res, 409, { error: 'Ese usuario ya existe.' }, cors);
    stmt.adminInsert.run(usuario, await cifrar(d.clave), yo);
    return json(req, res, 200, [{ usuario: USER, dueno: true }, ...stmt.adminsAll.all().map(({ usuario, creado, creado_por }) => ({ usuario, creado, creadoPor: creado_por }))], cors);
  }
  if (url.startsWith('/api/admins/') && method === 'DELETE') {
    const usuario = decodeURIComponent(url.slice('/api/admins/'.length));
    if (usuario === USER) return json(req, res, 400, { error: 'El dueño no se puede borrar.' }, cors);
    if (usuario === yo) return json(req, res, 400, { error: 'No puedes borrarte a ti mismo. Pídeselo a otro administrador.' }, cors);
    if (!stmt.adminGet.get(usuario)) return json(req, res, 404, { error: 'Ese usuario no existe.' }, cors);
    stmt.adminDelete.run(usuario);
    return json(req, res, 200, [{ usuario: USER, dueno: true }, ...stmt.adminsAll.all().map(({ usuario, creado, creado_por }) => ({ usuario, creado, creadoPor: creado_por }))], cors);
  }
  if (url === '/api/clave' && method === 'POST') {
    if (yo === USER) return json(req, res, 400, { error: 'La clave del dueño se cambia en el .env del servidor.' }, cors);
    const d = await leerCuerpo(req);
    if (typeof d.actual !== 'string' || !(await verificar(yo, d.actual))) return json(req, res, 400, { error: 'Tu clave actual no es esa.' }, cors);
    if (typeof d.nueva !== 'string' || d.nueva.length < 5 || d.nueva.length > 200) return json(req, res, 400, { error: 'La clave nueva debe tener al menos 5 caracteres.' }, cors);
    stmt.adminUpdateHash.run(await cifrar(d.nueva), yo);
    return json(req, res, 200, { ok: true }, { ...cors, 'Set-Cookie': cookieSesion(crearSesion(yo), DURACION_S) });
  }

  // --- PEDIDOS Y CLIENTES ---
  if (url === '/api/pedidos' && method === 'GET') return json(req, res, 200, stmt.pedidosAll.all(), cors);
  if (url.startsWith('/api/pedidos/') && method === 'POST') {
    const numero = Number(url.split('/')[3]);
    const { estado } = await leerCuerpo(req);
    if (!ESTADOS_PEDIDO.includes(estado)) return json(req, res, 400, { error: 'Estado de pedido inválido.' }, cors);
    const p = stmt.pedidoGet.get(numero);
    if (!p) return json(req, res, 404, { error: 'Ese pedido no existe.' }, cors);
    if (moverStock(p, p.estado, estado)) {
      // stock actualizado en moverStock
    }
    stmt.pedidoUpdate.run(estado, yo, numero);
    return json(req, res, 200, { ...p, estado, actualizado: new Date().toISOString(), por: yo }, cors);
  }
  if (url === '/api/clientes' && method === 'GET') return json(req, res, 200, listaClientes(), cors);
  if (url.startsWith('/api/clientes/') && method === 'POST') {
    const tel = decodeURIComponent(url.split('/')[3]);
    const { notas } = await leerCuerpo(req);
    if (typeof notas !== 'string' || notas.length > 1000) return json(req, res, 400, { error: 'Las notas van hasta 1000 caracteres.' }, cors);
    if (!listaClientes().some((c) => c.telefono === tel)) return json(req, res, 404, { error: 'Ese cliente no existe.' }, cors);
    stmt.clienteNotasSet.run(tel, notas.trim());
    return json(req, res, 200, { telefono: tel, notas: notas.trim() }, cors);
  }

  // --- PRODUCTOS (CRUD) ---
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
    if (stmt.productoExists.get(fields.id)) {
      return json(req, res, 409, { error: 'El ID ya existe' }, cors);
    }
    const error = errorProducto(fields, true);
    if (error) return json(req, res, 400, { error }, cors);
    const imagenes = validarFotos(fields.imagenes) || [];
    const originales = validarOriginales(fields.originales, imagenes.length);
    const nuevo = {
      id: fields.id || 'prod-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      categoria_id: fields.categoria,
      nombre: fields.nombre,
      precio: Number(fields.precio),
      disponible: fields.disponible === 'true' || fields.disponible === true ? 1 : 0,
      stock: fields.stock ?? null,
      descripcion: fields.descripcion || '',
      detalles: JSON.stringify(typeof fields.detalles === 'string' ? JSON.parse(fields.detalles) : (fields.detalles || [])),
      imagenes: JSON.stringify(imagenes),
      originales: JSON.stringify(originales),
      encuadres: JSON.stringify(validarEncuadres(fields.encuadres, imagenes.length)),
      imagen: imagenes[0] || null
    };
    stmt.productoInsert.run(nuevo.id, nuevo.categoria_id, nuevo.nombre, nuevo.precio, nuevo.disponible, nuevo.stock, nuevo.descripcion, nuevo.detalles, nuevo.imagenes, nuevo.originales, nuevo.encuadres, nuevo.imagen);
    return json(req, res, 200, rowToProducto(stmt.productoGet.get(nuevo.id)), cors);
  }

  if (url.startsWith('/api/productos/') && method === 'POST') {
    try { return await handleProductoUpdate(url.split('/')[3], await leerCuerpo(req, 1e5), res, cors); }
    catch (e) { return json(req, res, e.status || 500, { error: e.status ? e.message : 'Error interno' }, cors); }
  }

  async function handleProductoUpdate(id, fields, res, cors) {
    const actual = stmt.productoGet.get(id);
    if (!actual) return json(req, res, 404, { error: 'No encontrado' }, cors);
    const error = errorProducto(fields, false);
    if (error) return json(req, res, 400, { error }, cors);
    const imagenesAntes = JSON.parse(actual.imagenes || '[]');
    const nuevas = validarFotos(fields.imagenes);
    const imagenes = nuevas ?? imagenesAntes;
    const originales = nuevas ? validarOriginales(fields.originales, imagenes.length) : JSON.parse(actual.originales || '[]');
    const encuadres = nuevas ? validarEncuadres(fields.encuadres, imagenes.length) : JSON.parse(actual.encuadres || '[]');

    const disponible = fields.disponible !== undefined ? (fields.disponible === 'true' || fields.disponible === true ? 1 : 0) : actual.disponible;
    const stock = fields.stock !== undefined ? fields.stock : actual.stock;

    stmt.productoUpdate.run(
      fields.categoria ?? null,
      fields.nombre ?? null,
      fields.precio !== undefined ? Number(fields.precio) : null,
      disponible !== actual.disponible ? disponible : null,
      stock !== actual.stock ? stock : null,
      fields.descripcion ?? null,
      fields.detalles ? JSON.stringify(typeof fields.detalles === 'string' ? JSON.parse(fields.detalles) : fields.detalles) : null,
      nuevas ? JSON.stringify(imagenes) : null,
      nuevas ? JSON.stringify(originales) : null,
      nuevas ? JSON.stringify(encuadres) : null,
      nuevas ? (imagenes[0] || null) : null,
      id
    );

    const actualizado = stmt.productoGet.get(id);
    if (nuevas) {
      const quedan = JSON.parse(actualizado.imagenes || '[]');
      borrarFotos(imagenesAntes.filter(n => !quedan.includes(n)));
    }
    return json(req, res, 200, rowToProducto(actualizado), cors);
  }

  if (url.startsWith('/api/productos/') && method === 'DELETE') {
    const id = url.split('/')[3];
    const p = stmt.productoGet.get(id);
    if (!p) return json(req, res, 404, { error: 'No encontrado' }, cors);
    stmt.productoDelete.run(id);
    borrarFotos(JSON.parse(p.imagenes || '[]').concat(JSON.parse(p.originales || '[]')).filter(Boolean));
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
        stmt.estadoSet.run(abierta ? 1 : 0);
        json(req, res, 200, { abierta, actualizado: new Date().toISOString() }, cors);
      } catch { json(req, res, 400, { error: 'Se espera {"abierta": true|false}' }, cors); }
    });
    return;
  }

  // 404
  json(req, res, 404, { error: 'No existe' }, cors);
});

const PORT = process.env.PORT || 8080;
server.listen(PORT, () => console.log(`Backend Alfa y Omega (SQLite) en :${PORT}`));