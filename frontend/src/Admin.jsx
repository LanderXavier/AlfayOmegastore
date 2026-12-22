import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { API } from './config'
import { CATEGORIAS, precio } from './productos'
import Icon from './Icon'
import './admin.css'

// Panel del dueño en /admin. Los datos viven en el backend de debian-lander; la sesión es una cookie de ese dominio.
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
const catDe = (id, categorias = CATEGORIAS) => categorias.find((c) => c.id === id) || categorias[0] || { nombre: '', icon: 'box' }
const imagenUrl = (p) => p.imagen && `${API}/api/imagen/${encodeURIComponent(p.imagen)}`
const cuando = (iso) => new Date(iso).toLocaleString('es-EC', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })

// El servidor (AMD E1 sin SSE4.2) no puede convertir imágenes: se recorta y comprime aquí, en 4:3 como la tarjeta
// de la tienda. Lado mayor 1600 px, calidad 0,82. Safari no codifica WebP desde canvas: ahí se usa JPEG.
// cx, cy: centro del encuadre (0 a 1 de la foto); z: zoom (1 = la foto cubre el marco justo).
const encuadre = (iw, ih, z) => { const w = Math.min(iw, ih * 4 / 3) / z; return { w, h: w * 3 / 4 } }
async function recortar(bmp, { cx, cy, z }) {
  const { w, h } = encuadre(bmp.width, bmp.height, z)
  const c = document.createElement('canvas')
  c.width = Math.round(Math.min(1600, w))
  c.height = Math.round(c.width * 3 / 4)
  c.getContext('2d').drawImage(bmp, cx * bmp.width - w / 2, cy * bmp.height - h / 2, w, h, 0, 0, c.width, c.height)
  return codificar(c)
}
// La original (sin recortar, lado mayor 2400 px) se guarda para poder volver a acomodar la foto después.
async function reducir(bmp) {
  const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k)
  c.height = Math.round(bmp.height * k)
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
  return codificar(c)
}
async function codificar(c) {
  for (const q of [0.82, 0.6]) { // el servidor acepta hasta 2 MB
    const enc = (tipo) => new Promise((r) => c.toBlob(r, tipo, q))
    let b = await enc('image/webp')
    if (!b || b.type !== 'image/webp') b = await enc('image/jpeg')
    if (b && b.size <= 2 * 1024 * 1024) return b
  }
  throw new Error('No pudimos preparar esa foto. Prueba con otra.')
}
const urlFoto = (nombre) => `${API}/api/imagen/${encodeURIComponent(nombre)}`

export default function Admin({ seccion }) {
  // 'cargando' | 'fuera' | 'dentro' | 'sin-servidor'
  const [sesion, setSesion] = useState('cargando')
  const [yo, setYo] = useState(null) // { usuario, dueno }
  const [aviso, setAviso] = useState('')

  const revisar = useCallback(() => {
    api('/api/sesion')
      .then((d) => { setYo(d); setSesion('dentro') })
      .catch((e) => setSesion(e.status === 401 ? 'fuera' : 'sin-servidor'))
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
  if (sesion === 'fuera') return <Login aviso={aviso} onEntrar={() => { setAviso(''); revisar() }} />
  return <Panel seccion={seccion} yo={yo} onSalir={salir} onVencida={vencida} />
}

const Marca = () => (
  <a href="/" className="login__marca" aria-label="Alfa y Omega, Tienda Tecnológica, ir a la tienda">
    <img src="/logo-horizontal-negativo.svg" alt="" width="168" height="56" />
  </a>
)
const Volver = () => <a className="login__volver" href="/"><Icon name="back" size={18} /> Volver a la tienda</a>

function CampoClave({ etiqueta, valor, onCambio, autoComplete, oscuro, invalido, ayuda }) {
  const [ver, setVer] = useState(false)
  return (
    <label className={`campo${oscuro ? ' campo--oscuro' : ''}`}>
      <span className="campo__t">{etiqueta}</span>
      <span className="clave">
        <input type={ver ? 'text' : 'password'} value={valor} onChange={(e) => onCambio(e.target.value)}
          autoComplete={autoComplete} aria-invalid={invalido || undefined} />
        <button type="button" className="clave__ver" onClick={() => setVer((v) => !v)}
          aria-label={ver ? 'Ocultar clave' : 'Mostrar clave'} aria-pressed={ver}>
          <Icon name={ver ? 'eyeOff' : 'eye'} size={20} />
        </button>
      </span>
      {ayuda && <span className="campo__ayuda">{ayuda}</span>}
    </label>
  )
}

function Login({ aviso, onEntrar }) {
  const [usuario, setUsuario] = useState('')
  const [clave, setClave] = useState('')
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
        <CampoClave etiqueta="Clave" valor={clave} onCambio={setClave} autoComplete="current-password" oscuro invalido={!!error} />
        <p className="login__error" role="alert">{error}</p>
        <button className="btn btn--full" disabled={enviando}>{enviando ? 'Entrando…' : 'Entrar'}</button>
      </form>
      <Volver />
    </main>
  )
}

// Lo del día a día va en la barra de abajo (celular) y arriba del menú lateral (PC); los ajustes, aparte.
const PRINCIPALES = [['pedidos', 'Pedidos', 'cart'], ['clientes', 'Clientes', 'users'], ['productos', 'Productos', 'box']]
const AJUSTES = [['etiquetas', 'Etiquetas', 'tag'], ['datos', 'Datos de la tienda', 'store'], ['admins', 'Administradores', 'key']]
const hrefDe = (id) => (id === 'pedidos' ? '/admin' : `/admin/${id}`)
const Enlace = ({ id, nombre, icono, seccion }) => (
  <a href={hrefDe(id)} aria-current={seccion === id ? 'page' : undefined}><Icon name={icono} size={20} /><span>{nombre}</span></a>
)

function Panel({ seccion, yo, onSalir, onVencida }) {
  const [productos, setProductos] = useState(null) // null = cargando
  const [categorias, setCategorias] = useState(CATEGORIAS)
  const [errorLista, setErrorLista] = useState('')
  const [estado, setEstado] = useState(null) // null = cargando, false = error
  const [editando, setEditando] = useState(null) // null = cerrado, {} = nuevo
  const [busqueda, setBusqueda] = useState('')
  const [toast, setToast] = useState(null)
  const timer = useRef()

  // El editor ocupa una entrada del historial: el botón "atrás" del celular lo cierra en vez de salir del panel.
  const abrir = (p) => { history.pushState({ editor: true }, ''); setEditando(p) }
  const cerrar = useCallback(() => (history.state?.editor ? history.back() : setEditando(null)), [])
  useEffect(() => {
    const f = () => setEditando(null)
    window.addEventListener('popstate', f)
    return () => window.removeEventListener('popstate', f)
  }, [])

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
    api('/api/productos').then((d) => {
      if (Array.isArray(d.categorias) && d.categorias.some((c) => c?.id && c?.nombre)) setCategorias(d.categorias)
      setProductos(d.productos.filter((p) => p?.id && typeof p.nombre === 'string' && Number.isFinite(p.precio))) // uno dañado no debe tumbar el panel
    }).catch((e) => setErrorLista(mensaje(e)))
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
          <a href="/" className="top__logo" aria-label="Alfa y Omega, Tienda Tecnológica, ver la tienda">
            <img src="/logo-horizontal-negativo.svg" alt="" width="150" height="50" />
          </a>
          <EstadoTienda estado={estado} onCambiar={cambiarEstado} />
          <span className="top__yo solo-pc">{yo?.usuario}</span>
          <a className="top__link solo-pc" href="/">Ver tienda</a>
          <button className="btn btn--ghost btn--sm solo-pc" onClick={onSalir}><Icon name="out" size={18} /> Salir</button>
        </div>
      </header>

      <div className="adm-cuerpo">
      <nav className="adm-menu" aria-label="Secciones del panel">
        {PRINCIPALES.map(([id, nombre, icono]) => <Enlace key={id} id={id} nombre={nombre} icono={icono} seccion={seccion} />)}
        <p className="adm-menu__grupo">Ajustes</p>
        {AJUSTES.map(([id, nombre, icono]) => <Enlace key={id} id={id} nombre={nombre} icono={icono} seccion={seccion} />)}
      </nav>

      <main className="adm-main">
        {seccion === 'mas' ? <Mas yo={yo} onSalir={onSalir} />
          : seccion === 'etiquetas' ? <Etiquetas categorias={categorias} productos={productos} conSesion={conSesion} avisar={avisar} onCambio={setCategorias} />
          : seccion === 'datos' ? <DatosTienda conSesion={conSesion} avisar={avisar} />
          : seccion === 'admins' ? <Admins yo={yo} conSesion={conSesion} avisar={avisar} />
          : seccion === 'pedidos' ? <Pedidos conSesion={conSesion} avisar={avisar} onStock={cargar} />
          : seccion === 'clientes' ? <Clientes conSesion={conSesion} avisar={avisar} />
          : (
        <section aria-labelledby="t-productos">
          <div className="adm-cabeza">
            <h2 id="t-productos">Productos {productos && <span className="adm-n">{productos.length}</span>}</h2>
            <button className="btn" onClick={() => abrir({})}><Icon name="plus" /> Nuevo producto</button>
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
              <div className="vacio__acciones"><button className="btn" onClick={() => abrir({})}><Icon name="plus" /> Agregar producto</button></div>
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
                    {p.imagen ? <img src={imagenUrl(p)} alt="" width="64" height="64" loading="lazy" /> : <Icon name={catDe(p.categoria, categorias).icon} size={26} />}
                  </div>
                  <div className="fila__info">
                    <p className="fila__nombre">{p.nombre}</p>
                    <p className="fila__meta">{catDe(p.categoria, categorias).nombre} · <b>{precio(p.precio)}</b>{p.stock != null && <> · {p.stock} en stock</>}{!p.disponible && <> · <span className="fila__agotado">Agotado</span></>}</p>
                  </div>
                  <label className="switch">
                    <input type="checkbox" role="switch" checked={p.disponible} onChange={() => alternar(p)} />
                    <span>Disponible</span>
                  </label>
                  <button className="btn btn--line btn--sm fila__editar" onClick={() => abrir(p)} aria-label={`Editar ${p.nombre}`}>
                    <Icon name="edit" size={18} /><span>Editar</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
          )}
      </main>
      </div>

      {/* Celular: barra de app abajo, al alcance del pulgar. "Más" lleva a los ajustes y a salir. */}
      <nav className="adm-barra" aria-label="Secciones del panel">
        {PRINCIPALES.map(([id, nombre, icono]) => <Enlace key={id} id={id} nombre={nombre} icono={icono} seccion={seccion} />)}
        <Enlace id="mas" nombre="Más" icono="mas" seccion={['mas', ...AJUSTES.map(([id]) => id)].includes(seccion) ? 'mas' : seccion} />
      </nav>

      {editando && (
        <Editor
          key={editando.id || 'nuevo'}
          producto={editando}
          categorias={categorias}
          conSesion={conSesion}
          onCerrar={cerrar}
          onGuardado={(p, nuevo) => {
            setProductos((l) => (nuevo ? [...l, p] : l.map((x) => (x.id === p.id ? p : x))))
            cerrar()
            avisar(nuevo ? `Agregado: ${p.nombre}.` : `Guardado: ${p.nombre}.`)
          }}
          onBorrado={(p) => {
            setProductos((l) => l.filter((x) => x.id !== p.id))
            cerrar()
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

function Etiquetas({ categorias, productos, conSesion, avisar, onCambio }) {
  const [nueva, setNueva] = useState('')
  const [errorNuevo, setErrorNuevo] = useState('')
  const [editando, setEditando] = useState(null)
  const [nombreEdit, setNombreEdit] = useState('')
  const [errorEdit, setErrorEdit] = useState('')
  const [borrando, setBorrando] = useState(null)
  const [ocupado, setOcupado] = useState('')

  const agregar = async (e) => {
    e.preventDefault()
    setErrorNuevo('')
    if (!nueva.trim()) return setErrorNuevo('Escribe un nombre para la etiqueta.')
    setOcupado('agregar')
    try {
      const cat = await conSesion(() => enviarJSON('/api/categorias', { nombre: nueva.trim() }))
      onCambio((l) => [...l, cat])
      setNueva('')
      avisar(`Etiqueta agregada: ${cat.nombre}.`)
    } catch (err) { if (err.status !== 401) setErrorNuevo(mensaje(err)) }
    setOcupado('')
  }

  const empezarEdicion = (c) => { setEditando(c.id); setNombreEdit(c.nombre); setErrorEdit(''); setBorrando(null) }

  const renombrar = async (e, id) => {
    e.preventDefault()
    setErrorEdit('')
    if (!nombreEdit.trim()) return setErrorEdit('Escribe un nombre para la etiqueta.')
    setOcupado('editar')
    try {
      const cat = await conSesion(() => enviarJSON(`/api/categorias/${encodeURIComponent(id)}`, { nombre: nombreEdit.trim() }))
      onCambio((l) => l.map((x) => (x.id === id ? cat : x)))
      setEditando(null)
      avisar(`Etiqueta renombrada: ${cat.nombre}.`)
    } catch (err) { if (err.status !== 401) setErrorEdit(mensaje(err)) }
    setOcupado('')
  }

  const borrar = async (id) => {
    setOcupado('borrar')
    try {
      const cat = categorias.find((c) => c.id === id)
      await conSesion(() => api(`/api/categorias/${encodeURIComponent(id)}`, { method: 'DELETE' }))
      onCambio((l) => l.filter((c) => c.id !== id))
      avisar(`Etiqueta eliminada: ${cat?.nombre || id}.`)
    } catch (err) { if (err.status !== 401) avisar(mensaje(err), true) }
    setBorrando(null)
    setOcupado('')
  }

  return (
    <div className="ajustes">
      <section className="ajustes__grupo" aria-labelledby="t-etiquetas">
        <div className="ajustes__leyenda">
          <h2 id="t-etiquetas">Etiquetas del catálogo</h2>
          <span>Son los filtros de la tienda y la etiqueta de cada producto. Si renombras una, los productos que la usan se actualizan solos.</span>
        </div>
        <div className="ajustes__campos">
          {!categorias.length ? <p className="adm-cargando">Cargando…</p> : (
            <ul className="filas filas--admins">
              {categorias.map((c) => {
                const usados = productos ? productos.filter((p) => p.categoria === c.id).length : null
                return (
                  <li key={c.id} className="fila fila--admin fila--etiqueta">
                    {editando === c.id ? (
                      <form className="etiqueta-editar" onSubmit={(e) => renombrar(e, c.id)} noValidate>
                        <input value={nombreEdit} onChange={(e) => setNombreEdit(e.target.value)} maxLength={30}
                          aria-label={`Nuevo nombre para ${c.nombre}`} autoFocus />
                        <button className="btn btn--sm" disabled={!!ocupado}>{ocupado === 'editar' ? 'Guardando…' : 'Guardar'}</button>
                        <button type="button" className="btn btn--sm btn--line" onClick={() => setEditando(null)} disabled={!!ocupado}>Cancelar</button>
                        {errorEdit && <p className="campo__error" role="alert">{errorEdit}</p>}
                      </form>
                    ) : (
                      <>
                        <div className="fila__info">
                          <p className="fila__nombre">{c.nombre}</p>
                          <p className="fila__meta">{usados == null ? 'Contando productos…' : usados === 0 ? 'Sin productos' : `${usados} producto${usados === 1 ? '' : 's'}`}</p>
                        </div>
                        <div className="etiqueta-acciones">
                          <button type="button" className="btn btn--sm btn--line" onClick={() => empezarEdicion(c)} disabled={!!ocupado}>Renombrar</button>
                          {usados === 0 && (borrando === c.id ? (
                            <div className="borrar" role="group" aria-label={`Confirmar eliminar ${c.nombre}`}>
                              <button type="button" className="btn btn--sm btn--peligro" onClick={() => borrar(c.id)} disabled={!!ocupado}>{ocupado === 'borrar' ? 'Eliminando…' : 'Sí, eliminar'}</button>
                              <button type="button" className="btn btn--sm btn--line" onClick={() => setBorrando(null)} disabled={!!ocupado}>No</button>
                            </div>
                          ) : (
                            <button type="button" className="btn btn--sm btn--texto-peligro" onClick={() => setBorrando(c.id)} disabled={!!ocupado}>Eliminar</button>
                          ))}
                        </div>
                      </>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </section>

      <form className="ajustes__grupo" onSubmit={agregar} noValidate aria-labelledby="t-nueva-etiqueta">
        <div className="ajustes__leyenda">
          <h2 id="t-nueva-etiqueta">Agregar etiqueta</h2>
          <span>Aparece como filtro en la tienda y como opción al crear o editar productos.</span>
        </div>
        <div className="ajustes__campos">
          <label className="campo">
            <span className="campo__t">Nombre</span>
            <input value={nueva} onChange={(e) => setNueva(e.target.value)} maxLength={30} placeholder="Ej.: Cargadores GaN" />
          </label>
          {errorNuevo && <p className="aviso" role="alert">{errorNuevo}</p>}
          <button className="btn" disabled={!!ocupado}>{ocupado === 'agregar' ? 'Agregando…' : 'Agregar etiqueta'}</button>
        </div>
      </form>
    </div>
  )
}

function EstadoTienda({ estado, onCambiar }) {
  const [cambiando, setCambiando] = useState(false)
  const cambiar = async () => { setCambiando(true); await onCambiar(); setCambiando(false) }
  if (!estado) return <span className="adm-estado adm-estado--nada" aria-busy={estado === null}>{estado === null ? 'Consultando…' : 'Sin conexión'}</span>
  return (
    <label className={`switch adm-estado${estado.abierta ? ' adm-estado--abierta' : ''}`}
      title={estado.actualizado ? `Último cambio: ${cuando(estado.actualizado)}` : undefined}>
      <span className="adm-estado__txt">{cambiando ? 'Guardando…' : estado.abierta ? 'Tienda abierta' : 'Tienda cerrada'}</span>
      <input type="checkbox" role="switch" checked={estado.abierta} onChange={cambiar} disabled={cambiando}
        aria-label="Tienda abierta: en la web sale «Abierto ahora»" />
    </label>
  )
}

function Mas({ yo, onSalir }) {
  return (
    <section aria-labelledby="t-mas" className="mas">
      <h2 id="t-mas">Más</h2>
      <p className="adm-resumen">Entraste como <b>{yo?.usuario}</b>.</p>
      <ul className="mas__lista">
        {AJUSTES.map(([id, nombre, icono]) => (
          <li key={id}><a href={hrefDe(id)}><Icon name={icono} size={20} /> {nombre}</a></li>
        ))}
        <li><a href="/"><Icon name="back" size={20} /> Ver la tienda</a></li>
        <li><button onClick={onSalir}><Icon name="out" size={20} /> Salir</button></li>
      </ul>
    </section>
  )
}

function Editor({ producto, categorias, conSesion, onCerrar, onGuardado, onBorrado }) {
  const ref = useRef(null)
  const nuevo = !producto.id
  const [f, setF] = useState(() => ({
    nombre: producto.nombre || '',
    categoria: producto.categoria || categorias[0]?.id || '',
    precio: producto.precio != null ? String(producto.precio).replace('.', ',') : '',
    disponible: producto.disponible ?? true,
    stock: producto.stock != null ? String(producto.stock) : '',
    descripcion: producto.descripcion || '',
    detalles: (producto.detalles || []).join('\n'),
  }))
  // Fotos en orden (la primera es la portada): { nombre } ya en el servidor o { blob } recién recortada, ambas con url.
  // original/origBlob: la foto sin recortar; encuadre: { cx, cy, z } con que se recortó. Sirven para volver a acomodarla.
  const [fotos, setFotos] = useState(() => (producto.imagenes || (producto.imagen ? [producto.imagen] : []))
    .map((nombre, i) => ({ nombre, url: urlFoto(nombre), original: producto.originales?.[i] || null, encuadre: producto.encuadres?.[i] || null })))
  const [cola, setCola] = useState([]) // fotos que esperan acomodarse, de una en una: { fuente, inicial?, indice? }
  const [encima, setEncima] = useState(false)
  const [errores, setErrores] = useState({})
  const [ocupado, setOcupado] = useState('') // '' | 'guardando' | 'borrando'
  const [confirmar, setConfirmar] = useState(false)
  const campo = (k) => (e) => {
    setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
    setErrores((x) => (x[k] ? { ...x, [k]: undefined } : x)) // el error se va apenas lo corriges
  }

  useEffect(() => { ref.current.showModal() }, [])

  const libres = 5 - fotos.length - cola.length
  const elegir = (lista) => {
    const imgs = [...lista].filter((f) => f.type.startsWith('image/') && f.size <= 25 * 1024 * 1024)
    const err = imgs.length < lista.length ? 'Algún archivo no es una foto o pesa más de 25 MB: lo saltamos.'
      : imgs.length > libres ? `Caben 5 fotos por producto: tomamos las primeras ${libres}.` : undefined
    setErrores((x) => ({ ...x, foto: err }))
    setCola((c) => [...c, ...imgs.slice(0, Math.max(0, libres)).map((fuente) => ({ fuente }))])
  }
  // Volver a acomodar: desde la original si la hay; las fotos viejas sin original se acomodan dentro de lo que quedó.
  const acomodar = (k) => {
    const x = fotos[k]
    setCola((c) => [...c, { fuente: x.origBlob || urlFoto(x.original || x.nombre), inicial: x.original || x.origBlob ? x.encuadre : null, indice: k }])
  }
  const acomodada = (r) => {
    const { indice } = cola[0]
    setFotos((l) => (indice == null ? [...l, r] : l.map((x, i) => (i !== indice ? x : {
      ...x, nombre: undefined, blob: r.blob, url: r.url, encuadre: r.encuadre,
      original: x.original || (x.origBlob ? null : x.nombre), // una foto vieja sin original pasa a ser su propia original
    }))))
    setCola((c) => c.slice(1))
  }
  const quitar = (k) => setFotos((l) => { if (l[k].blob) URL.revokeObjectURL(l[k].url); return l.filter((_, i) => i !== k) })
  const portada = (k) => setFotos((l) => [l[k], ...l.filter((_, i) => i !== k)])

  const guardar = async (e) => {
    e.preventDefault()
    const precioN = Number(f.precio.replace(/\s|\$/g, '').replace(',', '.'))
    const errs = {}
    if (!f.nombre.trim()) errs.nombre = 'Ponle un nombre.'
    if (!(precioN > 0)) errs.precio = 'Escribe un precio mayor que 0, por ejemplo 18 o 18,50.'
    const stockN = f.stock.trim() === '' ? null : Number(f.stock)
    if (stockN !== null && !(Number.isInteger(stockN) && stockN >= 0)) errs.stock = 'Escribe un número entero, o déjalo vacío.'
    setErrores(errs)
    if (Object.keys(errs).length) return
    setOcupado('guardando')
    try {
      const subir = async (b) => (await conSesion(() => api('/api/imagenes', { method: 'POST', body: b }))).imagen
      const imagenes = [], originales = [], encuadres = []
      for (const x of fotos) { // de una en una: la conexión de casa del servidor es lenta
        imagenes.push(x.nombre || await subir(x.blob))
        originales.push(x.original || (x.origBlob ? await subir(x.origBlob) : null))
        encuadres.push(x.encuadre || null)
      }
      const p = await conSesion(() => enviarJSON(nuevo ? '/api/productos' : `/api/productos/${encodeURIComponent(producto.id)}`, {
        nombre: f.nombre.trim(), categoria: f.categoria, precio: precioN, disponible: f.disponible, stock: stockN, descripcion: f.descripcion.trim(),
        detalles: f.detalles.split('\n').map((s) => s.trim()).filter(Boolean), imagenes, originales, encuadres,
      }))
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
          <div className="fotos">
            <span className="campo__t">Fotos <span>({fotos.length} de 5 · la primera es la portada)</span></span>
            {fotos.length > 0 && (
              <ul className="fotos__lista">
                {fotos.map((x, k) => (
                  <li key={x.url} className="fotos__item">
                    <img src={x.url} alt={`Foto ${k + 1}`} width="160" height="120" />
                    <span className="fotos__acciones">
                      {k === 0 ? <span className="fotos__portada">Portada</span>
                        : <button type="button" className="fotos__accion" onClick={() => portada(k)}>Hacer portada</button>}
                      <button type="button" className="fotos__accion" onClick={() => acomodar(k)} disabled={cola.length > 0}>Acomodar</button>
                    </span>
                    <button type="button" className="fotos__quitar" onClick={() => quitar(k)} aria-label={`Quitar foto ${k + 1}`}><Icon name="x" size={16} /></button>
                  </li>
                ))}
              </ul>
            )}
            {libres > 0 && (
              <label className={`foto-campo${encima ? ' foto-campo--encima' : ''}`}
                onDragOver={(e) => { e.preventDefault(); setEncima(true) }}
                onDragLeave={() => setEncima(false)}
                onDrop={(e) => { e.preventDefault(); setEncima(false); elegir(e.dataTransfer.files) }}>
                <span className="foto-campo__vista"><Icon name="image" size={30} /></span>
                <span>
                  <b>{fotos.length ? 'Agregar más fotos' : 'Agregar fotos'}</b>
                  <span className="campo__ayuda">Hasta {libres} más. Toca para elegir o arrastra aquí; después las acomodas en el marco.</span>
                </span>
                <input type="file" accept="image/*" multiple className="sr" onChange={(e) => { elegir(e.target.files); e.target.value = '' }} />
              </label>
            )}
          </div>
          {errores.foto && <p className="campo__error" role="alert">{errores.foto}</p>}

          <label className="campo">
            <span className="campo__t">Nombre</span>
            <input value={f.nombre} onChange={campo('nombre')} maxLength={90} aria-invalid={!!errores.nombre}
              aria-describedby={errores.nombre ? 'e-nombre' : undefined} placeholder="Ej.: Cargador rápido USB-C 33 W" />
            {errores.nombre && <span id="e-nombre" className="campo__error">{errores.nombre}</span>}
          </label>

          <div className="dos">
            <label className="campo">
              <span className="campo__t">Etiqueta</span>
              <select value={f.categoria} onChange={campo('categoria')}>
                {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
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

          <div className="dos">
            <label className="campo">
              <span className="campo__t">Unidades en stock <span>(opcional)</span></span>
              <input value={f.stock} onChange={campo('stock')} inputMode="numeric" placeholder="Sin contar"
                aria-invalid={!!errores.stock} aria-describedby="e-stock" />
              <span id="e-stock" className={errores.stock ? 'campo__error' : 'campo__ayuda'}>{errores.stock || 'Baja sola al confirmar un pedido; en 0 sale agotado.'}</span>
            </label>
            <label className="switch switch--campo">
              <input type="checkbox" role="switch" checked={f.disponible} onChange={campo('disponible')} />
              <span>Disponible para vender</span>
            </label>
          </div>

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

        {cola[0] && (
          <Recortador key={cola.length} {...cola[0]} quedan={cola.length - 1}
            onListo={acomodada} onCancelar={() => setCola((c) => c.slice(1))} />
        )}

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

const GRUPOS_TIENDA = [
  ['Contacto', 'Aquí te escriben los clientes. El WhatsApp es donde llegan los pedidos.', [
    ['whatsapp', 'WhatsApp', { inputMode: 'tel', placeholder: '0991234567', autoComplete: 'tel' }],
    ['correo', 'Correo', { type: 'email', placeholder: 'ventas@alfayomegastore.com', autoComplete: 'email' }],
    ['instagram', 'Instagram (sin @)', { placeholder: 'alfayomega', autoCapitalize: 'none' }],
  ]],
  ['Portada', 'Lo primero que se ve al entrar a la tienda.', [
    ['titular', 'Titular', { maxLength: 80 }],
    ['bajada', 'Texto bajo el titular', { filas: 3, maxLength: 300 }],
  ]],
  ['Franja naranja', 'La promesa de la tienda, a mitad de página.', [
    ['promesa', 'Frase', { maxLength: 140 }],
    ['promesaNota', 'Nota', { filas: 2, maxLength: 200 }],
  ]],
  ['Final de la página', 'Encima del botón grande de WhatsApp.', [
    ['cierreTitulo', 'Título', { maxLength: 80 }],
    ['cierreTexto', 'Texto', { filas: 2, maxLength: 200 }],
  ]],
]

function DatosTienda({ conSesion, avisar }) {
  const [d, setD] = useState(null)
  const [errorCarga, setErrorCarga] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  useEffect(() => { api('/api/tienda').then(setD).catch((e) => setErrorCarga(mensaje(e))) }, [])

  const guardar = async (e) => {
    e.preventDefault()
    setError('')
    setGuardando(true)
    try {
      setD(await conSesion(() => enviarJSON('/api/tienda', d)))
      avisar('Listo: la tienda ya muestra estos datos.')
    } catch (err) { if (err.status !== 401) setError(mensaje(err)) }
    setGuardando(false)
  }

  if (errorCarga) return <div className="vacio"><p><b>No pudimos traer los datos.</b> {errorCarga}</p></div>
  if (!d) return <p className="adm-cargando" aria-busy="true">Cargando los datos de la tienda…</p>
  return (
    <form className="ajustes" onSubmit={guardar} noValidate>
      <h2 className="sr">Datos de la tienda</h2>
      {GRUPOS_TIENDA.map(([grupo, ayuda, campos]) => (
        <fieldset key={grupo} className="ajustes__grupo">
          <legend><b>{grupo}</b><span>{ayuda}</span></legend>
          <div className="ajustes__campos">
            {campos.map(([k, etiqueta, { filas, ...props }]) => (
              <label key={k} className="campo">
                <span className="campo__t">{etiqueta}</span>
                {filas
                  ? <textarea rows={filas} value={d[k]} onChange={(e) => setD({ ...d, [k]: e.target.value })} {...props} />
                  : <input value={d[k]} onChange={(e) => setD({ ...d, [k]: e.target.value })} {...props} />}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <div className="ajustes__pie">
        {error && <p className="aviso" role="alert">{error}</p>}
        <button className="btn" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar datos'}</button>
      </div>
    </form>
  )
}

function Admins({ yo, conSesion, avisar }) {
  const [lista, setLista] = useState(null)
  const [errorCarga, setErrorCarga] = useState('')
  const [borrando, setBorrando] = useState(null)
  const [nuevo, setNuevo] = useState({ usuario: '', clave: '' })
  const [errorNuevo, setErrorNuevo] = useState('')
  const [claves, setClaves] = useState({ actual: '', nueva: '' })
  const [errorClave, setErrorClave] = useState('')
  const [ocupado, setOcupado] = useState('')

  useEffect(() => { conSesion(() => api('/api/admins')).then(setLista).catch((e) => setErrorCarga(mensaje(e))) }, [conSesion])

  const agregar = async (e) => {
    e.preventDefault()
    setErrorNuevo('')
    if (!nuevo.usuario.trim() || nuevo.clave.length < 5) return setErrorNuevo('Escribe un usuario y una clave de al menos 5 caracteres.')
    setOcupado('agregar')
    try {
      setLista(await conSesion(() => enviarJSON('/api/admins', { usuario: nuevo.usuario.trim(), clave: nuevo.clave })))
      avisar(`Listo: ${nuevo.usuario.trim()} ya puede entrar.`)
      setNuevo({ usuario: '', clave: '' })
    } catch (err) { if (err.status !== 401) setErrorNuevo(mensaje(err)) }
    setOcupado('')
  }
  const borrar = async (usuario) => {
    setOcupado('borrar')
    try {
      setLista(await conSesion(() => api(`/api/admins/${encodeURIComponent(usuario)}`, { method: 'DELETE' })))
      avisar(`${usuario} ya no puede entrar.`)
    } catch (err) { if (err.status !== 401) avisar(mensaje(err), true) }
    setBorrando(null)
    setOcupado('')
  }
  const cambiarClave = async (e) => {
    e.preventDefault()
    setErrorClave('')
    if (claves.nueva.length < 5) return setErrorClave('La clave nueva debe tener al menos 5 caracteres.')
    setOcupado('clave')
    try {
      await conSesion(() => enviarJSON('/api/clave', claves))
      avisar('Listo: tu clave cambió.')
      setClaves({ actual: '', nueva: '' })
    } catch (err) { if (err.status !== 401) setErrorClave(mensaje(err)) }
    setOcupado('')
  }

  return (
    <div className="ajustes">
      <section className="ajustes__grupo" aria-labelledby="t-admins">
        <div className="ajustes__leyenda"><h2 id="t-admins">Quién puede entrar</h2><span>Todos pueden hacer lo mismo en el panel. El dueño no se puede borrar.</span></div>
        <div className="ajustes__campos">
          {errorCarga ? <p className="aviso">{errorCarga}</p> : !lista ? <p className="adm-cargando" aria-busy="true">Cargando…</p> : (
            <ul className="filas filas--admins">
              {lista.map((a) => (
                <li key={a.usuario} className="fila fila--admin">
                  <div className="fila__info">
                    <p className="fila__nombre">{a.usuario}{a.usuario === yo?.usuario && <span className="fila__tu"> (tú)</span>}</p>
                    <p className="fila__meta">{a.dueno ? 'Dueño · su clave se cambia en el servidor' : `Agregado por ${a.creadoPor} el ${new Date(a.creado).toLocaleDateString('es-EC', { day: 'numeric', month: 'long', year: 'numeric' })}`}</p>
                  </div>
                  {!a.dueno && a.usuario !== yo?.usuario && (borrando === a.usuario ? (
                    <div className="borrar" role="group" aria-label={`Confirmar quitar a ${a.usuario}`}>
                      <button className="btn btn--sm btn--peligro" onClick={() => borrar(a.usuario)} disabled={!!ocupado}>{ocupado === 'borrar' ? 'Quitando…' : 'Sí, quitar'}</button>
                      <button className="btn btn--sm btn--line" onClick={() => setBorrando(null)} disabled={!!ocupado}>No</button>
                    </div>
                  ) : (
                    <button className="btn btn--sm btn--texto-peligro" onClick={() => setBorrando(a.usuario)}>Quitar</button>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <form className="ajustes__grupo" onSubmit={agregar} noValidate aria-labelledby="t-nuevo-admin">
        <div className="ajustes__leyenda"><h2 id="t-nuevo-admin">Agregar administrador</h2><span>Pásale la clave en persona. Después puede cambiarla desde aquí.</span></div>
        <div className="ajustes__campos">
          <label className="campo">
            <span className="campo__t">Usuario</span>
            <input value={nuevo.usuario} onChange={(e) => setNuevo({ ...nuevo, usuario: e.target.value })} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="ana" />
          </label>
          <CampoClave etiqueta="Clave" valor={nuevo.clave} onCambio={(clave) => setNuevo({ ...nuevo, clave })} autoComplete="new-password" ayuda="Al menos 5 caracteres." />
          {errorNuevo && <p className="aviso" role="alert">{errorNuevo}</p>}
          <button className="btn" disabled={!!ocupado}>{ocupado === 'agregar' ? 'Agregando…' : 'Agregar administrador'}</button>
        </div>
      </form>

      {yo && !yo.dueno && (
        <form className="ajustes__grupo" onSubmit={cambiarClave} noValidate aria-labelledby="t-clave">
          <div className="ajustes__leyenda"><h2 id="t-clave">Cambiar mi clave</h2><span>Tus otras sesiones se cierran al cambiarla.</span></div>
          <div className="ajustes__campos">
            <CampoClave etiqueta="Clave actual" valor={claves.actual} onCambio={(actual) => setClaves({ ...claves, actual })} autoComplete="current-password" />
            <CampoClave etiqueta="Clave nueva" valor={claves.nueva} onCambio={(nueva) => setClaves({ ...claves, nueva })} autoComplete="new-password" ayuda="Al menos 5 caracteres." />
            {errorClave && <p className="aviso" role="alert">{errorClave}</p>}
            <button className="btn" disabled={!!ocupado}>{ocupado === 'clave' ? 'Guardando…' : 'Cambiar clave'}</button>
          </div>
        </form>
      )}
    </div>
  )
}

// --- Pedidos (ERP): llegan del carrito de la tienda; el stock se mueve al confirmar o cancelar (en el servidor). ---
const ESTADOS = { nuevo: 'Nuevo', confirmado: 'Confirmado', enviado: 'Enviado', entregado: 'Entregado', cancelado: 'Cancelado' }
const FILTROS = [
  ['abiertos', 'Por atender', (p) => p.estado === 'nuevo' || p.estado === 'confirmado'],
  ['enviado', 'Enviados', (p) => p.estado === 'enviado'],
  ['cerrados', 'Entregados y cancelados', (p) => p.estado === 'entregado' || p.estado === 'cancelado'],
  ['todos', 'Todos', () => true],
]
const fecha = (iso) => new Date(iso).toLocaleString('es-EC', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const waCliente = (tel, texto = '') => `https://wa.me/593${tel.slice(1)}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`

function useLista(ruta, conSesion) {
  const [lista, setLista] = useState(null)
  const [error, setError] = useState('')
  const cargar = useCallback(() => {
    conSesion(() => api(ruta)).then((d) => { setError(''); setLista(d) }).catch((e) => { if (e.status !== 401) setError(mensaje(e)) })
  }, [ruta, conSesion])
  useEffect(() => { cargar() }, [cargar])
  return [lista, setLista, error, cargar]
}

function Pedidos({ conSesion, avisar, onStock }) {
  const [lista, setLista, error, cargar] = useLista('/api/pedidos', conSesion)
  const [filtro, setFiltro] = useState('abiertos')

  const cambiar = async (p, estado) => {
    try {
      const n = await conSesion(() => enviarJSON(`/api/pedidos/${p.numero}`, { estado }))
      setLista((l) => l.map((x) => (x.numero === n.numero ? n : x)))
      avisar(`Pedido #${p.numero}: ${ESTADOS[estado].toLowerCase()}.`)
      onStock() // el stock y "disponible" pudieron cambiar
    } catch (e) { if (e.status !== 401) avisar(mensaje(e), true) }
  }

  const [mes] = useState(() => new Date().toISOString().slice(0, 7))
  const delMes = (lista || []).filter((p) => p.creado.startsWith(mes) && p.estado !== 'cancelado')
  const [, , cumple] = FILTROS.find(([id]) => id === filtro)
  const visibles = (lista || []).filter(cumple)

  return (
    <section aria-labelledby="t-pedidos">
      <div className="adm-cabeza">
        <h2 id="t-pedidos">Pedidos</h2>
        <button className="btn btn--line" onClick={cargar}>Actualizar</button>
      </div>
      {lista && <p className="adm-resumen">Este mes: <b>{precio(delMes.reduce((s, p) => s + p.total, 0))}</b> en {delMes.length} {delMes.length === 1 ? 'pedido' : 'pedidos'} · <b>{lista.filter(FILTROS[0][2]).length}</b> por atender</p>}

      <div className="adm-filtros" role="group" aria-label="Filtrar pedidos">
        {FILTROS.map(([id, nombre]) => <button key={id} aria-pressed={filtro === id} onClick={() => setFiltro(id)}>{nombre}</button>)}
      </div>

      {error ? (
        <div className="vacio"><p><b>No pudimos traer los pedidos.</b> {error}</p><div className="vacio__acciones"><button className="btn" onClick={cargar}>Probar de nuevo</button></div></div>
      ) : !lista ? <p className="adm-cargando" aria-busy="true">Cargando pedidos…</p>
        : !visibles.length ? (
          <div className="vacio"><p><b>{lista.length ? 'Nada en esta lista.' : 'Todavía no llegan pedidos.'}</b> {!lista.length && 'Cuando alguien envíe su carrito desde la tienda, aparece aquí.'}</p></div>
        ) : (
          <ul className="filas">
            {visibles.map((p) => (
              <li key={p.numero} className={`fila fila--pedido fila--${p.estado}`}>
                <div className="fila__info">
                  <p className="fila__nombre">#{p.numero} · {p.cliente.nombre}</p>
                  <p className="fila__meta">{fecha(p.creado)} · {p.cliente.ciudad} · <b>{precio(p.total)}</b></p>
                  <details className="fila__detalle">
                    <summary>{p.lineas.reduce((s, l) => s + l.cant, 0)} {p.lineas.length === 1 && p.lineas[0].cant === 1 ? 'producto' : 'productos'}</summary>
                    <ul>{p.lineas.map((l) => <li key={l.id}>{l.cant} × {l.nombre} · {precio(l.precio * l.cant)}</li>)}</ul>
                    {p.cliente.correo && <p className="fila__meta"><a href={`mailto:${p.cliente.correo}`}>{p.cliente.correo}</a></p>}
                    {p.por && <p className="fila__meta">Último cambio de {p.por}, {fecha(p.actualizado)}</p>}
                  </details>
                </div>
                <a className="btn btn--line btn--sm" href={waCliente(p.cliente.telefono, `¡Hola ${p.cliente.nombre}! Te escribimos de Alfa y Omega por tu pedido #${p.numero}.`)} target="_blank" rel="noopener">
                  <Icon name="chat" size={18} /> {p.cliente.telefono}
                </a>
                <label className="campo fila__estado">
                  <span className="sr">Estado del pedido #{p.numero}</span>
                  <select value={p.estado} onChange={(e) => cambiar(p, e.target.value)}>
                    {Object.entries(ESTADOS).map(([id, n]) => <option key={id} value={id}>{n}</option>)}
                  </select>
                </label>
              </li>
            ))}
          </ul>
        )}
    </section>
  )
}

// --- Clientes (CRM): salen de los pedidos, agrupados por WhatsApp. Las notas son lo único que se escribe. ---
function Clientes({ conSesion, avisar }) {
  const [lista, setLista, error, cargar] = useLista('/api/clientes', conSesion)
  const [busqueda, setBusqueda] = useState('')
  const q = busqueda.trim().toLowerCase()
  const visibles = (lista || []).filter((c) => !q || `${c.nombre} ${c.telefono} ${c.correo} ${c.ciudad}`.toLowerCase().includes(q))

  const guardarNota = async (c, notas) => {
    try {
      await conSesion(() => enviarJSON(`/api/clientes/${encodeURIComponent(c.telefono)}`, { notas }))
      setLista((l) => l.map((x) => (x.telefono === c.telefono ? { ...x, notas: notas.trim() } : x)))
      avisar(`Nota guardada: ${c.nombre}.`)
    } catch (e) { if (e.status !== 401) avisar(mensaje(e), true) }
  }

  return (
    <section aria-labelledby="t-clientes">
      <div className="adm-cabeza">
        <h2 id="t-clientes">Clientes {lista && <span className="adm-n">{lista.length}</span>}</h2>
      </div>
      {lista?.length > 6 && (
        <label className="buscar adm-buscar">
          <Icon name="search" size={20} />
          <span className="buscar__t">Buscar</span>
          <input type="search" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="nombre, WhatsApp o ciudad" />
        </label>
      )}
      {error ? (
        <div className="vacio"><p><b>No pudimos traer los clientes.</b> {error}</p><div className="vacio__acciones"><button className="btn" onClick={cargar}>Probar de nuevo</button></div></div>
      ) : !lista ? <p className="adm-cargando" aria-busy="true">Cargando clientes…</p>
        : !visibles.length ? <div className="vacio"><p><b>{lista.length ? `Nadie coincide con «${busqueda.trim()}».` : 'Todavía no hay clientes.'}</b> {!lista.length && 'Cada persona que hace un pedido en la tienda queda aquí, con su historial.'}</p></div>
        : (
          <ul className="filas">
            {visibles.map((c) => (
              <li key={c.telefono} className="cliente">
                <details>
                  <summary>
                    <span className="cliente__nombre">{c.nombre}</span>
                    <b className="cliente__total">{precio(c.total)}</b>
                  </summary>
                  <div className="cliente__mas">
                    <p className="fila__meta">{c.ciudad} · {c.pedidos} {c.pedidos === 1 ? 'pedido' : 'pedidos'} · último {fecha(c.ultimo)}{c.correo && <> · <a href={`mailto:${c.correo}`}>{c.correo}</a></>}</p>
                    <a className="btn btn--line btn--sm" href={waCliente(c.telefono)} target="_blank" rel="noopener"><Icon name="chat" size={18} /> {c.telefono}</a>
                    <NotaCliente cliente={c} onGuardar={guardarNota} />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
    </section>
  )
}

function NotaCliente({ cliente, onGuardar }) {
  const [notas, setNotas] = useState(cliente.notas)
  const [guardando, setGuardando] = useState(false)
  const guardar = async (e) => { e.preventDefault(); setGuardando(true); await onGuardar(cliente, notas); setGuardando(false) }
  return (
    <form className="nota-cliente" onSubmit={guardar}>
      <label className="campo">
        <span className="campo__t">Nota</span>
        <textarea rows={3} maxLength={1000} value={notas} onChange={(e) => setNotas(e.target.value)} placeholder="Ej.: prefiere Servientrega, paga por transferencia" />
      </label>
      <button className="btn btn--sm" disabled={guardando || notas.trim() === cliente.notas}>{guardando ? 'Guardando…' : 'Guardar nota'}</button>
    </form>
)
}

// Recortador estilo foto de perfil: el marco es la tarjeta de la tienda (4:3). Se arrastra la foto, se acerca con el
// control o pellizcando, y la cuadrícula de tercios ayuda a centrar. Teclado: flechas mueven, + y - acercan.
function Recortador({ fuente, inicial, indice, quedan, onListo, onCancelar }) {
  const [img, setImg] = useState(null) // { bmp, url }
  const [error, setError] = useState('')
  const [pos, setPos] = useState(inicial || { cx: 0.5, cy: 0.5, z: 1 })
  const [ocupado, setOcupado] = useState(false)
  const marco = useRef(null)
  const dedos = useRef(new Map())
  const pellizco = useRef(null)

  useEffect(() => {
    let url
    ;(async () => {
      // fuente: un archivo recién elegido o la url de una foto ya subida (no-cache: la copia guardada puede no tener CORS)
      const blob = typeof fuente === 'string' ? await (await fetch(fuente, { cache: 'no-cache' })).blob() : fuente
      const bmp = await createImageBitmap(blob)
      url = URL.createObjectURL(blob)
      setImg({ bmp, url })
    })().catch(() => setError('No pudimos abrir esa foto. Prueba con otra (JPG, PNG o WebP).'))
    return () => url && URL.revokeObjectURL(url)
  }, [fuente])

  // Mantiene la foto cubriendo el marco: nunca queda un borde vacío.
  const ajustar = useCallback((p) => {
    const z = Math.min(4, Math.max(1, p.z))
    if (!img) return { ...p, z }
    const { w, h } = encuadre(img.bmp.width, img.bmp.height, z)
    const mx = w / img.bmp.width / 2, my = h / img.bmp.height / 2
    return { z, cx: Math.min(1 - mx, Math.max(mx, p.cx)), cy: Math.min(1 - my, Math.max(my, p.cy)) }
  }, [img])
  const mover = (dx, dy) => setPos((p) => { // dx, dy en píxeles de pantalla
    const ancho = marco.current.clientWidth * tam(p.z).w / 100
    return ajustar({ ...p, cx: p.cx - dx / ancho, cy: p.cy - dy / (ancho * img.bmp.height / img.bmp.width) })
  })
  // Tamaño de la foto en % del marco, para dibujarla sin medir nada.
  const tam = (z) => {
    const { w } = encuadre(img.bmp.width, img.bmp.height, z)
    return { w: (img.bmp.width / w) * 100, h: (img.bmp.height / (w * 3 / 4)) * 100 }
  }

  const abajo = (e) => { e.currentTarget.setPointerCapture(e.pointerId); dedos.current.set(e.pointerId, e) }
  const arrastre = (e) => {
    const antes = dedos.current.get(e.pointerId)
    if (!antes) return
    dedos.current.set(e.pointerId, e)
    if (dedos.current.size === 2) {
      const [a, b] = [...dedos.current.values()]
      const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
      if (pellizco.current) setPos((p) => ajustar({ ...p, z: p.z * d / pellizco.current }))
      pellizco.current = d
    } else mover(e.clientX - antes.clientX, e.clientY - antes.clientY)
  }
  const arriba = (e) => { dedos.current.delete(e.pointerId); pellizco.current = null }
  const tecla = (e) => {
    const paso = { ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[e.key]
    if (paso) { e.preventDefault(); mover(...paso) }
    if (e.key === '+' || e.key === '=') setPos((p) => ajustar({ ...p, z: p.z + 0.1 }))
    if (e.key === '-') setPos((p) => ajustar({ ...p, z: p.z - 0.1 }))
  }
  const listo = async () => {
    setOcupado(true)
    try {
      const blob = await recortar(img.bmp, pos)
      const origBlob = typeof fuente === 'string' || indice != null ? undefined : await reducir(img.bmp)
      onListo({ blob, url: URL.createObjectURL(blob), encuadre: pos, ...(origBlob && { origBlob }) })
    } catch (err) { setError(err.message); setOcupado(false) }
  }

  const t = img && tam(pos.z)
  return (
    <div className="recorte" role="group" aria-labelledby="t-recorte">
      <div className="recorte__cabeza">
        <h3 id="t-recorte">Acomoda la foto</h3>
        <p>Así se verá en la tienda. Arrástrala para moverla{quedan > 0 ? ` · ${quedan === 1 ? 'falta 1' : `faltan ${quedan}`} más` : ''}.</p>
      </div>
      {error ? <p className="aviso" role="alert">{error}</p> : (
        <div ref={marco} className="recorte__marco" tabIndex={0} onKeyDown={tecla} aria-label="Encuadre de la foto: usa las flechas para moverla"
          onPointerDown={abajo} onPointerMove={arrastre} onPointerUp={arriba} onPointerCancel={arriba}
          onWheel={(e) => setPos((p) => ajustar({ ...p, z: p.z * (e.deltaY < 0 ? 1.08 : 1 / 1.08) }))}>
          {img && <img src={img.url} alt="" draggable={false}
            style={{ width: `${t.w}%`, height: `${t.h}%`, left: `${50 - pos.cx * t.w}%`, top: `${50 - pos.cy * t.h}%` }} />}
          <span className="recorte__guias" aria-hidden="true" />
        </div>
      )}
      <div className="recorte__controles">
        <button type="button" className="btn btn--icon btn--suave" onClick={() => setPos((p) => ajustar({ ...p, z: p.z - 0.25 }))} aria-label="Alejar" disabled={!img}>
          <Icon name="minus" size={18} />
        </button>
        <input type="range" min="1" max="4" step="0.01" value={pos.z} aria-label="Zoom" disabled={!img}
          onChange={(e) => setPos((p) => ajustar({ ...p, z: Number(e.target.value) }))} />
        <button type="button" className="btn btn--icon btn--suave" onClick={() => setPos((p) => ajustar({ ...p, z: p.z + 0.25 }))} aria-label="Acercar" disabled={!img}>
          <Icon name="plus" size={18} />
        </button>
        <button type="button" className="btn btn--sm btn--line" onClick={() => setPos((p) => ajustar({ ...p, cx: 0.5, cy: 0.5 }))} disabled={!img}>Centrar</button>
      </div>
      <div className="recorte__pie">
        <button type="button" className="btn btn--line" onClick={onCancelar} disabled={ocupado}>{error ? 'Seguir' : indice != null ? 'Cancelar' : 'No usar esta'}</button>
        {!error && <button type="button" className="btn" onClick={listo} disabled={!img || ocupado}>{ocupado ? 'Preparando…' : 'Usar foto'}</button>}
      </div>
    </div>
  )
}
