import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Minus, Plus } from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import useCart from '@/hooks/use-cart';
import { getCachedTasaActiva, getCatalogoPaginated, getDescuentoMayorPublic, type ConfigDescuentoMayor } from '@/integrations/api';
import type { Tasa } from '@/lib/catalog';
import { calcularDescuentoMayor, textoTamanos } from '@/lib/descuentoMayor';
import { preciosPorTamano, type PrecioTamano } from '@/lib/perfumesAlMayor';
import { WHATSAPP_PEDIDOS } from '@/lib/pedidoWhatsapp';

// Página "Perfumes al mayor" (maqueta aprobada: maquetas/estilo-nuevo/mayor.html).
// Precios, tasa y descuentos salen del panel. El título para Google (h1) va pequeño a propósito: el dueño lo quiere discreto.
const ENLACE_WHATSAPP = `https://api.whatsapp.com/send?phone=${WHATSAPP_PEDIDOS}&text=${encodeURIComponent('Hola, quiero información de perfumes al mayor.')}`;
const MAXIMO = 99; // por tamaño, en la calculadora

const FRASCOS = [
  { ml: 30, foto: '/frascos/liquido-ambar-claro-30.webp' },
  { ml: 50, foto: '/frascos/liquido-ambar-50.webp' },
  { ml: 100, foto: '/frascos/liquido-dorado-clarito-100.webp' },
];

const ENTREGAS = [
  { t: 'Delivery en Maracaibo y San Francisco', d: 'El costo depende de la zona; te lo confirmamos por WhatsApp.' },
  { t: 'Envíos a toda Venezuela', d: 'Por lo general armamos tu pedido el mismo día y lo enviamos al día siguiente.' },
  { t: 'Retiro en tienda', d: 'C.C. Aviur, local #4, Urb. Raúl Leoni. Lunes a sábado, de 9:00 AM a 6:00 PM.' },
];

const numero = (n: number, decimales: number) =>
  n.toLocaleString('es-VE', { minimumFractionDigits: decimales, maximumFractionDigits: 2 });
const enDolares = (n: number) => `$${numero(n, Number.isInteger(n) ? 0 : 2)}`;
const redondear = (n: number) => Math.round(n * 100) / 100;

const btnBase = 'inline-flex min-h-[46px] items-center justify-center rounded-xl px-3 py-2.5 text-center text-sm font-semibold transition active:scale-[0.98] lg:px-6';
const btnNegro = `${btnBase} bg-mirra-tinta text-white hover:bg-black`;
const btnBorde = `${btnBase} border border-[#d9cfc1] text-mirra-tinta hover:border-mirra-tinta`;

function Titulo({ children }: { children: React.ReactNode }) {
  return (
    <>
      <h2 className="font-bell-mt text-[27px] font-normal leading-tight text-mirra-tinta lg:text-[34px]">{children}</h2>
      <div className="mb-5 mt-2.5 h-px w-[42px] bg-mirra-oro" />
    </>
  );
}

function Lista({ filas }: { filas: { t: string; d: string }[] }) {
  return (
    <ul className="border-b border-[#e2d8ca]">
      {filas.map((f) => (
        <li key={f.t} className="border-t border-[#e2d8ca] py-4">
          <p className="text-[15px] font-semibold text-mirra-tinta">{f.t}</p>
          <p className="mt-0.5 text-sm leading-relaxed text-mirra-suave">{f.d}</p>
        </li>
      ))}
    </ul>
  );
}

export default function PerfumesAlMayor() {
  const { count } = useCart();
  const navigate = useNavigate();
  const verPerfumes = () => navigate('/', { state: { irAlCatalogo: true } });

  const [config, setConfig] = useState<ConfigDescuentoMayor | null>(null);
  const [precios, setPrecios] = useState<PrecioTamano[]>([]);
  const [tasa, setTasa] = useState<Tasa>(null);
  const [cargando, setCargando] = useState(true);
  const [cantidades, setCantidades] = useState<Record<number, number>>({});

  useEffect(() => {
    let activo = true;
    // Con una muestra de perfumes basta: el precio por tamaño es el mismo en casi todos
    Promise.all([getDescuentoMayorPublic(), getCatalogoPaginated({ limit: 60 }).catch(() => []), getCachedTasaActiva()])
      .then(([conf, res, t]) => {
        if (!activo) return;
        const items = Array.isArray(res) ? res : (res?.items ?? []);
        setConfig(conf);
        setPrecios(preciosPorTamano(items, conf));
        setTasa(t);
      })
      .catch((err) => console.error('Perfumes al mayor: no se pudieron cargar los precios', err))
      .finally(() => { if (activo) setCargando(false); });
    return () => { activo = false; };
  }, []);

  // Alto del menú fijo (igual que en Comunidad)
  const [altoMenu, setAltoMenu] = useState<number | null>(null);
  useEffect(() => {
    const header = document.querySelector('header');
    if (!header) return;
    const medir = () => {
      const alto = Math.round(header.getBoundingClientRect().height);
      setAltoMenu((prev) => (prev == null || window.scrollY <= 10 ? alto : prev));
    };
    medir();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(medir);
    ro.observe(header);
    return () => ro.disconnect();
  }, []);

  // Precio principal en bolívares y los dólares en pequeño; sin tasa, solo dólares
  const montoTasa = Number(tasa?.monto);
  const conTasa = Number.isFinite(montoTasa) && montoTasa > 0;
  const principal = (usd: number) => (conTasa ? `Bs ${numero(usd * montoTasa, 2)}` : enDolares(usd));

  // Columnas: precio normal y una por cada nivel de descuento del panel
  const niveles = useMemo(
    () => (config?.activo ? [...config.niveles].sort((a, b) => a.desde - b.desde) : []),
    [config],
  );
  const columnas = useMemo(() => {
    const cols = [{ rango: '', detalle: 'normal', porcentaje: 0 }];
    if (niveles.length === 0) return cols;
    cols[0].rango = niveles[0].desde > 2 ? `1 a ${niveles[0].desde - 1}` : '1';
    niveles.forEach((n, i) => {
      const sig = niveles[i + 1];
      cols.push({
        rango: sig ? `${n.desde} a ${sig.desde - 1}` : `${n.desde} o más`,
        detalle: `${Number(n.porcentaje)}% menos`,
        porcentaje: Number(n.porcentaje),
      });
    });
    return cols;
  }, [niveles]);
  const primero = niveles[0] ?? null;

  const lineas = precios.map((p) => ({ nombre: `${p.ml} ml`, cantidad: cantidades[p.ml] ?? 0, precio: p.precio }));
  const calculo = calcularDescuentoMayor(lineas, config);
  const total = redondear(calculo.base - calculo.descuento);
  const { siguiente } = calculo;
  const avance = siguiente ? Math.min(100, (calculo.unidades / siguiente.desde) * 100) : 100;
  const aviso = siguiente
    ? calculo.porcentaje > 0
      ? `Tienes el ${calculo.porcentaje}%. Con ${siguiente.faltan} más llegas al ${siguiente.porcentaje}%.`
      : `${siguiente.faltan === 1 ? 'Te falta 1 perfume' : `Te faltan ${siguiente.faltan} perfumes`} para el ${siguiente.porcentaje}% de descuento.`
    : `Tienes el ${calculo.porcentaje}% de descuento.`;
  const cambiar = (ml: number, paso: number) =>
    setCantidades((prev) => ({ ...prev, [ml]: Math.max(0, Math.min(MAXIMO, (prev[ml] ?? 0) + paso)) }));

  const tamanosTexto = config && precios.length > 0 ? textoTamanos({ ...config, tamanos_ml: precios.map((p) => p.ml) }) : '';
  const comoFunciona = [
    { t: 'Puedes combinar', d: 'No tienen que ser iguales: mezcla fragancias, de hombre y de mujer, y tamaños.' },
    ...(tamanosTexto ? [{ t: `Cuentan los de ${tamanosTexto}`, d: 'El descuento se aplica solo en el carrito.' }] : []),
    { t: '¿Tienes un cupón?', d: 'Se usa el descuento más alto de los dos.' },
  ];

  const seccion = 'px-4 py-10 sm:py-14 lg:px-10 lg:py-[72px]';
  const ancho = 'mx-auto max-w-2xl lg:max-w-6xl';
  const btnPaso = 'flex h-11 w-11 items-center justify-center rounded-full border border-[#d9cfc1] text-mirra-tinta transition hover:border-mirra-tinta disabled:opacity-35';

  return (
    <div className="min-h-screen bg-mirra-fondo">
      <Header cartItemsCount={count} cartPulseKey={0} onCartClick={() => navigate('/', { state: { abrirCarrito: true } })} />

      {/* Portada */}
      <div className="px-4 lg:px-10" style={{ paddingTop: altoMenu != null ? `${altoMenu + 28}px` : '8rem' }}>
        <div className={`${ancho} lg:grid lg:grid-cols-[1fr_1.15fr] lg:items-center lg:gap-16 lg:pt-7`}>
          <div>
            <h1 className="font-montserrat text-[13px] font-medium text-mirra-suave lg:text-sm">Perfumes al mayor en Maracaibo</h1>
            <p className="mt-2 font-bell-mt text-[32px] leading-[1.12] text-mirra-tinta [text-wrap:balance] [@media(max-width:340px)]:text-[29px] lg:mt-3 lg:text-[46px]">
              Mientras más llevas, menos pagas
            </p>
            <p className="mt-3 max-w-md text-[15px] leading-relaxed text-mirra-suave lg:mt-4 lg:text-[17px]">
              {primero && <>Desde {primero.desde} perfumes tienes {Number(primero.porcentaje)}% de descuento. </>}
              Combina las fragancias y los tamaños que quieras.
            </p>
            <div className="mt-5 flex gap-2.5 [@media(max-width:340px)]:flex-col lg:mt-7">
              <button type="button" onClick={verPerfumes} className={`${btnNegro} flex-1 lg:flex-none`}>Ver perfumes</button>
              <a href={ENLACE_WHATSAPP} target="_blank" rel="noopener noreferrer" className={`${btnBorde} flex-1 whitespace-nowrap lg:flex-none`}>Escribir por WhatsApp</a>
            </div>
          </div>
          <div className="mt-6 grid grid-cols-3 gap-2 lg:mt-0 lg:gap-3.5">
            {FRASCOS.map((f) => (
              <figure key={f.ml}>
                <img src={f.foto} alt={`Perfume Mirra de ${f.ml} ml`} width={928} height={1152} className="aspect-[3/4] w-full rounded-[14px] object-cover" />
                <figcaption className="mt-1.5 text-center text-[13px] text-mirra-suave">{f.ml} ml</figcaption>
              </figure>
            ))}
          </div>
        </div>
      </div>

      {/* Precios y calculadora (si no cargan, la página sigue con lo demás) */}
      {cargando ? (
        <div className={seccion} role="status"><p className={`${ancho} min-h-[40vh] text-sm text-mirra-suave`}>Cargando precios…</p></div>
      ) : precios.length > 0 && (
        <section className={seccion}>
          <div className={`${ancho} lg:grid lg:grid-cols-[1.2fr_1fr] lg:items-start lg:gap-16`}>
            <div>
              <Titulo>Precio por perfume</Titulo>

              {/* Teléfono: los bolívares son largos, cada tamaño con sus precios en renglones */}
              <div className="sm:hidden">
                {precios.map((p) => (
                  <div key={p.ml} className="border-b border-mirra-linea pb-2.5 pt-3.5 first:pt-0">
                    <h3 className="font-montserrat text-base font-semibold text-mirra-tinta">{p.ml} ml</h3>
                    <dl>
                      {columnas.map((c) => (
                        <div key={c.detalle} className="flex items-baseline justify-between gap-3 py-1.5">
                          <dt className="text-sm text-mirra-suave">{c.porcentaje ? `${c.rango} · ${c.detalle}` : c.rango || 'Precio'}</dt>
                          <dd className={`text-right text-[15.5px] tabular-nums ${c.porcentaje ? 'text-mirra-tinta' : 'text-mirra-suave'}`}>
                            {principal(p.precio * (1 - c.porcentaje / 100))}
                            {conTasa && <span className="block text-[12.5px] text-mirra-suave">{enDolares(redondear(p.precio * (1 - c.porcentaje / 100)))}</span>}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ))}
              </div>

              {/* Tablet y computadora */}
              <table className="hidden w-full border-collapse tabular-nums sm:table">
                <thead>
                  <tr className="border-b border-mirra-linea text-[12.5px] text-mirra-suave">
                    <th scope="col" className="pb-2.5 text-left align-bottom font-medium">Tamaño</th>
                    {columnas.map((c) => (
                      <th key={c.detalle} scope="col" className="pb-2.5 pl-3 text-right align-bottom font-medium">
                        {c.rango && <span className="block text-sm font-semibold text-mirra-tinta">{c.rango}</span>}
                        {c.detalle}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {precios.map((p) => (
                    <tr key={p.ml} className="border-b border-mirra-linea">
                      <th scope="row" className="whitespace-nowrap py-[18px] text-left text-base font-semibold text-mirra-tinta lg:py-[22px]">{p.ml} ml</th>
                      {columnas.map((c) => (
                        <td key={c.detalle} className={`whitespace-nowrap py-[18px] pl-3 text-right text-[15px] lg:py-[22px] lg:text-[17px] ${c.porcentaje ? 'text-mirra-tinta' : 'text-mirra-suave'}`}>
                          {principal(p.precio * (1 - c.porcentaje / 100))}
                          {conTasa && <span className="block text-[12.5px] text-mirra-suave">{enDolares(redondear(p.precio * (1 - c.porcentaje / 100)))}</span>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-[13px] text-mirra-suave">
                {conTasa ? 'Precios en bolívares a la tasa de hoy. ' : 'Precios en dólares. '}El total exacto lo ves en tu carrito.
              </p>
            </div>

            <div className="mt-8 rounded-2xl border border-mirra-linea bg-white px-[18px] py-[22px] lg:mt-0 lg:p-8">
              <h2 className="font-bell-mt text-[25px] font-normal leading-tight text-mirra-tinta">Calcula tu pedido</h2>
              <p className="mb-2.5 mt-1 text-sm text-mirra-suave">Elige cuántos perfumes llevas de cada tamaño.</p>
              {precios.map((p) => {
                const n = cantidades[p.ml] ?? 0;
                return (
                  <div key={p.ml} className="flex items-center justify-between gap-2 border-b border-mirra-linea py-[11px]">
                    <div className="min-w-0">
                      <p className="text-[15px] font-semibold text-mirra-tinta">{p.ml} ml</p>
                      <p className="text-[12.5px] text-mirra-suave">{principal(p.precio)}{conTasa && ` · ${enDolares(p.precio)}`}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button type="button" className={btnPaso} disabled={n === 0} onClick={() => cambiar(p.ml, -1)} aria-label={`Quitar uno de ${p.ml} ml`}><Minus className="h-4 w-4" /></button>
                      <span className="w-8 text-center text-[15px] font-semibold tabular-nums text-mirra-tinta" aria-live="polite">{n}</span>
                      <button type="button" className={btnPaso} disabled={n === MAXIMO} onClick={() => cambiar(p.ml, 1)} aria-label={`Agregar uno de ${p.ml} ml`}><Plus className="h-4 w-4" /></button>
                    </div>
                  </div>
                );
              })}
              {primero && (
                <>
                  <p className="mt-4 text-sm text-mirra-tinta" aria-live="polite">{aviso}</p>
                  <div className="mb-4 mt-2 h-[3px] overflow-hidden rounded-full bg-mirra-linea" aria-hidden="true">
                    <div className="h-full rounded-full bg-mirra-oro transition-[width] duration-200" style={{ width: `${avance}%` }} />
                  </div>
                </>
              )}
              <div className="mt-4 space-y-1.5 text-sm tabular-nums text-mirra-suave">
                <p className="flex justify-between gap-3"><span>{calculo.unidades} {calculo.unidades === 1 ? 'perfume' : 'perfumes'}</span><span>{principal(calculo.base)}</span></p>
                {calculo.descuento > 0 && (
                  <p className="flex justify-between gap-3"><span>Descuento {calculo.porcentaje}%</span><span>−{principal(calculo.descuento)}</span></p>
                )}
              </div>
              <div className="mb-[18px] mt-2.5 flex items-baseline justify-between gap-3 tabular-nums">
                <span className="text-[15px] font-semibold text-mirra-tinta">Total</span>
                <span className="text-right font-bell-mt text-[28px] leading-none text-mirra-tinta">
                  {principal(total)}
                  {conTasa && <span className="mt-1.5 block font-montserrat text-[13px] text-mirra-suave">{enDolares(total)}</span>}
                </span>
              </div>
              <button type="button" onClick={verPerfumes} className={`${btnNegro} w-full`}>Elegir mis perfumes</button>
            </div>
          </div>
        </section>
      )}

      <section className={`${seccion} bg-mirra-crema ${!cargando && precios.length === 0 ? 'mt-10' : ''}`}>
        <div className={`${ancho} space-y-10 lg:grid lg:grid-cols-2 lg:gap-16 lg:space-y-0`}>
          <div><Titulo>Cómo funciona</Titulo><Lista filas={comoFunciona} /></div>
          <div><Titulo>Cómo lo recibes</Titulo><Lista filas={ENTREGAS} /></div>
        </div>
      </section>

      <section className={seccion}>
        <div className={`${ancho} rounded-[18px] bg-mirra-tinta px-5 py-8 lg:flex lg:items-center lg:justify-between lg:gap-10 lg:px-[52px] lg:py-12`}>
          <div>
            <h2 className="font-bell-mt text-[28px] font-normal leading-tight text-[#f3e7d0] lg:text-4xl">¿No sabes cuáles llevar?</h2>
            <p className="mt-2 text-[14.5px] text-[#cdbfa8]">Escríbenos y te ayudamos a escoger.</p>
          </div>
          <div className="mt-5 flex flex-col gap-2.5 lg:mt-0 lg:flex-row">
            <a href={ENLACE_WHATSAPP} target="_blank" rel="noopener noreferrer" className={`${btnBase} whitespace-nowrap bg-[#f3e7d0] text-mirra-tinta`}>Escribir por WhatsApp</a>
            <button type="button" onClick={verPerfumes} className={`${btnBase} whitespace-nowrap border border-[#6d6257] text-[#f3e7d0]`}>Ver perfumes</button>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}
