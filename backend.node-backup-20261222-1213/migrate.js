// Migración de JSON a SQLite (sql.js) - Alfa y Omega
// Ejecutar: node migrate.js

const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = process.env.DB_FILE || path.join(DATA_DIR, 'alfayomega.db');

const FILE_PRODUCTOS = path.join(DATA_DIR, 'productos.json');
const FILE_CATEGORIAS = path.join(DATA_DIR, 'categorias.json');
const FILE_ESTADO = path.join(DATA_DIR, 'estado.json');
const FILE_TIENDA = path.join(DATA_DIR, 'tienda.json');
const FILE_ADMINS = path.join(DATA_DIR, 'usuarios.json');
const FILE_PEDIDOS = path.join(DATA_DIR, 'pedidos.json');
const FILE_CLIENTES = path.join(DATA_DIR, 'clientes.json');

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

const TIENDA_DEFAULT = {
  whatsapp: '09xxxxxxxx', correo: 'xxxxx@alfayomegastore.com', instagram: 'xxxxx',
  titular: 'Tecnología para tu casa y tu trabajo.',
  bajada: 'Pide en línea, te confirmamos por WhatsApp y te lo enviamos a cualquier ciudad del Ecuador. Antes de venderte algo, te decimos si de verdad lo necesitas.',
  promesa: 'Si hay una opción más barata que te sirve igual, te la decimos.',
  promesaNota: 'Preferimos que vuelvas a que te lleves algo que no usas.',
  cierreTitulo: 'Cuéntanos qué estás buscando.',
  cierreTexto: 'Te decimos precio, disponibilidad y cuánto tarda en llegar a tu ciudad.',
};

function leerJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { return fallback; }
}

async function main() {
  console.log('🔄 Iniciando migración a SQLite (sql.js)...');
  console.log(`   DB: ${DB_FILE}`);
  console.log(`   Data dir: ${DATA_DIR}`);

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  // Eliminar DB antigua si existe
  if (fs.existsSync(DB_FILE)) {
    console.log('   Eliminando DB anterior...');
    fs.unlinkSync(DB_FILE);
  }

  // Inicializar sql.js (carga WASM)
  const SQL = await initSqlJs({ locateFile: () => path.join(__dirname, 'node_modules/sql.js/dist/sql-wasm.wasm') });
  const db = new SQL.Database();

  console.log('📋 Creando tablas...');

  // --- Tablas ---
  db.run(`
    CREATE TABLE categorias (
      id TEXT PRIMARY KEY,
      nombre TEXT NOT NULL,
      icon TEXT DEFAULT 'box',
      creado TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE productos (
      id TEXT PRIMARY KEY,
      categoria_id TEXT NOT NULL REFERENCES categorias(id),
      nombre TEXT NOT NULL,
      precio REAL NOT NULL CHECK (precio > 0),
      disponible INTEGER NOT NULL DEFAULT 1 CHECK (disponible IN (0, 1)),
      stock INTEGER CHECK (stock IS NULL OR (stock >= 0 AND stock < 1000000)),
      descripcion TEXT DEFAULT '',
      detalles TEXT DEFAULT '[]',
      imagenes TEXT DEFAULT '[]',
      originales TEXT DEFAULT '[]',
      encuadres TEXT DEFAULT '[]',
      imagen TEXT,
      creado TEXT NOT NULL DEFAULT (datetime('now')),
      actualizado TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE estado (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      abierta INTEGER NOT NULL DEFAULT 0 CHECK (abierta IN (0, 1)),
      actualizado TEXT NOT NULL
    );

    CREATE TABLE tienda (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      whatsapp TEXT NOT NULL,
      correo TEXT NOT NULL,
      instagram TEXT NOT NULL,
      titular TEXT NOT NULL,
      bajada TEXT NOT NULL,
      promesa TEXT NOT NULL,
      promesaNota TEXT NOT NULL,
      cierreTitulo TEXT NOT NULL,
      cierreTexto TEXT NOT NULL,
      actualizado TEXT NOT NULL
    );

    CREATE TABLE admins (
      usuario TEXT PRIMARY KEY,
      hash TEXT NOT NULL,
      creado TEXT NOT NULL,
      creado_por TEXT
    );

    CREATE TABLE pedidos (
      numero INTEGER PRIMARY KEY,
      cliente_nombre TEXT NOT NULL,
      cliente_telefono TEXT NOT NULL,
      cliente_correo TEXT DEFAULT '',
      cliente_ciudad TEXT NOT NULL,
      lineas TEXT NOT NULL,
      total REAL NOT NULL,
      estado TEXT NOT NULL DEFAULT 'nuevo' CHECK (estado IN ('nuevo', 'confirmado', 'enviado', 'entregado', 'cancelado')),
      creado TEXT NOT NULL,
      actualizado TEXT,
      por TEXT
    );

    CREATE TABLE clientes_notas (
      telefono TEXT PRIMARY KEY,
      notas TEXT DEFAULT '',
      actualizado TEXT NOT NULL
    );

    CREATE INDEX idx_productos_categoria ON productos(categoria_id);
    CREATE INDEX idx_productos_disponible ON productos(disponible);
    CREATE INDEX idx_pedidos_estado ON pedidos(estado);
    CREATE INDEX idx_pedidos_creado ON pedidos(creado DESC);
  `);

  console.log('📦 Migrando categorías...');
  const categorias = leerJSON(FILE_CATEGORIAS, CATEGORIAS_DEFAULT);
  for (const c of categorias) {
    db.run('INSERT INTO categorias (id, nombre, icon, creado) VALUES (?, ?, ?, datetime("now"))', [c.id, c.nombre, c.icon || 'box']);
  }
  console.log(`   ✓ ${categorias.length} categorías migradas`);

  console.log('📦 Migrando productos...');
  const productos = leerJSON(FILE_PRODUCTOS, PRODUCTOS_DEFAULT);
  for (const p of productos) {
    const imagenes = p.imagenes || (p.imagen ? [p.imagen] : []);
    const originales = p.originales || [];
    const encuadres = p.encuadres || [];
    db.run(`
      INSERT INTO productos (id, categoria_id, nombre, precio, disponible, stock, descripcion, detalles, imagenes, originales, encuadres, imagen, creado, actualizado)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
    `, [
      p.id,
      p.categoria,
      p.nombre,
      p.precio,
      p.disponible ? 1 : 0,
      p.stock ?? null,
      p.descripcion || '',
      JSON.stringify(p.detalles || []),
      JSON.stringify(imagenes),
      JSON.stringify(originales),
      JSON.stringify(encuadres),
      imagenes[0] || null
    ]);
  }
  console.log(`   ✓ ${productos.length} productos migrados`);

  console.log('📦 Migrando estado...');
  const estado = leerJSON(FILE_ESTADO, { abierta: false, actualizado: new Date().toISOString() });
  db.run('INSERT INTO estado (id, abierta, actualizado) VALUES (1, ?, ?)', [estado.abierta ? 1 : 0, estado.actualizado]);
  console.log(`   ✓ Estado: ${estado.abierta ? 'abierta' : 'cerrada'}`);

  console.log('📦 Migrando tienda...');
  const tienda = { ...TIENDA_DEFAULT, ...leerJSON(FILE_TIENDA, {}) };
  db.run(`
    INSERT INTO tienda (id, whatsapp, correo, instagram, titular, bajada, promesa, promesaNota, cierreTitulo, cierreTexto, actualizado)
    VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `, [
    tienda.whatsapp, tienda.correo, tienda.instagram,
    tienda.titular, tienda.bajada, tienda.promesa, tienda.promesaNota,
    tienda.cierreTitulo, tienda.cierreTexto
  ]);
  console.log(`   ✓ Tienda migrada`);

  console.log('📦 Migrando administradores...');
  const admins = leerJSON(FILE_ADMINS, []);
  for (const a of admins) {
    db.run('INSERT INTO admins (usuario, hash, creado, creado_por) VALUES (?, ?, ?, ?)', [a.usuario, a.hash, a.creado, a.creadoPor || null]);
  }
  console.log(`   ✓ ${admins.length} administradores adicionales migrados`);

  console.log('📦 Migrando pedidos...');
  const pedidos = leerJSON(FILE_PEDIDOS, []);
  for (const p of pedidos) {
    db.run(`
      INSERT INTO pedidos (numero, cliente_nombre, cliente_telefono, cliente_correo, cliente_ciudad, lineas, total, estado, creado, actualizado, por)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      p.numero,
      p.cliente.nombre,
      p.cliente.telefono,
      p.cliente.correo || '',
      p.cliente.ciudad,
      JSON.stringify(p.lineas),
      p.total,
      p.estado,
      p.creado,
      p.actualizado || null,
      p.por || null
    ]);
  }
  console.log(`   ✓ ${pedidos.length} pedidos migrados`);

  console.log('📦 Migrando notas de clientes...');
  const clientes = leerJSON(FILE_CLIENTES, {});
  let countClientes = 0;
  for (const [tel, data] of Object.entries(clientes)) {
    db.run('INSERT INTO clientes_notas (telefono, notas, actualizado) VALUES (?, ?, datetime("now"))', [tel, data.notas || '']);
    countClientes++;
  }
  console.log(`   ✓ ${countClientes} notas de clientes migradas`);

  // Guardar la base de datos
  const data = db.export();
  fs.writeFileSync(DB_FILE, Buffer.from(data));

  // Verificación
  console.log('\n✅ Verificación:');
  const stats = {
    categorias: db.exec('SELECT COUNT(*) as c FROM categorias')[0].values[0][0],
    productos: db.exec('SELECT COUNT(*) as c FROM productos')[0].values[0][0],
    pedidos: db.exec('SELECT COUNT(*) as c FROM pedidos')[0].values[0][0],
    admins: db.exec('SELECT COUNT(*) as c FROM admins')[0].values[0][0],
    clientes: db.exec('SELECT COUNT(*) as c FROM clientes_notas')[0].values[0][0],
  };
  console.log(`   Categorías: ${stats.categorias}`);
  console.log(`   Productos: ${stats.productos}`);
  console.log(`   Pedidos: ${stats.pedidos}`);
  console.log(`   Admins: ${stats.admins}`);
  console.log(`   Clientes (notas): ${stats.clientes}`);

  db.close();
  console.log('\n🎉 Migración completada con éxito');
  console.log(`   Base de datos: ${DB_FILE}`);
}

main().catch(err => {
  console.error('❌ Error en migración:', err);
  process.exit(1);
});