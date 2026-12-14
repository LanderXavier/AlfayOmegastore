// App de estado Alfa y Omega: GET /api/estado es público; abrir/cerrar pide usuario y clave.
const http = require('http');
const fs = require('fs');
const crypto = require('crypto');

const FILE = process.env.ESTADO_FILE || '/data/estado.json';
const USER = process.env.ADMIN_USER || 'admin';
const PASS = process.env.ADMIN_PASSWORD;
if (!PASS) { console.error('Falta ADMIN_PASSWORD'); process.exit(1); }
const ORIGINS = ['https://alfayomegastore.com', 'https://www.alfayomegastore.com'];

const leer = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return { abierta: false, actualizado: null }; } };
const guardar = (abierta) => { const e = { abierta, actualizado: new Date().toISOString() }; fs.writeFileSync(FILE + '.tmp', JSON.stringify(e)); fs.renameSync(FILE + '.tmp', FILE); return e; };

function autorizado(req) {
  const [tipo, b64] = (req.headers.authorization || '').split(' ');
  if (tipo !== 'Basic' || !b64) return false;
  const dato = Buffer.from(b64, 'base64').toString();
  const h = (x) => crypto.createHash('sha256').update(x).digest();
  return crypto.timingSafeEqual(h(dato), h(USER + ':' + PASS));
}

const json = (res, code, obj, extra = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra }); res.end(JSON.stringify(obj)); };

const ADMIN = fs.readFileSync(__dirname + '/admin.html');

http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  const origin = req.headers.origin;
  const cors = ORIGINS.includes(origin) || /^http:\/\/localhost:\d+$/.test(origin || '') ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};

  if (url === '/api/estado' && req.method === 'GET') return json(res, 200, leer(), cors);

  if (!autorizado(req)) { res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Alfa y Omega"' }); return res.end('Clave requerida'); }

  if (url === '/' && req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(ADMIN); }
  if (url === '/api/estado' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 1000) req.destroy(); });
    req.on('end', () => {
      try { const { abierta } = JSON.parse(body); if (typeof abierta !== 'boolean') throw 0; json(res, 200, guardar(abierta)); }
      catch { json(res, 400, { error: 'Se espera {"abierta": true|false}' }); }
    });
    return;
  }
  json(res, 404, { error: 'No existe' });
}).listen(8080, () => console.log('estado en :8080'));
