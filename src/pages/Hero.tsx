import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import Header from '@/components/Header';
import CatalogProductCard from '@/components/CatalogProductCard';
import ProductQuickSheet from '@/components/ProductQuickSheet';
import FotoProducto from '@/components/FotoProducto';
import { mlDeNombre, nombreTienda } from '@/lib/fichaTienda';
import { volarAlCarrito, bajarAlCatalogo, presentationLabel } from '@/lib/catalog';
import { agruparPorSet, etiquetasParaEnviar, NOMBRE_SET } from '@/lib/setsPedido';
import { getCatalogoTienda, getCachedTasaActiva, createPedidoVentaPublic, lookupClienteByCedula, validarCuponPublic, getDescuentoMayorPublic, type ConfigDescuentoMayor } from '@/integrations/api';
import { calcularDescuentoMayor, elegirDescuento, mlDe } from '@/lib/descuentoMayor';
import { faltanSieteMl, avisoSieteMl } from '@/lib/minimoSieteMl';
import { BarraDescuentoMayor, SugerenciasDescuentoMayor } from '@/components/CarritoMayor';
import { regalosDelCarrito } from '@/lib/subeTamano';
import useCart, { CartItem, avisoSinEsencia } from '@/hooks/use-cart';
import { Product } from '@/lib/types';
import { getImageUrl } from '@/lib/utils';
import { trackCatalogPageView } from '@/lib/google-ads';
import { contarPagina, medirInicioPedido, medirPerfume } from '@/lib/analytics';
import { toast } from 'sonner';
import { SLUG_FAVORITOS, useFavoritos } from '@/lib/favoritos';
import { COLECCIONES, type SlugColeccion } from '@/lib/colecciones';
import { idDesdeSlug, slugPerfume } from '@/lib/compartir';
import { tituloDeRuta } from '@/lib/paginasSeo';
import { ArrowLeft, Loader2, X, Search, User, Phone, FileText, Trash2, Send, MessageCircle, TicketPercent, Check, Heart } from 'lucide-react';

import Footer from '@/components/Footer';
import FeaturedShowcase from '@/components/FeaturedShowcase';
import PortadaCinta from '@/components/PortadaCinta';
import { useIsMobile } from '@/hooks/use-mobile';
import { productoDesdeCatalogo, slugifyCategory } from '@/lib/catalogoPublico';
import { MOMENTOS_FILTRO, MOMENTOS_SET, RUTA_SET, haySet, momentoDe, pasaFiltros, type SeleccionFiltros } from '@/lib/setTodaOcasion';
import { FAMILIAS } from '@/lib/fichaPerfume';
import FiltrosTienda from '@/components/FiltrosTienda';
import { AvisoSetTodaOcasion, FranjaSetTodaOcasion } from '@/components/SetTodaOcasionPromo';
import { useBloquearScroll } from '@/hooks/useBloquearScroll';
import CheckoutModal, { CheckoutDeliveryReview } from '@/components/CheckoutModal';
import { unirConY } from '@/lib/unirConY';
import { leerEnlaceCarrito, armarCarritoAsesora } from '@/lib/carritoAsesora';

interface CuponPublico {
  id: number;
  codigo: string;
  descuento_porcentaje: number;
  descripcion?: string | null;
  es_global?: boolean;
  colaborador_nombre?: string | null;
}

// Filtros (familia y momento) guardados en la dirección: ?familia=dulce,citrico&momento=noche
const leerLista = (valor: string | null, validos: readonly { v: string }[]) =>
  (valor || '').split(',').filter((v) => validos.some((x) => x.v === v));

export default function Hero({ coleccion }: { coleccion?: SlugColeccion } = {}) {
  const [fullProducts, setFullProducts] = useState<Product[] | null>(null);
  const [catalogProducts, setCatalogProducts] = useState<Product[]>([]);
  const isMobile = useIsMobile();
  const [products, setProducts] = useState<Product[]>([]);
  const [page, setPage] = useState(1);
  const [perPage] = useState(12);
  // Empieza cargando: así el espacio de cada sección está reservado desde el primer momento
  const [loading, setLoading] = useState(true);
  const [total, setTotal] = useState<number | null>(null);
  const { categorySlug, perfumeSlug } = useParams();
  const selectedCategory = coleccion || categorySlug || 'all';
  // Páginas de inspirados en árabes o en nicho
  const enColeccion = coleccion ? COLECCIONES[coleccion] : undefined;
  const enFavoritos = selectedCategory === SLUG_FAVORITOS;
  const favoritos = useFavoritos(true);
  const [search, setSearch] = useState<string>('');
  const [searchParams, setSearchParams] = useSearchParams();
  const paramFamilia = searchParams.get('familia');
  const paramMomento = searchParams.get('momento');
  const seleccion: SeleccionFiltros = useMemo(() => ({
    familias: leerLista(paramFamilia, FAMILIAS),
    momentos: leerLista(paramMomento, MOMENTOS_FILTRO),
  }), [paramFamilia, paramMomento]);
  // Perfumes después de la búsqueda y Hombre/Mujer, antes de los filtros (para contar cada opción)
  const [baseFiltros, setBaseFiltros] = useState<Product[]>([]);
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);
  const navigate = useNavigate();
  // Ventana con la foto grande para elegir la presentación
  const [sheetProduct, setSheetProduct] = useState<{ product: Product; foto: HTMLImageElement | null } | null>(null);
  // Altura del encabezado fijo: los filtros se pegan justo debajo al bajar
  const [headerHeight, setHeaderHeight] = useState(0);
  const filtrosRef = useRef<HTMLDivElement>(null);
  const listaRef = useRef<HTMLDivElement>(null);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [deliveryReview, setDeliveryReview] = useState<CheckoutDeliveryReview | null>(null);
  // Pedido recién creado: pantalla "Pedido recibido" con el botón para enviarlo por WhatsApp
  const [pedidoRecibido, setPedidoRecibido] = useState<{ pedidoId?: number; whatsappUrl: string } | null>(null);
  // El carrito (con el checkout adentro) y el aviso de pedido recibido congelan la página de atrás
  useBloquearScroll(isCartOpen || pedidoRecibido !== null);
  const [confirmOrderRequest, setConfirmOrderRequest] = useState(0);
  const [editDeliveryRequest, setEditDeliveryRequest] = useState(0);
  const [checkoutSubmitting, setCheckoutSubmitting] = useState(false);
  const [nombreCliente, setNombreCliente] = useState('');
  const [telefonoCliente, setTelefonoCliente] = useState('');
  const [tipoDocumento, setTipoDocumento] = useState('V');
  const [cedulaCliente, setCedulaCliente] = useState('');
  const [clienteId, setClienteId] = useState<number | null>(null);
  const [clienteExistente, setClienteExistente] = useState(false);
  const [documentoConsultado, setDocumentoConsultado] = useState(false);
  const [buscandoCliente, setBuscandoCliente] = useState(false);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [checkoutSuccess, setCheckoutSuccess] = useState(false);
  const [cartPulseKey, setCartPulseKey] = useState(0);
  // Cupón de descuento aplicado en el carrito
  const [cuponCodigo, setCuponCodigo] = useState<string>('');
  const [cuponAplicado, setCuponAplicado] = useState<CuponPublico | null>(null);
  const [cuponCargando, setCuponCargando] = useState(false);
  const [cuponError, setCuponError] = useState<string>('');
  // El campo del cupón empieza cerrado (una línea) para dejar espacio a los perfumes
  const [cuponAbierto, setCuponAbierto] = useState(false);

  const { items: cartItems, addItem, removeItem, updateQty, clear, replaceItems, count, syncWithCatalog } = useCart();
  const [tasaPublic, setTasaPublic] = useState<any | null>(null);
  // Reglas del descuento al mayor (si no cargan, el carrito funciona igual sin la barra)
  const [configMayor, setConfigMayor] = useState<ConfigDescuentoMayor | null>(null);

  useEffect(() => {
    let activo = true;
    getDescuentoMayorPublic()
      .then((config) => { if (activo) setConfigMayor(config); })
      .catch(() => { /* sin descuento al mayor visible */ });
    return () => { activo = false; };
  }, []);

  // Enlace compartido (/p/... -> /?producto=33) o página del perfume (/perfume/rosas-y-almizcle-33):
  // al cargar el catálogo abre ese perfume sobre la tienda
  useEffect(() => {
    if (catalogProducts.length === 0) return;
    const params = new URLSearchParams(location.search);
    const id = perfumeSlug ? idDesdeSlug(perfumeSlug) : Number(params.get('producto'));
    if (!id || !Number.isInteger(id) || id <= 0) return;
    const encontrado = catalogProducts.find((p) => Number(p.id) === id);
    if (encontrado) setSheetProduct({ product: encontrado, foto: null });
    params.delete('producto');
    const resto = params.toString();
    // Debajo queda la portada (la dirección del perfume la vuelve a poner el efecto de abajo)
    navigate(`${perfumeSlug ? '/' : location.pathname}${resto ? `?${resto}` : ''}`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogProducts]);

  // Carrito armado por la asesora de WhatsApp (/?carrito=1406x1.198x2): cambia lo que había en el
  // carrito por esa lista (así el total es el que dijo la asesora) y lo abre con un aviso.
  const [avisoAsesora, setAvisoAsesora] = useState<{ cambiado: boolean; faltan: string[] } | null>(null);
  useEffect(() => {
    if (catalogProducts.length === 0) return;
    const params = new URLSearchParams(location.search);
    if (!params.has('carrito')) return;
    const lineas = leerEnlaceCarrito(params.get('carrito'));
    params.delete('carrito');
    const resto = params.toString();
    // Se usa una sola vez: si el cliente recarga, el carrito no se vuelve a cambiar
    navigate(`${location.pathname}${resto ? `?${resto}` : ''}`, { replace: true });
    if (lineas.length === 0) return;
    const { items, faltan } = armarCarritoAsesora(lineas, catalogProducts);
    if (items.length === 0) {
      toast.error('Los perfumes de tu carrito ya no están disponibles', { description: 'Escríbele a tu asesora y te ayuda con otros.' });
      return;
    }
    const clave = (it: { product: Product; qty: number }) => `${it.product.id}:${(it.product as any)?.tamano?.id ?? ''}:${it.qty}`;
    const antes = cartItems.map(clave).sort().join('|');
    const cambiado = cartItems.length > 0 && antes !== items.map(clave).sort().join('|');
    replaceItems(items);
    setIsCheckoutOpen(false);
    setDeliveryReview(null);
    setAvisoAsesora({ cambiado, faltan });
    setIsCartOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogProducts]);
  useEffect(() => { if (!isCartOpen) setAvisoAsesora(null); }, [isCartOpen]);

  // Con la ficha abierta, la dirección de arriba es la del perfume (/perfume/...): si el cliente la copia
  // o recarga, vuelve a ese perfume. Al cerrar, vuelve la dirección de antes. Se cambia sin avisar al
  // enrutador, así la lista de abajo (categoría, filtros, página) no se mueve.
  const direccionAntes = useRef<{ url: string } | null>(null);
  const perfumeAbierto = sheetProduct?.product ?? null;
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (perfumeAbierto) {
      if (!direccionAntes.current) {
        direccionAntes.current = { url: `${window.location.pathname}${window.location.search}${window.location.hash}` };
      }
      const ficha = perfumeAbierto.ficha;
      const nombre = ficha?.nombre_mirra?.trim() || nombreTienda(perfumeAbierto).replace(/^\s*\d+\.\s*/, '');
      const inspirado = ficha?.inspirado_en?.trim();
      window.history.replaceState(window.history.state, '', `/perfume/${slugPerfume(perfumeAbierto)}`);
      document.title = `${nombre}${inspirado ? `, inspirado en ${inspirado}` : ''} | Mirra Perfumería`;
      contarPagina();
      medirPerfume(perfumeAbierto);
    } else if (direccionAntes.current) {
      const antes = direccionAntes.current;
      direccionAntes.current = null;
      // Si se entró directo a /perfume/..., debajo está la portada
      const url = antes.url.startsWith('/perfume/') ? '/' : antes.url;
      if (`${window.location.pathname}${window.location.search}` !== url) {
        window.history.replaceState(window.history.state, '', url);
      }
      document.title = tituloDeRuta(url.split(/[?#]/)[0]);
    }
  }, [perfumeAbierto]);

  // Al cargar el catálogo, el carrito guardado toma los precios actuales y avisa lo que cambió
  useEffect(() => {
    const cambios = syncWithCatalog(catalogProducts);
    const lista = (nombres: string[]) => (nombres.length <= 2 ? unirConY(nombres) : `${nombres.slice(0, 2).join(', ')} y ${nombres.length - 2} más`);
    if (cambios.agotados.length > 0) {
      toast.warning(`Se agotó ${lista(cambios.agotados)}`, { description: 'Quítalo de tu carrito para poder enviar el pedido.', duration: 7000 });
    }
    if (cambios.precios.length > 0) {
      toast(`Actualizamos el precio de ${lista(cambios.precios)}`, { description: 'Tu carrito ya muestra el precio de hoy.', duration: 6000 });
    }
  }, [catalogProducts, syncWithCatalog]);

  useEffect(() => {
    trackCatalogPageView();
  }, []);

  // Llegó desde "Comprar Ahora" en otra página: bajar a la lista de perfumes
  const location = useLocation();
  const irAlCatalogo = Boolean((location.state as { irAlCatalogo?: boolean } | null)?.irAlCatalogo);
  useEffect(() => {
    if (!irAlCatalogo) return;
    const t = window.setTimeout(() => {
      bajarAlCatalogo();
      // Se usa una sola vez: si el cliente recarga la página, no vuelve a bajar sola
      navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    }, 150);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [irAlCatalogo, location.key]);

  // Llegó desde el carrito de otra página (Comunidad, Nosotros, Rastreo): abrir el carrito aquí
  const abrirCarrito = Boolean((location.state as { abrirCarrito?: boolean } | null)?.abrirCarrito);
  useEffect(() => {
    if (!abrirCarrito) return;
    setIsCartOpen(true);
    // Se usa una sola vez: si el cliente recarga la página, el carrito no se vuelve a abrir solo
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abrirCarrito, location.key]);

  const buscarClientePorCedula = async (value: string) => {
    const cedula = value.trim();
    if (!cedula) {
      setClienteId(null);
      setClienteExistente(false);
      setDocumentoConsultado(false);
      setNombreCliente('');
      setTelefonoCliente('');
      return null;
    }

    try {
      setBuscandoCliente(true);
      setDocumentoConsultado(false);
      const response = await lookupClienteByCedula(cedula);
      const cliente = response?.exists ? response.cliente : null;

      if (cliente) {
        setClienteId(Number(cliente.id));
        setClienteExistente(true);
        setDocumentoConsultado(true);
        setNombreCliente(String(cliente.nombre || ''));
        setTelefonoCliente(String(cliente.telefono || ''));
        return cliente;
      }

      setClienteId(null);
      setClienteExistente(false);
      setDocumentoConsultado(true);
      setNombreCliente('');
      setTelefonoCliente('');
      return null;
    } catch (error) {
      setClienteId(null);
      setClienteExistente(false);
      setDocumentoConsultado(false);
      toast.error('No se pudo consultar el cliente');
      return null;
    } finally {
      setBuscandoCliente(false);
    }
  };

  // The API returns the catalog in random order; client-side pagination keeps that order stable.
  // useLayoutEffect (este y el de la página): la lista queda calculada antes de pintar; si no, al llegar
  // los perfumes se veía un instante sin ninguno y la página saltaba.
  useLayoutEffect(() => {
    let mounted = true;
    setLoading(true);
    const load = async () => {
      try {
        const res = await getCatalogoTienda();
        // getCatalogoPaginated normaliza a { items, meta }
        const items = Array.isArray(res) ? res : (res?.items ?? res?.data ?? []);

        const productsList: Product[] = (Array.isArray(items) ? items : []).map(productoDesdeCatalogo);

        if (!mounted) return;
        setCatalogProducts(productsList);
      } catch (err) {
        console.error('Error cargando catálogo público:', err);
        toast.error('Error al cargar catálogo público');
        if (mounted) {
          setFullProducts([]);
          setCatalogProducts([]);
          setProducts([]);
          setTotal(0);
        }
      } finally {
        if (mounted) setLoading(false);
        // Avisa a la pantalla de entrada (index.html) que ya puede irse
        (window as Window & { mirraEntradaLista?: () => void }).mirraEntradaLista?.();
      }
    };
    load();
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    // Busca en el nombre, la marca, la descripción, la categoría y el perfume original (ficha);
    // sin importar acentos ni mayúsculas, y cada palabra por separado ("black opium" = "opium black")
    const sinAcentos = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const palabras = sinAcentos(search.trim()).split(/\s+/).filter(Boolean);
    const filtered = palabras.length
      ? catalogProducts.filter((product) => {
        const texto = sinAcentos([
          product.name, product.ficha?.nombre_mirra, product.brand, product.description, product.category,
          (product.categories || []).join(' '), product.ficha?.inspirado_en, product.ficha?.casa,
        ].filter(Boolean).join(' '));
        return palabras.every((p) => texto.includes(p));
      })
      : catalogProducts;

    const categoryFiltered = selectedCategory === 'all'
      ? filtered
      // "Mis favoritos": en el orden en que se marcaron (el último primero)
      : enFavoritos
      ? [...favoritos].map((id) => filtered.find((p) => p.id === id)).filter((p): p is Product => Boolean(p))
      : enColeccion
      ? filtered.filter(enColeccion.es)
      : filtered.filter((product) => {
        // Un perfume unisex (Hombre y Mujer) aparece en las dos categorías
        const names = product.categories && product.categories.length > 0 ? product.categories : [product.category || ''];
        return names.map(slugifyCategory).includes(selectedCategory.toLowerCase());
      });

    // Filtros de familia y momento (botón Filtros)
    const conFiltros = categoryFiltered.filter((product) => pasaFiltros(product, seleccion));
    setBaseFiltros(categoryFiltered);
    setFullProducts(conFiltros);
    setTotal(conFiltros.length);
  }, [catalogProducts, search, selectedCategory, seleccion, enFavoritos, enColeccion, favoritos]);

  useEffect(() => {
    setPage(1);
  }, [selectedCategory]);

  // "Ver" del aviso de favoritos (o la pestaña): se cierra la ficha y se baja/sube hasta la lista
  // (espera a que cargue el catálogo, si no la lista todavía no está en su lugar)
  useEffect(() => {
    if (!enFavoritos) return;
    setSheetProduct(null);
    if (loading) return;
    const t = window.setTimeout(() => {
      const inicio = filtrosRef.current ?? listaRef.current;
      if (!inicio) return;
      const destino = window.scrollY + inicio.getBoundingClientRect().top - headerHeight - 8;
      if (Math.abs(window.scrollY - destino) > 1) window.scrollTo({ top: Math.max(0, destino), behavior: 'smooth' });
      // En teléfono la pestaña queda a la derecha: se desliza la fila hasta verla
      const pestana = filtrosRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      const fila = pestana?.parentElement;
      if (pestana && fila) fila.scrollTo({ left: pestana.offsetLeft - fila.offsetLeft - 16, behavior: 'smooth' });
    }, 250);
    return () => window.clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enFavoritos, loading]);

  useLayoutEffect(() => {
    if (!fullProducts) return;
    const totalPages = Math.max(1, Math.ceil(fullProducts.length / perPage));
    const activePage = Math.min(page, totalPages);
    if (activePage !== page) setPage(activePage);

    const start = (activePage - 1) * perPage;
    setProducts(fullProducts.slice(start, start + perPage));
  }, [fullProducts, page, perPage]);

  // not exposing categories selector on the public Hero
  // Obtener tasa pública cacheada para mostrar precios convertidos en el carrito público
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const t = await getCachedTasaActiva();
        if (!mounted) return;
        setTasaPublic(t);
      } catch (e) {
        // ignore
      }
    })();
    return () => { mounted = false; };
  }, []);

  // not exposing categories selector on the public Hero

  useEffect(() => {
    const header = document.querySelector('header');
    if (!header) return;
    const medir = () => setHeaderHeight(header.getBoundingClientRect().height);
    medir();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(medir);
    ro.observe(header);
    return () => ro.disconnect();
  }, []);

  // ¿Hay perfumes con ficha para armar el Set toda ocasión? (si no, no se muestra nada del set)
  const conSet = useMemo(() => haySet(catalogProducts), [catalogProducts]);

  const productosPortada = useMemo(() => (enColeccion ? catalogProducts.filter(enColeccion.es) : catalogProducts), [catalogProducts, enColeccion]);

  // Filtros rápidos: solo los que tienen perfumes. Primero el botón del set, luego Todos / Hombre / Mujer.
  const filtrosRapidos = (() => {
    const slugsDe = (p: Product) => (p.categories && p.categories.length > 0 ? p.categories : [p.category || '']).map(slugifyCategory);
    const lista: { slug: string; label: string; set?: boolean }[] = [{ slug: 'all', label: 'Todos' }];
    if (catalogProducts.some((p) => slugsDe(p).includes('hombre'))) lista.push({ slug: 'hombre', label: 'Hombre' });
    if (catalogProducts.some((p) => slugsDe(p).includes('mujer'))) lista.push({ slug: 'mujer', label: 'Mujer' });
    if (conSet) lista.unshift({ slug: 'set', label: 'Set toda ocasión', set: true });
    // "♥ Mis favoritos (n)": solo si hay alguno (o si ya se está viendo esa pestaña)
    // (cuenta solo los que siguen en la tienda: un perfume ocultado del catálogo no se cuenta)
    const nFav = catalogProducts.filter((p) => favoritos.has(p.id)).length;
    // Va de primera para que en el teléfono se vea sin deslizar la fila
    if (nFav > 0 || enFavoritos) lista.unshift({ slug: SLUG_FAVORITOS, label: `♥ Mis favoritos${nFav ? ` (${nFav})` : ''}` });
    // La pestaña de inspirados en árabes o en nicho solo se ve estando en su página (se llega por Google o el pie)
    if (enColeccion) lista.unshift({ slug: enColeccion.slug, label: enColeccion.pestana });
    return lista.length > 1 ? lista : [];
  })();

  // Familia / momento elegidos en "Filtros": se guardan en la dirección (sin volver arriba)
  function cambiarFiltros(nueva: SeleccionFiltros) {
    const params = new URLSearchParams(searchParams);
    if (nueva.familias.length) params.set('familia', nueva.familias.join(',')); else params.delete('familia');
    if (nueva.momentos.length) params.set('momento', nueva.momentos.join(',')); else params.delete('momento');
    setSearchParams(params, { replace: true, state: { keepScroll: true } });
    setPage(1);
  }

  function elegirFiltro(slug: string) {
    // keepScroll: no volver arriba de la página, el cliente sigue en la lista.
    // Se conservan los filtros de familia y momento (?familia=...&momento=...).
    const filtros = new URLSearchParams();
    if (paramFamilia) filtros.set('familia', paramFamilia);
    if (paramMomento) filtros.set('momento', paramMomento);
    const query = filtros.toString() ? `?${filtros.toString()}` : '';
    navigate(`${slug === 'all' ? '/' : slug === enColeccion?.slug ? enColeccion.ruta : `/categoria/${slug}`}${query}`, { state: { keepScroll: true } });
    setPage(1);
    subirALaLista();
  }

  // Cambiar de página en el paginado y subir al inicio de la lista
  function irAPagina(numero: number) {
    setPage(numero);
    subirALaLista();
  }

  // Si el cliente ya bajó por la lista, volver a su inicio (mostrando los filtros Todos/Hombre/Mujer).
  // Se calcula después de que la página se actualiza, porque los textos de arriba pueden cambiar.
  function subirALaLista() {
    window.setTimeout(() => {
      const inicio = filtrosRef.current ?? listaRef.current;
      if (!inicio) return;
      const destino = window.scrollY + inicio.getBoundingClientRect().top - headerHeight - 8;
      if (window.scrollY > destino + 1) window.scrollTo({ top: Math.max(0, destino), behavior: 'smooth' });
    }, 60);
  }

  // Siempre las mismas funciones para las tarjetas: no se rehacen al abrir el carrito o escribir
  const abrirFicha = useCallback((product: Product, foto: HTMLImageElement | null) => setSheetProduct({ product, foto }), []);
  const agregarRef = useRef(handleAddFromSheet);
  agregarRef.current = handleAddFromSheet;
  const agregarDesdeBanda = useCallback((item: Product, foto: HTMLImageElement | null) => agregarRef.current(item, foto), []);

  // Agregar desde la ventana: la foto vuela al carrito y luego se suma
  function handleAddFromSheet(item: Product, foto: HTMLImageElement | null) {
    // Si ya no alcanza la esencia, se avisa antes de que la foto "vuele" al carrito
    const aviso = avisoSinEsencia(cartItems, item, 1);
    if (aviso) { toast.error(aviso); return; }
    const espera = volarAlCarrito(foto?.currentSrc || getImageUrl(item), foto ? foto.getBoundingClientRect() : null);
    window.setTimeout(() => handleAddToCart(item), espera);
  }

  function handleAddToCart(product: Product) {
    const aviso = addItem(product, 1);
    if (aviso) { toast.error(aviso); return; }
    setCartPulseKey((prev) => prev + 1);
    toast.success(`${product.name} agregado al carrito`);
  }

  // Perfumes agotados en el carrito: no se puede enviar hasta quitarlos
  function hayAgotadosEnCarrito() {
    if (!cartItems.some((it) => (it.product as any)?.agotado)) return false;
    toast.error('Hay perfumes agotados en tu carrito', { description: 'Quítalos (✕) para poder enviar el pedido.' });
    return true;
  }

  function handleCheckout() {
    if (cartItems.length === 0) {
      toast('El carrito está vacío');
      return;
    }
    if (faltan7ml > 0) { toast.error(avisoSieteMl(faltan7ml)); return; }
    if (hayAgotadosEnCarrito()) return;
    setIsCheckoutOpen(true);
  }

  // --- Cupón de descuento -------------------------------------------------
  const precioUnitario = (it: CartItem) =>
    Number((it.product as any)?.precio_snapshot ?? (it.product as any)?.price ?? (it.product as any)?.precio_venta ?? 0);

  const subtotalCarrito = cartItems.reduce((s, it) => s + (precioUnitario(it) * Number(it.qty || 0)), 0);

  const descuentoCuponPosible = cuponAplicado
    ? Math.round(subtotalCarrito * (Number(cuponAplicado.descuento_porcentaje || 0) / 100) * 100) / 100
    : 0;

  // Descuento al mayor: solo perfumes de los tamaños configurados. Con cupón se aplica el mayor de los dos.
  const mayor = calcularDescuentoMayor(
    cartItems.map((it) => ({
      nombre: (it.product as any)?.tamano?.nombre ?? (it.product as any)?.formula?.nombre,
      cantidad: Number(it.qty || 0),
      precio: precioUnitario(it),
    })),
    configMayor,
  );
  // Mínimo de 4 perfumes de 7 ml cuando no hay ninguno de 30 ml o más
  const faltan7ml = faltanSieteMl(cartItems.map((it) => ({
    nombre: (it.product as any)?.tamano?.nombre ?? (it.product as any)?.formula?.nombre,
    cantidad: Number(it.qty || 0),
  })));
  const descuentoElegido = elegirDescuento(descuentoCuponPosible, mayor.descuento);
  const descuentoCupon = descuentoElegido === 'cupon' ? descuentoCuponPosible : 0;
  const descuentoMayor = descuentoElegido === 'mayor' ? mayor.descuento : 0;
  const textoDescuento = descuentoElegido === 'mayor'
    ? `Descuento al mayor ${mayor.porcentaje}% aplicado`
    : descuentoElegido === 'cupon' ? `Cupón ${cuponAplicado?.codigo} aplicado` : undefined;

  // Tamaños que cuentan y que de verdad se venden hoy (si 60 ml no está a la venta, no se menciona)
  const tamanosEnVenta = new Set<number>();
  catalogProducts.forEach((p) => ((p.tamanos || p.formulas || []) as any[]).forEach((t: any) => {
    const ml = mlDe(t?.nombre);
    if (ml != null) tamanosEnVenta.add(ml);
  }));
  const tamanosMayor = (configMayor?.tamanos_ml || []).map(Number).filter((ml) => tamanosEnVenta.size === 0 || tamanosEnVenta.has(ml)).sort((a, b) => a - b);
  const tamanosTexto = tamanosMayor.length === 0 ? ''
    : tamanosMayor.length === 1 ? `${tamanosMayor[0]} ml`
    : `${tamanosMayor.slice(0, -1).join(', ')} y ${tamanosMayor[tamanosMayor.length - 1]} ml`;
  const mostrarMayor = Boolean(configMayor?.activo && configMayor.niveles.length > 0);

  const totalCarrito = Math.max(0, Math.round((subtotalCarrito - descuentoCupon - descuentoMayor) * 100) / 100);

  const formatMonto = (valor: number) => {
    const monto = Number(valor) || 0;
    if (tasaPublic && typeof tasaPublic.monto === 'number' && tasaPublic.monto > 0) {
      return `${tasaPublic.simbolo || 'USD'} ${Number(monto * Number(tasaPublic.monto)).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    }
    return `$${Number(monto).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  async function aplicarCupon() {
    const codigo = cuponCodigo.trim();
    if (!codigo) {
      setCuponError('Ingresa el código del cupón');
      return;
    }
    if (cuponCargando) return;

    try {
      setCuponCargando(true);
      setCuponError('');
      const resultado = (await validarCuponPublic(codigo)) as CuponPublico & { valid?: boolean; error?: string };
      if (!resultado?.valid) {
        setCuponAplicado(null);
        setCuponError(resultado?.error || 'Cupón inválido');
        return;
      }
      setCuponAplicado(resultado);
      setCuponCodigo(String(resultado.codigo || codigo).toUpperCase());
      toast.success(`Cupón ${resultado.codigo} aplicado: -${resultado.descuento_porcentaje}%`);
    } catch (error: any) {
      setCuponAplicado(null);
      const mensaje = error?.message || 'No se pudo validar el cupón';
      setCuponError(mensaje);
      toast.error(mensaje);
    } finally {
      setCuponCargando(false);
    }
  }

  function quitarCupon() {
    setCuponAplicado(null);
    setCuponCodigo('');
    setCuponError('');
    setCuponAbierto(false);
  }

  function vaciarCarrito() {
    clear();
    quitarCupon();
    toast('Carrito vaciado');
  }

  return (
    <div className="min-h-screen bg-mirra-fondo relative overflow-x-clip">

      <Header cartItemsCount={count} cartPulseKey={cartPulseKey} onCartClick={() => setIsCartOpen(true)} />

      <PortadaCinta
        products={productosPortada}
        selectedCategory={enFavoritos || enColeccion ? 'all' : selectedCategory}
        titulo={enColeccion?.titulo}
        texto={enColeccion?.texto}
      />

      {/* Mientras cargan los perfumes se reserva el mismo espacio: la página no salta al llegar */}
      {!enColeccion && (loading || catalogProducts.length > 0) && (
        <div className="relative z-10">
          <FeaturedShowcase products={catalogProducts} onAddToCart={agregarDesdeBanda} cargando={loading} />
        </div>
      )}

      {!enColeccion && (loading || conSet) && <FranjaSetTodaOcasion productos={catalogProducts} cargando={loading} />}

      <div id="catalog" className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12 relative z-10">
        <div className="text-center mb-8 sm:mb-12 px-2">
          <h2 className={`text-[26px] sm:text-4xl font-bell-mt font-normal text-mirra-tinta mb-2 sm:mb-3 ${enColeccion ? '' : 'capitalize'}`}>
            {selectedCategory === 'all' ? 'Nuestros Productos' : enColeccion ? 'Elige el tuyo' : enFavoritos ? 'Mis favoritos' : `Nuestros Productos - ${selectedCategory.split('-').join(' ')}`}
          </h2>
          <div className="w-11 h-px bg-mirra-oro mx-auto mb-4 sm:mb-5"></div>
          <p className="text-mirra-suave text-[13px] sm:text-base leading-relaxed max-w-2xl mx-auto">
            {enFavoritos ? 'Los perfumes que marcaste con el corazón. Se guardan en este teléfono.' : enColeccion ? 'Son inspirados, no originales. Toca uno para ver sus notas y tamaños.' : categorySlug ? `Explora nuestra selección de ${categorySlug.replace(/-/g, ' ')}` : 'Descubre nuestra exclusiva colección de fragancias que capturan la esencia de la elegancia y el lujo.'}
          </p>
        </div>
        <div className="mb-5 sm:mb-8 flex flex-col md:flex-row md:items-center md:justify-center">
          <div className="w-full md:w-2/3">
            <div className="relative">
              <Search className="absolute left-3.5 sm:left-4 top-1/2 -translate-y-1/2 w-4 h-4 sm:w-[18px] sm:h-[18px] text-[#a8a29e]" />
              <input
                type="search"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                placeholder="Busca por nombre o perfume original"
                className="w-full pl-10 sm:pl-12 pr-4 sm:pr-6 py-3 sm:py-3.5 rounded-xl bg-white border border-mirra-linea text-base text-mirra-tinta placeholder:text-[#a8a29e] focus:outline-none focus:border-[#cdbfae] focus:ring-2 focus:ring-mirra-crema focus:border-transparent transition-all duration-300 shadow-sm hover:shadow-md"
              />
            </div>
          </div>

          {/* Category filter removed from Landing (Hero) */}
        </div>

        <div ref={filtrosRef} className="mb-4 py-2.5">
          <FiltrosTienda
            base={baseFiltros}
            seleccion={seleccion}
            alCambiar={cambiarFiltros}
            total={total ?? 0}
            alVerResultados={subirALaLista}
            alAbrirCerrar={setFiltrosAbiertos}
            cargando={loading}
          >
          {(loading || filtrosRapidos.length > 0) && (
            // Siempre la misma fila: mientras cargan los perfumes muestra los botones vacíos, con el mismo alto
            <div className="flex min-h-[38px] gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label="Filtrar perfumes" aria-busy={loading}>
              {loading && ['w-36', 'w-20', 'w-24', 'w-20'].map((w, i) => <span key={i} className={`h-[38px] shrink-0 rounded-full bg-mirra-crema ${w}`} aria-hidden="true" />)}
              {!loading && filtrosRapidos.map((f) => {
                if (f.set) {
                  return (
                    <button
                      key={f.slug}
                      type="button"
                      onClick={() => navigate(RUTA_SET)}
                      className="shrink-0 rounded-full border border-mirra-oro bg-white px-4 py-2 text-sm font-semibold text-mirra-oro-osc transition hover:bg-mirra-fondo"
                    >
                      {f.label}
                    </button>
                  );
                }
                const activo = selectedCategory.toLowerCase() === f.slug;
                return (
                  <button
                    key={f.slug}
                    type="button"
                    role="tab"
                    aria-selected={activo}
                    onClick={() => elegirFiltro(f.slug)}
                    className={`shrink-0 rounded-full border px-4 py-2 text-sm font-semibold transition ${activo ? 'border-mirra-tinta bg-mirra-tinta text-white' : 'border-mirra-linea bg-white text-mirra-tinta hover:border-[#d6cfc5]'}`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
          )}
          </FiltrosTienda>
        </div>

        {loading ? (
          // Alto de una pantalla: el pie de página no se ve saltar cuando aparece la lista
          <div className="flex h-64 min-h-screen items-start justify-center pt-24"><Loader2 className="w-10 h-10 sm:w-12 sm:h-12 text-mirra-oro animate-spin" /></div>
        ) : enFavoritos && products.length === 0 ? (
          <div ref={listaRef} className="mx-auto max-w-sm px-4 py-12 text-center text-[13px] leading-relaxed text-mirra-suave sm:text-sm">
            <Heart className="mx-auto mb-2 h-8 w-8 text-mirra-oro" strokeWidth={1.4} />
            {!catalogProducts.some((p) => favoritos.has(p.id)) ? (
              <>
                <h3 className="mb-1.5 font-bell-mt text-[21px] font-normal text-mirra-tinta">Aún no tienes favoritos</h3>
                Toca el corazón de un perfume para guardarlo aquí y encontrarlo rápido después.
              </>
            ) : (
              // Tiene favoritos, pero la búsqueda o los Filtros los esconden
              <>
                <h3 className="mb-1.5 font-bell-mt text-[21px] font-normal text-mirra-tinta">Ningún favorito coincide</h3>
                Prueba con otra búsqueda o quita los Filtros.
              </>
            )}
          </div>
        ) : (
          <div ref={listaRef} className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
            {products.map((p, i) => (
              <CatalogProductCard
                key={p.id}
                product={p}
                tasa={tasaPublic}
                index={i}
                onOpen={abrirFicha}
              />
            ))}
          </div>
        )}

        {conSet && (
          <AvisoSetTodaOcasion productos={catalogProducts} bloqueado={isCartOpen || isCheckoutOpen || filtrosAbiertos || sheetProduct !== null || pedidoRecibido !== null} />
        )}

        {sheetProduct && (
          <ProductQuickSheet
            key={sheetProduct.product.id}
            product={sheetProduct.product}
            origen={sheetProduct.foto}
            tasa={tasaPublic}
            onClose={() => setSheetProduct(null)}
            onAdd={handleAddFromSheet}
            catalogo={catalogProducts}
            onAbrir={(product) => setSheetProduct({ product, foto: null })}
          />
        )}

        <div className={`flex-col items-center justify-center mt-6 sm:mt-8 gap-4 ${enFavoritos && !total ? 'hidden' : 'flex'}`}>
          {/* Info text */}
          <div className="text-xs sm:text-sm text-mirra-suave text-center">
            {total !== null ? `Mostrando página ${page} de ${Math.max(1, Math.ceil((total || 0) / perPage))} — ${total} productos` : ''}
          </div>

          {/* Pagination controls */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            {/* Jump to first page */}
            <button
              className="px-2 sm:px-3 py-1.5 text-xs sm:text-sm rounded-lg border border-mirra-linea bg-white text-mirra-tinta/80 hover:border-[#d6cfc5] transition-colors disabled:opacity-30 disabled:cursor-not-allowed font-medium"
              onClick={() => irAPagina(1)}
              disabled={page === 1}
              title="Ir a la primera página"
            >
              ⏮ Inicio
            </button>

            {/* Previous page */}
            <button
              className="px-3 sm:px-4 py-1.5 text-xs sm:text-sm rounded-lg border border-mirra-linea bg-white text-mirra-tinta/80 hover:border-[#d6cfc5] transition-colors disabled:opacity-30 disabled:cursor-not-allowed font-medium"
              onClick={() => irAPagina(Math.max(1, page - 1))}
              disabled={page === 1}
            >
              ← Anterior
            </button>

            {/* Page numbers */}
            {(() => {
              const totalPages = Math.max(1, Math.ceil((total || 0) / perPage));
              const maxVisiblePages = isMobile ? 3 : 7;
              let startPage = Math.max(1, page - Math.floor(maxVisiblePages / 2));
              let endPage = Math.min(totalPages, startPage + maxVisiblePages - 1);

              // Adjust start if we're near the end
              if (endPage - startPage < maxVisiblePages - 1) {
                startPage = Math.max(1, endPage - maxVisiblePages + 1);
              }

              const pageNumbers = [];

              // First page + ellipsis
              if (startPage > 1) {
                pageNumbers.push(
                  <button
                    key={1}
                    onClick={() => irAPagina(1)}
                    className="hidden sm:flex w-8 h-8 items-center justify-center text-xs sm:text-sm rounded-lg border border-mirra-linea bg-white text-mirra-tinta/80 hover:border-[#d6cfc5] transition-colors font-medium"
                  >
                    1
                  </button>
                );
                if (startPage > 2) {
                  pageNumbers.push(
                    <span key="ellipsis-start" className="hidden sm:inline px-2 text-[#a8a29e]">...</span>
                  );
                }
              }

              // Page number buttons
              for (let i = startPage; i <= endPage; i++) {
                pageNumbers.push(
                  <button
                    key={i}
                    onClick={() => irAPagina(i)}
                    className={`w-8 h-8 flex items-center justify-center text-xs sm:text-sm rounded-lg border transition-all font-medium ${i === page
                      ? 'bg-mirra-tinta text-white border-mirra-tinta'
                      : 'border-mirra-linea bg-white text-mirra-tinta/80 hover:border-[#d6cfc5]'
                      }`}
                  >
                    {i}
                  </button>
                );
              }

              // Ellipsis + last page
              if (endPage < totalPages) {
                if (endPage < totalPages - 1) {
                  pageNumbers.push(
                    <span key="ellipsis-end" className="hidden sm:inline px-2 text-[#a8a29e]">...</span>
                  );
                }
                pageNumbers.push(
                  <button
                    key={totalPages}
                    onClick={() => irAPagina(totalPages)}
                    className="hidden sm:flex w-8 h-8 items-center justify-center text-xs sm:text-sm rounded-lg border border-mirra-linea bg-white text-mirra-tinta/80 hover:border-[#d6cfc5] transition-colors font-medium"
                  >
                    {totalPages}
                  </button>
                );
              }

              return pageNumbers;
            })()}

            {/* Next page */}
            <button
              className="px-3 sm:px-4 py-1.5 text-xs sm:text-sm rounded-lg border border-mirra-linea bg-white text-mirra-tinta/80 hover:border-[#d6cfc5] transition-colors disabled:opacity-30 disabled:cursor-not-allowed font-medium"
              onClick={() => irAPagina(page + 1)}
              disabled={total !== null && page >= Math.max(1, Math.ceil((total || 0) / perPage))}
            >
              Siguiente →
            </button>

            {/* Jump to last page */}
            <button
              className="px-2 sm:px-3 py-1.5 text-xs sm:text-sm rounded-lg border border-mirra-linea bg-white text-mirra-tinta/80 hover:border-[#d6cfc5] transition-colors disabled:opacity-30 disabled:cursor-not-allowed font-medium"
              onClick={() => {
                const totalPages = Math.max(1, Math.ceil((total || 0) / perPage));
                irAPagina(totalPages);
              }}
              disabled={total !== null && page >= Math.max(1, Math.ceil((total || 0) / perPage))}
              title="Ir a la última página"
            >
              Última ⏭
            </button>
          </div>
        </div>
      </div>

      <a
        href="https://wa.me/584141454086?text=Hola%20Mirra%20Perfumer%C3%ADa%2C%20quiero%20consultar%20sobre%20un%20producto%20del%20cat%C3%A1logo."
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Hablar con Mirra Perfumería por WhatsApp"
        className="catalog-whatsapp group fixed bottom-5 right-4 sm:bottom-7 sm:right-7 z-40 inline-flex items-center gap-2 rounded-full border border-white/20 bg-mirra-tinta px-3 py-3 text-sm font-semibold text-white shadow-[0_8px_22px_rgba(0,0,0,0.22)] transition-all duration-300 hover:-translate-y-1 hover:from-primary-600 hover:to-amber-700 hover:shadow-[0_14px_32px_rgba(158,108,57,0.36)] active:translate-y-0 focus:outline-none focus:ring-4 focus:ring-primary-300/40"
      >
        <MessageCircle className="h-5 w-5" strokeWidth={2.2} aria-hidden="true" />
        <span className="max-w-0 overflow-hidden whitespace-nowrap opacity-0 transition-all duration-300 group-hover:max-w-40 group-hover:opacity-100 group-focus-visible:max-w-40 group-focus-visible:opacity-100">
          Habla con nosotros
        </span>
      </a>

      {isCartOpen && (
        <div className="fixed inset-x-0 z-50 flex justify-end" style={{ top: 'var(--vv-top, 0px)', height: 'var(--vv-alto, 100%)' }} aria-labelledby="slide-over-title" role="dialog" aria-modal="true">
          {/* Mientras se escribe, --vv-top/--vv-alto (useBloquearScroll) lo encogen al espacio sobre el teclado */}
          {/* Backdrop with fade effect */}
          <div
            className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm transition-opacity"
            onClick={() => { setIsCartOpen(false); setIsCheckoutOpen(false); }}
          />

          {/* Slide-over panel */}
          <div className={`relative w-full bg-white shadow-2xl flex flex-col h-full transform transition-all duration-300 ease-out animate-in slide-in-from-right ${isCheckoutOpen ? 'max-w-lg bg-site' : 'max-w-md'}`}>

            {/* Header fixed */}
            <div className={`flex items-center justify-between px-6 py-4 border-b z-10 sticky top-0 ${isCheckoutOpen ? 'border-mirra-linea bg-white text-mirra-tinta' : 'border-mirra-linea bg-white'}`}>
              <h2 className={`text-xl font-normal font-bell-mt flex items-center gap-2 text-mirra-tinta`}>
                {isCheckoutOpen ? (
                  <span>
                    Finalizar Compra
                    <span className="mt-1 block font-sans text-xs font-normal text-mirra-suave">
                      {isCheckoutOpen ? 'Indica cómo deseas recibir tu pedido.' : deliveryReview ? 'Revisa los productos y confirma tu método de entrega.' : ''}
                    </span>
                  </span>
                ) : 'Tu Carrito'}
                {!isCheckoutOpen && (
                  <span className="text-sm font-sans font-normal text-mirra-suave bg-mirra-crema px-2 py-0.5 rounded-full">
                    {cartItems.reduce((acc, item) => acc + item.qty, 0)} items
                  </span>
                )}
              </h2>
              <div className="flex items-center gap-1">
                {/* Teléfono: "Vaciar" arriba (abajo solo quedan el total y el botón) */}
                {!isCheckoutOpen && cartItems.length > 0 && (
                  <button
                    type="button"
                    onClick={vaciarCarrito}
                    className="mr-1 rounded-md px-1.5 py-1 text-[12.5px] text-mirra-suave underline underline-offset-[3px] transition-colors hover:text-red-600 sm:hidden"
                  >
                    Vaciar
                  </button>
                )}
                {isCheckoutOpen && (
                  <button
                    onClick={() => setIsCheckoutOpen(false)}
                    className="rounded-full p-2 text-mirra-suave transition-colors hover:bg-mirra-crema hover:text-mirra-tinta"
                    aria-label="Volver al carrito"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                )}
                <button
                  onClick={() => { setIsCartOpen(false); setIsCheckoutOpen(false); }}
                  className={`rounded-full p-2 transition-colors text-mirra-suave hover:bg-mirra-crema hover:text-mirra-tinta`}
                  aria-label="Cerrar carrito"
                >
                  <X className="w-6 h-6" />
                </button>
              </div>
            </div>

            {/* Content Area - Scrollable */}
            <div             className={`flex-1 overflow-y-auto overscroll-contain scrollbar-thin scrollbar-thumb-[#d6cfc5] ${isCheckoutOpen ? 'bg-site px-3 py-4' : 'px-6 py-6'}`}>
              <CheckoutModal
                open
                visible={isCheckoutOpen}
                inline
                items={cartItems}
                couponCode={cuponAplicado?.codigo}
                discountLabel={textoDescuento}
                cartTotal={totalCarrito}
                formatPrice={formatMonto}
                onUpdateQty={updateQty}
                onRemoveItem={removeItem}
                confirmRequest={confirmOrderRequest}
                editDeliveryRequest={editDeliveryRequest}
                initialDelivery={deliveryReview}
                onReview={(review) => {
                  setDeliveryReview(review);
                  setIsCheckoutOpen(false);
                }}
                onSubmittingChange={setCheckoutSubmitting}
                onClose={() => setIsCheckoutOpen(false)}
                onSuccess={(resultado) => {
                  if (resultado?.whatsappUrl) setPedidoRecibido(resultado);
                  clear();
                  quitarCupon();
                  setDeliveryReview(null);
                  setIsCartOpen(false);
                  setIsCheckoutOpen(false);
                  setNombreCliente('');
                  setTelefonoCliente('');
                  setCedulaCliente('');
                  setTipoDocumento('V');
                  setClienteId(null);
                  setClienteExistente(false);
                  setDocumentoConsultado(false);
                }}
              />
              <div className={isCheckoutOpen ? 'hidden' : ''}>
              {avisoAsesora && cartItems.length > 0 && (
                <div className="mb-4 space-y-2">
                  <div className="flex gap-2.5 rounded-xl border border-[#e6d5b0] bg-[#fbf5e8] px-3 py-2.5 text-[12.8px] leading-snug text-mirra-tinta">
                    <span aria-hidden="true">✨</span>
                    <div>
                      <p className="font-semibold">Armado con tu asesora</p>
                      <p>{avisoAsesora.cambiado
                        ? 'Cambiamos lo que tenías antes en el carrito por los perfumes que elegiste con ella.'
                        : 'Revisa los perfumes y, si todo está bien, confirma tu pedido.'}</p>
                    </div>
                  </div>
                  {avisoAsesora.faltan.length > 0 && (
                    <div className="flex gap-2.5 rounded-xl border border-[#ecc9b8] bg-[#fbefe9] px-3 py-2.5 text-[12.8px] leading-snug text-mirra-tinta">
                      <span aria-hidden="true" className="font-semibold">!</span>
                      <div>
                        <p className="font-semibold">{avisoAsesora.faltan.length === 1 ? 'Algo cambió' : 'Algunas cosas cambiaron'}</p>
                        <p>{avisoAsesora.faltan.join('. ')}. Escríbele a tu asesora y te ayuda con otro.</p>
                      </div>
                    </div>
                  )}
                </div>
              )}
              {cartItems.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center space-y-4 opacity-60">
                  <div className="bg-mirra-crema p-6 rounded-full">
                    <Search className="w-12 h-12 text-[#a8a29e]" />
                  </div>
                  <div>
                    <p className="text-lg font-medium text-mirra-tinta">Tu carrito está vacío</p>
                    <p className="text-sm text-mirra-suave max-w-xs mx-auto mt-1">¡Explora nuestra colección y encuentra tu fragancia ideal!</p>
                  </div>
                  <button
                    onClick={() => setIsCartOpen(false)}
                    className="mt-4 px-6 py-2 bg-mirra-tinta text-white rounded-lg hover:bg-black transition-colors text-sm font-medium"
                  >
                    Ver Productos
                  </button>
                </div>
              ) : (
                <div className="space-y-4 pb-20"> {/* pb-20 for extra scroll space */}
                  {deliveryReview && (
                    <>
                    <section className="rounded-xl border border-mirra-linea bg-white px-3 py-2" aria-label="Paso 2 de 2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-[#806747]">Paso 2 de 2 · Revisión</p>
                      <p className="mt-0.5 text-xs text-[#57534e]">Verifica productos y entrega antes de confirmar.</p>
                    </section>
                    <section className="rounded-xl border border-mirra-linea bg-mirra-fondo px-3 py-2.5" aria-label="Método de entrega seleccionado">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold uppercase leading-tight tracking-wide text-[#806747]">Entrega elegida</p>
                          <p className="mt-0.5 text-sm font-semibold leading-tight text-mirra-tinta">{deliveryReview.method}</p>
                          <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5">
                            {deliveryReview.details.map((detail, index) => (
                              <p key={`${index}-${detail}`} className="break-words text-xs leading-snug text-[#57534e]">{detail}</p>
                            ))}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setEditDeliveryRequest((request) => request + 1);
                            setIsCheckoutOpen(true);
                          }}
                          className="shrink-0 rounded-lg px-1.5 py-0.5 text-xs font-medium text-[#806747] underline underline-offset-2"
                        >
                          Editar
                        </button>
                      </div>
                    </section>
                    </>
                  )}
                  {mostrarMayor && configMayor && (
                    <BarraDescuentoMayor
                      config={configMayor}
                      mayor={mayor}
                      tamanosTexto={tamanosTexto}
                      ganaCupon={descuentoElegido === 'cupon' && mayor.descuento > 0}
                    />
                  )}
                  {/* Cart Items List */}
                  {(() => {
                    const { sets, sueltos } = agruparPorSet(cartItems, (it) => it.product.set_etiqueta, (it) => it.product.set_total);
                    const precioLinea = (it: CartItem) => Number(it.product.precio_snapshot ?? it.product.price ?? it.product.precio_venta ?? 0) * (it.qty || 1);
                    const regalos = regalosDelCarrito(cartItems);
                    const fila = (it: CartItem, momento?: { num: string; texto: string }) => {
                      const base = Number((it.product as any).precio_snapshot ?? it.product.price ?? it.product.precio_venta ?? 0);
                      const useConv = tasaPublic && typeof tasaPublic.monto === 'number' && tasaPublic.monto > 0;
                      const priceDisplay = useConv
                        ? `${tasaPublic.simbolo || 'USD'} ${Number(base * Number(tasaPublic.monto)).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                        : `$${Number(base).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

                      const nombreTamano = (it.product as any)?.tamano_nombre ?? (it.product as any)?.tamano?.nombre ?? (it.product as any)?.tamano_nombre;
                      // Solo el tamaño ("30 ml"), no el nombre completo de la presentación
                      const displayTamano = nombreTamano ? presentationLabel(String(nombreTamano)) : null;

                      return (
                        <div key={it.key} className="group relative bg-white p-3 rounded-xl border border-mirra-linea shadow-sm hover:shadow-md transition-shadow">
                        <div className="flex gap-4">
                          {/* Product Image */}
                          <div className="relative w-20 h-20 bg-mirra-fondo rounded-lg overflow-hidden shrink-0 border border-mirra-linea">
                            <FotoProducto
                              product={it.product}
                              ml={mlDeNombre((it.product as any)?.tamano?.nombre)}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                            />
                          </div>

                          {/* Product Details */}
                          <div className="flex-1 min-w-0 flex flex-col justify-between">
                            <div>
                              <div className="flex justify-between items-start gap-2">
                                <div className="min-w-0">
                                {momento && (
                                  <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#57534e]">
                                    <span className="mr-1 font-bell-mt text-xs normal-case tracking-normal text-[#b08a57]">{momento.num}</span>{momento.texto}
                                  </p>
                                )}
                                <h3 className="text-sm font-semibold text-mirra-tinta line-clamp-2 leading-tight">
                                  {nombreTienda(it.product)}
                                </h3>
                                {/* Hasta 2 renglones; solo con nombre Mirra (sin él, el nombre ya es el del original) */}
                                {it.product?.ficha?.nombre_mirra?.trim() && it.product.ficha.inspirado_en?.trim() && (
                                  <p className="mt-0.5 line-clamp-2 text-[11px] leading-tight text-mirra-suave">Inspirado en {it.product.ficha.inspirado_en.trim()}</p>
                                )}
                                </div>
                                <button
                                  onClick={() => removeItem(it.key)}
                                  className="text-[#d6cfc5] hover:text-red-500 p-1 -mt-1 -mr-1 rounded-md hover:bg-red-50 transition-colors"
                                  title="Eliminar producto"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </div>
                              {displayTamano && <p className="text-xs text-mirra-suave mt-0.5">{displayTamano}</p>}
                              {(it.product as any)?.agotado && (
                                <p className="mt-1 inline-block rounded-full bg-mirra-tinta px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">Agotado · quítalo</p>
                              )}
                            </div>

                            <div className="flex items-end justify-between mt-2">
                              <p className="text-sm font-bold text-mirra-tinta">{priceDisplay}</p>

                              {/* Quantity Controls */}
                              <div className="flex items-center border border-mirra-linea rounded-lg bg-mirra-fondo h-8">
                                <button
                                  className="px-2 h-full hover:bg-mirra-crema text-[#57534e] rounded-l-lg transition-colors flex items-center justify-center active:bg-[#e7ded2]"
                                  onClick={() => updateQty(it.key, Math.max(1, (it.qty || 1) - 1))}
                                >-</button>
                                <input
                                  type="number"
                                  min={1}
                                  value={it.qty}
                                  onChange={(e) => { const aviso = updateQty(it.key, Math.max(1, Number(e.target.value || 1))); if (aviso) toast.error(aviso); }}
                                  className="w-8 text-center bg-transparent text-base md:text-sm font-medium focus:outline-none appearance-none m-0 p-0"
                                />
                                <button
                                  className="px-2 h-full hover:bg-mirra-crema text-[#57534e] rounded-r-lg transition-colors flex items-center justify-center active:bg-[#e7ded2]"
                                  onClick={() => { const aviso = updateQty(it.key, (it.qty || 1) + 1); if (aviso) toast.error(aviso); }}
                                >+</button>
                              </div>
                            </div>
                          </div>
                        </div>
                        {/* Campaña "Sube de tamaño": el servidor lo agrega al pedido a precio 0 */}
                        {regalos.has(it.key) && (
                          <div data-regalo className="mt-3 flex items-center gap-3 border-t border-mirra-linea pt-2.5 text-xs">
                            <span className="h-10 w-9 shrink-0 overflow-hidden rounded-md bg-mirra-fondo">
                              <FotoProducto product={it.product} ml={7} alt="" className="h-full w-full object-cover" />
                            </span>
                            <span className="min-w-0 flex-1 text-mirra-tinta">Roll-on de 7 ml{regalos.get(it.key)! > 1 ? ` × ${regalos.get(it.key)}` : ''}<span className="block text-[11px] text-mirra-suave">La misma fragancia</span></span>
                            <span className="font-semibold text-mirra-oro-osc">Regalo</span>
                          </div>
                        )}
                        </div>
                      );
                    };
                    return (
                      <div className="space-y-4">
                        {sets.map((grupo) => {
                          // Dentro del set: día, toda ocasión y noche, en ese orden
                          const orden = (it: CartItem) => { const m = momentoDe(it.product); const i = MOMENTOS_SET.findIndex((x) => x.v === m); return i < 0 ? 9 : i; };
                          const lineas = [...grupo.lineas].sort((a, b) => orden(a) - orden(b));
                          return (
                            <section key={grupo.etiqueta} className="rounded-2xl border border-[#ece6de] bg-[#faf8f5] p-2.5" aria-label={NOMBRE_SET[grupo.etiqueta]}>
                              <div className="flex items-baseline justify-between px-1.5 pb-2 pt-1">
                                <p className="text-[11.5px] font-bold uppercase tracking-[0.18em] text-[#57534e]">
                                  {NOMBRE_SET[grupo.etiqueta]}
                                  <span className="ml-2 text-xs font-normal normal-case tracking-normal text-[#78716c]">{lineas.length} perfumes</span>
                                </p>
                                <button
                                  type="button"
                                  onClick={() => lineas.forEach((it) => removeItem(it.key))}
                                  className="text-xs text-[#78716c] underline underline-offset-[3px] hover:text-[#1c1917]"
                                >
                                  Quitar set
                                </button>
                              </div>
                              <div className="space-y-2">
                                {lineas.map((it) => {
                                  const i = orden(it);
                                  return fila(it, i < 3 ? { num: `0${i + 1}`, texto: ['Día', 'Toda ocasión', 'Noche'][i] } : undefined);
                                })}
                              </div>
                              <div className="flex justify-between px-1.5 pb-0.5 pt-2.5 text-xs text-[#78716c]">
                                <span>Subtotal del set</span>
                                <span className="font-semibold text-[#1c1917]">{formatMonto(lineas.reduce((t, it) => t + precioLinea(it), 0))}</span>
                              </div>
                            </section>
                          );
                        })}
                        {sets.length > 0 && sueltos.length > 0 && (
                          <p className="px-1 pt-1 text-[11.5px] font-bold uppercase tracking-[0.18em] text-[#57534e]">Otros perfumes</p>
                        )}
                        {sueltos.map((it) => fila(it))}
                      </div>
                    );
                  })()}

                  {mostrarMayor && configMayor && mayor.siguiente && !deliveryReview && (
                    <SugerenciasDescuentoMayor
                      catalogo={catalogProducts}
                      items={cartItems}
                      config={configMayor}
                      faltan={mayor.siguiente.faltan}
                      abierto={isCartOpen}
                      formatPrice={formatMonto}
                      onAgregar={handleAddToCart}
                    />
                  )}

                  {/* Checkout Form */}
                  {false && isCheckoutOpen && (
                    <div className="mt-8 pt-6 border-t border-mirra-linea animate-in fade-in slide-in-from-bottom-4 duration-500">
                      <h3 className="text-sm font-bold text-mirra-tinta uppercase tracking-wider mb-4 flex items-center gap-2">
                        <User className="w-4 h-4" /> Datos de Envío
                      </h3>
                      <form onSubmit={async (e) => {
                        e.preventDefault();
                        if (cartItems.length === 0) { toast('El carrito está vacío'); return; }
                        if (hayAgotadosEnCarrito()) return;
                        if (!cedulaCliente.trim()) { toast.error('Ingrese el documento de identificación'); return; }

                        const documentoCompleto = `${tipoDocumento}-${cedulaCliente.trim()}`;
                        const clienteConsultado = await buscarClientePorCedula(documentoCompleto);
                        const clienteEncontrado = Boolean(clienteConsultado) || clienteExistente;
                        const clienteIdActual = clienteId ?? (clienteConsultado ? Number(clienteConsultado.id) : null);
                        const nombreClienteFinal = (clienteConsultado?.nombre ?? nombreCliente ?? '').trim();
                        const telefonoClienteFinal = (clienteConsultado?.telefono ?? telefonoCliente ?? '').trim();

                        if (clienteEncontrado) {
                          if (clienteConsultado) {
                            setClienteId(Number(clienteConsultado.id));
                            setClienteExistente(true);
                            setDocumentoConsultado(true);
                            setNombreCliente(String(clienteConsultado.nombre || ''));
                            setTelefonoCliente(String(clienteConsultado.telefono || ''));
                          }
                        } else {
                          if (!nombreCliente.trim()) { toast.error('Ingrese nombre del cliente'); return; }
                          if (!telefonoCliente.trim()) { toast.error('Ingrese teléfono del cliente'); return; }
                        }

                        const lineas = cartItems.map((it) => {
                          const p: any = it.product as any;
                          const cantidad = Number(it.qty || 0);
                          const precioSnapshot = Number(p.precio_snapshot ?? p.price ?? p.precio_venta ?? 0) || 0;
                          const base: any = { producto_id: it.product.id, cantidad };
                          const tid = p?.tamano?.id ?? p?.tamano_id ?? p?.formula?.id ?? p?.formula_id ?? undefined;
                          const tname = p?.tamano?.nombre ?? p?.tamano_nombre ?? p?.formula?.nombre ?? p?.formula_nombre ?? undefined;
                          if (tid !== undefined && tid !== null) { base.tamano_id = Number(tid); base.formula_id = Number(tid); }
                          if (tname !== undefined && tname !== null) { base.tamano_nombre = String(tname); base.formula_nombre = String(tname); }
                          base.precio_venta = Number(precioSnapshot);
                          base.subtotal = Number(precioSnapshot) * cantidad;
                          return base;
                        });

                        const productosSnapshot = cartItems.map((it) => {
                          const p: any = it.product as any;
                          const precioSnapshotRaw = p.precio_snapshot ?? p.price ?? p.precio_venta ?? undefined;
                          const precioSnapshot = precioSnapshotRaw !== undefined && precioSnapshotRaw !== null ? Number(precioSnapshotRaw) : undefined;
                          const tid = p?.tamano?.id ?? p?.tamano_id ?? p?.formula?.id ?? p?.formula_id ?? undefined;
                          const tname = p?.tamano?.nombre ?? p?.tamano_nombre ?? p?.formula?.nombre ?? p?.formula_nombre ?? undefined;
                          return {
                            id: undefined,
                            producto_id: it.product.id,
                            cantidad: Number(it.qty || 0),
                            producto_nombre: it.product.name,
                            ...(precioSnapshot !== undefined ? { precio_venta: precioSnapshot } : {}),
                            image_url: p.image_url ?? p.image ?? undefined,
                            ...(precioSnapshot !== undefined ? { subtotal: Number(precioSnapshot) * Number(it.qty || 0) } : {}),
                            formula_id: tid !== undefined ? Number(tid) : undefined,
                            formula_nombre: tname !== undefined ? String(tname) : undefined,
                            tamano_id: tid !== undefined ? Number(tid) : undefined,
                            tamano_nombre: tname !== undefined ? String(tname) : undefined,
                          };
                        });

                        // Etiqueta del set en cada línea (para mostrar el pedido agrupado)
                        const etiquetasSet = etiquetasParaEnviar(cartItems, (it) => it.product.set_etiqueta, (it) => it.product.set_total);
                        productosSnapshot.forEach((p, i) => { const e = etiquetasSet.get(cartItems[i]); if (e) Object.assign(p, { set_etiqueta: e }); });
                        const payload = {
                          cliente_id: clienteIdActual ?? undefined,
                          nombre_cliente: nombreClienteFinal,
                          telefono: telefonoClienteFinal,
                          cedula: documentoCompleto,
                          lineas,
                          _preserve_productos: true,
                          productos: productosSnapshot,
                        } as any;
                        if (tasaPublic && typeof tasaPublic.monto === 'number' && tasaPublic.monto > 0) {
                          payload.tasa_cambio_monto = tasaPublic.monto;
                        }
                        if (cuponAplicado?.codigo) {
                          payload.cupon_codigo = String(cuponAplicado.codigo).toUpperCase();
                        }

                        try {
                          setCheckoutLoading(true);
                          await createPedidoVentaPublic(payload);
                          setCheckoutSuccess(true);
                          setTimeout(() => setCheckoutSuccess(false), 2500);
                          toast.success('¡Pedido enviado con éxito!');
                          clear();
                          quitarCupon();
                          setIsCartOpen(false);
                          setIsCheckoutOpen(false);
                          setNombreCliente(''); setTelefonoCliente(''); setCedulaCliente(''); setTipoDocumento('V');
                          setClienteId(null); setClienteExistente(false); setDocumentoConsultado(false);
                        } catch (err: any) {
                          console.error('Error creando pedido:', err);
                          const rawError = String(err?.message || 'Error al crear pedido');
                          let mensajeError = rawError;
                          let esErrorCupon = false;
                          try {
                            const parsed = JSON.parse(rawError);
                            if (parsed && typeof parsed === 'object') {
                              if (parsed.cupon_invalido) esErrorCupon = true;
                              if (parsed.error) mensajeError = String(parsed.error);
                            }
                          } catch (e) { /* noop: el backend puede responder con texto plano */ }
                          if (/cup[oó]n/i.test(rawError)) esErrorCupon = true;
                          toast.error(mensajeError);
                          // Si el cupón fue rechazado (vencido o sin usos) se libera para que el cliente pueda quitarlo
                          if (esErrorCupon) quitarCupon();
                        } finally {
                          setCheckoutLoading(false);
                        }
                      }} className="space-y-4">
                        <div className="space-y-3">
                          <div>
                            <label className="block text-xs font-semibold text-[#44403c] mb-1 ml-1">Documento de identificación</label>
                            <div className="flex gap-2">
                              <select
                                aria-label="Tipo de documento"
                                value={tipoDocumento}
                                onChange={(e) => {
                                  setTipoDocumento(e.target.value);
                                  setClienteId(null);
                                  setClienteExistente(false);
                                  setDocumentoConsultado(false);
                                  setNombreCliente('');
                                  setTelefonoCliente('');
                                }}
                                className="w-20 px-2 py-2 bg-mirra-fondo border border-mirra-linea rounded-lg text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-[#e9dccb] focus:bg-white transition-all"
                              >
                                <option value="V">V</option>
                                <option value="J">J</option>
                                <option value="G">G</option>
                                <option value="E">E</option>
                              </select>
                              <div className="relative flex-1">
                                <FileText className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#a8a29e]" />
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  placeholder="12345678"
                                  value={cedulaCliente}
                                  onChange={(e) => {
                                    setCedulaCliente(e.target.value.replace(/\D/g, ''));
                                    setClienteId(null);
                                    setClienteExistente(false);
                                    setDocumentoConsultado(false);
                                    setNombreCliente('');
                                    setTelefonoCliente('');
                                  }}
                                  onBlur={() => void buscarClientePorCedula(`${tipoDocumento}-${cedulaCliente}`)}
                                  className="w-full pl-9 pr-4 py-2 bg-mirra-fondo border border-mirra-linea rounded-lg text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-[#e9dccb] focus:bg-white transition-all"
                                />
                              </div>
                            </div>
                            {buscandoCliente && <p className="mt-1 ml-1 text-xs text-mirra-suave">Consultando cliente...</p>}
                            {clienteExistente && <p className="mt-1 ml-1 text-xs text-green-600">¡Bienvenido de vuelta! Tu lealtad hace crecer la familia Mirra. Disfruta tu compra de hoy.</p>}
                          </div>

                          {documentoConsultado && !clienteExistente && <div>
                            <label className="block text-xs font-semibold text-[#44403c] mb-1 ml-1">Nombre Completo</label>
                            <div className="relative">
                              <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#a8a29e]" />
                              <input
                                type="text"
                                placeholder="Tu nombre"
                                value={nombreCliente}
                                onChange={(e) => setNombreCliente(e.target.value)}
                                className="w-full pl-9 pr-4 py-2 bg-mirra-fondo border border-mirra-linea rounded-lg text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-[#e9dccb] focus:bg-white transition-all"
                              />
                            </div>
                          </div>}

                          {clienteExistente && <div>
                            <label className="block text-xs font-semibold text-[#44403c] mb-1 ml-1">Nombre Completo</label>
                            <div className="relative">
                              <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#a8a29e]" />
                              <input
                                type="text"
                                value={nombreCliente}
                                readOnly
                                className="w-full pl-9 pr-4 py-2 bg-mirra-crema border border-mirra-linea rounded-lg text-base md:text-sm text-[#44403c]"
                              />
                            </div>
                          </div>}

                          {documentoConsultado && !clienteExistente && <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className="block text-xs font-semibold text-[#44403c] mb-1 ml-1">Teléfono</label>
                              <div className="relative">
                                <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#a8a29e]" />
                                <input
                                  type="tel"
                                  placeholder="04129465465"
                                  value={telefonoCliente}
                                  onChange={(e) => setTelefonoCliente(e.target.value)}
                                  className="w-full pl-9 pr-4 py-2 bg-mirra-fondo border border-mirra-linea rounded-lg text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-[#e9dccb] focus:bg-white transition-all"
                                />
                              </div>
                            </div>
                          </div>}
                        </div>

                        <div className="flex gap-3 pt-2">
                          <button
                            type="button"
                            onClick={() => setIsCheckoutOpen(false)}
                            className="flex-1 py-2.5 bg-white border border-mirra-linea text-[#44403c] rounded-lg hover:bg-mirra-fondo font-medium text-sm transition-colors"
                          >
                            Cancelar
                          </button>
                          <button
                            type="submit"
                            disabled={checkoutLoading || checkoutSuccess}
                            className={`flex-[2] py-2.5 rounded-lg text-[#44403c] font-medium text-sm shadow-md flex items-center justify-center gap-2 transition-all ${checkoutSuccess
                              ? 'bg-green-600 hover:bg-green-700'
                              : 'bg-gradient-to-r from-copper-600 to-amber-600 hover:from-copper-700 hover:to-amber-700'
                              }`}
                          >
                            {checkoutLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : (checkoutSuccess ? '¡Enviado!' : 'Confirmar Pedido')}
                          </button>
                        </div>
                      </form>
                    </div>
                  )}
                </div>
              )}
              </div>
            </div>

            {/* Footer with Total and Actions (Fixed at bottom) */}
            {cartItems.length > 0 && !isCheckoutOpen && (
              <div className="border-t border-mirra-linea bg-white px-4 pb-[calc(12px+env(safe-area-inset-bottom))] pt-2.5 shadow-[0_-6px_16px_rgba(40,30,20,0.05)] z-20 sticky bottom-0 sm:p-6">
                {/* Teléfonos muy pequeños (menos de 360 px): menos relleno para que se vean más los perfumes del carrito */}
                {/* Cupón: una sola línea; el campo se abre solo si el cliente lo toca */}
                <div className="mb-2 sm:mb-3">
                  {cuponAplicado ? (
                    <div>
                      <div className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50 px-2.5 py-1.5">
                        <p className="flex min-w-0 items-center gap-1.5 text-sm text-emerald-800">
                          <Check className="h-4 w-4 shrink-0" />
                          <span className="truncate">
                            Cupón <strong>{cuponAplicado.codigo}</strong> −{cuponAplicado.descuento_porcentaje}%
                          </span>
                        </p>
                        <button
                          type="button"
                          onClick={quitarCupon}
                          className="-mr-1 shrink-0 rounded-md p-1 text-emerald-600 transition-colors hover:bg-emerald-100 hover:text-emerald-800"
                          title="Quitar cupón"
                          aria-label="Quitar cupón"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                      {descuentoElegido === 'mayor' && (
                        <p className="mt-1 text-xs font-medium text-amber-700">
                          Tu descuento al mayor ({mayor.porcentaje}%) es más alto: se aplica ese en lugar del cupón.
                        </p>
                      )}
                    </div>
                  ) : !cuponAbierto ? (
                    <button
                      type="button"
                      onClick={() => setCuponAbierto(true)}
                      className="flex w-full items-center justify-between gap-2 py-1 text-sm text-[#57534e] transition-colors hover:text-mirra-tinta"
                      aria-expanded={false}
                    >
                      <span className="flex items-center gap-1.5">
                        <TicketPercent className="h-4 w-4" /> ¿Tienes un cupón?
                      </span>
                      <span className="font-semibold text-mirra-tinta">Aplicar ›</span>
                    </button>
                  ) : (
                    <>
                      <div className="mb-1.5 flex items-center justify-between">
                        <label htmlFor="cupon-carrito" className="flex items-center gap-1.5 text-xs font-semibold text-[#44403c]">
                          <TicketPercent className="w-4 h-4" /> Código de cupón
                        </label>
                        <button
                          type="button"
                          onClick={() => { setCuponAbierto(false); setCuponCodigo(''); setCuponError(''); }}
                          className="rounded-md p-1 text-[#a8a29e] transition-colors hover:bg-mirra-crema hover:text-[#57534e]"
                          aria-label="Cerrar cupón"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="flex gap-2">
                        <input
                          id="cupon-carrito"
                          autoFocus
                          type="text"
                          value={cuponCodigo}
                          onChange={(e) => { setCuponCodigo(e.target.value.toUpperCase()); setCuponError(''); }}
                          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void aplicarCupon(); } }}
                          placeholder="Ingresa tu código"
                          className="min-w-0 flex-1 rounded-lg border border-mirra-linea bg-mirra-fondo px-3 py-2 text-base md:text-sm uppercase focus:border-[#cdbfae] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#e9dccb] transition-all"
                        />
                        <button
                          type="button"
                          onClick={() => void aplicarCupon()}
                          disabled={cuponCargando}
                          className="shrink-0 rounded-lg bg-mirra-tinta px-4 py-2 text-sm font-semibold text-white hover:bg-black transition-colors disabled:opacity-60 flex items-center gap-2"
                        >
                          {cuponCargando ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                          Aplicar
                        </button>
                      </div>
                      {cuponError && <p className="mt-1.5 text-xs text-red-600">{cuponError}</p>}
                    </>
                  )}
                </div>

                {(descuentoCupon > 0 || descuentoMayor > 0) && (
                  <div className="mb-2.5 space-y-1 sm:mb-4 rounded-xl bg-emerald-50/70 px-3 py-2 text-sm">
                    <div className="flex justify-between text-[#57534e]">
                      <span>Subtotal</span>
                      <span>{formatMonto(subtotalCarrito)}</span>
                    </div>
                    <div className="flex justify-between gap-2 text-emerald-700 font-medium">
                      <span>
                        {descuentoMayor > 0
                          ? `Descuento (${mayor.porcentaje}%)`
                          : `Descuento cupón (${cuponAplicado?.descuento_porcentaje}%)`}
                      </span>
                      <span>-{formatMonto(descuentoMayor > 0 ? descuentoMayor : descuentoCupon)}</span>
                    </div>
                  </div>
                )}

                {!isCheckoutOpen && faltan7ml > 0 && (
                  <p role="status" className="mb-2.5 rounded-lg sm:mb-3 border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                    {avisoSieteMl(faltan7ml)}
                  </p>
                )}

                {/* Teléfono (opción B): total a la izquierda y el botón a la derecha, en una fila.
                    Tablet y PC: el total arriba con la entrega al lado, y abajo vaciar + botón (como antes). */}
                <div className="flex items-center gap-3 sm:block">
                  <div className="shrink-0 sm:mb-4 sm:flex sm:items-end sm:justify-between">
                    <div>
                      <p className="text-[12px] text-mirra-suave sm:text-sm">{descuentoElegido ? 'Total con descuento' : 'Total estimado'}</p>
                      <p className="mt-0.5 text-xl font-bold leading-none text-mirra-tinta sm:mt-1 sm:text-2xl">
                        {formatMonto(totalCarrito)}
                      </p>
                      {!isCheckoutOpen && (
                        <p className="mt-1 text-[11px] font-medium text-green-700 sm:hidden">{deliveryReview?.method || 'Envío por coordinar'}</p>
                      )}
                    </div>
                    {!isCheckoutOpen && (
                      <p className="hidden rounded-md bg-green-50 px-2 py-1 text-xs font-medium text-green-600 sm:block">
                        {deliveryReview?.method || 'Envío por coordinar'}
                      </p>
                    )}
                  </div>

                {!isCheckoutOpen ? (
                  <>
                  <div className="flex min-w-0 flex-1 gap-3">
                    <button
                      onClick={vaciarCarrito}
                      className="hidden px-4 py-3 border border-mirra-linea rounded-xl text-[#57534e] hover:bg-mirra-fondo hover:text-red-500 hover:border-red-200 transition-colors sm:block"
                      title="Vaciar carrito"
                    >
                      <Trash2 className="w-5 h-5" />
                    </button>
                    <button
                      onClick={() => {
                        if (faltan7ml > 0) { toast.error(avisoSieteMl(faltan7ml)); return; }
                        if (hayAgotadosEnCarrito()) return;
                        if (deliveryReview) {
                          setConfirmOrderRequest((request) => request + 1);
                        } else {
                          medirInicioPedido(cartItems, totalCarrito);
                          setIsCheckoutOpen(true);
                        }
                      }}
                      disabled={checkoutSubmitting || faltan7ml > 0}
                      className={`flex-1 bg-mirra-tinta text-white font-semibold py-3 px-4 text-[14px] sm:px-6 sm:text-base rounded-xl hover:bg-black transition-transform active:scale-[0.98] shadow-lg flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-60 ${checkoutSubmitting ? 'disabled:cursor-wait' : 'disabled:cursor-not-allowed'}`}
                    >
                      <span>{checkoutSubmitting ? 'Confirmando...' : deliveryReview ? 'Confirmar pedido' : 'Finalizar compra'}</span>
                      {deliveryReview ? <Check className="w-4 h-4" /> : <Send className="w-4 h-4" />}
                    </button>
                  </div>
                  </>
                ) : null}
                </div>
                {!isCheckoutOpen && (
                  <>
                  {/* Debajo de "Confirmar pedido", antes de tocarlo (enlaces en otra pestaña para no perder el pedido) */}
                  {deliveryReview && (
                    <p className="mt-2.5 text-center text-[11px] leading-relaxed text-mirra-suave">
                      Al enviar tu pedido aceptas los{' '}
                      <a href="/terminos" target="_blank" rel="noopener noreferrer" className="text-mirra-tinta underline underline-offset-2">Términos y condiciones</a>
                      {' '}y la{' '}
                      <a href="/privacidad" target="_blank" rel="noopener noreferrer" className="text-mirra-tinta underline underline-offset-2">Política de privacidad</a>.
                    </p>
                  )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Pedido recibido: WhatsApp se abre solo; este botón es por si no se abrió */}
      {pedidoRecibido && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-gray-900/60 px-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="pedido-recibido-titulo">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-100">
              <Check className="h-7 w-7 text-green-600" />
            </div>
            <h2 id="pedido-recibido-titulo" className="mt-4 font-bell-mt text-2xl font-normal text-mirra-tinta">
              ¡Pedido{pedidoRecibido.pedidoId ? ` #${pedidoRecibido.pedidoId}` : ''} recibido!
            </h2>
            <p className="mt-2 text-[15px] leading-relaxed text-[#57534e]">
              Último paso: envíanos tu pedido por WhatsApp para confirmarlo. Solo toca <strong>Enviar</strong>.
            </p>
            <a
              href={pedidoRecibido.whatsappUrl}
              data-medir="pedido"
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-[#25D366] px-5 py-3.5 text-base font-bold text-white shadow-lg transition hover:bg-[#1ebe5b] active:scale-[0.98]"
            >
              <MessageCircle className="h-5 w-5" />
              Enviar pedido por WhatsApp
            </a>
            <button
              type="button"
              onClick={() => setPedidoRecibido(null)}
              className="mt-3 w-full rounded-xl px-5 py-2.5 text-sm font-medium text-mirra-suave transition hover:bg-mirra-fondo"
            >
              Volver a la tienda
            </button>
          </div>
        </div>
      )}
      <Footer />
    </div>
  );
}
