// Cierre diario (2026-12-27, maqueta aprobada maquetas/estilo-nuevo/panel-cierre-simple.html).
// Una sola cuenta: total cobrado − delivery pagado = Quedó. Los otros gastos se ven pero no restan (decisión del dueño).
// Cerrar el día guarda y copia el mensaje; no bloquea nada: si después entra un pedido, avisa y se actualiza.
import { type ReactNode, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cerrarDia, marcarGastosListos } from '@/integrations/api';
import { armarMensajeCierre, copiarTexto, totalPorMoneda, type Disponible } from '@/lib/mensajeCierre';
import { leerNumero, mensajeError, numeroTexto } from '@/components/contabilidad/formato';
import Deliverys from './Deliverys';
import Gasto from './Gasto';
import { type CierreDia, type GastoDia, type Grupo, type Medio, conMoneda, enBs, usd } from './tipos';
import './cierre.css';

const CAMPOS = [['caja_usd', 'Caja ($)'], ['cuenta_bs', 'Cuenta (Bs)'], ['efectivo_bs', 'Efectivo (Bs)']] as const;
type Textos = Record<(typeof CAMPOS)[number][0], string>;
const BASICOS = ['7ml', '30ml', '50ml', '100ml'];
const plural = (c: number, uno: string, varios: string) => `${c} ${c === 1 ? uno : varios}`;
const dma = (f: string) => f.split('-').reverse().join('/');
const unidades = (g: any) => (g?.presentaciones || []).reduce((s: number, p: any) => s + (Number(p.unidades) || 0), 0);
/** "2026-12-24T20:15:00" (hora de Venezuela) → "8:15 p. m."; si se cerró otro día, con la fecha */
function horaTexto(h: string, fecha: string) {
  const [dia, t] = h.split('T');
  const [hh, mm] = t.split(':');
  const hora = `${Number(hh) % 12 || 12}:${mm} ${Number(hh) < 12 ? 'a. m.' : 'p. m.'}`;
  return dia === fecha ? `a las ${hora}` : `el ${dma(dia)} a las ${hora}`;
}

function Pedidos({ ids }: { ids: number[] }) {
  return <>{ids.map((id) => <span key={id}> <Link to={`/pedidos?pedido=${id}`}>#{id}</Link></span>)}</>;
}

export default function CierreDelDia({ close, fecha, onFecha, error, puedeAnotar, onRecargar, detalles }: {
  close: any; fecha: string; onFecha: (f: string) => void; error: string; puedeAnotar: boolean; onRecargar: () => Promise<void>; detalles: ReactNode;
}) {
  const listo = !error && close?.dia && close.fecha === fecha;
  return (
    <div className="cierre">
      <div className="cab">
        <h2>Cierre del día</h2>
        <input type="date" aria-label="Fecha del cierre" className="fecha" value={fecha} onChange={(e) => { if (e.target.value) onFecha(e.target.value); }} />
      </div>
      {error && <p role="alert" className="mal">{error}</p>}
      {listo && <Contenido close={close} dia={close.dia} fecha={fecha} puedeAnotar={puedeAnotar} onRecargar={onRecargar} detalles={detalles} />}
    </div>
  );
}

function Contenido({ close, dia, fecha, puedeAnotar, onRecargar, detalles }: {
  close: any; dia: CierreDia; fecha: string; puedeAnotar: boolean; onRecargar: () => Promise<void>; detalles: ReactNode;
}) {
  const tasa = Number(close.mensaje?.tasa_dia) || 0;
  const { cierre, deliverys, gastos } = dia;

  // Disponible en caja y bancos: lo escriben ellos; se guarda al cerrar. El borrador aguanta si van a Pedidos y vuelven
  const clave = `mirra_cierre_${fecha}`;
  const [textos, setTextos] = useState<Textos>(() => {
    try {
      const b = JSON.parse(sessionStorage.getItem(clave) || 'null');
      if (b) return b;
    } catch { /* sin borrador */ }
    const g = cierre?.disponible;
    return { caja_usd: numeroTexto(g?.caja_usd), cuenta_bs: numeroTexto(g?.cuenta_bs), efectivo_bs: numeroTexto(g?.efectivo_bs) };
  });
  useEffect(() => { try { sessionStorage.setItem(clave, JSON.stringify(textos)); } catch { /* sin espacio */ } }, [clave, textos]);
  const valor = (t: string) => { const v = t.trim() ? leerNumero(t) : NaN; return Number.isFinite(v) ? v : null; };
  const disponible: Disponible = { caja_usd: valor(textos.caja_usd), cuenta_bs: valor(textos.cuenta_bs), efectivo_bs: valor(textos.efectivo_bs) };
  const malEscrito = CAMPOS.some(([k]) => textos[k].trim() && disponible[k] === null);

  const [ventana, setVentana] = useState<'deliverys' | 'mensaje' | null>(null);
  const [medio, setMedio] = useState<Medio | null>(null);
  const [gasto, setGasto] = useState<GastoDia | null | undefined>(undefined); // undefined = cerrada, null = nuevo
  const [ocupado, setOcupado] = useState(false);

  const otraCaja = !!cierre && CAMPOS.some(([k]) => (cierre.disponible?.[k] ?? null) !== disponible[k]);
  const porCerrar = !cierre || !!cierre.cambio || otraCaja;
  const mensaje = armarMensajeCierre(close, fecha, disponible, !!cierre && (cierre.version > 1 || porCerrar));

  const recargar = async () => {
    try { await onRecargar(); } catch (e) { toast.error(mensajeError(e)); }
  };
  const cerrarYCopiar = async () => {
    if (malEscrito) { toast.error('Revisa los montos de "Disponible en caja y bancos"'); return; }
    // Primero se copia: el iPhone solo deja copiar justo al tocar el botón
    const copiado = await copiarTexto(mensaje);
    if (porCerrar) {
      setOcupado(true);
      try {
        await cerrarDia(fecha, dia.huella, disponible);
      } catch (e) {
        toast.error(mensajeError(e));
        await recargar();
        setOcupado(false);
        return;
      }
      await recargar();
      setOcupado(false);
    }
    if (copiado) toast.success(porCerrar ? 'Día cerrado y copiado. Pégalo en el grupo' : 'Copiado. Pégalo en el grupo');
    else {
      setVentana('mensaje');
      toast.error('No se pudo copiar solo: mantén presionado el mensaje para copiarlo');
    }
  };
  const gastosListos = async () => {
    setOcupado(true);
    try { await marcarGastosListos(fecha, true); await onRecargar(); } catch (e) { toast.error(mensajeError(e)); }
    setOcupado(false);
  };

  const tamanos = new Map<string, number>(BASICOS.map((t) => [t, 0]));
  for (const p of close.presentaciones || []) tamanos.set(p.presentacion, Number(p.unidades) || 0);
  const listaTamanos = [...tamanos].sort((a, b) => (Number.parseFloat(a[0]) || 1e9) - (Number.parseFloat(b[0]) || 1e9));

  const o = dia.otro_dia;
  const info: [Grupo, string, string, string][] = [
    [o.antes, 'pago es de un día anterior', 'pagos son de días anteriores', 'ya incluido'],
    [o.despues, 'pago entró después', 'pagos entraron después', 'ya incluido'],
    [o.sin_completar, 'pago de hoy es de un pedido sin completar', 'pagos de hoy son de pedidos sin completar', 'no incluido'],
    [o.completados_otro_dia, 'pago de hoy es de un pedido de otro día', 'pagos de hoy son de pedidos de otro día', 'no incluido'],
    [o.cancelados, 'pago de hoy es de un pedido cancelado', 'pagos de hoy son de pedidos cancelados', 'no incluido'],
    [o.sin_pedido, 'pago de hoy no tiene pedido', 'pagos de hoy no tienen pedido', 'no incluido'],
  ];
  const repetidas = (close.cuadre?.avisos || []).filter((a: any) => /referencia/i.test(a.texto));
  const cambio = cierre?.cambio;
  const todoBien = !dia.faltan.length && !deliverys.pendientes;
  const ad = close.mensaje?.adicionales || {};

  return (
    <>
      <p className="tasa">{tasa ? `Tasa BCV: ${numeroTexto(tasa, 4)} Bs` : 'Sin tasa ese día'}</p>
      <div className="cols">
        <div className="pila">
          <section className="t">
            <div className="f"><span>Perfumes</span><span>{usd(dia.perfumes)}</span></div>
            <div className="f"><span>Delivery cobrado</span><span>+{usd(dia.delivery_cobrado)}</span></div>
            <div className="f"><span>Bolsas y otros</span><span>+{usd(dia.otros_recargos)}</span></div>
            {dia.falta > 0 && <div className="f falta"><span>Falta por cobrar</span><span>−{usd(dia.falta)}</span></div>}
            <div className="f sub"><span>Total cobrado</span><span>{usd(dia.cobrado)}</span></div>
            <div className="f"><span>Delivery pagado{' '}
              {puedeAnotar && <button type="button" className="cambiar" onClick={() => setVentana('deliverys')}>Ver</button>}</span>
              <span>{deliverys.cantidad || !deliverys.pendientes ? `−${usd(dia.delivery_pagado)}` : <span className="falta">sin anotar</span>}</span></div>
            <div className="f quedo"><span>Quedó</span><span>{usd(dia.quedo)}{tasa > 0 && <small>{enBs(dia.quedo * tasa)}</small>}</span></div>
            {dia.cashea_despues > 0 && (
              <div className="parte">
                <div><span>Ya recibido</span><b>{usd(dia.recibido)}</b></div>
                <div><span>Cashea lo deposita después</span><b>{usd(dia.cashea_despues)}</b></div>
              </div>
            )}

            <div aria-live="polite">
              {cambio && (
                <div className="mal"><b>Cambió después del cierre</b>
                  <p>
                    {cambio.entraron.length > 0 && <>{cambio.entraron.length === 1 ? 'Entró 1 pedido' : `Entraron ${cambio.entraron.length} pedidos`}: +{usd(cambio.entraron_usd)}<Pedidos ids={cambio.entraron} /><br /></>}
                    {cambio.salieron.length > 0 && <>{cambio.salieron.length === 1 ? 'Salió 1 pedido' : `Salieron ${cambio.salieron.length} pedidos`}: −{usd(cambio.salieron_usd)}<Pedidos ids={cambio.salieron} /><br /></>}
                    {!cambio.entraron.length && !cambio.salieron.length && <>Se corrigió un dato de este día.<br /></>}
                    {cambio.antes !== cambio.ahora && <>Antes: {usd(cambio.antes)} → Ahora: {usd(cambio.ahora)}</>}
                  </p>
                </div>
              )}
              {dia.faltan.map((x) => (
                <div className="mal" key={x.pedido_id}><b>Al pedido #{x.pedido_id} le faltan {usd(x.usd)}</b>
                  <p>{x.cliente ? `${x.cliente}. ` : ''}El pedido está entregado y no está pagado completo.</p>
                  <Link className="boton" to={`/pedidos?pedido=${x.pedido_id}`}>Registrar el pago</Link></div>
              ))}
              {deliverys.pendientes > 0 && (
                <div className="mal"><b>{deliverys.pendientes === 1 ? 'Falta anotar 1 delivery' : `Faltan por anotar ${deliverys.pendientes} deliverys`}</b>
                  <p>{plural(deliverys.lista.length, 'pedido con delivery', 'pedidos con delivery')} este día.{!puedeAnotar && ' Pídele a quien anota los gastos que lo haga.'}</p>
                  {puedeAnotar && <button type="button" onClick={() => setVentana('deliverys')}>Anotar deliverys</button>}</div>
              )}
              {todoBien && !cambio && (close.cantidad_pedidos > 0
                ? <div className="ok">✓ Todo está pagado y anotado</div> : <p className="ay vacio">No hay pedidos vendidos en esta fecha.</p>)}
            </div>

            <ul className="info">
              {info.filter(([g]) => g.pagos > 0).map(([g, uno, varios, nota]) => (
                <li key={uno}>{plural(g.pagos, uno, varios)}: <b>{usd(g.usd)}</b> ({nota})<Pedidos ids={g.pedidos} /></li>
              ))}
              {repetidas.map((a: any) => <li key={a.texto}>{a.texto}</li>)}
            </ul>

            <button type="button" className="grande" disabled={ocupado} onClick={cerrarYCopiar}>
              {ocupado ? 'Un momento…' : !cierre ? 'Cerrar el día y copiar' : porCerrar ? 'Actualizar cierre y copiar' : 'Copiar otra vez'}</button>
            {cierre && <p className="ay cerrado">{cierre.version > 1 ? 'Cierre actualizado' : 'Día cerrado'} {horaTexto(cierre.hora, fecha)}{cierre.usuario ? ` por ${cierre.usuario}` : ''}</p>}
            <button type="button" className="link" onClick={() => setVentana('mensaje')}>Ver el mensaje</button>
          </section>

          <section className="t">
            <h3>Otros gastos de este día</h3>
            <p className="ay">Quedan en Contabilidad. No se restan de &quot;Quedó&quot;.</p>
            {gastos.lista.map((g) => (
              <button type="button" className="gas" key={g.id} disabled={!g.editable} onClick={() => setGasto(g)}>
                <span>{g.descripcion || gastos.categorias.find((x) => x.id === g.categoria)?.nombre || 'Gasto'}
                  <small>{[gastos.categorias.find((x) => x.id === g.categoria)?.nombre, gastos.cuentas.find((x) => x.id === g.cuenta)?.nombre].filter(Boolean).join(' · ')}</small></span>
                <span>{conMoneda(g.monto, g.moneda)}</span>
              </button>
            ))}
            {gastos.lista.length > 0 && <div className="f tot"><span>Total</span><span>{totalPorMoneda(gastos.lista)}</span></div>}
            {puedeAnotar && <button type="button" className="otro" onClick={() => setGasto(null)}>+ Agregar gasto</button>}
            {gastos.listos ? <div className="ok">✓ Gastos del día completos</div>
              : puedeAnotar && <button type="button" className="link" disabled={ocupado} onClick={gastosListos}>{gastos.lista.length ? 'Hoy no hubo más gastos' : 'Hoy no hubo gastos'}</button>}
          </section>

          <section className="t">
            <h3>También este día</h3>
            <div className="f m"><span>Bolsas de regalo</span><span>{ad.bolsas?.uds || 0}</span></div>
            <div className="f m"><span>Llaveros</span><span>{ad.llaveros?.uds || 0}</span></div>
            <div className="f m"><span>Regalías</span><span>{plural(unidades(close.regalias), 'perfume', 'perfumes')}</span></div>
            <div className="f m"><span>Entregado por cobrar</span><span>{plural(unidades(close.por_cobrar), 'perfume', 'perfumes')}</span></div>
          </section>
        </div>

        <div className="pila">
          <section className="t">
            <div className="tit"><h3>Perfumes vendidos</h3><span><b>{unidades(close)}</b> en {plural(close.cantidad_pedidos, 'pedido', 'pedidos')}</span></div>
            <div className="tam">{listaTamanos.map(([t, u]) => (
              <div key={t} className={u ? '' : 'cero'}><b>{u}</b><span>{t.replace(/ml$/, ' ml')}</span></div>
            ))}</div>
          </section>
          <section className="t">
            <h3>Cómo pagaron</h3>
            {dia.medios.length === 0 && <p className="ay">Sin pagos.</p>}
            {dia.medios.map((m) => (
              <div className="f m" key={m.tipo}>
                <span>{m.tipo} <button type="button" className="cambiar" onClick={() => setMedio(m)}>Ver pagos</button>
                  {m.tipo === 'Cashea' && <small>lo deposita después</small>}</span>
                <span>{usd(m.usd)}{m.moneda === 'Bs' && <small>{enBs(m.monto)}</small>}</span>
              </div>
            ))}
          </section>
          <section className="t">
            <h3>Disponible en caja y bancos</h3>
            {CAMPOS.map(([k, t]) => (
              <label className="caja" key={k}><span>{t}</span>
                <input inputMode="decimal" value={textos[k]} aria-invalid={!!textos[k].trim() && disponible[k] === null}
                  onChange={(e) => setTextos((v) => ({ ...v, [k]: e.target.value }))} /></label>
            ))}
          </section>
        </div>
      </div>

      <details className="mas"><summary>Ver más detalles</summary><div className="space-y-4 pb-4">{detalles}</div></details>

      {ventana === 'deliverys' && <Deliverys dia={dia} fecha={fecha} onCerrar={() => setVentana(null)} onGuardado={recargar} />}
      {gasto !== undefined && <Gasto dia={dia} fecha={fecha} gasto={gasto} onCerrar={() => setGasto(undefined)} onGuardado={recargar} />}
      <Dialog open={ventana === 'mensaje'} onOpenChange={(v) => { if (!v) setVentana(null); }}>
        <DialogContent className="cierre cierre-ventana">
          <DialogTitle className="h2">Mensaje para el grupo</DialogTitle>
          <DialogDescription className="sr-only">Texto que se copia al cerrar el día</DialogDescription>
          <pre>{mensaje}</pre>
          <button type="button" className="grande" onClick={() => setVentana(null)}>Cerrar</button>
        </DialogContent>
      </Dialog>
      <Dialog open={!!medio} onOpenChange={(v) => { if (!v) setMedio(null); }}>
        <DialogContent className="cierre cierre-ventana">
          <DialogTitle className="h2">{medio?.tipo} · {plural(medio?.pagos.length || 0, 'pago', 'pagos')}</DialogTitle>
          <DialogDescription className="ay">Compáralos con los captures o los recibos del punto.</DialogDescription>
          <div>
            {medio?.pagos.map((p, i) => (
              <div className="f m" key={i}>
                <span>{p.cliente || 'Cliente'} · <Link to={`/pedidos?pedido=${p.pedido_id}&ver=pagos`}>#{p.pedido_id}</Link>
                  <small>{[p.referencia ? `Ref. ${p.referencia}` : 'Sin referencia', p.dia !== fecha ? `pagado el ${dma(p.dia)}` : ''].filter(Boolean).join(' · ')}</small></span>
                <span>{p.moneda === 'Bs' ? enBs(p.monto) : usd(p.usd)}{p.moneda === 'Bs' && <small>{usd(p.usd)}</small>}</span>
              </div>
            ))}
            {medio && <div className="f tot"><span>Total</span><span>{medio.moneda === 'Bs' ? enBs(medio.monto) : usd(medio.usd)}</span></div>}
          </div>
          <button type="button" className="grande" onClick={() => setMedio(null)}>Cerrar</button>
        </DialogContent>
      </Dialog>
    </>
  );
}
