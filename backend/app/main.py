"""
Alfa y Omega Backend - FastAPI + SQLite
API de productos, estado, panel de administración, pedidos y clientes.
"""
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request, Response, HTTPException, Depends, Cookie, File, UploadFile, Form, Query
from fastapi.responses import JSONResponse, FileResponse, RedirectResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
import sqlite3
import os
import json
import hashlib
import hmac
import base64
import secrets
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import Optional, List, Dict, Any
from pydantic import BaseModel, Field, EmailStr, field_validator, ConfigDict
from passlib.hash import bcrypt
from jose import jwt, JWTError
import shutil


# ===================== CONFIG =====================
DATA_DIR = Path(os.getenv("DATA_DIR", Path(__file__).parent.parent / "data"))
DB_FILE = DATA_DIR / "alfayomega.db"
IMG_DIR = DATA_DIR / "productos"

ADMIN_USER = os.getenv("ADMIN_USER", "Lander")
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD")
if not ADMIN_PASSWORD:
    raise RuntimeError("Falta ADMIN_PASSWORD en variables de entorno")

# Sesión
SESSION_SECRET = hashlib.sha256(f"ayo-sesion:{ADMIN_USER}:{ADMIN_PASSWORD}".encode()).digest()
SESSION_DURATION = timedelta(days=30)
SESSION_COOKIE_NAME = "ayo_sesion"

# CORS
ORIGINS = [
    "https://alfayomegastore.com",
    "https://www.alfayomegastore.com",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:5174",
]

# Límites
MAX_IMG_SIZE = 2 * 1024 * 1024  # 2 MB
ALLOWED_IMG_TYPES = {"webp": "image/webp", "jpg": "image/jpeg"}
MAX_UPLOAD_SIZE = 5 * 1024 * 1024  # 5 MB total

# Rate limiting (en memoria, suficiente para este uso)
LOGIN_ATTEMPTS: Dict[str, List[float]] = {}
ORDER_ATTEMPTS: Dict[str, List[float]] = {}
RATE_WINDOW = 15 * 60  # 15 min
MAX_LOGIN_ATTEMPTS = 10
MAX_ORDER_ATTEMPTS = 10

PANEL_URL = os.getenv("PANEL_URL", "https://alfayomegastore.com/admin")


# ===================== DB INIT =====================
def get_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_FILE)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    return conn


def init_db():
    """Crea las tablas si no existen."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    IMG_DIR.mkdir(parents=True, exist_ok=True)

    conn = get_db()
    try:
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS categorias (
                id TEXT PRIMARY KEY,
                nombre TEXT NOT NULL,
                icon TEXT DEFAULT 'box',
                creado TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS productos (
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

            CREATE TABLE IF NOT EXISTS estado (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                abierta INTEGER NOT NULL DEFAULT 0 CHECK (abierta IN (0, 1)),
                actualizado TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS tienda (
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

            CREATE TABLE IF NOT EXISTS admins (
                usuario TEXT PRIMARY KEY,
                hash TEXT NOT NULL,
                creado TEXT NOT NULL,
                creado_por TEXT
            );

            CREATE TABLE IF NOT EXISTS pedidos (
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

            CREATE TABLE IF NOT EXISTS clientes_notas (
                telefono TEXT PRIMARY KEY,
                notas TEXT DEFAULT '',
                actualizado TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_productos_categoria ON productos(categoria_id);
            CREATE INDEX IF NOT EXISTS idx_productos_disponible ON productos(disponible);
            CREATE INDEX IF NOT EXISTS idx_pedidos_estado ON pedidos(estado);
            CREATE INDEX IF NOT EXISTS idx_pedidos_creado ON pedidos(creado DESC);
        """)

        # Datos por defecto
        cursor = conn.execute("SELECT COUNT(*) FROM categorias")
        if cursor.fetchone()[0] == 0:
            default_cats = [
                ("cargadores", "Cargadores", "plug"),
                ("cables", "Cables", "cable"),
            ]
            conn.executemany(
                "INSERT INTO categorias (id, nombre, icon) VALUES (?, ?, ?)",
                default_cats
            )

        cursor = conn.execute("SELECT COUNT(*) FROM productos")
        if cursor.fetchone()[0] == 0:
            default_prods = [
                ("cargador-ugreen-100w", "cargadores", "Cargador UGREEN Uno 100W GaN USB-C 4 puertos con pantalla", 75, 1, None,
                 "Cargador de 100W con tecnología GaN para cargar hasta 4 equipos a la vez: laptop, celular y tablet.",
                 '["100W de potencia máxima", "4 puertos: 3 USB-C y 1 USB-A", "Tecnología GaN"]',
                 '[]', '[]', '[]', None),
                ("cargador-dell-65w", "cargadores", "Cargador USB-C 65W para laptop Dell HA65NM170", 21.9, 1, None,
                 "Cargador alternativo USB-C de 65W para laptops Dell.",
                 '["65W por USB-C", "Entrada 100 a 240V"]',
                 '[]', '[]', '[]', None),
                ("cable-ugreen-240w", "cables", "Cable UGREEN USB-C a USB-C 240W trenzado 2 m", 22, 1, None,
                 "Cable trenzado USB-C a USB-C de 240W para laptops, tablets y celulares de alta gama.",
                 '["240W de carga rápida", "2 metros", "Recubrimiento trenzado"]',
                 '[]', '[]', '[]', None),
            ]
            conn.executemany("""
                INSERT INTO productos (id, categoria_id, nombre, precio, disponible, stock, descripcion, detalles, imagenes, originales, encuadres, imagen)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, default_prods)

        cursor = conn.execute("SELECT COUNT(*) FROM estado")
        if cursor.fetchone()[0] == 0:
            conn.execute("INSERT INTO estado (id, abierta, actualizado) VALUES (1, 0, datetime('now'))")

        cursor = conn.execute("SELECT COUNT(*) FROM tienda")
        if cursor.fetchone()[0] == 0:
            conn.execute("""
                INSERT INTO tienda (id, whatsapp, correo, instagram, titular, bajada, promesa, promesaNota, cierreTitulo, cierreTexto, actualizado)
                VALUES (1, '09xxxxxxxx', 'xxxxx@alfayomegastore.com', 'xxxxx',
                       'Tecnología para tu casa y tu trabajo.',
                       'Pide en línea, te confirmamos por WhatsApp y te lo enviamos a cualquier ciudad del Ecuador. Antes de venderte algo, te decimos si de verdad lo necesitas.',
                       'Si hay una opción más barata que te sirve igual, te la decimos.',
                       'Preferimos que vuelvas a que te lleves algo que no usas.',
                       'Cuéntanos qué estás buscando.',
                       'Te decimos precio, disponibilidad y cuánto tarda en llegar a tu ciudad.',
                       datetime('now'))
            """)

        conn.commit()
    finally:
        conn.close()


# ===================== UTILIDADES =====================
def hash_password(password: str) -> str:
    # Usar bcrypt directamente (passlib tiene bug con bcrypt 5.1.0)
    import bcrypt
    salt = bcrypt.gensalt()
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


def verify_password(password: str, hashed: str) -> bool:
    try:
        import bcrypt
        return bcrypt.checkpw(password.encode("utf-8"), hashed.encode("utf-8"))
    except Exception:
        return False


def hash_sha256(data: str) -> bytes:
    return hashlib.sha256(data.encode()).digest()


def create_session_token(username: str) -> str:
    """Crea token de sesión: base64(user).exp.firma"""
    u64 = base64.urlsafe_b64encode(username.encode()).decode().rstrip("=")
    exp = int((datetime.now() + SESSION_DURATION).timestamp())
    # Huella de la clave
    if username == ADMIN_USER:
        fp = hash_sha256(ADMIN_PASSWORD).hex()
    else:
        conn = get_db()
        try:
            row = conn.execute("SELECT hash FROM admins WHERE usuario = ?", (username,)).fetchone()
            fp = row["hash"] if row else None
        finally:
            conn.close()
    if not fp:
        raise ValueError("Usuario no encontrado")
    msg = f"{u64}.{exp}.{fp}".encode()
    sig = base64.urlsafe_b64encode(hmac.new(SESSION_SECRET, msg, hashlib.sha256).digest()).decode().rstrip("=")
    return f"{u64}.{exp}.{sig}"


def parse_session_token(token: str) -> Optional[str]:
    """Valida token y devuelve username o None."""
    try:
        u64, exp_str, sig = token.split(".")
        exp = int(exp_str)
        if exp < time.time():
            return None
        username = base64.urlsafe_b64decode(u64 + "==").decode()
        # Huella
        if username == ADMIN_USER:
            fp = hash_sha256(ADMIN_PASSWORD).hex()
        else:
            conn = get_db()
            try:
                row = conn.execute("SELECT hash FROM admins WHERE usuario = ?", (username,)).fetchone()
                fp = row["hash"] if row else None
            finally:
                conn.close()
        if not fp:
            return None
        msg = f"{u64}.{exp}.{fp}".encode()
        expected_sig = base64.urlsafe_b64encode(hmac.new(SESSION_SECRET, msg, hashlib.sha256).digest()).decode().rstrip("=")
        if not hmac.compare_digest(sig, expected_sig):
            return None
        return username
    except Exception:
        return None


def get_client_ip(request: Request) -> str:
    return request.headers.get("cf-connecting-ip", request.client.host if request.client else "unknown")


def check_rate_limit(bucket: Dict[str, List[float]], ip: str, max_attempts: int) -> bool:
    now = time.time()
    attempts = bucket.get(ip, [])
    attempts = [t for t in attempts if now - t < RATE_WINDOW]
    if len(attempts) >= max_attempts:
        return False
    attempts.append(now)
    bucket[ip] = attempts
    return True


def cors_headers(origin: Optional[str]) -> Dict[str, str]:
    if origin in ORIGINS:
        return {
            "Access-Control-Allow-Origin": origin,
            "Vary": "Origin",
            "Access-Control-Allow-Credentials": "true",
            "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type",
        }
    return {}


def json_response(data: Any, status: int = 200, origin: Optional[str] = None, set_cookie: Optional[str] = None) -> JSONResponse:
    headers = cors_headers(origin)
    headers["Cache-Control"] = "no-store"
    if set_cookie:
        headers["Set-Cookie"] = set_cookie
    return JSONResponse(content=data, status_code=status, headers=headers)


def validate_image(buf: bytes) -> str:
    """Valida que sea WebP o JPEG y devuelve extensión."""
    if len(buf) > MAX_IMG_SIZE:
        raise HTTPException(400, "La imagen debe ser WebP o JPEG de 2 MB o menos")
    if len(buf) > 12 and buf[:4] == b"RIFF" and buf[8:12] == b"WEBP":
        return "webp"
    if len(buf) > 3 and buf[0] == 0xFF and buf[1] == 0xD8 and buf[2] == 0xFF:
        return "jpg"
    raise HTTPException(400, "La imagen debe ser WebP o JPEG de 2 MB o menos")


def save_image(buf: bytes, prefix: str) -> str:
    ext = validate_image(buf)
    filename = f"{prefix}-{int(time.time() * 1000)}-{secrets.token_hex(4)}.{ext}"
    IMG_DIR.mkdir(parents=True, exist_ok=True)
    (IMG_DIR / filename).write_bytes(buf)
    return filename


def delete_image_files(filenames: List[str]):
    for f in filenames:
        try:
            (IMG_DIR / f).unlink(missing_ok=True)
        except Exception:
            pass


def row_to_product(row: sqlite3.Row, public: bool = False) -> Dict:
    """Convierte fila de BD a dict de producto."""
    data = dict(row)
    data["categoria"] = data.pop("categoria_id")
    data["disponible"] = bool(data["disponible"])
    data["stock"] = data["stock"] if data["stock"] is not None else None
    data["detalles"] = json.loads(data["detalles"] or "[]")
    data["imagenes"] = json.loads(data["imagenes"] or "[]")
    data["originales"] = json.loads(data["originales"] or "[]")
    data["encuadres"] = json.loads(data["encuadres"] or "[]")
    if public:
        data["imagen"] = data.get("imagen")
    return data


# ===================== MODELOS PYDANTIC =====================
class CategoriaIn(BaseModel):
    nombre: str = Field(..., min_length=1, max_length=30)

    @field_validator("nombre")
    @classmethod
    def clean_nombre(cls, v: str) -> str:
        return v.strip().replace("  ", " ")


class CategoriaOut(BaseModel):
    id: str
    nombre: str
    icon: str


class ProductoBase(BaseModel):
    categoria: str
    nombre: str = Field(..., min_length=1, max_length=120)
    precio: float = Field(..., gt=0)
    disponible: bool = True
    stock: Optional[int] = Field(None, ge=0, lt=1_000_000)
    descripcion: str = ""
    detalles: List[str] = []
    imagenes: List[str] = []
    originales: List[Optional[str]] = []
    encuadres: List[Optional[Dict[str, float]]] = []


class ProductoCreate(ProductoBase):
    id: Optional[str] = Field(None, pattern=r"^[\w-]{1,60}$")


class ProductoUpdate(BaseModel):
    categoria: Optional[str] = None
    nombre: Optional[str] = Field(None, min_length=1, max_length=120)
    precio: Optional[float] = Field(None, gt=0)
    disponible: Optional[bool] = None
    stock: Optional[int] = Field(None, ge=0, lt=1_000_000)
    descripcion: Optional[str] = None
    detalles: Optional[List[str]] = None
    imagenes: Optional[List[str]] = None
    originales: Optional[List[Optional[str]]] = None
    encuadres: Optional[List[Optional[Dict[str, float]]]] = None


class ProductoOut(ProductoBase):
    id: str
    imagen: Optional[str] = None
    creado: str
    actualizado: str

    model_config = ConfigDict(from_attributes=True)


class EstadoOut(BaseModel):
    abierta: bool
    actualizado: Optional[str] = None


class EstadoIn(BaseModel):
    abierta: bool


class TiendaBase(BaseModel):
    whatsapp: str
    correo: EmailStr
    instagram: str = Field(..., pattern=r"^[A-Za-z0-9._]{1,30}$")
    titular: str = Field(..., min_length=1, max_length=80)
    bajada: str = Field(..., min_length=1, max_length=300)
    promesa: str = Field(..., min_length=1, max_length=140)
    promesaNota: str = Field(..., min_length=1, max_length=200)
    cierreTitulo: str = Field(..., min_length=1, max_length=80)
    cierreTexto: str = Field(..., min_length=1, max_length=200)

    @field_validator("whatsapp")
    @classmethod
    def clean_whatsapp(cls, v: str) -> str:
        v = v.replace(" ", "").replace("-", "")
        if not v.startswith("0"):
            v = "0" + v
        if not v.startswith("09") or len(v) != 10:
            raise ValueError("WhatsApp inválido")
        return v

    @field_validator("instagram")
    @classmethod
    def clean_instagram(cls, v: str) -> str:
        return v.lstrip("@")


class TiendaOut(TiendaBase):
    pass


class AdminCreate(BaseModel):
    usuario: str = Field(..., pattern=r"^[\w.-]{3,30}$")
    clave: str = Field(..., min_length=5, max_length=200)


class AdminOut(BaseModel):
    usuario: str
    creado: str
    creadoPor: Optional[str] = None
    dueno: bool = False


class ClaveChange(BaseModel):
    actual: str
    nueva: str = Field(..., min_length=5, max_length=200)


class PedidoLineaIn(BaseModel):
    id: str
    cant: int = Field(..., ge=1, le=20)


class PedidoClienteIn(BaseModel):
    nombre: str = Field(..., min_length=1, max_length=60)
    telefono: str
    correo: Optional[EmailStr] = None
    ciudad: str = Field(..., min_length=1, max_length=120)

    @field_validator("telefono")
    @classmethod
    def clean_telefono(cls, v: str) -> str:
        v = v.replace(" ", "").replace("-", "")
        if not v.startswith("0"):
            v = "0" + v
        if not v.startswith("09") or len(v) != 10:
            raise ValueError("Teléfono inválido")
        return v


class PedidoIn(BaseModel):
    cliente: PedidoClienteIn
    lineas: List[PedidoLineaIn] = Field(..., min_length=1, max_length=30)


class PedidoOut(BaseModel):
    numero: int
    creado: str
    estado: str
    total: float
    cliente: Dict[str, Any]
    lineas: List[Dict[str, Any]]
    actualizado: Optional[str] = None
    por: Optional[str] = None


class PedidoEstadoIn(BaseModel):
    estado: str = Field(..., pattern=r"^(nuevo|confirmado|enviado|entregado|cancelado)$")


class ClienteNotasIn(BaseModel):
    notas: str = Field(..., max_length=1000)


class ClienteOut(BaseModel):
    telefono: str
    nombre: str
    ciudad: str
    correo: str
    pedidos: int
    total: float
    notas: str
    ultimo: str


class LoginIn(BaseModel):
    usuario: str
    clave: str


class SesionOut(BaseModel):
    ok: bool
    usuario: Optional[str] = None
    dueno: bool = False


class ImagenOut(BaseModel):
    imagen: str


# ===================== DEPENDENCIAS =====================
async def get_current_user(request: Request, ayo_sesion: Optional[str] = Cookie(None)) -> str:
    if not ayo_sesion:
        raise HTTPException(401, "Tu sesión terminó. Vuelve a entrar.")
    username = parse_session_token(ayo_sesion)
    if not username:
        raise HTTPException(401, "Tu sesión terminó. Vuelve a entrar.")
    return username


async def get_owner_user(current_user: str = Depends(get_current_user)) -> str:
    if current_user != ADMIN_USER:
        raise HTTPException(403, "Solo el dueño puede hacer esto")
    return current_user


def require_auth(request: Request) -> str:
    """Para endpoints que necesitan usuario autenticado (sync version)."""
    cookie = request.cookies.get("ayo_sesion")
    if not cookie:
        raise HTTPException(401, "Tu sesión terminó. Vuelve a entrar.")
    username = parse_session_token(cookie)
    if not username:
        raise HTTPException(401, "Tu sesión terminó. Vuelve a entrar.")
    return username


# ===================== APP =====================
@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    # Migración automática desde JSON si existe y DB está vacía
    await auto_migrate_from_json()
    yield


app = FastAPI(
    title="Alfa y Omega API",
    version="1.0.0",
    description="Backend para tienda Alfa y Omega - Catálogo, pedidos, panel admin",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type"],
)


async def auto_migrate_from_json():
    """Migra datos de JSON a SQLite si la DB está vacía y existen los JSON."""
    json_files = {
        "productos": DATA_DIR / "productos.json",
        "categorias": DATA_DIR / "categorias.json",
        "estado": DATA_DIR / "estado.json",
        "tienda": DATA_DIR / "tienda.json",
        "admins": DATA_DIR / "usuarios.json",
        "pedidos": DATA_DIR / "pedidos.json",
        "clientes": DATA_DIR / "clientes.json",
    }

    conn = get_db()
    try:
        # Verificar si ya hay datos
        cursor = conn.execute("SELECT COUNT(*) FROM productos")
        if cursor.fetchone()[0] > 0:
            return  # Ya hay datos, no migrar

        print("🔄 Migrando datos desde JSON...")

        # Categorías
        if json_files["categorias"].exists():
            cats = json.loads(json_files["categorias"].read_text())
            for c in cats:
                conn.execute(
                    "INSERT OR IGNORE INTO categorias (id, nombre, icon) VALUES (?, ?, ?)",
                    (c["id"], c["nombre"], c.get("icon", "box"))
                )

        # Productos
        if json_files["productos"].exists():
            prods = json.loads(json_files["productos"].read_text())
            for p in prods:
                imagenes = p.get("imagenes") or ([p["imagen"]] if p.get("imagen") else [])
                conn.execute("""
                    INSERT OR IGNORE INTO productos (id, categoria_id, nombre, precio, disponible, stock, descripcion, detalles, imagenes, originales, encuadres, imagen)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, (
                    p["id"], p["categoria"], p["nombre"], p["precio"],
                    1 if p.get("disponible", True) else 0,
                    p.get("stock"),
                    p.get("descripcion", ""),
                    json.dumps(p.get("detalles", [])),
                    json.dumps(imagenes),
                    json.dumps(p.get("originales", [])),
                    json.dumps(p.get("encuadres", [])),
                    imagenes[0] if imagenes else None
                ))

        # Estado
        if json_files["estado"].exists():
            est = json.loads(json_files["estado"].read_text())
            conn.execute(
                "INSERT OR REPLACE INTO estado (id, abierta, actualizado) VALUES (1, ?, ?)",
                (1 if est.get("abierta") else 0, est.get("actualizado", datetime.now().isoformat()))
            )

        # Tienda
        if json_files["tienda"].exists():
            t = json.loads(json_files["tienda"].read_text())
            conn.execute("""
                INSERT OR REPLACE INTO tienda (id, whatsapp, correo, instagram, titular, bajada, promesa, promesaNota, cierreTitulo, cierreTexto, actualizado)
                VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
            """, (t.get("whatsapp"), t.get("correo"), t.get("instagram"),
                  t.get("titular"), t.get("bajada"), t.get("promesa"),
                  t.get("promesaNota"), t.get("cierreTitulo"), t.get("cierreTexto")))

        # Admins
        if json_files["admins"].exists():
            admins = json.loads(json_files["admins"].read_text())
            for a in admins:
                conn.execute(
                    "INSERT OR IGNORE INTO admins (usuario, hash, creado, creado_por) VALUES (?, ?, ?, ?)",
                    (a["usuario"], a["hash"], a["creado"], a.get("creadoPor"))
                )

        # Pedidos
        if json_files["pedidos"].exists():
            pedidos = json.loads(json_files["pedidos"].read_text())
            for p in pedidos:
                conn.execute("""
                    INSERT OR IGNORE INTO pedidos (numero, cliente_nombre, cliente_telefono, cliente_correo, cliente_ciudad, lineas, total, estado, creado, actualizado, por)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, (
                    p["numero"], p["cliente"]["nombre"], p["cliente"]["telefono"],
                    p["cliente"].get("correo", ""), p["cliente"]["ciudad"],
                    json.dumps(p["lineas"]), p["total"], p["estado"],
                    p["creado"], p.get("actualizado"), p.get("por")
                ))

        # Clientes notas
        if json_files["clientes"].exists():
            clientes = json.loads(json_files["clientes"].read_text())
            for tel, data in clientes.items():
                conn.execute(
                    "INSERT OR IGNORE INTO clientes_notas (telefono, notas, actualizado) VALUES (?, ?, datetime('now'))",
                    (tel, data.get("notas", ""))
                )

        conn.commit()
        print("✅ Migración automática completada")
    finally:
        conn.close()


# ===================== MIDDLEWARE CORS MANUAL PARA OPTIONS =====================
@app.options("/{path:path}")
async def options_handler(request: Request, path: str):
    origin = request.headers.get("origin")
    return Response(status_code=204, headers=cors_headers(origin))


# ===================== ENDPOINTS PÚBLICOS =====================
@app.get("/api/productos")
async def get_productos(request: Request):
    """Catálogo público: solo productos disponibles."""
    conn = get_db()
    try:
        rows = conn.execute("""
            SELECT * FROM productos WHERE disponible = 1 ORDER BY nombre
        """).fetchall()
        productos = [row_to_product(r, public=True) for r in rows]

        cat_rows = conn.execute("SELECT id, nombre, icon FROM categorias ORDER BY nombre").fetchall()
        categorias = [dict(r) for r in cat_rows]

        return json_response({"productos": productos, "categorias": categorias}, origin=request.headers.get("origin"))
    finally:
        conn.close()


@app.get("/api/categorias")
async def get_categorias(request: Request):
    conn = get_db()
    try:
        rows = conn.execute("SELECT id, nombre, icon FROM categorias ORDER BY nombre").fetchall()
        return json_response({"categorias": [dict(r) for r in rows]}, origin=request.headers.get("origin"))
    finally:
        conn.close()


@app.get("/api/productos/{producto_id}")
async def get_producto(producto_id: str, request: Request):
    conn = get_db()
    try:
        row = conn.execute("SELECT * FROM productos WHERE id = ?", (producto_id,)).fetchone()
        if not row:
            raise HTTPException(404, "No encontrado")
        return json_response(row_to_product(row, public=True), origin=request.headers.get("origin"))
    finally:
        conn.close()


@app.get("/api/imagen/{filename}")
async def get_imagen(filename: str, request: Request):
    # Validar nombre
    if not filename or ".." in filename or "/" in filename:
        raise HTTPException(404, "No encontrada")
    import re
    m = re.match(r"^[\w-]+\.(webp|jpg)$", filename)
    if not m:
        raise HTTPException(404, "No encontrada")

    filepath = IMG_DIR / filename
    if not filepath.exists():
        raise HTTPException(404, "No encontrada")

    return FileResponse(
        filepath,
        media_type=ALLOWED_IMG_TYPES[m.group(1)],
        headers={
            "Cache-Control": "public, max-age=31536000, immutable",
            "Access-Control-Allow-Origin": "*",
        }
    )


@app.get("/api/estado")
async def get_estado(request: Request):
    conn = get_db()
    try:
        row = conn.execute("SELECT abierta, actualizado FROM estado WHERE id = 1").fetchone()
        return json_response({"abierta": bool(row["abierta"]), "actualizado": row["actualizado"]}, origin=request.headers.get("origin"))
    finally:
        conn.close()


@app.get("/api/tienda")
async def get_tienda(request: Request):
    conn = get_db()
    try:
        row = conn.execute("SELECT whatsapp, correo, instagram, titular, bajada, promesa, promesaNota, cierreTitulo, cierreTexto FROM tienda WHERE id = 1").fetchone()
        return json_response(dict(row), origin=request.headers.get("origin"))
    finally:
        conn.close()


# ===================== PEDIDOS PÚBLICOS =====================
@app.post("/api/pedidos")
async def crear_pedido(pedido: PedidoIn, request: Request):
    ip = get_client_ip(request)
    if not check_rate_limit(ORDER_ATTEMPTS, ip, MAX_ORDER_ATTEMPTS):
        raise HTTPException(429, "Demasiados pedidos seguidos. Escríbenos directo por WhatsApp.")

    conn = get_db()
    try:
        # Validar productos y precios desde catálogo
        productos_rows = conn.execute("SELECT id, nombre, precio, disponible, stock FROM productos").fetchall()
        productos = {r["id"]: dict(r) for r in productos_rows}

        lineas = []
        for l in pedido.lineas:
            p = productos.get(l.id)
            if not p:
                raise HTTPException(400, "Uno de los productos ya no está en el catálogo. Recarga la página.")
            if any(x["id"] == p["id"] for x in lineas):
                raise HTTPException(400, "Uno de los productos ya no está en el catálogo. Recarga la página.")
            if not p["disponible"]:
                raise HTTPException(400, f"{p['nombre']} está agotado. Quítalo del carrito para seguir.")
            lineas.append({"id": p["id"], "nombre": p["nombre"], "precio": p["precio"], "cant": l.cant})

        total = round(sum(l["precio"] * l["cant"] for l in lineas) * 100) / 100

        # Número de pedido
        cursor = conn.execute("SELECT MAX(numero) as max FROM pedidos")
        max_num = cursor.fetchone()["max"] or 0
        numero = max_num + 1

        now = datetime.now().isoformat()
        conn.execute("""
            INSERT INTO pedidos (numero, cliente_nombre, cliente_telefono, cliente_correo, cliente_ciudad, lineas, total, estado, creado)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'nuevo', ?)
        """, (
            numero,
            pedido.cliente.nombre,
            pedido.cliente.telefono,
            pedido.cliente.correo or "",
            pedido.cliente.ciudad,
            json.dumps(lineas),
            total,
            now
        ))
        conn.commit()

        return json_response({"numero": numero, "total": total}, origin=request.headers.get("origin"))
    finally:
        conn.close()


# ===================== SESIÓN / LOGIN =====================
@app.post("/api/login")
async def login(credentials: LoginIn, request: Request, response: Response):
    ip = get_client_ip(request)
    if not check_rate_limit(LOGIN_ATTEMPTS, ip, MAX_LOGIN_ATTEMPTS):
        raise HTTPException(429, "Demasiados intentos. Espera 15 minutos y vuelve a probar.")

    usuario = credentials.usuario.strip()
    clave = credentials.clave

    ok = False
    if usuario == ADMIN_USER:
        ok = hmac.compare_digest(hash_sha256(clave), hash_sha256(ADMIN_PASSWORD))
    else:
        conn = get_db()
        try:
            row = conn.execute("SELECT hash FROM admins WHERE usuario = ?", (usuario,)).fetchone()
            if row:
                ok = verify_password(clave, row["hash"])
        finally:
            conn.close()

    if not ok:
        LOGIN_ATTEMPTS.setdefault(ip, []).append(time.time())
        raise HTTPException(401, "Usuario o clave incorrectos.")

    LOGIN_ATTEMPTS.pop(ip, None)
    token = create_session_token(usuario)
    cookie = f"ayo_sesion={token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age={int(SESSION_DURATION.total_seconds())}"

    return json_response({"ok": True}, set_cookie=cookie, origin=request.headers.get("origin"))


@app.post("/api/logout")
async def logout(request: Request):
    cookie = "ayo_sesion=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0"
    return json_response({"ok": True}, set_cookie=cookie, origin=request.headers.get("origin"))


@app.get("/api/sesion")
async def get_sesion(request: Request, current_user: str = Depends(get_current_user)):
    return json_response({"ok": True, "usuario": current_user, "dueno": current_user == ADMIN_USER}, origin=request.headers.get("origin"))


# ===================== REDIRECT ROOT =====================
@app.get("/")
async def root():
    return RedirectResponse(url=PANEL_URL)


# ===================== ENDPOINTS AUTENTICADOS =====================
# Helper para obtener usuario actual en endpoints sync
def get_user_from_request(request: Request) -> str:
    cookie = request.cookies.get("ayo_sesion")
    if not cookie:
        raise HTTPException(401, "Tu sesión terminó. Vuelve a entrar.")
    username = parse_session_token(cookie)
    if not username:
        raise HTTPException(401, "Tu sesión terminó. Vuelve a entrar.")
    return username


# --- CATEGORÍAS (etiquetas) ---
@app.post("/api/categorias")
async def crear_categoria(cat: CategoriaIn, request: Request):
    username = get_user_from_request(request)
    nombre = cat.nombre
    if not nombre or len(nombre) > 30:
        raise HTTPException(400, "La etiqueta debe tener entre 1 y 30 caracteres.")

    # slug
    import unicodedata
    id_slug = unicodedata.normalize('NFD', nombre).encode('ascii', 'ignore').decode().lower()
    id_slug = "".join(c if c.isalnum() else "-" for c in id_slug).strip("-")[:30]
    if not id_slug:
        raise HTTPException(400, "Escribe una etiqueta con letras o números.")

    conn = get_db()
    try:
        if conn.execute("SELECT 1 FROM categorias WHERE id = ?", (id_slug,)).fetchone():
            raise HTTPException(409, "Ya existe una etiqueta con ese nombre.")
        if conn.execute("SELECT 1 FROM categorias WHERE LOWER(nombre) = LOWER(?)", (nombre,)).fetchone():
            raise HTTPException(409, "Ya existe una etiqueta con ese nombre.")

        conn.execute("INSERT INTO categorias (id, nombre, icon) VALUES (?, ?, 'box')", (id_slug, nombre))
        conn.commit()
        return json_response({"id": id_slug, "nombre": nombre, "icon": "box"}, origin=request.headers.get("origin"))
    finally:
        conn.close()


@app.post("/api/categorias/{cat_id}")
async def actualizar_categoria(cat_id: str, cat: CategoriaIn, request: Request):
    username = get_user_from_request(request)
    nombre = cat.nombre
    if not nombre or len(nombre) > 30:
        raise HTTPException(400, "La etiqueta debe tener entre 1 y 30 caracteres.")

    conn = get_db()
    try:
        if not conn.execute("SELECT 1 FROM categorias WHERE id = ?", (cat_id,)).fetchone():
            raise HTTPException(404, "Esa etiqueta no existe.")
        if conn.execute("SELECT 1 FROM categorias WHERE id != ? AND LOWER(nombre) = LOWER(?)", (cat_id, nombre)).fetchone():
            raise HTTPException(409, "Ya existe una etiqueta con ese nombre.")

        conn.execute("UPDATE categorias SET nombre = ? WHERE id = ?", (nombre, cat_id))
        conn.commit()
        return json_response({"id": cat_id, "nombre": nombre, "icon": "box"}, origin=request.headers.get("origin"))
    finally:
        conn.close()


@app.delete("/api/categorias/{cat_id}")
async def borrar_categoria(cat_id: str, request: Request):
    username = get_user_from_request(request)
    conn = get_db()
    try:
        if not conn.execute("SELECT 1 FROM categorias WHERE id = ?", (cat_id,)).fetchone():
            raise HTTPException(404, "Esa etiqueta no existe.")

        total_cats = conn.execute("SELECT COUNT(*) FROM categorias").fetchone()[0]
        if total_cats <= 1:
            raise HTTPException(400, "Debe quedar al menos una etiqueta.")

        usados = conn.execute("SELECT COUNT(*) FROM productos WHERE categoria_id = ?", (cat_id,)).fetchone()[0]
        if usados:
            raise HTTPException(400, f"No se puede borrar: {usados} producto{'s' if usados > 1 else ''} usan esta etiqueta.")

        conn.execute("DELETE FROM categorias WHERE id = ?", (cat_id,))
        conn.commit()
        return json_response({"ok": True}, origin=request.headers.get("origin"))
    finally:
        conn.close()


# --- TIENDA ---
@app.post("/api/tienda")
async def actualizar_tienda(tienda: TiendaBase, request: Request):
    username = get_user_from_request(request)
    conn = get_db()
    try:
        conn.execute("""
            UPDATE tienda SET
                whatsapp = ?, correo = ?, instagram = ?,
                titular = ?, bajada = ?, promesa = ?, promesaNota = ?,
                cierreTitulo = ?, cierreTexto = ?, actualizado = datetime('now')
            WHERE id = 1
        """, (
            tienda.whatsapp, tienda.correo, tienda.instagram,
            tienda.titular, tienda.bajada, tienda.promesa, tienda.promesaNota,
            tienda.cierreTitulo, tienda.cierreTexto
        ))
        conn.commit()
        return json_response(tienda.model_dump(), origin=request.headers.get("origin"))
    finally:
        conn.close()


# --- ADMINISTRADORES ---
@app.get("/api/admins")
async def listar_admins(request: Request):
    username = get_user_from_request(request)
    conn = get_db()
    try:
        rows = conn.execute("SELECT usuario, creado, creado_por FROM admins ORDER BY creado").fetchall()
        lista = [{"usuario": ADMIN_USER, "dueno": True}] + [
            {"usuario": r["usuario"], "creado": r["creado"], "creadoPor": r["creado_por"]} for r in rows
        ]
        return json_response(lista, origin=request.headers.get("origin"))
    finally:
        conn.close()


@app.post("/api/admins")
async def crear_admin(admin: AdminCreate, request: Request):
    username = get_user_from_request(request)
    usuario = admin.usuario.strip()

    if usuario == ADMIN_USER:
        raise HTTPException(409, "Ese usuario ya existe.")

    conn = get_db()
    try:
        if conn.execute("SELECT 1 FROM admins WHERE usuario = ?", (usuario,)).fetchone():
            raise HTTPException(409, "Ese usuario ya existe.")

        hash_pw = hash_password(admin.clave)
        conn.execute("INSERT INTO admins (usuario, hash, creado, creado_por) VALUES (?, ?, datetime('now'), ?)",
                     (usuario, hash_pw, username))
        conn.commit()

        rows = conn.execute("SELECT usuario, creado, creado_por FROM admins ORDER BY creado").fetchall()
        lista = [{"usuario": ADMIN_USER, "dueno": True}] + [
            {"usuario": r["usuario"], "creado": r["creado"], "creadoPor": r["creado_por"]} for r in rows
        ]
        return json_response(lista, origin=request.headers.get("origin"))
    finally:
        conn.close()


@app.delete("/api/admins/{usuario}")
async def borrar_admin(usuario: str, request: Request):
    current_user = get_user_from_request(request)

    if usuario == ADMIN_USER:
        raise HTTPException(400, "El dueño no se puede borrar.")
    if usuario == current_user:
        raise HTTPException(400, "No puedes borrarte a ti mismo. Pídeselo a otro administrador.")

    conn = get_db()
    try:
        if not conn.execute("SELECT 1 FROM admins WHERE usuario = ?", (usuario,)).fetchone():
            raise HTTPException(404, "Ese usuario no existe.")

        conn.execute("DELETE FROM admins WHERE usuario = ?", (usuario,))
        conn.commit()

        rows = conn.execute("SELECT usuario, creado, creado_por FROM admins ORDER BY creado").fetchall()
        lista = [{"usuario": ADMIN_USER, "dueno": True}] + [
            {"usuario": r["usuario"], "creado": r["creado"], "creadoPor": r["creado_por"]} for r in rows
        ]
        return json_response(lista, origin=request.headers.get("origin"))
    finally:
        conn.close()


@app.post("/api/clave")
async def cambiar_clave(data: ClaveChange, request: Request):
    current_user = get_user_from_request(request)

    if current_user == ADMIN_USER:
        raise HTTPException(400, "La clave del dueño se cambia en el .env del servidor.")

    conn = get_db()
    try:
        row = conn.execute("SELECT hash FROM admins WHERE usuario = ?", (current_user,)).fetchone()
        if not row or not verify_password(data.actual, row["hash"]):
            raise HTTPException(400, "Tu clave actual no es esa.")

        new_hash = hash_password(data.nueva)
        conn.execute("UPDATE admins SET hash = ? WHERE usuario = ?", (new_hash, current_user))
        conn.commit()

        # Nueva sesión porque cambió la huella
        token = create_session_token(current_user)
        cookie = f"ayo_sesion={token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age={int(SESSION_DURATION.total_seconds())}"

        return json_response({"ok": True}, set_cookie=cookie, origin=request.headers.get("origin"))
    finally:
        conn.close()


# --- PEDIDOS Y CLIENTES ---
@app.get("/api/pedidos")
async def listar_pedidos(request: Request):
    username = get_user_from_request(request)
    conn = get_db()
    try:
        rows = conn.execute("SELECT * FROM pedidos ORDER BY creado DESC").fetchall()
        pedidos = []
        for r in rows:
            p = dict(r)
            p["cliente"] = {
                "nombre": p.pop("cliente_nombre"),
                "telefono": p.pop("cliente_telefono"),
                "correo": p.pop("cliente_correo"),
                "ciudad": p.pop("cliente_ciudad"),
            }
            p["lineas"] = json.loads(p["lineas"])
            pedidos.append(p)
        return json_response(pedidos, origin=request.headers.get("origin"))
    finally:
        conn.close()


def mover_stock(conn: sqlite3.Connection, lineas: List[Dict], signo: int):
    """signo = +1 para descontar, -1 para devolver."""
    for l in lineas:
        conn.execute("""
            UPDATE productos
            SET stock = MAX(0, stock - ? * ?),
                disponible = CASE WHEN stock - ? * ? > 0 THEN 1 ELSE 0 END
            WHERE id = ? AND stock IS NOT NULL
        """, (signo, l["cant"], signo, l["cant"], l["id"]))


@app.post("/api/pedidos/{numero}")
async def actualizar_pedido(numero: int, data: PedidoEstadoIn, request: Request):
    username = get_user_from_request(request)
    estado = data.estado

    conn = get_db()
    try:
        row = conn.execute("SELECT * FROM pedidos WHERE numero = ?", (numero,)).fetchone()
        if not row:
            raise HTTPException(404, "Ese pedido no existe.")

        antes = row["estado"]
        if antes == estado:
            # Sin cambios, devolver actual
            p = dict(row)
            p["cliente"] = {"nombre": p.pop("cliente_nombre"), "telefono": p.pop("cliente_telefono"),
                            "correo": p.pop("cliente_correo"), "ciudad": p.pop("cliente_ciudad")}
            p["lineas"] = json.loads(p["lineas"])
            return json_response(p, origin=request.headers.get("origin"))

        # Mover stock
        lineas = json.loads(row["lineas"])
        DESCONTADO = {"confirmado", "enviado", "entregado"}
        signo = (1 if estado in DESCONTADO else 0) - (1 if antes in DESCONTADO else 0)
        if signo != 0:
            mover_stock(conn, lineas, signo)

        now = datetime.now().isoformat()
        conn.execute("UPDATE pedidos SET estado = ?, actualizado = ?, por = ? WHERE numero = ?",
                     (estado, now, username, numero))
        conn.commit()

        p = dict(row)
        p["estado"] = estado
        p["actualizado"] = now
        p["por"] = username
        p["cliente"] = {"nombre": p.pop("cliente_nombre"), "telefono": p.pop("cliente_telefono"),
                        "correo": p.pop("cliente_correo"), "ciudad": p.pop("cliente_ciudad")}
        p["lineas"] = lineas
        return json_response(p, origin=request.headers.get("origin"))
    finally:
        conn.close()


@app.get("/api/clientes")
async def listar_clientes(request: Request):
    username = get_user_from_request(request)
    conn = get_db()
    try:
        # Notas
        notas_map = {r["telefono"]: r["notas"] for r in conn.execute("SELECT telefono, notas FROM clientes_notas").fetchall()}

        # Agrupar por teléfono
        clientes_map = {}
        for p in conn.execute("SELECT * FROM pedidos ORDER BY creado").fetchall():
            tel = p["cliente_telefono"]
            c = clientes_map.get(tel, {
                "telefono": tel, "pedidos": 0, "total": 0.0, "notas": notas_map.get(tel, ""),
                "nombre": "", "ciudad": "", "correo": "", "ultimo": ""
            })
            c["nombre"] = p["cliente_nombre"]
            c["ciudad"] = p["cliente_ciudad"]
            c["correo"] = p["cliente_correo"] or c["correo"]
            c["ultimo"] = p["creado"]
            c["pedidos"] += 1
            if p["estado"] != "cancelado":
                c["total"] = round((c["total"] + p["total"]) * 100) / 100
            clientes_map[tel] = c

        clientes = sorted(clientes_map.values(), key=lambda x: x["ultimo"], reverse=True)
        return json_response(clientes, origin=request.headers.get("origin"))
    finally:
        conn.close()


@app.post("/api/clientes/{telefono}")
async def actualizar_notas_cliente(telefono: str, data: ClienteNotasIn, request: Request):
    username = get_user_from_request(request)

    # Verificar que existe
    conn = get_db()
    try:
        exists = conn.execute("SELECT 1 FROM pedidos WHERE cliente_telefono = ?", (telefono,)).fetchone()
        if not exists:
            raise HTTPException(404, "Ese cliente no existe.")

        conn.execute("""
            INSERT INTO clientes_notas (telefono, notas, actualizado)
            VALUES (?, ?, datetime('now'))
            ON CONFLICT(telefono) DO UPDATE SET notas = excluded.notas, actualizado = datetime('now')
        """, (telefono, data.notas.strip()))
        conn.commit()
        return json_response({"telefono": telefono, "notas": data.notas.strip()}, origin=request.headers.get("origin"))
    finally:
        conn.close()


# --- PRODUCTOS CRUD ---
@app.post("/api/imagenes")
async def subir_imagen(request: Request):
    username = get_user_from_request(request)

    # Aceptar tanto multipart (file=) como body raw (para compatibilidad con test original)
    content_type = request.headers.get("content-type", "")
    if "multipart" in content_type:
        form = await request.form()
        file = form.get("file")
        if not file or not hasattr(file, "read"):
            raise HTTPException(400, "Campo 'file' requerido")
        content = await file.read()
    else:
        content = await request.body()

    if len(content) > MAX_IMG_SIZE:
        raise HTTPException(413, "La foto pesa más de 2 MB.")

    try:
        filename = save_image(content, "foto")
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(400, "La imagen debe ser WebP o JPEG de 2 MB o menos")

    return json_response({"imagen": filename}, origin=request.headers.get("origin"))


def validate_fotos(imagenes: Optional[List[str]]) -> Optional[List[str]]:
    if imagenes is None:
        return None
    if not isinstance(imagenes, list) or len(imagenes) > 5:
        raise HTTPException(400, "Fotos inválidas: hasta 5, subidas desde el panel.")
    import re
    for n in imagenes:
        if not isinstance(n, str) or not re.match(r"^[\w-]+\.(webp|jpg)$", n):
            raise HTTPException(400, "Fotos inválidas: hasta 5, subidas desde el panel.")
        if not (IMG_DIR / n).exists():
            raise HTTPException(400, "Fotos inválidas: hasta 5, subidas desde el panel.")
    return list(dict.fromkeys(imagenes))  # dedup manteniendo orden


def validate_originales(originales: Optional[List[Optional[str]]], n: int) -> List[Optional[str]]:
    if not originales:  # None or empty list
        return [None] * n
    if not isinstance(originales, list) or len(originales) != n:
        raise HTTPException(400, "Originales inválidos.")
    return [validate_fotos([o])[0] if o else None for o in originales]


def validate_encuadres(encuadres: Optional[List[Optional[Dict]]], n: int) -> List[Optional[Dict]]:
    if not encuadres:  # None or empty list
        return [None] * n
    if not isinstance(encuadres, list) or len(encuadres) != n:
        raise HTTPException(400, "Encuadres inválidos.")
    result = []
    for e in encuadres:
        if e and isinstance(e, dict) and all(k in e for k in ("cx", "cy", "z")):
            if 0 <= e["cx"] <= 1 and 0 <= e["cy"] <= 1 and 1 <= e["z"] <= 4:
                result.append({"cx": e["cx"], "cy": e["cy"], "z": e["z"]})
            else:
                result.append(None)
        else:
            result.append(None)
    return result


@app.post("/api/productos")
async def crear_producto(producto: ProductoCreate, request: Request):
    username = get_user_from_request(request)

    # Validar categoría
    conn = get_db()
    try:
        if not conn.execute("SELECT 1 FROM categorias WHERE id = ?", (producto.categoria,)).fetchone():
            raise HTTPException(400, "Elige una categoría.")

        # ID
        pid = producto.id or f"prod-{int(time.time())}-{secrets.token_hex(3)}"
        if conn.execute("SELECT 1 FROM productos WHERE id = ?", (pid,)).fetchone():
            raise HTTPException(409, "El ID ya existe")

        imagenes = validate_fotos(producto.imagenes) or []
        originales = validate_originales(producto.originales, len(imagenes))
        encuadres = validate_encuadres(producto.encuadres, len(imagenes))

        conn.execute("""
            INSERT INTO productos (id, categoria_id, nombre, precio, disponible, stock, descripcion, detalles, imagenes, originales, encuadres, imagen)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            pid, producto.categoria, producto.nombre, producto.precio,
            1 if producto.disponible else 0, producto.stock,
            producto.descripcion, json.dumps(producto.detalles),
            json.dumps(imagenes), json.dumps(originales), json.dumps(encuadres),
            imagenes[0] if imagenes else None
        ))
        conn.commit()

        row = conn.execute("SELECT * FROM productos WHERE id = ?", (pid,)).fetchone()
        return json_response(row_to_product(row), origin=request.headers.get("origin"))
    finally:
        conn.close()


@app.post("/api/productos/{producto_id}")
async def actualizar_producto(producto_id: str, producto: ProductoUpdate, request: Request):
    username = get_user_from_request(request)

    conn = get_db()
    try:
        row = conn.execute("SELECT * FROM productos WHERE id = ?", (producto_id,)).fetchone()
        if not row:
            raise HTTPException(404, "No encontrado")

        # Validar categoría si viene
        if producto.categoria and not conn.execute("SELECT 1 FROM categorias WHERE id = ?", (producto.categoria,)).fetchone():
            raise HTTPException(400, "Elige una categoría.")

        imagenes_antes = json.loads(row["imagenes"] or "[]")

        # Procesar imágenes si vienen
        imagenes = validate_fotos(producto.imagenes)
        if imagenes is not None:
            originales = validate_originales(producto.originales, len(imagenes))
            encuadres = validate_encuadres(producto.encuadres, len(imagenes))
        else:
            imagenes = imagenes_antes
            originales = json.loads(row["originales"] or "[]")
            encuadres = json.loads(row["encuadres"] or "[]")

        disponible = 1 if (producto.disponible if producto.disponible is not None else bool(row["disponible"])) else 0
        stock = producto.stock if producto.stock is not None else row["stock"]

        conn.execute("""
            UPDATE productos SET
                categoria_id = COALESCE(?, categoria_id),
                nombre = COALESCE(?, nombre),
                precio = COALESCE(?, precio),
                disponible = ?,
                stock = ?,
                descripcion = COALESCE(?, descripcion),
                detalles = COALESCE(?, detalles),
                imagenes = ?,
                originales = ?,
                encuadres = ?,
                imagen = ?,
                actualizado = datetime('now')
            WHERE id = ?
        """, (
            producto.categoria, producto.nombre, producto.precio,
            disponible, stock,
            producto.descripcion, json.dumps(producto.detalles) if producto.detalles is not None else None,
            json.dumps(imagenes), json.dumps(originales), json.dumps(encuadres),
            imagenes[0] if imagenes else None,
            producto_id
        ))
        conn.commit()

        # Borrar fotos huérfanas
        if producto.imagenes is not None:
            row_new = conn.execute("SELECT * FROM productos WHERE id = ?", (producto_id,)).fetchone()
            imagenes_nuevas = json.loads(row_new["imagenes"] or "[]")
            huérfanas = [f for f in imagenes_antes if f not in imagenes_nuevas]
            delete_image_files(huérfanas)

        row_new = conn.execute("SELECT * FROM productos WHERE id = ?", (producto_id,)).fetchone()
        return json_response(row_to_product(row_new), origin=request.headers.get("origin"))
    finally:
        conn.close()


@app.delete("/api/productos/{producto_id}")
async def borrar_producto(producto_id: str, request: Request):
    username = get_user_from_request(request)

    conn = get_db()
    try:
        row = conn.execute("SELECT * FROM productos WHERE id = ?", (producto_id,)).fetchone()
        if not row:
            raise HTTPException(404, "No encontrado")

        imagenes = json.loads(row["imagenes"] or "[]")
        originales = json.loads(row["originales"] or "[]")
        todas = imagenes + [o for o in originales if o]

        conn.execute("DELETE FROM productos WHERE id = ?", (producto_id,))
        conn.commit()

        delete_image_files(todas)
        return json_response({"ok": True}, origin=request.headers.get("origin"))
    finally:
        conn.close()


# --- ESTADO (POST) ---
@app.post("/api/estado")
async def actualizar_estado(data: EstadoIn, request: Request):
    username = get_user_from_request(request)

    conn = get_db()
    try:
        conn.execute("UPDATE estado SET abierta = ?, actualizado = datetime('now') WHERE id = 1",
                     (1 if data.abierta else 0,))
        conn.commit()
        return json_response({"abierta": data.abierta, "actualizado": datetime.now().isoformat()}, origin=request.headers.get("origin"))
    finally:
        conn.close()


# ===================== HEALTH CHECK =====================
@app.get("/health")
@app.head("/health")
async def health():
    return {"status": "ok"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app.main:app", host="0.0.0.0", port=8080, reload=False)