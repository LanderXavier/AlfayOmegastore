import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { API } from './config'
import { CATEGORIAS, precio } from './productos'
import Icon from './Icon'
import './admin.css'

// Panel del dueño en #/admin. Los datos viven en el backend de debian-lander; la sesión es una cookie de ese dominio.
async function api(ruta, op = {}) {
  const r = await fetch(API + ruta, { credentials: 'include', cache: 'no-store', ...op })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(d.error || `El servidor respondió ${r.status}.`), { status: r.status })
  return d
}
const enviarJSON = (ruta, cuerpo) =>
  api(ruta, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) })

const SIN_RED = 'No pudimos conectar con el servidor de la tienda. Revisa tu internet o si el servidor está encendido.'
const mensaje = (e) => (e.status ? e.message : SIN_RED)
const catDe = (id) => CATEGORIAS.find((c) => c.id === id) || CATEGORIAS[0]
const imagenUrl = (p) => p.imagen && `${API}/api/imagen/${encodeURIComponent(p.imagen)}`
const cuando = (iso) => new Date(iso).toLocaleString('es-EC', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })

// El servidor (AMD E1 sin SSE4.2) no puede convertir imágenes: se hace aquí. Lado mayor 1600 px, calidad 0,82.
// Safari no codifica WebP desde canvas y devuelve PNG: ahí se usa JPEG, que el servidor también acepta.
async function comprimir(file) {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k)
  c.height = Math.round(bmp.height * k)
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
  const enc = (tipo) => new Promise((r) => c.toBlob(r, tipo, 0.82))
  let b = await enc('image/webp')
  if (!b || b.type !== 'image/webp') b = await enc('image/jpeg')
  if (!b || b.size > 2 * 1024 * 1024) throw new Error('No pudimos preparar esa foto. Prueba con otra.')
  return b
}

export default function Admin() {
  // 'cargando' | 'fuera' | 'dentro' | 'sin-servidor'
  const [sesion, setSesion] = useState('cargando')
  const [aviso, setAviso] = useState('')

  const revisar = useCallback(() => {
    api('/api/sesion').then(() => setSesion('dentro')).catch((e) => setSesion(e.status === 401 ? 'fuera' : 'sin-servidor'))
  }, [])

  useEffect(() => {
    const titulo = document.title
    document.title = 'Panel · Alfa y Omega'
    const robots = Object.assign(document.createElement('meta'), { name: 'robots', content: 'noindex' })
    document.head.append(robots)
    revisar()
    return () => { document.title = titulo; robots.remove() }
  }, [revisar])

  const salir = async () => {
    await enviarJSON('/api/logout', {}).catch(() => {})
    setAviso('')
    setSesion('fuera')
  }
  const vencida = useCallback(() => { setAviso('Tu sesión terminó. Vuelve a entrar.'); setSesion('fuera') }, [])

  if (sesion === 'cargando') return <div className="login" aria-busy="true" aria-label="Cargando el panel" />
  if (sesion === 'sin-servidor') return (
    <main className="login">
      <Marca />
      <div className="login__form">
        <h1>El panel no responde</h1>
        <p className="login__sub">{SIN_RED} La tienda sigue en línea para tus clientes.</p>
        <button className="btn btn--full" onClick={() => { setSesion('cargando'); revisar() }}>Probar de nuevo</button>
      </div>
      <Volver />
    </main>
  )
  if (sesion === 'fuera') return <Login aviso={aviso} onEntrar={() => { setAviso(''); setSesion('dentro') }} />
  return <Panel onSalir={salir} onVencida={vencida} />
}

const Marca = () => (
  <a href="#/" className="login__marca" aria-label="Alfa y Omega, Tienda Tecnológica, ir a la tienda">
    <img src="/logo-horizontal-negativo.svg" alt="" width="168" height="56" />
  </a>
)
const Volver = () => <a className="login__volver" href="#/"><Icon name="back" size={18} /> Volver a la tienda</a>

function Login({ aviso, onEntrar }) {
  const [usuario, setUsuario] = useState('')
  const [clave, setClave] = useState('')
  const [ver, setVer] = useState(false)
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)

  const entrar = async (e) => {
    e.preventDefault()
    if (!usuario.trim() || !clave) return setError('Escribe tu usuario y tu clave.')
    setError('')
    setEnviando(true)
    try {
      await enviarJSON('/api/login', { usuario: usuario.trim(), clave })
      onEntrar()
    } catch (err) {
      setError(mensaje(err))
      setEnviando(false) // el usuario se queda escrito; solo se reintenta la clave
    }
  }

  return (
    <main className="login">
      <Marca />
      <form className="login__form" onSubmit={entrar} noValidate>
        <h1>Entra al panel</h1>
        <p className="login__sub">Aquí abres o cierras la tienda y cargas tus productos.</p>
        {aviso && <p className="login__aviso">{aviso}</p>}
        <label className="campo campo--oscuro">
          <span className="campo__t">Usuario</span>
          <input value={usuario} onChange={(e) => setUsuario(e.target.value)} autoComplete="username"
            autoCapitalize="none" spellCheck={false} aria-invalid={!!error} />
        </label>
        <label className="campo campo--oscuro">
          <span className="campo__t">Clave</span>
          <span className="clave">
            <input type={ver ? 'text' : 'password'} value={clave} onChange={(e) => setClave(e.target.value)}
              autoComplete="current-password" aria-invalid={!!error} />
            <button type="button" className="clave__ver" onClick={() => setVer((v) => !v)}
              aria-label={ver ? 'Ocultar clave' : 'Mostrar clave'} aria-pressed={ver}>
              <Icon name={ver ? 'eyeOff' : 'eye'} size={20} />
            </button>
          </span>
        </label>
        <p className="login__error" role="alert">{error}</p>
        <button className="btn btn--full" disabled={enviando}>{enviando ? 'Entrando…' : 'Entrar'}</button>
      </form>
      <Volver />
    </main>
  )
}

function Panel({ onSalir, onVencida }) {
  const [productos, setProductos] = useState(null) // null = cargando
  const [errorLista, setErrorLista] = useState('')
  const [estado, setEstado] = useState(null) // null = cargando, false = error
  const [editando, setEditando] = useState(null) // null = cerrado, {} = nuevo
  const [busqueda, setBusqueda] = useState('')
  const [toast, setToast] = useState(null)
  const timer = useRef()

  const avisar = useCallback((texto, error = false) => {
    setToast({ texto, error })
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setToast(null), 3200)
  }, [])

  // Todo lo que escribe pasa por aquí: si la sesión venció, vuelve al login.
  const conSesion = useCallback(async (f) => {
    try { return await f() } catch (e) { if (e.status === 401) onVencida(); throw e }
  }, [onVencida])

  const cargar = useCallback(() => {
    api('/api/productos').then((d) => setProductos(d.productos)).catch((e) => setErrorLista(mensaje(e)))
    api('/api/estado').then(setEstado).catch(() => setEstado(false))
  }, [])
  useEffect(() => { cargar() }, [cargar])

  const cambiarEstado = async () => {
    const abierta = !estado.abierta
    try {
      setEstado(await conSesion(() => enviarJSON('/api/estado', { abierta })))
      avisar(abierta ? 'Listo: la tienda sale como abierta.' : 'Listo: la tienda sale como cerrada.')
    } catch (e) { if (e.status !== 401) avisar(mensaje(e), true) }
  }

  const alternar = async (p) => {
    const poner = (disponible) => setProductos((l) => l.map((x) => (x.id === p.id ? { ...x, disponible } : x)))
    poner(!p.disponible) // se ve al instante; si falla, se revierte
    try {
      await conSesion(() => enviarJSON(`/api/productos/${encodeURIComponent(p.id)}`, { disponible: !p.disponible }))
      avisar(`${p.nombre}: ${p.disponible ? 'agotado' : 'disponible'}.`)
    } catch (e) {
      poner(p.disponible)
      if (e.status !== 401) avisar(mensaje(e), true)
    }
  }

  const lista = useMemo(() => {
    const q = busqueda.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    return (productos || []).filter((p) => !q || p.nombre.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').includes(q))
  }, [productos, busqueda])

  return (
    <div className="adm">
      <header className="top">
        <div className="wrap top__inner">
          <a href="#/" className="top__logo" aria-label="Alfa y Omega, Tienda Tecnológica, ver la tienda">
            <img src="/logo-horizontal-negativo.svg" alt="" width="150" height="50" />
          </a>
          <a className="top__link" href="#/">Ver tienda</a>
          <button className="btn btn--ghost btn--sm" onClick={onSalir}><Icon name="out" size={18} /> Salir</button>
        </div>
      </header>

      <EstadoTienda estado={estado} onCambiar={cambiarEstado} />

      <main className="wrap adm-main">
        <section aria-labelledby="t-productos">
          <div className="adm-cabeza">
            <h2 id="t-productos">Productos {productos && <span className="adm-n">{productos.length}</span>}</h2>
            <button className="btn" onClick={() => setEditando({})}><Icon name="plus" /> Nuevo producto</button>
          </div>

          {productos?.length > 6 && (
            <label className="buscar adm-buscar">
              <Icon name="search" size={20} />
              <span className="buscar__t">Buscar</span>
              <input type="search" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="nombre del producto" />
            </label>
          )}

          {errorLista ? (
            <div className="vacio">
              <p><b>No pudimos traer los productos.</b> {errorLista}</p>
              <div className="vacio__acciones"><button className="btn" onClick={() => { setErrorLista(''); setProductos(null); cargar() }}>Probar de nuevo</button></div>
            </div>
          ) : !productos ? (
            <ul className="filas" aria-busy="true" aria-label="Cargando productos">
              {[0, 1, 2, 3].map((i) => <li key={i} className="fila fila--fantasma"><span /><span /></li>)}
            </ul>
          ) : productos.length === 0 ? (
            <div className="vacio">
              <p><b>Todavía no hay productos.</b> Agrega el primero y aparece en la tienda apenas lo guardes.</p>
              <div className="vacio__acciones"><button className="btn" onClick={() => setEditando({})}><Icon name="plus" /> Agregar producto</button></div>
            </div>
          ) : lista.length === 0 ? (
            <div className="vacio">
              <p><b>Nada coincide con «{busqueda.trim()}».</b></p>
              <div className="vacio__acciones"><button className="btn btn--line" onClick={() => setBusqueda('')}>Ver todos</button></div>
            </div>
          ) : (
            <ul className="filas">
              {lista.map((p) => (
                <li key={p.id} className={`fila${p.disponible ? '' : ' fila--agotado'}`}>
                  <div className="fila__foto">
                    {p.imagen ? <img src={imagenUrl(p)} alt="" width="64" height="64" loading="lazy" /> : <Icon name={catDe(p.categoria).icon} size={26} />}
                  </div>
                  <div className="fila__info">
                    <p className="fila__nombre">{p.nombre}</p>
                    <p className="fila__meta">{catDe(p.categoria).nombre} · <b>{precio(p.precio)}</b>{!p.disponible && <> · <span className="fila__agotado">Agotado</span></>}</p>
                  </div>
                  <label className="switch">
                    <input type="checkbox" role="switch" checked={p.disponible} onChange={() => alternar(p)} />
                    <span>Disponible</span>
                  </label>
                  <button className="btn btn--line btn--sm fila__editar" onClick={() => setEditando(p)} aria-label={`Editar ${p.nombre}`}>
                    <Icon name="edit" size={18} /><span>Editar</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>

      {editando && (
        <Editor
          key={editando.id || 'nuevo'}
          producto={editando}
          conSesion={conSesion}
          onCerrar={() => setEditando(null)}
          onGuardado={(p, nuevo) => {
            setProductos((l) => (nuevo ? [...l, p] : l.map((x) => (x.id === p.id ? p : x))))
            setEditando(null)
            avisar(nuevo ? `Agregado: ${p.nombre}.` : `Guardado: ${p.nombre}.`)
          }}
          onBorrado={(p) => {
            setProductos((l) => l.filter((x) => x.id !== p.id))
            setEditando(null)
            avisar(`Eliminado: ${p.nombre}.`)
          }}
        />
      )}

      <div className={`toast${toast ? ' toast--on' : ''}${toast?.error ? ' toast--error' : ''}`} role="status" aria-live="polite">
        {toast?.texto}
      </div>
    </div>
  )
}

function EstadoTienda({ estado, onCambiar }) {
  const [cambiando, setCambiando] = useState(false)
  const cambiar = async () => { setCambiando(true); await onCambiar(); setCambiando(false) }

  if (!estado) return (
    <section className="adm-estado" aria-busy={estado === null}>
      <div className="wrap">
        <h1>{estado === null ? 'Consultando la tienda…' : 'No pudimos leer si la tienda está abierta.'}</h1>
      </div>
    </section>
  )
  return (
    <section className={`adm-estado${estado.abierta ? ' adm-estado--abierta' : ''}`}>
      <div className="wrap adm-estado__grid">
        <div>
          <h1><span className="estado__dot" aria-hidden="true" />{estado.abierta ? 'La tienda está abierta' : 'La tienda está cerrada'}</h1>
          <p>
            {estado.abierta ? 'En la web sale «Abierto ahora».' : 'En la web sale «Cerrado ahora» y el carrito avisa que respondes al abrir.'}
            {estado.actualizado && <> Último cambio: {cuando(estado.actualizado)}</>}
          </p>
        </div>
        <button className={`btn${estado.abierta ? ' btn--ghost' : ''}`} onClick={cambiar} disabled={cambiando}>
          {cambiando ? 'Guardando…' : estado.abierta ? 'Cerrar la tienda' : 'Abrir la tienda'}
        </button>
      </div>
    </section>
  )
}

function Editor({ producto, conSesion, onCerrar, onGuardado, onBorrado }) {
  const ref = useRef(null)
  const nuevo = !producto.id
  const [f, setF] = useState(() => ({
    nombre: producto.nombre || '',
    categoria: producto.categoria || CATEGORIAS[0].id,
    precio: producto.precio != null ? String(producto.precio).replace('.', ',') : '',
    disponible: producto.disponible ?? true,
    descripcion: producto.descripcion || '',
    detalles: (producto.detalles || []).join('\n'),
  }))
  const [foto, setFoto] = useState(null)
  const [vista, setVista] = useState(imagenUrl(producto) || null)
  const [encima, setEncima] = useState(false)
  const [errores, setErrores] = useState({})
  const [ocupado, setOcupado] = useState('') // '' | 'guardando' | 'borrando'
  const [confirmar, setConfirmar] = useState(false)
  const campo = (k) => (e) => {
    setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
    setErrores((x) => (x[k] ? { ...x, [k]: undefined } : x)) // el error se va apenas lo corriges
  }

  useEffect(() => { ref.current.showModal() }, [])
  useEffect(() => () => { if (vista?.startsWith('blob:')) URL.revokeObjectURL(vista) }, [vista])

  const elegir = (file) => {
    if (!file) return
    if (!file.type.startsWith('image/')) return setErrores((x) => ({ ...x, foto: 'Ese archivo no es una imagen.' }))
    if (file.size > 15 * 1024 * 1024) return setErrores((x) => ({ ...x, foto: 'La foto pesa más de 15 MB. Prueba con otra.' }))
    setErrores((x) => ({ ...x, foto: undefined }))
    setFoto(file)
    setVista(URL.createObjectURL(file))
  }

  const guardar = async (e) => {
    e.preventDefault()
    const precioN = Number(f.precio.replace(/\s|\$/g, '').replace(',', '.'))
    const errs = {}
    if (!f.nombre.trim()) errs.nombre = 'Ponle un nombre.'
    if (!(precioN > 0)) errs.precio = 'Escribe un precio mayor que 0, por ejemplo 18 o 18,50.'
    setErrores(errs)
    if (Object.keys(errs).length) return
    setOcupado('guardando')
    try {
      const fd = new FormData()
      fd.set('nombre', f.nombre.trim())
      fd.set('categoria', f.categoria)
      fd.set('precio', String(precioN))
      fd.set('disponible', String(f.disponible))
      fd.set('descripcion', f.descripcion.trim())
      fd.set('detalles', JSON.stringify(f.detalles.split('\n').map((s) => s.trim()).filter(Boolean)))
      if (foto) fd.set('imagen', await comprimir(foto), 'foto')
      const p = await conSesion(() => api(nuevo ? '/api/productos' : `/api/productos/${encodeURIComponent(producto.id)}`, { method: 'POST', body: fd }))
      onGuardado(p, nuevo)
    } catch (err) {
      if (err.status !== 401) setErrores({ general: mensaje(err) })
      setOcupado('')
    }
  }

  const borrar = async () => {
    setOcupado('borrando')
    try {
      await conSesion(() => api(`/api/productos/${encodeURIComponent(producto.id)}`, { method: 'DELETE' }))
      onBorrado(producto)
    } catch (err) {
      if (err.status !== 401) setErrores({ general: mensaje(err) })
      setOcupado('')
      setConfirmar(false)
    }
  }

  return (
    <dialog ref={ref} className="editor" onClose={onCerrar} aria-labelledby="t-editor"
      onClick={(e) => e.target === ref.current && !ocupado && ref.current.close()}>
      <form onSubmit={guardar} noValidate>
        <div className="editor__cabeza">
          <h2 id="t-editor">{nuevo ? 'Nuevo producto' : 'Editar producto'}</h2>
          <button type="button" className="btn btn--icon btn--suave" onClick={() => ref.current.close()} aria-label="Cerrar sin guardar">
            <Icon name="x" size={20} />
          </button>
        </div>

        <div className="editor__cuerpo">
          <label className={`foto-campo${encima ? ' foto-campo--encima' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setEncima(true) }}
            onDragLeave={() => setEncima(false)}
            onDrop={(e) => { e.preventDefault(); setEncima(false); elegir(e.dataTransfer.files[0]) }}>
            <span className="foto-campo__vista">
              {vista ? <img src={vista} alt="" width="120" height="90" /> : <Icon name="image" size={30} />}
            </span>
            <span>
              <b>{vista ? 'Cambiar foto' : 'Agregar foto'}</b>
              <span className="campo__ayuda">Toca para elegir o arrastra aquí. La achicamos antes de subirla.</span>
            </span>
            <input type="file" accept="image/*" className="sr" onChange={(e) => elegir(e.target.files[0])} />
          </label>
          {errores.foto && <p className="campo__error" role="alert">{errores.foto}</p>}

          <label className="campo">
            <span className="campo__t">Nombre</span>
            <input value={f.nombre} onChange={campo('nombre')} maxLength={90} aria-invalid={!!errores.nombre}
              aria-describedby={errores.nombre ? 'e-nombre' : undefined} placeholder="Ej.: Cargador rápido USB-C 33 W" />
            {errores.nombre && <span id="e-nombre" className="campo__error">{errores.nombre}</span>}
          </label>

          <div className="dos">
            <label className="campo">
              <span className="campo__t">Categoría</span>
              <select value={f.categoria} onChange={campo('categoria')}>
                {CATEGORIAS.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </label>
            <label className="campo">
              <span className="campo__t">Precio</span>
              <span className="con-prefijo">
                <span aria-hidden="true">$</span>
                <input value={f.precio} onChange={campo('precio')} inputMode="decimal" placeholder="18,50"
                  aria-invalid={!!errores.precio} aria-describedby={errores.precio ? 'e-precio' : undefined} />
              </span>
              {errores.precio && <span id="e-precio" className="campo__error">{errores.precio}</span>}
            </label>
          </div>

          <label className="switch switch--campo">
            <input type="checkbox" role="switch" checked={f.disponible} onChange={campo('disponible')} />
            <span>Disponible para vender</span>
          </label>

          <label className="campo">
            <span className="campo__t">Descripción <span>(una o dos frases)</span></span>
            <textarea rows={3} value={f.descripcion} onChange={campo('descripcion')} maxLength={300}
              placeholder="Para qué sirve, dicho como se lo dirías a un cliente." />
          </label>

          <label className="campo">
            <span className="campo__t">Detalles <span>(uno por línea)</span></span>
            <textarea rows={4} value={f.detalles} onChange={campo('detalles')}
              placeholder={'Salida USB-C 33 W\nCable de 1 m incluido'} />
            <span className="campo__ayuda">Si no hay foto, el primero sale en grande en la tarjeta.</span>
          </label>

          {errores.general && <p className="aviso" role="alert">{errores.general}</p>}
        </div>

        <div className="editor__pie">
          {!nuevo && (confirmar ? (
            <div className="borrar" role="group" aria-label="Confirmar eliminación">
              <span>¿Eliminar para siempre?</span>
              <button type="button" className="btn btn--sm btn--peligro" onClick={borrar} disabled={!!ocupado}>
                {ocupado === 'borrando' ? 'Eliminando…' : 'Sí, eliminar'}
              </button>
              <button type="button" className="btn btn--sm btn--line" onClick={() => setConfirmar(false)} disabled={!!ocupado}>No</button>
            </div>
          ) : (
            <button type="button" className="btn btn--sm btn--texto-peligro" onClick={() => setConfirmar(true)} disabled={!!ocupado}>Eliminar</button>
          ))}
          {!confirmar && (
            <button className="btn editor__guardar" disabled={!!ocupado}>
              {ocupado === 'guardando' ? 'Guardando…' : nuevo ? 'Agregar producto' : 'Guardar cambios'}
            </button>
          )}
        </div>
      </form>
    </dialog>
  )
}
