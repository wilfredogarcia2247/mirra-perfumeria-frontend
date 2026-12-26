// Formulario "Registrar gasto" / "Anotar gasto" (tienda) / "Otro ingreso", nuevo o para corregir.
// Los gastos mensuales NO se registran aquí: se pagan en su fila con "Marcar pagado".
import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  borrarGastoContable, borrarIngresoContable, crearGastoContable, crearIngresoContable, editarGastoContable, editarIngresoContable,
} from '@/integrations/api';
import { GastoContable, Moneda, ResumenContable, fechaParaMes, leerNumero, mensajeError, nombreMes, numeroTexto } from './formato';
import { CampoCuenta, CampoFoto, CampoMonto, Lado, useCompraUsdt } from './partes';

// La tienda puede anotar gastos de hasta una semana atrás (el servidor revisa lo mismo)
const DIAS_ATRAS_TIENDA = 7;
function restarDias(f: string, n: number): string {
  const d = new Date(`${f}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

type Ingreso = NonNullable<ResumenContable['ingresos']>[number];
export interface PedidoRegistro {
  tipo: 'gasto' | 'ingreso';
  /** chip elegido al abrir: 'dia:mrw', 'compra', 'otro'… */
  chip?: string;
  gasto?: GastoContable;
  ingreso?: Ingreso;
}

const CHIPS_DIA = [
  { chip: 'dia:mrw', etiqueta: 'Envíos MRW / Zoom' },
  { chip: 'dia:delivery', etiqueta: 'Delivery a clientes' },
  { chip: 'dia:papeleria', etiqueta: 'Papelería' },
  { chip: 'dia:agua', etiqueta: 'Agua' },
  { chip: 'dia:otros', etiqueta: 'Otros' },
];
const AYUDA: Record<string, string> = {
  'dia:mrw': 'Lo que pone Mirra para los envíos: traslado a MRW o Zoom, cajas, burbuja, cinta. El envío en sí lo paga el cliente.',
  'dia:delivery': 'Lo que se le paga al domiciliario cuando el cliente ya pagó el delivery en su pedido. Se ve cuánto salió, pero no resta. Si lo pagó la tienda, anótalo en Otros.',
  'dia:papeleria': 'Se suma sola en la relación de papelería del mes.',
  'dia:agua': 'Cada botellón por separado. Se suma solo en el mes.',
  'dia:otros': 'Gastos pequeños de la tienda que no son de los otros tipos.',
  compra: 'Mercancía = esencias, alcohol, fijador, frascos, etiquetas y bolsas. Es gasto: resta en el mes en que se paga.',
  otro: 'Un gasto que no es mensual ni del día a día (por ejemplo, una reparación). Sí resta en el mes.',
};
const CONCEPTOS = ['Aporte de capital', 'Préstamo recibido', 'Otro'];

function chipDe(g: GastoContable): string {
  return g.clase === 'dia' ? `dia:${g.categoria || 'otros'}` : g.clase;
}

export default function FormRegistro({ r, pedido, onCerrar, onCambio }: {
  r: ResumenContable; pedido: PedidoRegistro | null; onCerrar: () => void; onCambio: () => void;
}) {
  const admin = r.vista === 'admin';
  const abierto = !!pedido;
  const editando = !!(pedido?.gasto || pedido?.ingreso);
  const esIngreso = pedido?.tipo === 'ingreso';

  const [chip, setChip] = useState('dia:mrw');
  const [concepto, setConcepto] = useState('Aporte de capital');
  const [descripcion, setDescripcion] = useState('');
  const [guia, setGuia] = useState('');
  const [moneda, setMoneda] = useState<Moneda>('BS');
  const [monto, setMonto] = useState('');
  const [tasa, setTasa] = useState('');
  const usdt = useCompraUsdt();
  const [pesos, setPesos] = useState('');
  const [fecha, setFecha] = useState('');
  const [cuenta, setCuenta] = useState('');
  const [fotoKey, setFotoKey] = useState<string | null>(null);
  const [fotoUrl, setFotoUrl] = useState<string | null>(null);
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);

  // Llenar el formulario al abrir
  useEffect(() => {
    if (!pedido) return;
    const g = pedido.gasto;
    const i = pedido.ingreso;
    const inicial = g ? chipDe(g) : pedido.chip || (admin ? 'compra' : 'dia:mrw');
    setChip(inicial);
    setGuia(g?.guia || '');
    setPesos('');
    setNota((g?.nota ?? i?.nota) || '');
    setFotoKey(g?.foto_key || null);
    setFotoUrl(g?.foto_url || null);
    setTasa(numeroTexto(g?.tasa || r.tasa, 4));
    usdt.llenar(g?.moneda === 'USDT' ? g : null, r.tasa_usdt);
    setFecha(g?.fecha || i?.fecha || (admin ? fechaParaMes(r.mes, r.hoy) : r.hoy));
    setCuenta((g?.cuenta ?? i?.cuenta) || '');
    if (i) {
      const conocido = CONCEPTOS.includes(i.concepto);
      setConcepto(conocido ? i.concepto : 'Otro');
      setDescripcion(conocido ? '' : i.concepto);
      setMoneda(i.moneda); setMonto(numeroTexto(i.monto));
    } else if (g) {
      setDescripcion(g.descripcion || ''); setMoneda(g.moneda); setMonto(numeroTexto(g.monto));
    } else {
      setConcepto('Aporte de capital'); setDescripcion(''); setMonto('');
      setMoneda(pedido.tipo === 'ingreso' ? 'USD' : inicial === 'compra' ? 'USDT' : 'BS');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedido]);

  const cerrar = useCallback(() => { if (!guardando) onCerrar(); }, [guardando, onCerrar]);

  const clase = chip.startsWith('dia:') ? 'dia' : chip;
  const categoria = chip.startsWith('dia:') ? chip.slice(4) : null;
  // Al corregir no se cambia de clase (sí de MRW a papelería, por ejemplo)
  const chipsVisibles = [
    ...((!editando || clase === 'dia') ? CHIPS_DIA : []),
    ...((!editando || clase === 'compra') ? [{ chip: 'compra', etiqueta: 'Mercancía' }] : []),
    ...(admin && (!editando || clase === 'otro') ? [{ chip: 'otro', etiqueta: 'Otro gasto' }] : []),
  ];

  const guardar = async () => {
    setGuardando(true);
    try {
      const m = leerNumero(monto);
      if (!(m > 0)) throw new Error('Escribe el monto');
      const t = leerNumero(tasa);
      const notaFinal = [nota.trim(), moneda === 'USDT' && leerNumero(pesos) > 0 ? `Pagado en ${numeroTexto(leerNumero(pesos), 0)} pesos` : '']
        .filter(Boolean).join(' · ');
      const base: Record<string, unknown> = { monto: m, moneda, cuenta, nota: notaFinal };
      if (admin && moneda === 'BS' && t > 0) base.tasa = t;
      if (moneda === 'USDT' && !esIngreso) Object.assign(base, usdt.datos(t, admin));
      if (!fecha) throw new Error('Elige la fecha');
      base.fecha = fecha;
      if (esIngreso) {
        const conc = concepto === 'Otro' ? descripcion.trim() : concepto;
        if (!conc) throw new Error('Escribe de qué es el ingreso');
        const datos = { ...base, concepto: conc };
        if (pedido?.ingreso) await editarIngresoContable(pedido.ingreso.id, datos);
        else await crearIngresoContable(datos);
      } else {
        const desc = descripcion.trim();
        if (clase !== 'dia' && !desc) throw new Error('Escribe qué se compró o pagó');
        const datos = { ...base, clase, categoria, descripcion: desc || null, guia: categoria === 'mrw' ? guia.trim() || null : null, foto_key: fotoKey };
        if (pedido?.gasto) await editarGastoContable(pedido.gasto.id, datos);
        else await crearGastoContable(datos);
      }
      // Si la fecha es de otro mes, avisar dónde quedó (la lista muestra solo el mes abierto en pantalla)
      const otroMes = fecha.slice(0, 7) !== r.mes ? ` en ${nombreMes(fecha.slice(0, 7))}` : '';
      toast.success(editando ? 'Cambios guardados' : (esIngreso ? 'Ingreso registrado' : 'Gasto anotado') + otroMes);
      onCerrar();
      onCambio();
    } catch (e) {
      toast.error(mensajeError(e));
    } finally {
      setGuardando(false);
    }
  };

  const borrar = async () => {
    if (!window.confirm('¿Borrar este registro? No se puede deshacer.')) return;
    setGuardando(true);
    try {
      if (pedido?.ingreso) await borrarIngresoContable(pedido.ingreso.id);
      else if (pedido?.gasto) await borrarGastoContable(pedido.gasto.id);
      toast.success('Borrado');
      onCerrar();
      onCambio();
    } catch (e) {
      toast.error(mensajeError(e));
    } finally {
      setGuardando(false);
    }
  };

  const titulo = esIngreso
    ? (editando ? 'Editar ingreso' : 'Registrar otro ingreso')
    : editando ? (clase === 'dia' ? 'Editar gasto de tienda' : 'Editar gasto') : (!admin || pedido?.chip?.startsWith('dia:') ? 'Anotar gasto de tienda' : 'Registrar gasto');

  return (
    <Lado abierto={abierto} titulo={titulo} onCerrar={cerrar}
      pie={<>
        {editando && <button type="button" className="btn sec btnBorrar" style={{ marginRight: 'auto', color: 'var(--mal)', borderColor: '#e9c9c5' }} disabled={guardando} onClick={borrar}>Borrar</button>}
        <button type="button" className="btn sec" onClick={cerrar}>Cancelar</button>
        <button type="button" className="btn" disabled={guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar'}</button>
      </>}>
      {esIngreso ? (
        <div className="campo"><label>Tipo de ingreso</label>
          <div className="chips">{CONCEPTOS.map((c) => (
            <button type="button" key={c} className={concepto === c ? 'on' : ''} onClick={() => setConcepto(c)}>{c}</button>
          ))}</div>
          <div className="ayuda">Dinero que entra y no es una venta. Las ventas entran solas desde Pedidos.</div>
        </div>
      ) : (
        <div className="campo"><label>Tipo de gasto</label>
          <div className="chips">
            {(!editando || clase === 'dia') && <span className="gch">Del día a día (tienda)</span>}
            {chipsVisibles.filter((c) => c.chip.startsWith('dia:')).map((c) => (
              <button type="button" key={c.chip} className={chip === c.chip ? 'on' : ''} onClick={() => setChip(c.chip)}>{c.etiqueta}</button>
            ))}
            {chipsVisibles.some((c) => !c.chip.startsWith('dia:')) && <span className="gch">Compras y otros</span>}
            {chipsVisibles.filter((c) => !c.chip.startsWith('dia:')).map((c) => (
              <button type="button" key={c.chip} className={chip === c.chip ? 'on' : ''}
                onClick={() => { setChip(c.chip); if (!editando && c.chip === 'compra') setMoneda('USDT'); }}>{c.etiqueta}</button>
            ))}
          </div>
          <div className="ayuda">{AYUDA[chip]}{admin && !editando ? ' Los gastos mensuales se pagan en su fila, con "Marcar pagado".' : ''}</div>
        </div>
      )}

      {!esIngreso && categoria === 'mrw' && (
        <div className="campo"><label>N.º de guía <span className="muted" style={{ fontWeight: 400 }}>(opcional)</span></label>
          <input value={guia} onChange={(e) => setGuia(e.target.value)} placeholder="Ej.: 0012-3456789" /></div>
      )}
      {(!esIngreso || concepto === 'Otro') && (
        <div className="campo"><label>Descripción{!esIngreso && clase === 'dia' ? <span className="muted" style={{ fontWeight: 400 }}> (opcional)</span> : null}</label>
          <input value={descripcion} onChange={(e) => setDescripcion(e.target.value)}
            placeholder={esIngreso ? 'Ej.: Venta de un mueble' : clase === 'compra' ? 'Ej.: Pedido de esencias al proveedor' : clase === 'otro' ? 'Ej.: Reparación del aire acondicionado' : categoria === 'delivery' ? 'Ej.: Pedidos 4401 y 4403' : 'Ej.: Traslado a la oficina de MRW o Zoom'} /></div>
      )}

      <CampoMonto moneda={moneda} setMoneda={setMoneda} monto={monto} setMonto={setMonto} tasa={tasa} setTasa={setTasa} puedeTasa={admin}
        usdt={esIngreso ? undefined : usdt} />
      {moneda === 'USDT' && !esIngreso && !editando && (
        <div className="equiv" style={{ marginTop: -8 }}>En pesos <span className="muted">(opcional)</span>{' '}
          <input inputMode="decimal" value={pesos} onChange={(e) => setPesos(e.target.value)} placeholder="0" /></div>
      )}

      <div className="fila">
        <div className="campo"><label>Fecha</label>
          {admin
            ? <input type="date" value={fecha} min={`${r.mes}-01`} max={`${r.mes}-31`} onChange={(e) => setFecha(e.target.value)} />
            : <input type="date" value={fecha} min={restarDias(r.hoy, DIAS_ATRAS_TIENDA)} max={r.hoy} onChange={(e) => setFecha(e.target.value)} />}
        </div>
        <CampoCuenta cuentas={r.cuentas} moneda={moneda} valor={cuenta} setValor={setCuenta} etiqueta={esIngreso ? 'Entró a' : 'Salió de'} />
      </div>

      {!esIngreso && <CampoFoto fotoKey={fotoKey} fotoUrl={fotoUrl} onCambio={(k, u) => { setFotoKey(k); setFotoUrl(u); }} />}

      <div className="campo"><label>Nota <span className="muted" style={{ fontWeight: 400 }}>(opcional)</span></label>
        <textarea value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ej.: factura N.º 0045" /></div>
    </Lado>
  );
}
