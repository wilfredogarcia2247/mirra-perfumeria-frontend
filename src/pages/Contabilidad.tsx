// Contabilidad: lo que vendiste, lo que gastaste y lo que te quedó en el mes.
// Maqueta aprobada: maquetas/estilo-nuevo/panel-contabilidad.html (PC, teléfono y tablet).
// Vista Admin (permiso "contabilidad") ve todo; vista Tienda (permiso "gastos_registrar") solo anota gastos.
import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Layout } from '@/components/Layout';
import { getContabilidadResumen } from '@/integrations/api';
import Cifras from '@/components/contabilidad/Cifras';
import GastosMensuales from '@/components/contabilidad/GastosMensuales';
import DiaADia from '@/components/contabilidad/DiaADia';
import Movimientos from '@/components/contabilidad/Movimientos';
import CerrarMes from '@/components/contabilidad/CerrarMes';
import Descargar from '@/components/contabilidad/Descargar';
import CostoFrasco from '@/components/contabilidad/CostoFrasco';
import FormRegistro, { PedidoRegistro } from '@/components/contabilidad/FormRegistro';
import { Caja, Ico } from '@/components/contabilidad/partes';
import { ResumenContable, hoyCaracas, mensajeError, mesAnterior, mesSiguiente, nombreMes } from '@/components/contabilidad/formato';
import './contabilidad.css';

export default function Contabilidad() {
  const queryClient = useQueryClient();
  // Mes inicial: el de la dirección (?mes=AAAA-MM) o el actual
  const [mes, setMes] = useState(() => {
    const pedido = new URLSearchParams(window.location.search).get('mes') || '';
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(pedido) && pedido <= hoyCaracas().slice(0, 7) ? pedido : hoyCaracas().slice(0, 7);
  });
  const [foto, setFoto] = useState<string | null>(null);
  const [registro, setRegistro] = useState<PedidoRegistro | null>(null);
  const [verCostos, setVerCostos] = useState(false);
  // ¿Hay espacio para 4 cifras por fila? (tablet de pie con el menú cerrado)
  const caja = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(false);
  useEffect(() => {
    const el = caja.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([e]) => setAncho(e.contentRect.width >= 640));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { data, isLoading, error } = useQuery<ResumenContable>({
    queryKey: ['contabilidad', mes],
    queryFn: () => getContabilidadResumen(mes),
    staleTime: 30_000,
  });
  const recargar = () => queryClient.invalidateQueries({ queryKey: ['contabilidad'] });
  const r = data;
  const admin = r?.vista === 'admin';
  const esteMes = hoyCaracas().slice(0, 7);

  return (
    <Layout>
      <div ref={caja} className={`contab${r && !admin ? ' tienda' : ''}${ancho ? ' ancho' : ''}`}>
        <div className="cab">
          <div><span className="ceja">Finanzas</span><h1>Contabilidad</h1>
            <p>{admin || !r ? 'Lo que vendiste, lo que gastaste y lo que te quedó en el mes' : 'Anota aquí los gastos de la tienda'}</p></div>
          <div className="acciones">
            {admin && (
              <div className="mes">
                <button type="button" aria-label="Mes anterior" onClick={() => setMes(mesAnterior(mes))}>‹</button>
                <b><span>{nombreMes(mes)}</span> <small className={r?.cerrado ? 'cerr' : ''}>{r?.cerrado ? '🔒 Cerrado' : mes === esteMes ? 'En curso' : 'Abierto'}</small></b>
                <button type="button" aria-label="Mes siguiente" disabled={mes >= esteMes} onClick={() => setMes(mesSiguiente(mes))}>›</button>
              </div>
            )}
            {admin && r && <Descargar r={r} />}
            {admin && r && <button type="button" className="btn sec" onClick={() => setVerCostos(true)}>Costo por frasco</button>}
            {admin && r && <CerrarMes r={r} onCambio={recargar} />}
            {admin && !r?.cerrado && (
              <button type="button" className="btn sec" onClick={() => setRegistro({ tipo: 'ingreso' })}>{Ico.mas}Otro ingreso</button>
            )}
            {r && !r.cerrado && (
              <button type="button" className="btn btnRegistrar" onClick={() => setRegistro({ tipo: 'gasto' })}>
                {Ico.mas}<span>{admin ? 'Registrar gasto' : 'Anotar gasto'}</span></button>
            )}
          </div>
        </div>

        {isLoading && <div className="cargando">Cargando el mes…</div>}
        {error && <div className="tarjeta panel"><b>No se pudo cargar la contabilidad.</b><p className="sub" style={{ margin: 0 }}>{mensajeError(error)}</p></div>}

        {r && !admin && (
          <div className="tarjeta panel" style={{ marginBottom: 14 }}>
            <h2>Gastos que registraste</h2>
            <p className="sub" style={{ margin: 0 }}>Toca <b>"Anotar gasto"</b>: envíos MRW / Zoom, delivery a clientes, papelería, agua, otros y compras de mercancía (bolsas, etiquetas), con la foto del recibo.
              Puedes corregir o borrar <b>solo lo del mismo día</b>; después, solo el Admin. Los totales, la ganancia y los indicadores solo los ve el Admin.</p>
          </div>
        )}

        {r && admin && r.cifras && (
          <>
            <Cifras r={r} onCambio={recargar} />
            <GastosMensuales r={r} onCambio={recargar} onVerFoto={setFoto} />
          </>
        )}

        {r && (
          <>
            <DiaADia r={r} onAnotar={(chip) => setRegistro({ tipo: 'gasto', chip })} onEditar={(g) => setRegistro({ tipo: 'gasto', gasto: g })} onVerFoto={setFoto} />
            <Movimientos r={r} onEditarGasto={(g) => setRegistro({ tipo: 'gasto', gasto: g })}
              onEditarIngreso={(i) => setRegistro({ tipo: 'ingreso', ingreso: i })} onVerFoto={setFoto} onCambio={recargar} />
            <FormRegistro r={r} pedido={registro} onCerrar={() => setRegistro(null)} onCambio={recargar} />
          </>
        )}

        {admin && <CostoFrasco abierto={verCostos} onCerrar={() => setVerCostos(false)} onCambio={recargar} />}

        <Caja abierta={!!foto} onCerrar={() => setFoto(null)}>
          {foto ? <img className="fotoGrande" src={foto} alt="Factura o recibo" onClick={() => setFoto(null)} /> : null}
        </Caja>
      </div>
    </Layout>
  );
}
