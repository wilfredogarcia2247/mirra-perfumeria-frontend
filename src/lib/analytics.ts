import type { Product } from '@/lib/types';
import { mlDeNombre, nombreTienda } from '@/lib/fichaTienda';
import { loadGoogleAdsTag } from '@/lib/google-ads';

// Google Analytics de la tienda: visitas, perfumes abiertos, carrito, pedidos y toques a WhatsApp.
// - NUNCA mandar datos del cliente (nombre, cédula, teléfono, dirección, ni el enlace de WhatsApp del pedido).
// - Solo cuenta en la tienda publicada: no en local ni en el panel.
// - Las páginas las cuenta `contarPagina` (en Analytics está apagado el conteo automático por cambio de dirección).
const ID = 'G-HL906MKPXF';
const SITIOS = ['www.mirraperfumeria.com', 'mirraperfumeria.com'];

const activo = !import.meta.env.DEV && typeof window !== 'undefined' && SITIOS.includes(window.location.hostname);

// De la dirección solo se mandan los datos de campaña (de dónde viene la visita)
const CAMPANA = /^(utm_[a-z_]+|gclid|gbraid|wbraid|fbclid|srsltid)$/;
function direccionLimpia(): string {
  const params = new URLSearchParams();
  new URLSearchParams(window.location.search).forEach((valor, clave) => {
    if (CAMPANA.test(clave)) params.set(clave, valor);
  });
  const resto = params.toString();
  return `${window.location.origin}${window.location.pathname}${resto ? `?${resto}` : ''}`;
}

// Empieza cuando la página terminó de cargar, para no quitarle velocidad a la tienda
let listo: Promise<void> | null = null;
function preparar(): Promise<void> {
  if (listo) return listo;
  listo = new Promise<void>((resolve) => {
    if (document.readyState === 'complete') resolve();
    else window.addEventListener('load', () => resolve(), { once: true });
  })
    .then(() => new Promise<void>((resolve) => { window.setTimeout(resolve, 1000); }))
    .then(() => {
      void loadGoogleAdsTag(); // crea window.gtag (la misma etiqueta de Google Ads)
      window.gtag?.('config', ID, {
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
      });
    });
  return listo;
}

function enviar(evento: string, datos: Record<string, unknown> = {}) {
  if (!activo) return;
  // La dirección se toma ahora: el envío puede salir un poco después
  const completo = { page_location: direccionLimpia(), page_title: document.title, ...datos, send_to: ID };
  void preparar().then(() => window.gtag?.('event', evento, completo));
}

// ── Páginas ──────────────────────────────────────────────────────────────
let ultimaRuta = '';
let ultimaDireccion = '';
let espera: number | undefined;

/** Cuenta la página que se ve ahora (una sola vez aunque se llame dos veces seguidas). */
export function contarPagina() {
  if (!activo) return;
  window.clearTimeout(espera);
  // Un momento: al entrar a un perfume la dirección cambia dos veces seguidas
  espera = window.setTimeout(() => {
    const ruta = window.location.pathname;
    if (ruta === ultimaRuta) return;
    const direccion = direccionLimpia();
    enviar('page_view', ultimaDireccion ? { page_referrer: ultimaDireccion } : {});
    ultimaRuta = ruta;
    ultimaDireccion = direccion;
  }, 300);
}

/** Enciende o apaga la medición: fuera de la tienda (login, panel) no se cuenta nada. */
export function medirTienda(encendido: boolean) {
  if (!activo) return;
  (window as unknown as Record<string, unknown>)[`ga-disable-${ID}`] = !encendido;
  if (!encendido) {
    window.clearTimeout(espera);
    ultimaRuta = '';
  }
}

// ── Perfumes, carrito y pedido (montos en dólares) ───────────────────────
type Linea = { product: Product; qty: number };
const redondo = (n: number) => Math.round(n * 100) / 100;

function articulo({ product, qty }: Linea) {
  const p = product as any;
  const ml = mlDeNombre(p?.tamano?.nombre ?? p?.formula?.nombre);
  return {
    item_id: String(p?.id ?? ''),
    item_name: nombreTienda(product),
    ...(ml ? { item_variant: `${ml} ml` } : {}),
    price: redondo(Number(p?.precio_snapshot ?? p?.price ?? p?.precio_venta ?? 0)),
    quantity: qty,
  };
}

function enviarVenta(evento: string, lineas: Linea[], total?: number, extra: Record<string, unknown> = {}) {
  if (!activo) return;
  // Medir nunca puede dañar el carrito ni el pedido
  try {
    const items = lineas.map(articulo);
    const value = redondo(total ?? items.reduce((s, it) => s + it.price * it.quantity, 0));
    enviar(evento, { currency: 'USD', value, items, ...extra });
  } catch { /* sin medición */ }
}

export function medirPerfume(product: Product) {
  if (!activo) return;
  try {
    enviar('view_item', { items: [{ item_id: String(product.id), item_name: nombreTienda(product) }] });
  } catch { /* sin medición */ }
}
export const medirAgregar = (product: Product, qty: number) => enviarVenta('add_to_cart', [{ product, qty }]);
export const medirInicioPedido = (lineas: Linea[], total: number) => enviarVenta('begin_checkout', lineas, total);
export const medirPedido = (pedidoId: unknown, lineas: Linea[], total?: number) =>
  enviarVenta('purchase', lineas, total, { transaction_id: String(pedidoId ?? '') });

/** Toque a un enlace de WhatsApp: solo dice desde dónde, nunca el enlace (lleva los datos del cliente). */
export function medirWhatsapp(e: MouseEvent) {
  const enlace = (e.target as Element | null)?.closest?.('a[href*="wa.me/"], a[href*="api.whatsapp.com/"]');
  if (!enlace) return;
  enviar('toque_whatsapp', { lugar: enlace.getAttribute('data-medir') ?? 'consulta' });
}
