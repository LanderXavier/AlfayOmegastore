import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { waLink } from './config'
import { useTienda } from './useTienda'
import { ponerSeo, tiendaLd, productoLd } from './seo'
import { useEstado, TEXTO_ESTADO } from './useEstado'
import { useCarrito } from './useCarrito'
import { CATEGORIAS, precio } from './productos'
import { useCatalogo } from './useCatalogo'
import { mensajePedido } from './pedido'
import Icon from './Icon'

const catDe = (id) => CATEGORIAS.find((c) => c.id === id)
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
      {TEXTO_ESTADO[estado] && <><span className="estado__dot" aria-hidden="true" />{TEXTO_ESTADO[estado]}</>}
    </span>
  )
}

// Sin foto: el dato que decide la compra (primer detalle) en grande, en vez de un ícono suelto.
// En miniaturas (carrito) el texto no se leería, ahí va el ícono de la categoría.
function Foto({ p, grande, mini }) {
  return (
    <div className={`foto${grande ? ' foto--grande' : ''}${mini ? ' foto--mini' : ''}`}
      style={mini ? undefined : { viewTransitionName: `foto-${p.id}` }}>
      {p.imagen
        ? <img src={p.imagen} alt={p.nombre} width="800" height="600" loading={grande ? 'eager' : 'lazy'} />
        : mini
          ? <Icon name={catDe(p.categoria).icon} size={30} />
          : <span className="foto__dato" aria-hidden="true">{p.detalles[0]}</span>}
    </div>
  )
}

function Tarjeta({ p, onAgregar }) {
  return (
    <li className={`card${p.disponible ? '' : ' card--agotado'}`}>
      <a href={`/p/${encodeURIComponent(p.id)}`} className="card__link">
        <Foto p={p} />
        <span className="card__cat">{catDe(p.categoria).nombre}</span>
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

function Catalogo({ productos, onAgregar }) {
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
            <input type="search" placeholder="celulares, cargadores, audífonos…" value={busqueda}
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

        <div className="chips" role="group" aria-label="Filtrar por categoría">
          {[{ id: 'todo', nombre: 'Todo' }, ...CATEGORIAS].map((c) => (
            <button key={c.id} className="chip" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>
              {c.nombre}
            </button>
          ))}
        </div>

        {lista.length ? (
          <ul className="grid">
            {lista.map((p) => <Tarjeta key={p.id} p={p} onAgregar={onAgregar} />)}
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

function Producto({ p, onAgregar }) {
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
          <Foto p={{ ...p, imagen: p.imagenes?.[foto] ?? p.imagen }} grande />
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
          <span className="card__cat">{catDe(p.categoria).nombre}</span>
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

function Carrito({ abierto, cerrar, carrito, estado }) {
  const ref = useRef(null)
  const [nombre, setNombre] = useState('')
  const [ciudad, setCiudad] = useState('')

  useEffect(() => {
    const d = ref.current
    if (abierto && !d.open) d.showModal()
    if (!abierto && d.open) d.close()
  }, [abierto])

  const enviar = () => {
    window.open(waLink(mensajePedido(carrito.lineas, carrito.total, { nombre, ciudad })), '_blank', 'noopener')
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
                <Foto p={p} mini />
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
            <label className="campo"><span className="campo__t">Tu nombre <span>(opcional)</span></span>
              <input value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="name" maxLength={60} />
            </label>
            <label className="campo"><span className="campo__t">Ciudad y dirección de entrega <span>(opcional)</span></span>
              <input value={ciudad} onChange={(e) => setCiudad(e.target.value)} placeholder="Ej.: Cuenca, Av. Solano y 12 de Abril" maxLength={120} autoComplete="street-address" />
            </label>
            {estado === 'cerrada' && <p className="aviso">Ahora estamos cerrados. Envía tu pedido igual y te respondemos apenas abramos.</p>}
            <button className="btn btn--full" onClick={enviar}><Icon name="chat" /> Enviar pedido por WhatsApp</button>
            <p className="nota">Te confirmamos por WhatsApp el precio final, el envío por Servientrega u otro courier y el tiempo de entrega.</p>
          </div>
        </>
      )}
    </dialog>
  )
}

export default function App() {
  const ruta = useRuta()
  if (ruta === 'admin' || ruta.startsWith('admin/')) return <Suspense fallback={<div className="login" aria-busy="true" />}><Admin seccion={ruta.slice(6) || 'productos'} /></Suspense>
  return <Tienda ruta={ruta} />
}

function Tienda({ ruta }) {
  const estado = useEstado()
  const tienda = useTienda()
  const productos = useCatalogo()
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
        ruta: `/p/${encodeURIComponent(producto.id)}`, imagen, datos: productoLd(producto, imagen),
      })
    } else {
      const descripcion = 'Tienda tecnológica en Quito: celulares, accesorios, audio y equipos para casa y oficina. Envíos a todo Ecuador y te decimos si de verdad lo necesitas.'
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
          <button className="carro-btn" onClick={() => setAbierto(true)} aria-label={`Abrir carrito, ${carrito.cantidad} productos`}>
            <Icon name="cart" />
            {carrito.cantidad > 0 && <span className="carro-btn__n">{carrito.cantidad}</span>}
          </button>
        </div>
      </header>

      <main id="contenido">
        {productoId && <Producto key={productoId} p={producto} onAgregar={agregar} />}
        {/* La tienda queda montada (oculta) mientras ves una ficha: al volver conserva búsqueda y filtros. */}
        <div hidden={!!productoId}>
            <section className="hero">
              <div className="wrap">
                <h1>{tienda.titular}</h1>
                <p className="hero__lead">{tienda.bajada}</p>
              </div>
            </section>

            <Catalogo productos={productos} onAgregar={agregar} />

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

      <Carrito abierto={abierto} cerrar={() => setAbierto(false)} carrito={carrito} estado={estado} />
    </>
  )
}
