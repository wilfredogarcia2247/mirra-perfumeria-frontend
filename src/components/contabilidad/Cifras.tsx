// Cifras grandes del mes, "¿Cómo se llegó a lo que te quedó?" e indicadores (vista Admin).
import React, { useState } from 'react';
import { toast } from 'sonner';
import { corregirRecargoContable, guardarComisionBanco } from '@/integrations/api';
import { ResumenContable, diaCorto, diaLargo, leerNumero, mensajeError, mesAnterior, nombreMesSolo, porcentaje, usd, usd2 } from './formato';
import { Caja } from './partes';

function Cambio({ v, mes }: { v: number | null | undefined; mes: string }) {
  if (v == null) return null;
  return <> · <span className={v >= 0 ? 'sube' : 'baja'}>{v >= 0 ? '▲' : '▼'} {Math.abs(Math.round(v))}%</span> vs {nombreMesSolo(mesAnterior(mes))}</>;
}

export default function Cifras({ r, onCambio }: { r: ResumenContable; onCambio: () => void }) {
  const [verSinCosto, setVerSinCosto] = useState(false);
  const [verRecargos, setVerRecargos] = useState(false);
  const [corrigiendo, setCorrigiendo] = useState<number | null>(null);
  const corregir = async (id: number, delivery: boolean) => {
    setCorrigiendo(id);
    try {
      await corregirRecargoContable(id, delivery);
      toast.success(delivery ? 'Ahora cuenta como delivery: no suma' : 'Ya no es delivery: suma a lo que te quedó');
      onCambio();
    } catch (e) { toast.error(mensajeError(e)); } finally { setCorrigiendo(null); }
  };
  // Comisión de Bancamiga: cambiar el porcentaje desde un día
  const banco = r.comision_banco;
  const pctTxt = String(banco?.pct ?? 0).replace('.', ',');
  const [verBanco, setVerBanco] = useState(false);
  const [pct, setPct] = useState('');
  const [desde, setDesde] = useState('');
  const [guardandoPct, setGuardandoPct] = useState(false);
  const guardarPct = async () => {
    const v = leerNumero(pct);
    if (!(v >= 0)) { toast.error('Escribe el porcentaje'); return; }
    setGuardandoPct(true);
    try {
      await guardarComisionBanco(v, desde);
      toast.success('Porcentaje guardado');
      setVerBanco(false);
      onCambio();
    } catch (e) { toast.error(mensajeError(e)); } finally { setGuardandoPct(false); }
  };
  const c = r.cifras!;
  const recargos = r.recargos || [];
  const recargosOtros = recargos.filter((x) => !x.delivery);
  const recargosDelivery = recargos.filter((x) => x.delivery);
  const pagosDelivery = r.dia.filter((x) => x.categoria === 'delivery').length;
  // ¿Un recargo anotado también a mano en Otros ingresos? Contaría dos veces.
  const ingresosRepetidos = recargosOtros.length ? (r.ingresos || []).filter((i) => /recargo|bolsa/i.test(`${i.concepto} ${i.nota || ''}`)) : [];
  const ind = r.indicadores!;
  const enCurso = r.hoy.slice(0, 7) === r.mes && !r.cerrado;
  const nombre = nombreMesSolo(r.mes);
  const g = c.gastos_detalle;
  const mensualesYSueldos = g.mensuales + g.sueldos;
  const comPagadas = g.comisiones || 0;
  const comBanco = g.banco || 0;
  const pagosCom = r.comisiones_pagadas?.pagos || [];
  const repetidas = r.comisiones_pagadas?.repetidas_en_otros || [];
  const pe = ind.punto_equilibrio;
  const avance = pe && pe > 0 ? Math.min(100, (c.ventas / pe) * 100) : 0;
  const marca = pe && c.ventas > pe ? (pe / c.ventas) * 100 : null;
  const prest = ind.prestamo;
  const cuota = c.prestamo_pagado > 0 ? c.prestamo_pagado : prest.cuota;
  // ¿Hay préstamo? (total cargado, cuota prevista o algún abono). Si no, no se habla de préstamo.
  const hayPrestamo = prest.total > 0 || prest.cuota > 0 || prest.abonado > 0 || c.prestamo_pagado > 0
    || (r.mensuales || []).some((g) => g.categoria === 'prestamo');
  const conCuota = cuota > 0 ? ', contando la cuota del préstamo' : '';
  const semanas = r.sueldos?.semanas.length || 0;
  const semanal = (r.sueldos?.empleados || []).filter((e) => e.activo).reduce((s, e) => s + e.sueldo_semanal, 0);
  const diasDelMes = r.ventas_por_dia?.length || 0;

  const detalleGastos = [
    `Mensuales ${usd(mensualesYSueldos)}`,
    `día a día de la tienda ${usd(g.dia_a_dia)}`,
    g.mercancia > 0 ? `mercancía ${usd(g.mercancia)}` : '',
    comPagadas > 0 ? `comisiones pagadas ${usd(comPagadas)}` : '',
    comBanco > 0 ? `comisión de Bancamiga ${usd(comBanco)}` : '',
    g.otros > 0 ? `otros ${usd(g.otros)}` : '',
  ].filter(Boolean).join(' · ');

  return (
    <>
      {enCurso && (r.mensuales || []).some((m) => m.estado !== 'pagado') && (
        <div className="tarjeta panel banner">
          <b>{nombre.charAt(0).toUpperCase() + nombre.slice(1)} está en curso.</b> Los gastos mensuales se copiaron solos y quedaron en <b>Pendiente</b>.
          {' '}Cuando pagues uno, toca <b>"Marcar pagado"</b> en su fila: el formulario sale lleno, agregas la foto y guardas.
          {semanas === 5 && semanal > 0 && (
            <span className="aviso5">⚠ {nombre.charAt(0).toUpperCase() + nombre.slice(1)} tiene <b>5 semanas trabajadas</b>: los sueldos salen en {usd(semanal * 5)} en vez de {usd(semanal * 4)}.</span>
          )}
        </div>
      )}

      <div className="kpis">
        <div className="tarjeta kpi">
          <span className="t"><i style={{ background: 'var(--entro)' }} />Ventas</span>
          <b>{usd(c.ventas)}</b>
          <small>{c.frascos.toLocaleString('es-VE')} frascos{enCurso ? ` · ${diasDelMes} ${diasDelMes === 1 ? 'día' : 'días'} con ventas` : ''}<Cambio v={c.vs_anterior?.ventas} mes={r.mes} /></small>
        </div>
        <div className="tarjeta kpi">
          <span className="t"><i style={{ background: 'var(--salio)' }} />{enCurso ? 'Gastos pagados' : 'Gastos del mes'}</span>
          <b>{usd(c.gastos_mes)}</b>
          <small>{enCurso && c.pendiente_por_pagar > 0
            ? `Faltan por pagar ${usd(c.pendiente_por_pagar)} de gastos mensuales`
            : `Mensuales ${usd(mensualesYSueldos)} · tienda ${usd(g.dia_a_dia)} · mercancía y otros ${usd(g.mercancia + g.otros + comPagadas + comBanco)}`}</small>
        </div>
        <div className="tarjeta kpi queda">
          <span className="t">{enCurso ? 'Va quedando' : 'Te quedó'}</span>
          <b>{usd(c.te_quedo)}</b>
          <small>{enCurso
            ? 'Lo que entró − lo que salió hasta hoy. Se completa al cerrar el mes.'
            : <>{cuota > 0 ? `Apartando la cuota del préstamo: ${usd(c.te_quedo_con_prestamo)}` : hayPrestamo ? 'Sin cuota de préstamo este mes' : 'Lo que entró − lo que salió en el mes'}<Cambio v={c.vs_anterior?.te_quedo} mes={r.mes} /></>}</small>
        </div>
        <div className="tarjeta kpi">
          <span className="t">Punto de equilibrio</span>
          <b>{pe != null ? usd(pe) : '—'}</b>
          {pe != null && (
            <div className="progreso" title={`Ventas ${usd(c.ventas)} de un mínimo de ${usd(pe)}`}>
              <i style={{ width: `${avance}%`, background: avance >= 100 ? undefined : 'var(--dorado)' }} />
              {marca != null && <em style={{ left: `${marca}%` }} />}
            </div>
          )}
          <small>{pe == null
            ? 'Aún no hay ventas con costo este mes'
            : ind.superado_el ? <><span className="sube">✓ Superado</span> el {diaLargo(ind.superado_el)}</> : `Llevas el ${porcentaje(avance)}`}</small>
        </div>
      </div>

      <div className="dos">
        <div className="tarjeta panel">
          <h2>{enCurso ? `¿Cómo va ${nombre}?` : '¿Cómo se llegó a lo que te quedó?'}</h2>
          <p className="sub">{enCurso ? 'Se va llenando solo mientras vendes y pagas.' : `${nombre.charAt(0).toUpperCase() + nombre.slice(1)}, paso a paso: lo que entró y lo que salió del banco.`}</p>
          <ul className="res">
            <li><span className="s">+</span><span className="n">Ventas cobradas</span><span className="v">{usd(c.ventas)}</span>
              <span className="d">Pedidos completados con pago. Sin regalías ni delivery (el delivery entra y sale igual).</span></li>
            {(c.recargos_otros || 0) > 0 && (
              <li><span className="s">+</span><span className="n">Recargos cobrados</span><span className="v">{usd(c.recargos_otros)}</span>
                <span className="d">Bolsas de regalo y otros recargos de los pedidos. Sin delivery. <button type="button" className="verMas" onClick={() => setVerRecargos(true)}>Ver pedidos</button></span>
                {ingresosRepetidos.length > 0 && (
                  <span className="alerta">⚠ En Otros ingresos también hay: {ingresosRepetidos.map((i) => `${i.concepto} ${usd(i.monto_usd)}`).join(' · ')}. Los recargos ya suman solos: si es el mismo dinero, bórralo de Otros ingresos para que no sume dos veces.</span>
                )}</li>
            )}
            {c.ingresos_extra > 0 && (
              <li><span className="s">+</span><span className="n">Otros ingresos</span><span className="v">{usd(c.ingresos_extra)}</span>
                <span className="d">Dinero que entró y no es venta.</span></li>
            )}
            <li><span className="s">−</span><span className="n">{enCurso ? 'Gastos pagados hasta hoy' : 'Gastos del mes'}</span><span className="v menos">{usd(c.gastos_mes)}</span>
              <span className="d">{detalleGastos}.</span>
              {banco && (banco.pagos > 0 || banco.pct > 0) && (
                <span className="d">Comisión de Bancamiga: {pctTxt}% de {banco.pagos === 1 ? '1 pago móvil' : `${banco.pagos} pagos móviles`} (Bs {banco.recibido_bs.toLocaleString('es-VE', { maximumFractionDigits: 2 })}) = {usd2(banco.total)}. Resta sola, no la anotes.
                  {' '}{!r.cerrado && <button type="button" className="verMas" onClick={() => { setPct(pctTxt); setDesde(r.hoy); setVerBanco(true); }}>Cambiar %</button>}</span>
              )}
              {banco && banco.sin_tasa > 0 && (
                <span className="alerta">⚠ {banco.sin_tasa === 1 ? '1 pago móvil no tiene' : `${banco.sin_tasa} pagos móviles no tienen`} tasa: su comisión no se pudo pasar a $.</span>
              )}
              {comBanco > 0 && (banco?.repetidas.length || 0) > 0 && (
                <span className="alerta">⚠ También hay anotado a mano: {banco!.repetidas.map((x) => `${x.descripcion || 'sin descripción'} ${usd(x.monto_usd)}`).join(' · ')}. Si es la comisión de los pagos móviles de Bancamiga, bórralo para que no reste dos veces.</span>
              )}
              {pagosCom.length > 0 && (
                <span className="d">Comisiones pagadas (de Marketing → Cupones): {pagosCom.map((p) => `${p.colaborador || 'Influencer'} ${usd(p.monto)} el ${diaLargo(p.fecha)}`).join(' · ')}.</span>
              )}
              {pagosCom.length > 0 && repetidas.length > 0 && (
                <span className="alerta">⚠ En Otros también hay {repetidas.length === 1 ? 'un gasto' : `${repetidas.length} gastos`} de comisión ({repetidas.map((x) => `${x.descripcion || 'sin descripción'} ${usd(x.monto_usd)}`).join(' · ')}). Los pagos a influencers ya restan solos: si es el mismo pago, bórralo de Otros para que no reste dos veces.</span>
              )}</li>
            <li className="fin"><span className="s">=</span><span className="n">{enCurso ? 'Va quedando' : 'Te quedó'}</span><span className="v">{usd(c.te_quedo)}</span>
              <span className="d">{enCurso
                ? (c.pendiente_por_pagar > 0 ? `Todavía faltan por pagar los gastos mensuales (${usd(c.pendiente_por_pagar)}).` : 'Ya están pagados todos los gastos mensuales.')
                : c.prestamo_pagado > 0
                  ? `Se abonaron ${usd(c.prestamo_pagado)} al préstamo: quedan ${usd(c.te_quedo_con_prestamo)}.`
                  : prest.cuota > 0
                    ? `El préstamo no se abonó este mes. Si apartas la cuota de ${usd(prest.cuota)}, quedarían ${usd(c.te_quedo_con_prestamo)}.`
                    : hayPrestamo ? 'Sin cuota de préstamo este mes.' : 'Lo que debería sumar el banco en el mes.'}</span></li>
          </ul>
          <ul className="res datos">
            {((c.delivery_pagado || 0) > 0 || (c.delivery_cobrado || 0) > 0) && (
              <li><span className="s" /><span className="n">Salió en delivery a clientes</span><span className="v">{usd(c.delivery_pagado)}</span>
                <span className="d">Solo dato, no resta: lo pagan los clientes en su pedido. {pagosDelivery === 1 ? '1 pago anotado' : `${pagosDelivery} pagos anotados`} en el día a día.
                  {' '}Cobrado a clientes: {usd(c.delivery_cobrado)}.{recargosDelivery.length > 0 && <> <button type="button" className="verMas" onClick={() => setVerRecargos(true)}>Ver pedidos</button></>}</span></li>
            )}
            <li><span className="s" /><span className="n">Costo de lo vendido</span><span className="v">{usd(c.costo_vendido)}</span>
              <span className="d">Solo dato, no resta (la esencia ya restó al comprar la mercancía). Margen por frasco: {porcentaje(c.margen_bruto)} ({usd(c.ganancia_bruta)}).</span>
              {c.frascos_sin_costo > 0 && (
                <span className="alerta">⚠ {c.frascos_sin_costo.toLocaleString('es-VE')} {c.frascos_sin_costo === 1 ? 'frasco vendido tiene' : 'frascos vendidos tienen'} la fórmula sin costo, así que el margen puede salir más alto de lo real.
                  <button type="button" onClick={() => setVerSinCosto(true)}>Ver cuáles</button></span>
              )}</li>
            {c.regalias_costo > 0 && (
              <li><span className="s" /><span className="n">Regalías</span><span className="v">{usd(c.regalias_costo)}</span>
                <span className="d">Solo dato, no resta. Costo de los frascos regalados{r.regalias ? ` (${r.regalias.unidades} en ${r.regalias.pedidos} ${r.regalias.pedidos === 1 ? 'pedido' : 'pedidos'})` : ''}.</span></li>
            )}
            {c.comisiones_ganadas > 0 && (
              <li><span className="s" /><span className="n">Comisiones ganadas</span><span className="v">{usd(c.comisiones_ganadas)}</span>
                <span className="d">Solo dato, no resta. Lo que ganaron las influencers con pedidos pagados este mes. Resta solo cuando les pagas desde Marketing → Cupones.</span></li>
            )}
          </ul>
        </div>

        <div className="tarjeta panel">
          <h2>¿Cómo va el negocio?</h2>
          <p className="sub">{enCurso ? 'Lo que hay que tener en cuenta este mes' : 'Tus indicadores, calculados solos cada mes'}</p>
          <div className="ind">
            {enCurso && (
              <div className="i">
                <div className="top1"><span className="nom">Meta para no perder</span>{pe != null && <span className={`est ${avance >= 100 ? 'ok' : 'pend'}`}>{porcentaje(avance)}</span>}</div>
                <div className="val">{pe != null ? `${usd(pe)} en ventas` : '—'}</div>
                <p>{pe != null
                  ? `Unos ${(ind.punto_equilibrio_frascos || 0).toLocaleString('es-VE')} frascos en el mes. Llevas ${usd(c.ventas)} (${c.frascos.toLocaleString('es-VE')} frascos).`
                  : 'Se calcula cuando haya ventas con costo.'}</p>
              </div>
            )}
            {enCurso && semanas > 0 && semanal > 0 && (
              <div className="i">
                <div className="top1"><span className="nom">Sueldos de {nombre}</span><span className="est pend">{semanas} semanas</span></div>
                <div className="val">{usd(semanal * semanas)}</div>
                <p>{semanas} semanas trabajadas cuentan en {nombre} (cada semana va al mes que tiene más días de ella).</p>
              </div>
            )}
            {prest.total > 0 && (
              <div className="i prest">
                <div className="top1"><span className="nom">{prest.nombre || 'Préstamo'}</span>
                  <span className={`est ${prest.abonado > 0 ? 'ok' : 'gris'}`}>{prest.abonado > 0 ? `Abonado ${usd(prest.abonado)}` : 'Aún sin abonos'}</span></div>
                <div className="val">{usd(prest.saldo)} por pagar</div>
                <p>{prest.cuota > 0
                  ? `Cuota prevista ${usd(prest.cuota)} al mes${prest.saldo > 0 ? `: ${prest.abonado > 0 ? 'terminarías en' : 'terminarías'} ${Math.ceil(prest.saldo / prest.cuota)} meses${prest.abonado > 0 ? '' : ' después del primer abono'}` : ''}.`
                  : 'Sin cuota prevista.'}</p>
              </div>
            )}
            {!enCurso && (
              <>
                <div className="i">
                  <div className="top1"><span className="nom">Margen de seguridad</span>
                    {ind.margen_seguridad != null && <span className={`est ${ind.margen_seguridad > 30 ? 'ok' : ind.margen_seguridad >= 10 ? 'pend' : 'mal'}`}>{ind.margen_seguridad > 30 ? 'Saludable' : ind.margen_seguridad >= 10 ? 'Ajustado' : 'En riesgo'}</span>}</div>
                  <div className="val">{ind.margen_seguridad == null ? '—' : ind.margen_seguridad < 0 ? 'Sin margen' : porcentaje(ind.margen_seguridad)}</div>
                  <p>{ind.margen_seguridad != null && pe != null
                    ? (ind.margen_seguridad >= 0
                      ? `Las ventas podrían bajar ${porcentaje(ind.margen_seguridad)} (${usd(c.ventas - pe)}) y aún pagarías todo${conCuota}.`
                      : `Faltaron ${usd(pe - c.ventas)} en ventas para cubrir todo${conCuota}.`)
                    : 'Se calcula cuando haya ventas con costo.'}</p>
                  <span className="reg">Saludable: más de 30%</span>
                </div>
                <div className="i">
                  <div className="top1"><span className="nom">Margen bruto</span>
                    {c.ventas > 0 && <span className={`est ${c.margen_bruto >= 50 ? 'ok' : 'pend'}`}>{c.margen_bruto >= 50 ? 'Saludable' : 'Bajo'}</span>}</div>
                  <div className="val">{porcentaje(c.margen_bruto)}</div>
                  <p>De cada $1 vendido, te quedan {Math.round(c.margen_bruto)} centavos después del costo del frasco.</p>
                  <span className="reg">Saludable: 50% a 70% o más</span>
                </div>
                <div className="i">
                  <div className="top1"><span className="nom">Punto de equilibrio</span>
                    {pe != null && <span className={`est ${c.ventas >= pe ? 'ok' : 'mal'}`}>{c.ventas >= pe ? 'Superado' : 'No alcanzado'}</span>}</div>
                  <div className="val">{ind.punto_equilibrio_frascos != null ? `${ind.punto_equilibrio_frascos.toLocaleString('es-VE')} frascos` : '—'}</div>
                  <p>{pe != null
                    ? `Lo mínimo que hay que vender al mes (${usd(pe)}) para pagar todo${cuota > 0 ? ', con la cuota del préstamo' : ''}. Vendiste ${c.frascos.toLocaleString('es-VE')}.`
                    : 'Se calcula cuando haya ventas con costo.'}</p>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <Caja abierta={verRecargos} onCerrar={() => setVerRecargos(false)}>
        <div className="caja" role="dialog" aria-label="Recargos de los pedidos">
          <h3>Recargos de los pedidos</h3>
          <p>Se separan por el motivo escrito en el pedido. Si alguno quedó del lado equivocado, cámbialo aquí: el pedido no se toca.</p>
          <div className="recs">
            {([['Suman a lo que te quedó', recargosOtros], ['Delivery: no suma ni resta', recargosDelivery]] as const).map(([t, l]) => (l.length > 0 && (
              <React.Fragment key={t}>
                <div className="recT"><b>{t}</b><b>{usd2(l.reduce((s, x) => s + x.monto, 0))}</b></div>
                {l.map((x) => (
                  <div className="rec" key={x.id}>
                    <span><a href={`/pedidos?pedido=${x.pedido_id}`}>N.º {x.pedido_id}</a> · {x.motivo}<small>{diaCorto(x.fecha)}{x.cliente ? ` · ${x.cliente}` : ''}</small></span>
                    <span className="recM"><b>{usd2(x.monto)}</b>
                      {!r.cerrado && <button type="button" className="verMas" disabled={corrigiendo === x.id} onClick={() => corregir(x.id, !x.delivery)}>{x.delivery ? 'No es delivery' : 'Es delivery'}</button>}</span>
                  </div>
                ))}
              </React.Fragment>
            )))}
          </div>
          <div className="bt2"><button type="button" className="btn" onClick={() => setVerRecargos(false)}>Cerrar</button></div>
        </div>
      </Caja>

      <Caja abierta={verBanco} onCerrar={() => setVerBanco(false)}>
        <div className="caja" role="dialog" aria-label="Comisión de Bancamiga">
          <h3>Comisión de Bancamiga</h3>
          <p>Lo que descuenta el banco de cada pago móvil que entra. El porcentaje nuevo cuenta desde el día que elijas; lo anterior no cambia.</p>
          <div className="campo"><label htmlFor="pct-banco">Porcentaje</label><input id="pct-banco" inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} /></div>
          <div className="campo"><label htmlFor="desde-banco">Desde el día</label><input id="desde-banco" type="date" min="2026-12-01" value={desde} onChange={(e) => setDesde(e.target.value)} /></div>
          <div className="bt2" style={{ marginTop: 14 }}>
            <button type="button" className="btn sec" onClick={() => setVerBanco(false)}>Cancelar</button>
            <button type="button" className="btn" disabled={guardandoPct} onClick={guardarPct}>{guardandoPct ? 'Guardando…' : 'Guardar'}</button>
          </div>
        </div>
      </Caja>

      <Caja abierta={verSinCosto} onCerrar={() => setVerSinCosto(false)}>
        <div className="caja">
          <h3>Frascos sin costo en la fórmula</h3>
          <p>Ponles costo en Fórmulas para que la ganancia salga exacta. Las ventas ya hechas guardaron el costo de ese momento.</p>
          <ul style={{ maxHeight: 300, overflow: 'auto' }}>
            {(r.sin_costo || []).map((x, i) => (
              <li key={i}>{x.producto}{/(\d+(?:[.,]\d+)?)\s*ml/i.test(x.presentacion || '') ? <span className="muted"> · {(x.presentacion.match(/(\d+(?:[.,]\d+)?)\s*ml/i) || [])[1]} ml</span> : null} — <b>{x.unidades}</b></li>
            ))}
          </ul>
          <div className="bt2"><button type="button" className="btn" onClick={() => setVerSinCosto(false)}>Entendido</button></div>
        </div>
      </Caja>
    </>
  );
}

