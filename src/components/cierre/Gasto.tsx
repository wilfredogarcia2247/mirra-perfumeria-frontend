// Cierre diario → agregar o corregir un gasto del día (los mismos del día a día de Contabilidad).
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { borrarGastoContable, crearGastoContable, editarGastoContable, subirFotoContable } from '@/integrations/api';
import { leerNumero, mensajeError } from '@/components/contabilidad/formato';
import { type CierreDia, type GastoDia, n } from './tipos';

export default function Gasto({ dia, fecha, gasto, onCerrar, onGuardado }: {
  dia: CierreDia; fecha: string; gasto: GastoDia | null; onCerrar: () => void; onGuardado: () => Promise<void>;
}) {
  const { categorias, cuentas, tasa_usdt: tasaUsdt } = dia.gastos;
  const [categoria, setCategoria] = useState(gasto?.categoria || 'mrw');
  const [descripcion, setDescripcion] = useState(gasto?.descripcion || '');
  const [monto, setMonto] = useState(gasto ? n(gasto.monto) : '');
  const [cuenta, setCuenta] = useState(gasto ? gasto.cuenta || '' : 'bancamiga');
  const [compra, setCompra] = useState(() => {
    const t = gasto?.moneda === 'USDT' ? gasto.tasa_compra : tasaUsdt;
    return t ? n(t) : '';
  });
  const [foto, setFoto] = useState<string | null>(gasto?.foto_key || null);
  const [ocupado, setOcupado] = useState('');
  const [error, setError] = useState('');
  const archivo = useRef<HTMLInputElement>(null);
  const moneda = cuentas.find((x) => x.id === cuenta)?.moneda || gasto?.moneda || 'BS';

  const hacer = async (que: string, fn: () => Promise<unknown>, listo: string) => {
    setError('');
    setOcupado(que);
    try {
      await fn();
    } catch (e) {
      setError(mensajeError(e));
      setOcupado('');
      return;
    }
    toast.success(listo);
    await onGuardado();
    onCerrar();
  };
  const guardar = () => {
    const m = leerNumero(monto);
    if (!(m > 0)) { setError('Escribe cuánto fue.'); return; }
    const datos: Record<string, unknown> = { categoria, descripcion: descripcion.trim() || null, monto: m, moneda, cuenta, foto_key: foto };
    if (moneda === 'USDT') {
      const t = compra.trim() ? leerNumero(compra) : null;
      if (t != null && !(t > 0)) { setError('Revisa a cuántos Bs compraste cada USDT.'); return; }
      datos.tasa_compra = t;
    }
    void hacer('guardar', () => (gasto ? editarGastoContable(gasto.id, datos) : crearGastoContable({ ...datos, clase: 'dia', fecha })), 'Gasto guardado en Contabilidad');
  };
  const subir = async (f?: File) => {
    if (!f) return;
    setError('');
    setOcupado('foto');
    try {
      setFoto((await subirFotoContable(f)).key);
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setOcupado('');
      if (archivo.current) archivo.current.value = '';
    }
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v && !ocupado) onCerrar(); }}>
      <DialogContent className="cierre cierre-ventana" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogTitle className="h2">{gasto ? 'Corregir gasto' : 'Agregar gasto'}</DialogTitle>
        <DialogDescription className="ay">Queda en Contabilidad. No se resta de &quot;Quedó&quot;.</DialogDescription>
        <div className="campos">
          <label>Tipo
            <select value={categoria} onChange={(e) => setCategoria(e.target.value)}>
              {categorias.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
            </select></label>
          <label>¿Qué fue?
            <input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} placeholder="Ejemplo: botellón de agua" /></label>
          <label>¿De dónde salió?
            <select value={cuenta} onChange={(e) => setCuenta(e.target.value)}>
              {!cuenta && <option value="">Sin indicar</option>}
              {cuentas.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
            </select></label>
          <label>¿Cuánto?
            <span className="dos"><input inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} /><b>{moneda === 'BS' ? 'Bs' : moneda === 'USD' ? '$' : moneda}</b></span></label>
          {moneda === 'USDT' && (
            <label>¿A cuántos Bs compraste cada USDT? (opcional)
              <span className="dos"><input inputMode="decimal" value={compra} onChange={(e) => setCompra(e.target.value)} /><b>Bs</b></span></label>
          )}
          <input ref={archivo} type="file" accept="image/*" hidden onChange={(e) => subir(e.target.files?.[0])} />
          <button type="button" className="otro" disabled={!!ocupado} onClick={() => archivo.current?.click()}>
            {ocupado === 'foto' ? 'Subiendo foto…' : foto ? '✓ Foto guardada · Cambiar' : 'Foto de la factura (opcional)'}</button>
        </div>
        {error && <p role="alert" className="falta">{error}</p>}
        <button type="button" className="grande" disabled={!!ocupado} onClick={guardar}>{ocupado === 'guardar' ? 'Guardando…' : 'Guardar'}</button>
        {gasto && <button type="button" className="link" disabled={!!ocupado} onClick={() => hacer('quitar', () => borrarGastoContable(gasto.id), 'Gasto quitado')}>Quitar este gasto</button>}
        <button type="button" className="link" disabled={!!ocupado} onClick={onCerrar}>Cancelar</button>
      </DialogContent>
    </Dialog>
  );
}
