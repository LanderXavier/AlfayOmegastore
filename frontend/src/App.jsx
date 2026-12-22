import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { API, waLink } from './config'
import { useTienda } from './useTienda'
import { ponerSeo, tiendaLd, productoLd } from './seo'
import { useEstado, TEXTO_ESTADO } from './useEstado'
import { useCarrito } from './useCarrito'
import { CATEGORIAS, precio } from './productos'
import { useCatalogo } from './useCatalogo'
import { mensajePedido } from './pedido'
import Icon from './Icon'

const catDe = (categorias, id) => categorias.find((c) => c.id === id) || categorias[0] || CATEGORIAS[0]
// El panel se descarga solo al entrar a /admin: no pesa en la tienda.
const Admin = lazy(() => import('./Admin'))

// Rutas con direcciones normales (/, /p/<id>, /admin...) para que Google indexe cada producto.
// Pages sirve index.html en cualquier ruta. Los enlaces viejos con # (/#/p/x) se convierten al cargar.
if (window.location.hash.startsWith('#/')) history.replaceState(null, '', window.location.hash.slice(1))
const leerRuta = () => decodeURIComponent(window.location.pathname).replace(/^\/+|\/+$/g, '')

// Al cambiar de página: transición nativa (la foto de la tarjeta crece hasta la ficha) y cada ruta
// recuerda su scroll, así "Volver" deja el catálogo donde estabas. Sin soporte o con movimiento reducido, inmediato.
const scrollDe = {}
function useRuta() {
  const [ruta, setRuta] = useState(leerRuta)
  useEffect(() => {
    let actual = leerRuta()
    const ir = () => {
      // Un enlace viejo con # abierto con la tienda ya cargada llega como popstate: se convierte aquí.
      if (window.location.hash.startsWith('#/')) history.replaceState(null, '', window.location.hash.slice(1))
      const nueva = leerRuta()
      if (nueva === actual) return
      scrollDe[actual] = window.scrollY
      actual = nueva
      const aplicar = () => {
        flushSync(() => setRuta(nueva))
        window.scrollTo({ top: scrollDe[nueva] ?? 0, behavior: 'instant' })
      }
      if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(aplicar)
      else aplicar()
    }
    // Enlaces internos sin recargar la página. Se respetan nueva pestaña, teclas modificadoras y anclas (#contenido).
    const clic = (e) => {
      const a = e.target.closest('a[href]')
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      if (a.target || a.origin !== window.location.origin || (a.hash && a.pathname === window.location.pathname)) return
      e.preventDefault()
      if (a.pathname === window.location.pathname) return
      history.pushState(null, '', a.pathname)
      ir()
    }
    document.addEventListener('click', clic)
    window.addEventListener('popstate', ir)
    return () => { document.removeEventListener('click', clic); window.removeEventListener('popstate', ir) }
  }, [])
  return ruta
}

// Un solo lugar para el estado. Si no lo sabemos (cargando o sin red) no mostramos nada en vez de adivinar.
function Estado({ estado }) {
  return (
    <span className={`estado estado--${estado}`} role="status" aria-live="polite">
      {TEXTO_ESTADO[estado] && <><span className="estado__dot" aria-hidden="true" /><span>{TEXTO_ESTADO[estado].replace(' ahora', '')}<span className="estado__ahora"> ahora</span></span></>}
    </span>
  )
}

// Sin foto: el dato que decide la compra (primer detalle) en grande, en vez de un ícono suelto.
// En miniaturas (carrito) el texto no se leería, ahí va el ícono de la categoría.
function Foto({ p, categorias, grande, mini }) {
  return (
    <div className={`foto${grande ? ' foto--grande' : ''}${mini ? ' foto--mini' : ''}`}
      style={mini ? undefined : { viewTransitionName: `foto-${p.id}` }}>
      {p.imagen
        ? <img src={p.imagen} alt={p.nombre} width="800" height="600" loading={grande ? 'eager' : 'lazy'} />
        : mini
          ? <Icon name={catDe(categorias, p.categoria).icon} size={30} />
          : <span className="foto__dato" aria-hidden="true">{p.detalles[0]}</span>}
    </div>
  )
}

function Tarjeta({ p, categorias, onAgregar }) {
  return (
    <li className={`card${p.disponible ? '' : ' card--agotado'}`}>
      <a href={`/p/${encodeURIComponent(p.id)}`} className="card__link">
        <Foto p={p} categorias={categorias} />
        <span className="card__cat">{catDe(categorias, p.categoria).nombre}</span>
        <h3>{p.nombre}</h3>
      </a>
      <div className="card__pie">
        <span className="precio">{precio(p.precio)}</span>
        {p.disponible
          ? <button className="btn btn--icon" onClick={() => onAgregar(p)} aria-label={`Agregar ${p.nombre} al carrito`}><Icon name="plus" size={20} /></button>
          : <span className="agotado">Agotado</span>}
      </div>
    </li>
  )
}

function Catalogo({ productos, categorias, onAgregar }) {
  const [busqueda, setBusqueda] = useState('')
  const [cat, setCat] = useState('todo')
  const [orden, setOrden] = useState('relevancia')

  const lista = useMemo(() => {
    const q = busqueda.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    let l = productos.filter((p) =>
      (cat === 'todo' || p.categoria === cat) &&
      (!q || `${p.nombre} ${p.descripcion}`.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').includes(q)))
    if (orden === 'menor') l = [...l].sort((a, b) => a.precio - b.precio)
    if (orden === 'mayor') l = [...l].sort((a, b) => b.precio - a.precio)
    return [...l.filter((p) => p.disponible), ...l.filter((p) => !p.disponible)]
  }, [productos, busqueda, cat, orden])

  return (
    <section id="catalogo" className="catalogo" aria-labelledby="t-catalogo">
      <div className="wrap">
        <h2 id="t-catalogo">Catálogo</h2>

        {/* El buscador vive con los filtros: filtra esta lista, no la página. */}
        <div className="filtros">
          <label className="buscar">
            <Icon name="search" size={20} />
            <span className="buscar__t">Buscar</span>
            <input type="search" placeholder="cargadores, cables, MagSafe…" value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)} />
          </label>
          <label className="orden">
            <span className="orden__t">Ordenar por</span>
            <select value={orden} onChange={(e) => setOrden(e.target.value)}>
              <option value="relevancia">Destacados</option>
              <option value="menor">Precio: menor a mayor</option>
              <option value="mayor">Precio: mayor a menor</option>
            </select>
          </label>
        </div>

        <div className="chips" role="group" aria-label="Filtrar por etiqueta">
          {[{ id: 'todo', nombre: 'Todo' }, ...categorias].map((c) => (
            <button key={c.id} className="chip" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>
              {c.nombre}
            </button>
          ))}
        </div>

        {lista.length ? (
          <ul className="grid">
            {lista.map((p) => <Tarjeta key={p.id} p={p} categorias={categorias} onAgregar={onAgregar} />)}
          </ul>
        ) : (
          <div className="vacio">
            <p>{busqueda.trim()
              ? <><b>No encontramos «{busqueda.trim()}».</b> Puede que sí lo tengamos: pregúntanos.</>
              : <b>No hay productos en esta categoría por ahora.</b>}</p>
            <div className="vacio__acciones">
              <a className="btn" href={waLink(busqueda.trim() ? `¡Hola! ¿Tienen ${busqueda.trim()}?` : '¡Hola! Estoy buscando ')} target="_blank" rel="noopener"><Icon name="chat" /> Preguntar por WhatsApp</a>
              <button className="btn btn--line" onClick={() => { setBusqueda(''); setCat('todo') }}>Ver todo</button>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

function Producto({ p, categorias, onAgregar }) {
  const [foto, setFoto] = useState(0)
  if (!p) return (
    <section className="wrap ficha-vacia">
      <h1>Este producto ya no está</h1>
      <a className="btn" href="/">Volver a la tienda</a>
    </section>
  )
  return (
    <section className="wrap ficha">
      <a className="volver" href="/"><Icon name="back" size={18} /> Volver a la tienda</a>
      <div className="ficha__grid">
        <div className="galeria">
          <Foto p={{ ...p, imagen: p.imagenes?.[foto] ?? p.imagen }} categorias={categorias} grande />
          {p.imagenes?.length > 1 && (
            <div className="galeria__minis">
              {p.imagenes.map((u, k) => (
                <button key={u} type="button" onClick={() => setFoto(k)} aria-pressed={k === foto} aria-label={`Ver foto ${k + 1} de ${p.imagenes.length}`}>
                  <img src={u} alt="" width="96" height="72" loading="lazy" />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="ficha__info">
          <span className="card__cat">{catDe(categorias, p.categoria).nombre}</span>
          <h1>{p.nombre}</h1>
          <p className="ficha__precio precio">{precio(p.precio)}</p>
          <p className="ficha__desc">{p.descripcion}</p>
          <ul className="ficha__detalles">
            {p.detalles.map((d) => <li key={d}>{d}</li>)}
          </ul>
          <div className="ficha__acciones">
            {p.disponible
              ? <button className="btn" onClick={() => onAgregar(p)}><Icon name="cart" /> Agregar al carrito</button>
              : <span className="agotado agotado--grande">Agotado por ahora</span>}
            <a className="btn btn--line" href={waLink(`¡Hola! Quiero preguntar por: ${p.nombre}`)} target="_blank" rel="noopener">
              <Icon name="chat" /> Preguntar
            </a>
          </div>
        </div>
      </div>
    </section>
  )
}

function Carrito({ abierto, cerrar, carrito, categorias, estado }) {
  const ref = useRef(null)
  const [nombre, setNombre] = useState('')
  const [ciudad, setCiudad] = useState('')
  const [telefono, setTelefono] = useState('')
  const [correo, setCorreo] = useState('')
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    const d = ref.current
    if (abierto && !d.open) d.showModal()
    if (!abierto && d.open) d.close()
  }, [abierto])

  // El pedido se registra en el panel y luego se abre WhatsApp. Si el servidor no responde, WhatsApp igual:
  // nunca se pierde una venta por el servidor casero.
  const enviar = async (e) => {
    e.preventDefault()
    setError('')
    if (!nombre.trim() || !ciudad.trim()) return setError('Escribe tu nombre y la ciudad de entrega.')
    if (!/^0?9\d{8}$/.test(telefono.replace(/[\s-]/g, ''))) return setError('Escribe tu WhatsApp, por ejemplo 0991234567.')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo.trim())) return setError('Escribe tu correo, por ejemplo ana@gmail.com.')
    const ventana = window.open('', '_blank') // se abre ya: después de esperar al servidor el navegador la bloquearía
    setEnviando(true)
    let numero = null
    try {
      const r = await fetch(`${API}/api/pedidos`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(6000),
        body: JSON.stringify({ cliente: { nombre, telefono, correo, ciudad }, lineas: carrito.lineas.map(({ p, cant }) => ({ id: p.id, cant })) }),
      })
      const d = await r.json().catch(() => ({}))
      if (r.status === 400) { ventana?.close(); setEnviando(false); return setError(d.error) } // dato mal o producto agotado: se corrige aquí
      if (r.ok) numero = d.numero
    } catch { /* sin servidor: el pedido va solo por WhatsApp */ }
    setEnviando(false)
    const url = waLink(mensajePedido(carrito.lineas, carrito.total, { nombre, ciudad, numero }))
    if (ventana) { ventana.opener = null; ventana.location = url } else location.href = url
    if (numero) carrito.vaciar()
  }

  return (
    <dialog ref={ref} className="carrito" onClose={cerrar} onClick={(e) => e.target === ref.current && cerrar()} aria-labelledby="t-carrito">
      <div className="carrito__cabeza">
        <h2 id="t-carrito">Tu carrito</h2>
        <button className="btn btn--icon btn--suave" onClick={cerrar} aria-label="Cerrar carrito"><Icon name="x" size={20} /></button>
      </div>

      {carrito.lineas.length === 0 ? (
        <div className="carrito__vacio">
          <Icon name="cart" size={40} />
          <p>Todavía no agregas nada.</p>
          <button className="btn" onClick={cerrar}>Ver catálogo</button>
        </div>
      ) : (
        <>
          <ul className="lineas">
            {carrito.lineas.map(({ p, cant }) => (
              <li key={p.id} className="linea">
                <Foto p={p} categorias={categorias} mini />
                <div>
                  <p className="linea__nombre">{p.nombre}</p>
                  <p className="precio">{precio(p.precio * cant)}</p>
                  <div className="cantidad">
                    <button onClick={() => carrito.poner(p.id, cant - 1)} aria-label={cant === 1 ? `Quitar ${p.nombre}` : 'Uno menos'}><Icon name="minus" size={16} /></button>
                    <span aria-live="polite">{cant}</span>
                    <button onClick={() => carrito.poner(p.id, cant + 1)} aria-label="Uno más" disabled={cant >= 20}><Icon name="plus" size={16} /></button>
                  </div>
                </div>
              </li>
            ))}
          </ul>

          <div className="carrito__pie">
            <div className="total"><span>Total</span><span className="precio">{precio(carrito.total)}</span></div>
            <form className="carrito__datos" onSubmit={enviar} noValidate>
            <label className="campo"><span className="campo__t">Tu nombre</span>
              <input value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="name" maxLength={60} required />
            </label>
            <label className="campo"><span className="campo__t">Tu WhatsApp</span>
              <input value={telefono} onChange={(e) => setTelefono(e.target.value)} type="tel" inputMode="tel" autoComplete="tel-national" placeholder="0991234567" maxLength={14} required />
            </label>
            <label className="campo"><span className="campo__t">Tu correo <span>(por si no te encontramos por WhatsApp)</span></span>
              <input value={correo} onChange={(e) => setCorreo(e.target.value)} type="email" inputMode="email" autoComplete="email" placeholder="ana@gmail.com" maxLength={100} required />
            </label>
            <label className="campo"><span className="campo__t">Ciudad y dirección de entrega</span>
              <input value={ciudad} onChange={(e) => setCiudad(e.target.value)} placeholder="Ej.: Cuenca, Av. Solano y 12 de Abril" maxLength={120} autoComplete="street-address" required />
            </label>
            {estado === 'cerrada' && <p className="aviso">Ahora estamos cerrados. Envía tu pedido igual y te respondemos apenas abramos.</p>}
            {error && <p className="aviso" role="alert">{error}</p>}
            <button className="btn btn--full" disabled={enviando}><Icon name="chat" /> {enviando ? 'Enviando…' : 'Hacer pedido por WhatsApp'}</button>
            </form>
            <p className="nota">Se abre WhatsApp con tu pedido listo: solo dale enviar. Te confirmamos ahí el precio final, el envío por Servientrega u otro courier y el tiempo de entrega.</p>
          </div>
        </>
      )}
    </dialog>
  )
}

export default function App() {
  const ruta = useRuta()
  if (ruta === 'admin' || ruta.startsWith('admin/')) return <Suspense fallback={<div className="login" aria-busy="true" />}><Admin seccion={ruta.slice(6) || 'pedidos'} /></Suspense>
  return <Tienda ruta={ruta} />
}

function Tienda({ ruta }) {
  const estado = useEstado()
  const tienda = useTienda()
  const { productos, categorias } = useCatalogo()
  const carrito = useCarrito(productos)
  const [abierto, setAbierto] = useState(false)
  const [toast, setToast] = useState(null)
  const timer = useRef()

  const agregar = (p) => {
    carrito.agregar(p.id)
    setToast(p.nombre)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setToast(null), 2200)
  }

  const productoId = ruta.startsWith('p/') ? ruta.slice(2) : null
  const producto = productoId && productos.find((x) => x.id === productoId)

  useEffect(() => {
    if (producto) {
      const imagen = producto.imagen && new URL(producto.imagen, window.location.href).href
      ponerSeo({
        titulo: `${producto.nombre} en Quito · ${precio(producto.precio)} · Alfa y Omega`,
        descripcion: `${producto.descripcion || producto.detalles.join(', ')} Envíos a todo Ecuador desde Quito.`.slice(0, 160),
        ruta: `/p/${encodeURIComponent(producto.id)}`, imagen, datos: imagen && productoLd(producto, imagen), // Google exige foto en la ficha de producto: sin foto, sin ficha
      })
    } else {
      const descripcion = 'Tienda tecnológica en Quito: cargadores para laptop y MacBook, cables USB-C y accesorios de carga. Envíos a todo Ecuador y te decimos si de verdad lo necesitas.'
      ponerSeo({ titulo: 'Alfa y Omega · Tienda Tecnológica en Quito · Envíos a todo Ecuador', descripcion, ruta: '/', datos: tiendaLd(descripcion) })
    }
  }, [producto])

  return (
    <>
      <a className="skip" href="#contenido">Saltar al contenido</a>

      <header className="top">
        <div className="wrap top__inner">
          <a href="/" className="top__logo" aria-label="Alfa y Omega, Tienda Tecnológica, inicio">
            <img src="/logo-horizontal-negativo.svg" alt="" width="150" height="50" />
          </a>
          <Estado estado={estado} />
          {/* El cliente escribe primero: así la conversación la abre él (y el futuro bot puede responder sin costo extra). */}
          <a className="wa-top" href={waLink('¡Hola! ')} target="_blank" rel="noopener" aria-label="Escribir por WhatsApp">
            <Icon name="chat" size={20} /><span>WhatsApp</span>
          </a>
          <button className="carro-btn" onClick={() => setAbierto(true)} aria-label={`Abrir carrito, ${carrito.cantidad} productos`}>
            <Icon name="cart" />
            {carrito.cantidad > 0 && <span className="carro-btn__n">{carrito.cantidad}</span>}
          </button>
        </div>
      </header>

      <main id="contenido">
        {productoId && <Producto key={productoId} p={producto} categorias={categorias} onAgregar={agregar} />}
        {/* La tienda queda montada (oculta) mientras ves una ficha: al volver conserva búsqueda y filtros. */}
        <div hidden={!!productoId}>
            <section className="hero">
              <div className="wrap">
                <h1>{tienda.titular}</h1>
                <p className="hero__lead">{tienda.bajada}</p>
              </div>
            </section>

            <Catalogo productos={productos} categorias={categorias} onAgregar={agregar} />

            <section className="promesa">
              <div className="wrap">
                <blockquote><p>{tienda.promesa}</p></blockquote>
                <p className="promesa__nota">{tienda.promesaNota}</p>
              </div>
            </section>
        </div>
      </main>

      {/* Cierre: contacto + pie en un solo bloque. WhatsApp es el canal de pedidos (guía de marca), por eso es la única acción grande. */}
      <footer id="contacto" className="cierre">
        <div className="wrap">
          <div className="cierre__grid">
            <h2>{tienda.cierreTitulo}</h2>
            <div className="cierre__accion">
              <p className="cierre__lead">{tienda.cierreTexto}</p>
              <a className="btn btn--xl" href={waLink('¡Hola! Estoy buscando ')} target="_blank" rel="noopener">
                <Icon name="chat" /> Escribir por WhatsApp
              </a>
              <p className="cierre__otros">
                <span>WhatsApp <a href={waLink()} target="_blank" rel="noopener">{tienda.whatsapp}</a></span>
                <span>Correo <a href={`mailto:${tienda.correo}`}>{tienda.correo}</a></span>
                <span>Instagram <a href={`https://instagram.com/${tienda.instagram}`} target="_blank" rel="noopener">@{tienda.instagram}</a></span>
              </p>
            </div>
          </div>
          <div className="cierre__pie">
            <img src="/logo-horizontal-negativo.svg" alt="Alfa y Omega, Tienda Tecnológica" width="150" height="50" loading="lazy" />
            <p>Envíos a todo Ecuador por Servientrega u otro courier · Devoluciones hasta 7 días después de recibir; el envío de vuelta lo paga el cliente · © {new Date().getFullYear()} Alfa y Omega</p>
          </div>
        </div>
      </footer>

      {carrito.cantidad > 0 && !abierto && (
        <button className="barra-carrito" onClick={() => setAbierto(true)}>
          <Icon name="cart" /> Ver carrito ({carrito.cantidad}) · {precio(carrito.total)}
        </button>
      )}

      <div className={`toast${toast ? ' toast--on' : ''}`} role="status" aria-live="polite">
        {toast && <>Agregado: <b>{toast}</b></>}
      </div>

      <Carrito abierto={abierto} cerrar={() => setAbierto(false)} carrito={carrito} categorias={categorias} estado={estado} />
    </>
  )
}
