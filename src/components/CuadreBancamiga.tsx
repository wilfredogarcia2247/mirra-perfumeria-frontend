// Cierre diario → comparar con los movimientos de Bancamiga (backend services/cuadreBancamiga.js).
// El archivo que da Bancamiga (.xls) es una tabla HTML: aquí se leen sus filas y solo se mandan los textos.
// Los movimientos quedan guardados por día: al volver al cierre de ese día, la comparación sale sola.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { bancamigaGuardado, compararConBancamiga } from '@/integrations/api';

type PagoPanel = { pago_id: number; pedido_id: number | null; cliente: string | null; estado: string | null; dia: string; monto: number; referencia: string };
type Entrada = { fecha: string; referencia: string; concepto: string; monto: number };
export type ResultadoBancamiga = {
  desde: string;
  hasta: string;
  banco: { entradas: number; total_bs: number; comision_bs: number; otras_salidas: number; otras_salidas_bs: number };
  panel: { pagos: number; total_bs: number };
  diferencia_bs: number;
  llegaron: { cantidad: number; total_bs: number };
  monto_distinto: (PagoPanel & { monto_banco: number; referencia_banco: string })[];
  sumas: (PagoPanel & { entradas: Entrada[] })[];
  no_en_banco: (PagoPanel & { nota: string | null })[];
  no_anotados: (Entrada & { anotado_otro_dia: PagoPanel | null; anotado_otro_banco: (PagoPanel & { banco: string; forma: string | null }) | null })[];
  comision: { banco_bs: number; contabilidad_bs: number | null };
  guardado?: { nuevos: number; total_archivo: number; subido: { por: string | null; en: string } | null };
};

const bs = (v: number) => `Bs ${Number(v || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dia = (f: string) => { const [a, m, d] = f.split('-'); return `${d}-${m}-${a}`; };
const cuando = (t: string) => { const [f, h] = t.split(' '); return `${dia(f)} a las ${h}`; };
const finRef = (r: string) => (r && r.length > 6 ? `…${r.slice(-6)}` : r || 'sin referencia');

function Pedido({ id, cliente }: { id: number | null; cliente?: string | null }) {
  if (id == null) return <span className="font-medium">Sin pedido</span>;
  return <><Link to={`/pedidos?pedido=${id}&ver=pagos`} className="font-medium underline underline-offset-2">Pedido #{id}</Link>{cliente ? ` · ${cliente}` : ''}</>;
}

/** Lee la tabla del archivo de Bancamiga: cada fila, los textos de sus celdas. */
async function leerArchivo(archivo: File): Promise<string[][]> {
  const buffer = await archivo.arrayBuffer();
  const texto = new TextDecoder('windows-1252').decode(buffer);
  if (!/<tr/i.test(texto)) throw new Error('Este archivo no es el de "Movimientos" de Bancamiga. Descárgalo de nuevo desde la banca en línea.');
  const doc = new DOMParser().parseFromString(texto, 'text/html');
  return Array.from(doc.querySelectorAll('tr')).map((tr) =>
    Array.from(tr.querySelectorAll('th,td')).map((c) => (c.textContent || '').replace(/\s+/g, ' ').trim()));
}

export default function CuadreBancamiga({ fechaCierre }: { fechaCierre: string }) {
  const entrada = useRef<HTMLInputElement>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [r, setR] = useState<ResultadoBancamiga | null>(null);
  const [recienSubido, setRecienSubido] = useState(false);
  const [buscando, setBuscando] = useState(true);

  // Al abrir el cierre de un día: lo que ya se subió de ese día
  useEffect(() => {
    let vivo = true;
    setBuscando(true);
    bancamigaGuardado(fechaCierre)
      .then((x: { resultado: ResultadoBancamiga | null }) => { if (vivo && x?.resultado) setR(x.resultado); })
      .catch(() => { /* si falla, se puede subir el archivo igual */ })
      .finally(() => { if (vivo) setBuscando(false); });
    return () => { vivo = false; };
  }, [fechaCierre]);

  const subir = async (archivo: File | undefined) => {
    if (!archivo) return;
    setCargando(true);
    setError('');
    try {
      const filas = await leerArchivo(archivo);
      setR(await compararConBancamiga(filas, fechaCierre));
      setRecienSubido(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo leer el archivo');
    } finally {
      setCargando(false);
      if (entrada.current) entrada.current.value = '';
    }
  };

  const otroDia = r && (r.desde !== fechaCierre || r.hasta !== fechaCierre);
  const todoBien = r && r.no_en_banco.length === 0 && r.no_anotados.length === 0 && r.monto_distinto.length === 0;

  return (
    <Card>
      <CardHeader className="border-b border-border/60 pb-3">
        <CardTitle className="text-base font-medium">Comparar con Bancamiga</CardTitle>
        <p className="text-xs text-muted-foreground">
          Descarga los movimientos del día en la banca en línea de Bancamiga y súbelos aquí: el panel revisa que cada pago anotado haya llegado al banco. Los movimientos quedan guardados: al volver a este día no hay que subirlos otra vez.
        </p>
      </CardHeader>
      <CardContent className="space-y-4 pt-4">
        <input
          ref={entrada}
          type="file"
          accept=".xls,.htm,.html"
          className="hidden"
          onChange={(e) => subir(e.target.files?.[0])}
        />
        {r?.guardado?.subido && (
          <p className="text-xs text-muted-foreground">
            {recienSubido
              ? `Guardado: ${r.guardado.nuevos === 0 ? 'este archivo ya estaba subido, no se repitió nada' : `${r.guardado.nuevos} movimiento${r.guardado.nuevos === 1 ? '' : 's'} nuevo${r.guardado.nuevos === 1 ? '' : 's'}`}.`
              : 'Movimientos de Bancamiga guardados'}
            {' · '}subido{r.guardado.subido.por ? ` por ${r.guardado.subido.por}` : ''} el {cuando(r.guardado.subido.en)}
          </p>
        )}
        <Button variant="outline" className="min-h-11 w-full sm:w-auto" disabled={cargando || buscando} onClick={() => entrada.current?.click()}>
          {cargando ? 'Comparando…' : buscando ? 'Buscando lo guardado…' : r ? 'Subir otro archivo' : 'Subir movimientos de Bancamiga'}
        </Button>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

        {r && (
          <div className="space-y-4">
            {otroDia && (
              <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                Este archivo es del {r.desde === r.hasta ? dia(r.desde) : `${dia(r.desde)} al ${dia(r.hasta)}`}; estás viendo el cierre del {dia(fechaCierre)}. La comparación es con los pagos de los días del archivo.
              </p>
            )}

            <div className="space-y-1 rounded-md bg-muted/40 p-3 text-sm tabular-nums">
              <div className="flex justify-between gap-3"><span>Entró al banco ({r.banco.entradas})</span><span className="shrink-0 whitespace-nowrap">{bs(r.banco.total_bs)}</span></div>
              <div className="flex justify-between gap-3"><span>Anotado en el panel ({r.panel.pagos})</span><span className="shrink-0 whitespace-nowrap">{bs(r.panel.total_bs)}</span></div>
              <div className="flex justify-between gap-3 border-t pt-1 font-semibold">
                <span>Diferencia</span>
                <span className="shrink-0 whitespace-nowrap">{Math.abs(r.diferencia_bs) < 5 ? 'Ninguna' : `${r.diferencia_bs > 0 ? '+' : '−'}${bs(Math.abs(r.diferencia_bs))}`}</span>
              </div>
            </div>

            <p className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
              ✅ Llegaron al banco {r.llegaron.cantidad} de {r.panel.pagos} pagos anotados ({bs(r.llegaron.total_bs)}).
            </p>
            {todoBien && <p className="text-sm font-medium text-emerald-800">Todo cuadra con el banco.</p>}

            {r.no_en_banco.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-sm font-medium text-red-800">⚠️ Anotados en el panel, pero no están en el banco ({r.no_en_banco.length})</p>
                <p className="text-xs text-muted-foreground">Puede ser un pago que no llegó, un número de referencia mal escrito o un pago anotado en Bancamiga que fue a otro banco.</p>
                {r.no_en_banco.map((x) => (
                  <div key={x.pago_id} className="rounded-md border border-red-200 bg-red-50/60 px-3 py-2 text-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span><Pedido id={x.pedido_id} cliente={x.cliente} /></span>
                      <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums">{bs(x.monto)}</span>
                    </div>
                    <p className="text-xs text-muted-foreground">Referencia anotada: {x.referencia || 'ninguna'}{x.nota ? ` · ${x.nota}` : ''}</p>
                  </div>
                ))}
              </div>
            )}

            {r.no_anotados.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-sm font-medium text-amber-900">⚠️ Llegaron al banco, pero no están anotados en Bancamiga ({r.no_anotados.length})</p>
                {r.no_anotados.map((x, i) => (
                  <div key={`${x.referencia}-${i}`} className="rounded-md border border-amber-200 bg-amber-50/60 px-3 py-2 text-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-medium">Ref. {finRef(x.referencia)}</span>
                      <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums">{bs(x.monto)}</span>
                    </div>
                    <p className="text-xs text-muted-foreground">{x.concepto} · {dia(x.fecha)}</p>
                    {x.anotado_otro_banco ? (
                      <p className="mt-1 text-xs text-amber-900">
                        Está anotado en <b>{x.anotado_otro_banco.banco}{x.anotado_otro_banco.forma ? ` · ${x.anotado_otro_banco.forma}` : ''}</b>: <Pedido id={x.anotado_otro_banco.pedido_id} />. Cayó en Bancamiga: corrige el banco de ese pago.
                      </p>
                    ) : x.anotado_otro_dia ? (
                      <p className="mt-1 text-xs text-emerald-800">Anotado el {dia(x.anotado_otro_dia.dia)}: <Pedido id={x.anotado_otro_dia.pedido_id} />. Está bien, solo cambia el día.</p>
                    ) : (
                      <p className="mt-1 text-xs text-amber-900">No está en ningún pedido: búscalo en el grupo y anótalo en su pedido.</p>
                    )}
                  </div>
                ))}
              </div>
            )}

            {r.monto_distinto.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-sm font-medium text-amber-900">Mismo número de referencia, monto distinto ({r.monto_distinto.length})</p>
                {r.monto_distinto.map((x) => (
                  <div key={x.pago_id} className="rounded-md border border-amber-200 px-3 py-2 text-sm">
                    <span><Pedido id={x.pedido_id} cliente={x.cliente} /></span>
                    <p className="text-xs text-muted-foreground tabular-nums">Anotado {bs(x.monto)} · en el banco {bs(x.monto_banco)}</p>
                  </div>
                ))}
              </div>
            )}

            {r.sumas.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-sm font-medium">Pagados en dos partes ({r.sumas.length})</p>
                {r.sumas.map((x) => (
                  <div key={x.pago_id} className="rounded-md border px-3 py-2 text-sm">
                    <span><Pedido id={x.pedido_id} cliente={x.cliente} /></span>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      Anotado {bs(x.monto)} = {x.entradas.map((e) => bs(e.monto)).join(' + ')} en el banco. Está bien.
                    </p>
                  </div>
                ))}
              </div>
            )}

            <div className="rounded-md border px-3 py-2 text-sm">
              <div className="flex justify-between gap-3"><span>Comisión que cobró el banco</span><span className="shrink-0 whitespace-nowrap tabular-nums">{bs(r.comision.banco_bs)}</span></div>
              {r.comision.contabilidad_bs != null && (
                <div className="flex justify-between gap-3 text-muted-foreground"><span>La que resta Contabilidad</span><span className="shrink-0 whitespace-nowrap tabular-nums">{bs(r.comision.contabilidad_bs)}</span></div>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
