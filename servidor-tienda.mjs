// Servidor de la tienda (reemplaza a "sirv dist --single").
// Entrega los archivos de la tienda (carpeta dist) y además, para que Google encuentre los perfumes:
//  - /perfume/<nombre>-<id>: la página ya trae escritos el nombre, "inspirado en", notas, tamaños,
//    foto y disponibilidad (Google la lee sin tener que armar la tienda). Luego la tienda se carga
//    normal con ese perfume abierto.
//  - Portada, Hombre, Mujer e inspirados en árabes o en nicho: la página ya trae escrita su lista de perfumes con enlaces.
//  - /sitemap.xml: lista de todas las páginas y perfumes visibles.
//  - Direcciones que no existen responden 404 (antes respondían "todo bien").
//  - mirraperfumeria.com (sin www) pasa a www.mirraperfumeria.com.
//  - Comprime los archivos (gzip/brotli) y deja guardados en el teléfono los que nunca cambian (/assets).
// Sin dependencias: solo Node 20.
//
// Variables (opcionales):
//  PORT          puerto (80 por defecto)
//  SITIO_URL     dirección pública de la tienda (https://www.mirraperfumeria.com)
//  CATALOGO_URL  catálogo público (https://api.mirraperfumeria.com/api/productos/catalogo)
//
// OJO: si se agrega una página nueva en src/App.tsx, agregarla también en RUTAS_TIENDA o RUTAS_PANEL
// (si no, se ve igual pero responde 404 a Google).

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dist');
const PUERTO = Number(process.env.PORT) || 80;
const SITIO = String(process.env.SITIO_URL || 'https://www.mirraperfumeria.com').replace(/\/$/, '');
const HOST_CANONICO = new URL(SITIO).host; // www.mirraperfumeria.com
const HOST_SIN_WWW = HOST_CANONICO.replace(/^www\./, ''); // mirraperfumeria.com
const CATALOGO_URL = process.env.CATALOGO_URL || 'https://api.mirraperfumeria.com/api/productos/catalogo';

// ---------- Páginas de la aplicación (copiadas de src/App.tsx) ----------
const RUTAS_TIENDA = ['/', '/perfumes-arabes', '/perfumes-nicho', '/perfumes-al-mayor', '/about', '/comunidad', '/set-toda-ocasion', '/rastreo', '/terminos', '/privacidad'];
const PREFIJOS_TIENDA = ['/categoria/', '/perfume/', '/p/'];
// Panel y login: existen, pero Google no debe guardarlas
const RUTAS_PANEL = ['/login', '/influencer', '/dashboard', '/productos', '/proveedores', '/almacenes', '/formulas',
  '/tamanos', '/pedidos', '/reportes', '/tasas-cambio', '/usuarios', '/marcas', '/contactos',
  '/bancos', '/categorias', '/pagos', '/contabilidad', '/movimientos'];
const PREFIJOS_PANEL = ['/reportes/', '/admin/'];
const SLUG_FAVORITOS = 'favoritos';
const RUTA_AL_MAYOR = '/perfumes-al-mayor';

// Título y descripción de cada página (los mismos que usa la tienda para la pestaña)
const PAGINAS_SEO = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'src', 'lib', 'paginasSeo.json'), 'utf8'));
  } catch (e) {
    console.error('[tienda] No se pudo leer src/lib/paginasSeo.json:', e.message);
    return {};
  }
})();

// Casas y textos de /perfumes-arabes y /perfumes-nicho (los mismos que usa src/lib/colecciones.ts)
const leerColeccion = (archivo, respaldo) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'src', 'lib', archivo), 'utf8'));
  } catch (e) {
    console.error(`[tienda] No se pudo leer src/lib/${archivo}:`, e.message);
    return { ...respaldo, texto: '', casas: [] };
  }
};
const COLECCIONES = [
  leerColeccion('perfumesArabes.json', { ruta: '/perfumes-arabes', titulo: 'Perfumes inspirados en árabes' }),
  leerColeccion('perfumesNicho.json', { ruta: '/perfumes-nicho', titulo: 'Perfumes inspirados en nicho' }),
];

// ---------- Utilidades ----------
const escapar = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// JSON dentro de <script>: que "</script>" no corte la etiqueta
const jsonSeguro = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
const sinNumero = (s) => String(s || '').replace(/^\s*\d+\.\s*/, '').trim();
const aHttps = (u) => String(u || '').replace(/^http:\/\//i, 'https://');

// Igual que slugPerfume de src/lib/compartir.ts
function slugPerfume(p) {
  const base = sinNumero(p.nombre)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return `${base || 'perfume'}-${p.id}`;
}
// Igual que slugifyCategory de src/lib/catalogoPublico.ts
const slugCategoria = (n) => String(n || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

// "56. CH GOOD GIRL" -> "CH Good Girl" (como en el enlace de compartir del backend)
function nombreBonito(nombre) {
  return sinNumero(nombre).toLowerCase().split(' ')
    .map((w) => (/\./.test(w) || /^(ch|vs|ysl|dg|cr|jpg|ck)$/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}
const tamanoDe = (nombreFormula) => {
  const m = String(nombreFormula || '').match(/(\d+(?:[.,]\d+)?)\s*ml/i);
  return m ? Number(m[1].replace(',', '.')) : null;
};
// "jengibre e incienso": antes de "i"/"hi" (no hie-, hia-...) va "e" (igual que src/lib/unirConY.ts)
const yOe = (w) => { const s = String(w ?? '').trim().toLowerCase(); return /^h?[ií]/.test(s) && !/^hi[aeouáéóú]/.test(s) ? 'e' : 'y'; };
const lista = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${yOe(xs[xs.length - 1])} ${xs[xs.length - 1]}`);
const minus = (s) => String(s || '').toLowerCase();

// ---------- Catálogo (se guarda 10 minutos; si falla, se usa el último que se tenga) ----------
let catalogo = null;
let catalogoHora = 0;
let catalogoPidiendo = null;
const VIGENCIA_MS = 10 * 60 * 1000;

async function pedirCatalogo() {
  const r = await fetch(CATALOGO_URL, { signal: AbortSignal.timeout(15000), headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error(`catálogo respondió ${r.status}`);
  const datos = await r.json();
  const productos = Array.isArray(datos) ? datos : (datos.items || datos.data || []);
  if (!Array.isArray(productos)) throw new Error('catálogo sin lista de productos');
  catalogo = productos;
  catalogoHora = Date.now();
  return catalogo;
}

async function obtenerCatalogo() {
  const vencido = Date.now() - catalogoHora > VIGENCIA_MS;
  if (catalogo && !vencido) return catalogo;
  if (!catalogoPidiendo) {
    catalogoPidiendo = pedirCatalogo()
      .catch((e) => { console.error('[tienda] No se pudo leer el catálogo:', e.message); return catalogo; })
      .finally(() => { catalogoPidiendo = null; });
  }
  // Con uno viejo guardado no se espera: se entrega ese y se actualiza por detrás
  return catalogo || catalogoPidiendo;
}

// ---------- Datos de un perfume para Google ----------
function datosPerfume(p) {
  const ficha = p.ficha || {};
  const nombreMirra = String(ficha.nombre_mirra || '').trim();
  const inspirado = String(ficha.inspirado_en || '').trim();
  const nombre = nombreMirra || nombreBonito(p.nombre);
  const titulo = nombreMirra
    ? `${nombreMirra}, inspirado en ${inspirado || nombreBonito(p.nombre)} | Mirra Perfumería Maracaibo`
    : `${nombre}${inspirado ? `, inspirado en ${inspirado}` : ''} | Mirra Perfumería Maracaibo`;

  const para = { hombre: 'para hombre', mujer: 'para mujer', unisex: 'unisex' }[minus(ficha.para)] || '';
  const notas = ficha.notas || {};
  const todasNotas = [...(notas.salida || []), ...(notas.corazon || []), ...(notas.fondo || [])].filter(Boolean);

  const presentaciones = (p.formulas || [])
    .map((f) => ({ ml: tamanoDe(f.nombre), precio: Number(f.precio_venta), agotada: Boolean(f.agotada) }))
    .filter((f) => f.ml && Number.isFinite(f.precio) && f.precio > 0)
    .sort((a, b) => a.ml - b.ml);
  const agotado = Boolean(p.agotado) || (presentaciones.length > 0 && presentaciones.every((f) => f.agotada));

  const partes = [`Perfume ${para}`.replace(/\s+$/, '')];
  if (inspirado) partes[0] += ` inspirado en ${inspirado}`;
  let descripcion = `${nombre}: ${minus(partes[0].charAt(0)) + partes[0].slice(1)}`;
  if (todasNotas.length) descripcion += `, con notas de ${lista(todasNotas.slice(0, 5).map(minus))}`;
  descripcion += '.';
  if (presentaciones.length) descripcion += ` ${lista(presentaciones.map((f) => String(f.ml)))} ml.`;
  descripcion += agotado
    ? ' Agotado por el momento.'
    : ' Pide por WhatsApp con delivery en Maracaibo o retira en tienda.';

  const foto = /^https?:\/\//i.test(ficha?.fotos?.huele || '') ? aHttps(ficha.fotos.huele)
    : /^https?:\/\//i.test(p.image_url || '') ? aHttps(p.image_url) : `${SITIO}/logoColor.png`;

  return { nombre, nombreMirra, inspirado, titulo, descripcion, para, notas, presentaciones, agotado, foto,
    url: `${SITIO}/perfume/${slugPerfume(p)}` };
}

// ---------- Listas de perfumes y parecidos ----------
const plano = (t) => ` ${String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;
const deColeccion = ({ casas }) => (p) => {
  const texto = plano(`${p.ficha?.casa || ''} ${p.nombre}`);
  return casas.some((c) => texto.includes(` ${c} `));
};
const deCategoria = (slug) => (p) => (p.categorias || []).some((c) => slugCategoria(c?.nombre) === slug);

// Parecidos disponibles: notas en común (1 punto), familias (2) y mismo público, como en la ficha de la tienda
const notasDe = (p) => {
  const n = p.ficha?.notas || {};
  return new Set([...(n.salida || []), ...(n.corazon || []), ...(n.fondo || [])].map((x) => plano(x).trim()));
};
function parecidosDe(p, productos, max = 8) {
  const mias = notasDe(p);
  const familias = p.ficha?.familias || [];
  const para = p.ficha?.para;
  return productos
    .filter((q) => q.id !== p.id && !q.agotado)
    .map((q) => {
      const suyo = q.ficha?.para;
      if (para && suyo && para !== suyo && para !== 'unisex' && suyo !== 'unisex') return null;
      let puntos = 0;
      for (const n of notasDe(q)) if (mias.has(n)) puntos += 1;
      for (const f of q.ficha?.familias || []) if (familias.includes(f)) puntos += 2;
      return puntos > 0 ? { q, puntos } : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.puntos - a.puntos)
    .slice(0, max)
    .map((x) => x.q);
}

const enlacesPerfumes = (productos) => productos.map((p) => {
  const nombre = String(p.ficha?.nombre_mirra || '').trim() || nombreBonito(p.nombre);
  const inspirado = String(p.ficha?.inspirado_en || '').trim();
  return `<li><a href="/perfume/${slugPerfume(p)}">${escapar(nombre)}</a>${inspirado ? ` · Inspirado en ${escapar(inspirado)}` : ''}</li>`;
}).join('\n');

// Título, texto y lista de cada página que muestra perfumes
const PAGINAS_LISTA = {
  '/': { titulo: 'Perfumes inspirados en Maracaibo', texto: 'Fragancias inspiradas en las grandes casas, preparadas para ti en el tamaño que prefieras.', filtro: () => true },
  '/categoria/hombre': { titulo: 'Perfumes para hombre', texto: 'Inspirados en las fragancias más buscadas para él, en el tamaño que prefieras.', filtro: deCategoria('hombre') },
  '/categoria/mujer': { titulo: 'Perfumes para mujer', texto: 'Inspirados en las fragancias más buscadas para ella, en el tamaño que prefieras.', filtro: deCategoria('mujer') },
  ...Object.fromEntries(COLECCIONES.map((c) => [c.ruta, { titulo: c.titulo, texto: c.texto, filtro: deColeccion(c) }])),
};

// Lo que se ve un instante mientras carga la tienda: el saludo ocupa la primera pantalla (en el mismo lugar
// que la portada real) y la lista de perfumes queda debajo.
function contenidoLista(ruta, productos) {
  const { titulo, texto, filtro } = PAGINAS_LISTA[ruta];
  const suyos = productos.filter(filtro).sort((a, b) => Number(Boolean(a.agotado)) - Number(Boolean(b.agotado)));
  const menu = [['/', 'Todos'], ['/categoria/hombre', 'Para hombre'], ['/categoria/mujer', 'Para mujer'], ...COLECCIONES.map((c) => [c.ruta, c.titulo]), [RUTA_AL_MAYOR, 'Perfumes al mayor'],
    ['/set-toda-ocasion', 'Set Toda Ocasión'], ['/comunidad', 'Reseñas y cómo llegar'], ['/about', 'Nosotros']];
  return `
<style>
  .previa{font-family:Inter,system-ui,sans-serif;color:#6b5d52;background:#faf8f5;line-height:1.6}
  .previa a{color:#2b2420;text-decoration:none}
  .previa header{box-sizing:border-box;min-height:100vh;padding:370px 24px 40px;text-align:center}
  .previa header p{margin:12px auto 0;max-width:340px;font-size:13.5px}
  .previa h1{margin:8px 0 0;font-family:'Playfair Display',Georgia,serif;font-weight:400;font-size:30px;line-height:1.15;color:#2b2420}
  .previa h2{font-family:'Playfair Display',Georgia,serif;font-weight:400;font-size:24px;color:#2b2420}
  .previa small{font-size:10px;font-weight:600;letter-spacing:.26em;text-transform:uppercase;color:#8a6a2f}
  .previa section{max-width:1100px;margin:0 auto;padding:24px}
  .previa ul{list-style:none;margin:0;padding:0;font-size:14px}
  .previa .lista{columns:260px}
  .previa li{padding:4px 0;break-inside:avoid}
  @media(min-width:1024px){.previa header{padding-top:240px}.previa h1{font-size:46px}}
</style>
<main class="previa">
  <header><small>Mirra Perfumería · Maracaibo</small><h1>${escapar(titulo)}</h1><p>${escapar(texto)}</p><p>Delivery en Maracaibo y San Francisco, o retira en el C.C. Aviur.</p></header>
  <section><nav><ul>${menu.filter(([r]) => r !== ruta).map(([r, t]) => `<li><a href="${r}">${escapar(t)}</a></li>`).join('')}</ul></nav>
  <h2>${suyos.length} fragancias</h2>
  <ul class="lista">
${enlacesPerfumes(suyos)}
  </ul></section>
</main>`;
}

// ---------- Perfumes al mayor ----------
// Reglas del descuento (las del panel), guardadas 10 minutos. Si no llegan, la página sale sin la tabla.
let mayor = null;
let mayorHora = 0;
async function obtenerDescuentoMayor() {
  if (Date.now() - mayorHora < VIGENCIA_MS) return mayor;
  mayorHora = Date.now();
  try {
    const r = await fetch(new URL('/api/descuento-mayor/activo', CATALOGO_URL), { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`respondió ${r.status}`);
    mayor = await r.json();
  } catch (e) {
    console.error('[tienda] No se pudo leer el descuento al mayor:', e.message);
  }
  return mayor;
}

// Precio más usado de cada tamaño (igual que preciosPorTamano de src/lib/perfumesAlMayor.ts)
function preciosAlMayor(productos, config) {
  const cuentan = new Set((config?.tamanos_ml || []).map(Number));
  const tamanos = new Map();
  for (const p of productos) for (const f of p.formulas || []) {
    const ml = tamanoDe(f.nombre); const precio = Number(f.precio_venta);
    if (!cuentan.has(ml) || !(precio > 0)) continue;
    const veces = tamanos.get(ml) || new Map();
    veces.set(precio, (veces.get(precio) || 0) + 1);
    tamanos.set(ml, veces);
  }
  return [...tamanos]
    .filter(([, v]) => [...v.values()].reduce((s, n) => s + n, 0) >= productos.length / 4)
    .map(([ml, v]) => ({ ml, precio: [...v].sort((a, b) => b[1] - a[1])[0][0] }))
    .sort((a, b) => a.ml - b.ml);
}

// Lo que lee Google (y se ve un instante mientras carga): los mismos textos de src/pages/PerfumesAlMayor.tsx
function contenidoAlMayor(productos, config) {
  const niveles = config?.activo ? [...config.niveles].sort((a, b) => a.desde - b.desde) : [];
  const precios = preciosAlMayor(productos, config);
  const usd = (n) => `$${n.toFixed(2).replace(/\.00$/, '').replace('.', ',')}`;
  const filas = precios.map((p) => `<li>${p.ml} ml: ${usd(p.precio)}${niveles.map((n) => `; desde ${n.desde} perfumes, ${usd(p.precio * (1 - n.porcentaje / 100))} cada uno (${Number(n.porcentaje)}% menos)`).join('')}</li>`).join('');
  return `
<main style="max-width:640px;margin:0 auto;padding:130px 16px 40px;font-family:Inter,system-ui,sans-serif;color:#78716c;line-height:1.6;min-height:100vh;box-sizing:border-box">
  <h1 style="margin:0;font-size:13px;font-weight:500">Perfumes al mayor en Maracaibo</h1>
  <p style="margin:8px 0 12px;font-family:Georgia,serif;font-size:32px;line-height:1.12;color:#1c1917">Mientras más llevas, menos pagas</p>
  <p>${niveles[0] ? `Desde ${niveles[0].desde} perfumes tienes ${Number(niveles[0].porcentaje)}% de descuento. ` : ''}Combina las fragancias y los tamaños que quieras.</p>
  ${filas ? `<h2 style="font-family:Georgia,serif;font-weight:400;color:#1c1917">Precio por perfume</h2><ul>${filas}</ul>` : ''}
  <h2 style="font-family:Georgia,serif;font-weight:400;color:#1c1917">Cómo lo recibes</h2>
  <ul><li>Delivery en Maracaibo y San Francisco</li><li>Envíos a toda Venezuela</li><li>Retiro en tienda: C.C. Aviur, local #4, Urb. Raúl Leoni</li></ul>
  <p><a href="/">Ver perfumes</a> · <a href="/categoria/hombre">Hombre</a> · <a href="/categoria/mujer">Mujer</a>${COLECCIONES.map((c) => ` · <a href="${c.ruta}">${escapar(c.titulo)}</a>`).join('')}</p>
</main>`;
}

function htmlPerfume(plantilla, p, productos = []) {
  const d = datosPerfume(p);
  const precios = d.presentaciones.map((f) => f.precio);
  const disponibles = d.presentaciones.filter((f) => !f.agotada);
  const datosGoogle = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: d.nombreMirra && d.inspirado ? `${d.nombreMirra} (inspirado en ${d.inspirado})` : d.nombre,
    description: d.descripcion,
    image: [d.foto],
    sku: String(p.id),
    category: 'Perfumes',
    brand: { '@type': 'Brand', name: 'Mirra Perfumería' },
    url: d.url,
  };
  if (precios.length) {
    datosGoogle.offers = {
      '@type': 'AggregateOffer',
      priceCurrency: 'USD',
      lowPrice: Math.min(...precios),
      highPrice: Math.max(...precios),
      offerCount: precios.length,
      availability: d.agotado || disponibles.length === 0 ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock',
      url: d.url,
      seller: { '@type': 'Organization', name: 'Mirra Perfumería' },
    };
  }

  const etapas = [['Salida', d.notas.salida], ['Corazón', d.notas.corazon], ['Fondo', d.notas.fondo]]
    .filter(([, xs]) => Array.isArray(xs) && xs.length);
  const parecidos = parecidosDe(p, productos);
  // Lo que se ve un instante mientras carga la tienda (y lo que Google lee). Mismos colores de la tienda.
  const contenido = `
<main style="max-width:480px;margin:0 auto;padding:24px 20px 40px;font-family:Inter,system-ui,sans-serif;color:#2b2420;background:#f5eee6;min-height:100vh;box-sizing:border-box">
  <p style="margin:0 0 16px;font-size:12px;letter-spacing:.25em;color:#8a6a2f;text-transform:uppercase"><a href="/" style="color:inherit;text-decoration:none">Mirra Perfumería</a> · Maracaibo</p>
  <img src="${escapar(d.foto)}" alt="${escapar(d.nombre)}" width="440" height="440" style="width:100%;height:auto;aspect-ratio:1;object-fit:cover;border-radius:16px;background:#ead9c3">
  <h1 style="font-family:'Playfair Display',Georgia,serif;font-weight:400;font-size:28px;margin:20px 0 4px">${escapar(d.nombre)}</h1>
  ${d.inspirado ? `<p style="margin:0 0 12px;color:#6b5d52">Inspirado en ${escapar(d.inspirado)}</p>` : ''}
  <p style="margin:0 0 12px;line-height:1.5">${escapar(d.descripcion)}</p>
  ${etapas.length ? `<ul style="margin:0 0 12px;padding-left:18px;line-height:1.6">${etapas.map(([t, xs]) => `<li>${t}: ${escapar(xs.join(', '))}</li>`).join('')}</ul>` : ''}
  ${d.presentaciones.length ? `<p style="margin:0 0 12px">${d.presentaciones.map((f) => `${f.ml} ml · $${f.precio}${f.agotada ? ' (agotado)' : ''}`).join(' &nbsp;|&nbsp; ')}</p>` : ''}
  ${d.inspirado ? '<p style="margin:0 0 12px;font-size:12px;line-height:1.5;color:#6b5d52">Fragancia propia de Mirra. No es un producto original de la marca mencionada ni tenemos relación con ella.</p>' : ''}
  <p style="margin:0 0 20px;font-weight:600">${d.agotado ? 'Agotado por el momento' : 'Disponible'}</p>
  <a href="/" style="display:inline-block;padding:12px 20px;border-radius:999px;background:#2b2420;color:#fff;text-decoration:none">Ver todos los perfumes</a>
  ${parecidos.length ? `<h2 style="font-family:'Playfair Display',Georgia,serif;font-weight:400;font-size:20px;margin:32px 0 8px">Perfumes parecidos</h2>
  <ul class="previa-parecidos" style="margin:0;padding-left:18px;line-height:1.9;font-size:14px">${enlacesPerfumes(parecidos)}</ul>` : ''}
</main>`;

  return ponerEtiquetas(plantilla, {
    titulo: d.titulo,
    descripcion: d.descripcion,
    url: d.url,
    imagen: d.foto,
    tipo: 'product',
    extra: `<script type="application/ld+json">${jsonSeguro(datosGoogle)}</script>`,
  }).replace('<div id="root"></div>', `<div id="root">${contenido}</div>`);
}

// Cambia título, descripción, vista previa y dirección oficial (canonical) de index.html
function ponerEtiquetas(html, { titulo, descripcion, url, imagen, tipo, extra = '' }) {
  const t = escapar(titulo); const ds = escapar(descripcion); const u = escapar(url); const im = escapar(imagen);
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${t}</title>`)
    .replace(/(<meta name="description" content=")[^"]*/, `$1${ds}`)
    .replace(/(<meta property="og:type" content=")[^"]*/, `$1${tipo}`)
    .replace(/(<meta property="og:title" content=")[^"]*/, `$1${t}`)
    .replace(/(<meta property="og:description" content=")[^"]*/, `$1${ds}`)
    .replace(/(<meta property="og:url" content=")[^"]*/, `$1${u}`)
    .replace(/(<meta property="og:image(?::secure_url)?" content=")[^"]*/g, `$1${im}`)
    .replace(/(<meta property="og:image:alt" content=")[^"]*/, `$1${t}`)
    .replace(/\s*<meta property="og:image:(?:width|height)"[^>]*>/g, '')
    .replace(/(<meta name="twitter:title" content=")[^"]*/, `$1${t}`)
    .replace(/(<meta name="twitter:description" content=")[^"]*/, `$1${ds}`)
    .replace(/(<meta name="twitter:image" content=")[^"]*/, `$1${im}`)
    .replace('</head>', `  <link rel="canonical" href="${u}" />\n  ${extra}\n</head>`);
}

// ---------- Mapa del sitio ----------
async function sitemap() {
  const productos = (await obtenerCatalogo()) || [];
  const urls = [
    { loc: `${SITIO}/`, prioridad: '1.0' },
    ...COLECCIONES.map((c) => ({ loc: `${SITIO}${c.ruta}`, prioridad: '0.9' })),
    { loc: `${SITIO}${RUTA_AL_MAYOR}`, prioridad: '0.8' },
    { loc: `${SITIO}/set-toda-ocasion`, prioridad: '0.6' },
    { loc: `${SITIO}/comunidad`, prioridad: '0.6' },
    { loc: `${SITIO}/about`, prioridad: '0.5' },
    { loc: `${SITIO}/terminos`, prioridad: '0.2' },
    { loc: `${SITIO}/privacidad`, prioridad: '0.2' },
  ];
  const categorias = new Set();
  for (const p of productos) for (const c of p.categorias || []) if (c?.nombre) categorias.add(slugCategoria(c.nombre));
  for (const c of [...categorias].filter(Boolean).sort()) urls.push({ loc: `${SITIO}/categoria/${c}`, prioridad: '0.8' });
  for (const p of productos) {
    const d = datosPerfume(p);
    urls.push({ loc: d.url, prioridad: '0.7', imagen: d.foto, titulo: d.nombre });
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.map((x) => `  <url><loc>${escapar(x.loc)}</loc><priority>${x.prioridad}</priority>${x.imagen ? `<image:image><image:loc>${escapar(x.imagen)}</image:loc></image:image>` : ''}</url>`).join('\n')}
</urlset>
`;
}

// ---------- Archivos ----------
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.avif': 'image/avif',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.webmanifest': 'application/manifest+json', '.pdf': 'application/pdf',
};
const COMPRIMIBLE = /^(text\/|application\/(json|xml|javascript|manifest)|image\/svg|image\/x-icon)/;

// Los archivos de dist no cambian mientras corre el servidor: se guardan en memoria ya comprimidos
const memoria = new Map();
function leerArchivo(ruta) {
  if (memoria.has(ruta)) return memoria.get(ruta);
  let info = null;
  try {
    const st = fs.statSync(ruta);
    if (st.isFile()) {
      const cuerpo = fs.readFileSync(ruta);
      const tipo = TIPOS[path.extname(ruta).toLowerCase()] || 'application/octet-stream';
      info = { cuerpo, tipo, etag: `W/"${st.size.toString(16)}-${st.mtimeMs.toString(16)}"`, gz: null, br: null };
    }
  } catch { /* no existe */ }
  if (info) memoria.set(ruta, info); // solo los que existen (las direcciones inventadas no llenan la memoria)
  return info;
}

function versionComprimida(info, req) {
  if (!COMPRIMIBLE.test(info.tipo) || info.cuerpo.length < 1024) return { cuerpo: info.cuerpo, cod: null };
  const acepta = String(req.headers['accept-encoding'] || '');
  if (/\bbr\b/.test(acepta)) {
    info.br ??= zlib.brotliCompressSync(info.cuerpo, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } });
    return { cuerpo: info.br, cod: 'br' };
  }
  if (/\bgzip\b/.test(acepta)) {
    info.gz ??= zlib.gzipSync(info.cuerpo, { level: 9 });
    return { cuerpo: info.gz, cod: 'gzip' };
  }
  return { cuerpo: info.cuerpo, cod: null };
}

function enviar(req, res, estado, cuerpo, tipo, cabeceras = {}) {
  let datos = Buffer.isBuffer(cuerpo) ? cuerpo : Buffer.from(cuerpo);
  const h = { 'content-type': tipo, vary: 'Accept-Encoding', ...cabeceras };
  const acepta = String(req.headers['accept-encoding'] || '');
  if (COMPRIMIBLE.test(tipo) && datos.length >= 1024) {
    if (/\bbr\b/.test(acepta)) { datos = zlib.brotliCompressSync(datos, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }); h['content-encoding'] = 'br'; }
    else if (/\bgzip\b/.test(acepta)) { datos = zlib.gzipSync(datos); h['content-encoding'] = 'gzip'; }
  }
  h['content-length'] = datos.length;
  res.writeHead(estado, h);
  res.end(req.method === 'HEAD' ? undefined : datos);
}

function enviarArchivo(req, res, ruta, info) {
  const inmutable = ruta.startsWith(path.join(DIST, 'assets') + path.sep); // nombres con huella: nunca cambian
  const cabeceras = {
    'content-type': info.tipo,
    etag: info.etag,
    'cache-control': inmutable ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate',
  };
  if (COMPRIMIBLE.test(info.tipo)) cabeceras.vary = 'Accept-Encoding';
  if (req.headers['if-none-match'] === info.etag) { res.writeHead(304, cabeceras); return res.end(); }
  const { cuerpo, cod } = versionComprimida(info, req);
  if (cod) cabeceras['content-encoding'] = cod;
  cabeceras['content-length'] = cuerpo.length;
  res.writeHead(200, cabeceras);
  res.end(req.method === 'HEAD' ? undefined : cuerpo);
}

// ---------- Páginas ----------
const esPanel = (ruta) => RUTAS_PANEL.includes(ruta) || PREFIJOS_PANEL.some((p) => ruta.startsWith(p));
const esTienda = (ruta) => RUTAS_TIENDA.includes(ruta) || PREFIJOS_TIENDA.some((p) => ruta.startsWith(p) && ruta.length > p.length);
const SIN_GUARDAR = { 'cache-control': 'no-cache' };

async function pagina(req, res, ruta) {
  const info = leerArchivo(path.join(DIST, 'index.html'));
  if (!info) return enviar(req, res, 500, 'Falta dist/index.html', 'text/plain; charset=utf-8');
  const plantilla = info.cuerpo.toString('utf8');
  const html = (estado, cuerpo, extra = {}) => enviar(req, res, estado, cuerpo, 'text/html; charset=utf-8', { ...SIN_GUARDAR, ...extra });
  const noGuardar = { 'x-robots-tag': 'noindex' };

  if (esPanel(ruta)) return html(200, plantilla, noGuardar);
  if (!esTienda(ruta)) return html(404, plantilla, noGuardar);

  if (ruta.startsWith('/perfume/')) {
    const slug = decodeURIComponent(ruta.slice('/perfume/'.length)).replace(/\/+$/, '');
    const id = Number((slug.match(/(\d+)$/) || [])[1]);
    const productos = await obtenerCatalogo();
    if (!productos) return html(200, plantilla); // sin catálogo: la tienda se arma sola como siempre
    const p = Number.isInteger(id) && id > 0 ? productos.find((x) => Number(x.id) === id) : null;
    if (!p) return html(404, plantilla, noGuardar); // la tienda lo manda a la portada
    const correcto = slugPerfume(p);
    if (slug !== correcto) { // nombre viejo o mal escrito: a la dirección correcta
      const q = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
      res.writeHead(301, { location: `/perfume/${correcto}${q}`, 'cache-control': 'public, max-age=600' });
      return res.end();
    }
    return html(200, htmlPerfume(plantilla, p, productos));
  }

  if (ruta.startsWith('/categoria/')) {
    const slug = ruta.slice('/categoria/'.length).replace(/\/+$/, '');
    if (slug === SLUG_FAVORITOS) return html(200, plantilla, noGuardar); // depende de cada teléfono
    const productos = await obtenerCatalogo();
    if (productos) {
      const existe = productos.some((p) => (p.categorias || []).some((c) => slugCategoria(c?.nombre) === slug));
      if (!existe) return html(404, plantilla, noGuardar);
    }
  }
  if (ruta === '/rastreo' || ruta.startsWith('/p/')) return html(200, plantilla, noGuardar);
  // Título y descripción propios (src/lib/paginasSeo.json); la dirección oficial va sin ?filtros
  const limpia = ruta.length > 1 ? ruta.replace(/\/+$/, '') : ruta;
  const textos = PAGINAS_SEO[limpia];
  if (textos) {
    // Portada, Hombre, Mujer, árabes y nicho: llegan con su lista de perfumes escrita (sin catálogo, la tienda se arma sola)
    const productos = PAGINAS_LISTA[limpia] ? await obtenerCatalogo() : null;
    let contenido = '';
    if (limpia === RUTA_AL_MAYOR) contenido = contenidoAlMayor((await obtenerCatalogo()) || [], await obtenerDescuentoMayor());
    const raiz = contenido ? `<div id="root">${contenido}</div>` : productos ? `<div id="root">${contenidoLista(limpia, productos)}</div>` : '<div id="root"></div>';
    return html(200, ponerEtiquetas(plantilla, {
      titulo: textos.titulo, descripcion: textos.descripcion, url: `${SITIO}${limpia === '/' ? '/' : limpia}`,
      imagen: `${SITIO}/logoColor.png`, tipo: 'website',
    }).replace('<div id="root"></div>', () => raiz));
  }
  return html(200, plantilla);
}

// ---------- Servidor ----------
const servidor = http.createServer(async (req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { allow: 'GET, HEAD' }); return res.end(); }

    // Sin www -> con www (una sola dirección para Google)
    const host = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
    if (host === HOST_SIN_WWW && HOST_SIN_WWW !== HOST_CANONICO) {
      res.writeHead(301, { location: `${SITIO}${req.url}`, 'cache-control': 'public, max-age=86400' });
      return res.end();
    }

    let ruta;
    try { ruta = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { ruta = '/'; }
    // Nada fuera de dist
    const archivo = path.normalize(path.join(DIST, ruta));
    if (!archivo.startsWith(DIST)) return enviar(req, res, 400, 'Dirección no válida', 'text/plain; charset=utf-8');

    if (ruta === '/sitemap.xml') {
      return enviar(req, res, 200, await sitemap(), 'application/xml; charset=utf-8', { 'cache-control': 'public, max-age=3600' });
    }
    if (ruta !== '/' && ruta !== '/index.html') {
      const info = leerArchivo(archivo);
      if (info) return enviarArchivo(req, res, archivo, info);
      // Archivo con extensión que no existe (foto, script...): 404 de verdad
      if (/\.[a-z0-9]{2,5}$/i.test(ruta) && !ruta.startsWith('/perfume/') && !ruta.startsWith('/p/')) {
        return enviar(req, res, 404, 'No encontrado', 'text/plain; charset=utf-8');
      }
    }
    return await pagina(req, res, ruta === '/index.html' ? '/' : ruta);
  } catch (e) {
    console.error('[tienda] Error:', e);
    if (!res.headersSent) { res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }); res.end('Error'); }
  }
});

servidor.listen(PUERTO, '0.0.0.0', () => {
  console.log(`[tienda] Lista en el puerto ${PUERTO} (${SITIO}); catálogo: ${CATALOGO_URL}`);
  obtenerCatalogo(); // se adelanta la primera lectura
});
