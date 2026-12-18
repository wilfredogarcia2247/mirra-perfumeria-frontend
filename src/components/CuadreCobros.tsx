// Cuadre de cobros dentro del Cierre diario (backend services/cuadreDiario.js).
// Reemplaza la suma a mano de las capturas del grupo: cobrado hoy − deliverys = ventas del cierre.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { anotarDeliverysDelDia } from '@/integrations/api';

type Medio = { medio: string; moneda: string; monto: number; usd: number; pagos: number };
type NoCuadra = { pedido_id: number | null; cliente: string | null; cobrado_hoy_usd: number; venta_usd: number; diferencia_usd: number; motivo: string };
type Aviso = { pedido_id: number | null; cliente: string | null; texto: string };
type Delivery = { ajuste_id: number; pedido_id: number; cliente: string | null; usd: number; bs: number; anotado: boolean };
export type Cuadre = {
  fecha: string;
  medios: Medio[];
  cobrado_usd: number;
  cobrado_bs: number;
  delivery_usd: number;
  delivery_bs: number;
  cobrado_sin_delivery_usd: number;
  ventas_usd: number;
  diferencia_usd: number;
  cuadra: boolean;
  no_cuadran: NoCuadra[];
  avisos: Aviso[];
  deliverys: {
    lista: Delivery[];
    cantidad: number;
    pendientes: number;
    pendientes_usd: number;
    pendientes_bs: number;
    a_mano: { usd: number; bs: number; cantidad: number };
  };
};

const usd = (v: number) => `$${Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const bs = (v: number) => `Bs ${Number(v || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const enSuMoneda = (m: Medio) => (m.moneda === 'Bs' ? bs(m.monto) : m.moneda === 'USDT' ? `${m.monto.toFixed(2)} USDT` : usd(m.monto));

function EnlacePedido({ id }: { id: number | null }) {
  if (id == null) return <span className="font-medium">Sin pedido</span>;
  return <Link to={`/pedidos?pedido=${id}`} className="font-medium underline underline-offset-2">Pedido #{id}</Link>;
}

export default function CuadreCobros({ cuadre, puedeAnotar, onAnotado }: { cuadre: Cuadre; puedeAnotar: boolean; onAnotado: () => void }) {
  const [anotando, setAnotando] = useState(false);
  const d = cuadre.deliverys;

  const anotar = async () => {
    if (d.a_mano.cantidad > 0 && !window.confirm(
      `Ese día ya hay ${d.a_mano.cantidad} delivery(s) anotado(s) a mano en Contabilidad por ${bs(d.a_mano.bs)}. `
      + '¿Anotar también estos? Si son los mismos, quedarían repetidos.',
    )) return;
    setAnotando(true);
    try {
      const r = await anotarDeliverysDelDia(cuadre.fecha);
      toast.success(`Anotado en Contabilidad: ${r.cantidad} delivery(s) por ${bs(r.bs)}`);
      onAnotado();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo anotar');
    } finally {
      setAnotando(false);
    }
  };

  return (
    <Card>
      <CardHeader className="border-b border-border/60 pb-3">
        <CardTitle className="text-base font-medium">Cuadre de cobros</CardTitle>
        <p className="text-xs text-muted-foreground">Pagos registrados este día (de cualquier pedido), menos los deliverys, comparado con lo vendido.</p>
      </CardHeader>
      <CardContent className="space-y-4 pt-4">
        {/* Cobrado por medio */}
        <div className="space-y-1.5">
          {cuadre.medios.length === 0 && <p className="text-sm text-muted-foreground">No hay pagos registrados este día.</p>}
          {cuadre.medios.map((m) => (
            <div key={`${m.medio}-${m.moneda}`} className="flex items-baseline justify-between gap-3 rounded-md border px-3 py-2 text-sm">
              <span className="min-w-0">
                <span className="font-medium">{m.medio}</span>
                <span className="ml-1.5 text-xs text-muted-foreground">{m.pagos} pago{m.pagos === 1 ? '' : 's'}</span>
              </span>
              <span className="shrink-0 text-right tabular-nums">
                <span className="font-semibold">{enSuMoneda(m)}</span>
                {m.moneda !== '$' && <span className="block text-xs text-muted-foreground">≈ {usd(m.usd)}</span>}
              </span>
            </div>
          ))}
        </div>

        {/* La cuenta */}
        <div className="space-y-1 rounded-md bg-muted/40 p-3 text-sm tabular-nums">
          <div className="flex justify-between gap-3"><span>Cobrado este día</span><span>{usd(cuadre.cobrado_usd)}</span></div>
          <div className="flex justify-between gap-3 text-muted-foreground"><span>Menos deliverys</span><span className="text-right">−{usd(cuadre.delivery_usd)}<span className="block text-xs">{bs(cuadre.delivery_bs)}</span></span></div>
          <div className="flex justify-between gap-3 border-t pt-1 font-semibold"><span>Queda</span><span>{usd(cuadre.cobrado_sin_delivery_usd)}</span></div>
          <div className="flex justify-between gap-3"><span>Vendido (sin delivery)</span><span>{usd(cuadre.ventas_usd)}</span></div>
        </div>

        {cuadre.cuadra ? (
          <p role="status" className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-900">✅ Cuadra: lo cobrado coincide con lo vendido.</p>
        ) : (
          <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
            <p className="font-medium">
              No cuadra por {usd(Math.abs(cuadre.diferencia_usd))} ({cuadre.diferencia_usd > 0 ? 'se cobró más de lo vendido' : 'se cobró menos de lo vendido'}). Estos pedidos lo explican:
            </p>
            {cuadre.no_cuadran.map((x, i) => (
              <div key={`${x.pedido_id ?? 'sin'}-${i}`} className="rounded-md border border-amber-200 bg-white px-3 py-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span><EnlacePedido id={x.pedido_id} />{x.cliente ? ` · ${x.cliente}` : ''}</span>
                  <span className="tabular-nums font-semibold">{x.diferencia_usd > 0 ? '+' : '−'}{usd(Math.abs(x.diferencia_usd))}</span>
                </div>
                <p className="mt-0.5 text-xs text-amber-900">{x.motivo}</p>
              </div>
            ))}
          </div>
        )}

        {cuadre.avisos.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Para revisar</p>
            {cuadre.avisos.map((a, i) => (
              <div key={i} className="rounded-md border border-amber-200 bg-amber-50/60 px-3 py-2 text-sm">
                {a.pedido_id != null && <><EnlacePedido id={a.pedido_id} />{a.cliente ? ` · ${a.cliente}` : ''}: </>}
                {a.texto}
              </div>
            ))}
          </div>
        )}

        {/* Deliverys del día → Contabilidad */}
        {d.cantidad > 0 && (
          <div className="space-y-2 rounded-md border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm">
                <p className="font-medium">Deliverys de este día: {d.cantidad} · {bs(d.lista.reduce((s, x) => s + x.bs, 0))}</p>
                <p className="text-xs text-muted-foreground">
                  {d.pendientes === 0
                    ? 'Todos están anotados en Contabilidad.'
                    : `${d.pendientes} sin anotar en Contabilidad (${bs(d.pendientes_bs)}).`}
                </p>
              </div>
              {d.pendientes > 0 && puedeAnotar && (
                <Button size="sm" onClick={anotar} disabled={anotando} className="min-h-10">
                  {anotando ? 'Anotando…' : 'Anotar en Contabilidad'}
                </Button>
              )}
            </div>
            {d.pendientes > 0 && !puedeAnotar && (
              <p className="text-xs text-muted-foreground">Pídele a quien anota los gastos que lo haga desde aquí.</p>
            )}
            {d.a_mano.cantidad > 0 && (
              <p className="text-xs text-amber-800">Ese día ya hay {d.a_mano.cantidad} delivery(s) anotado(s) a mano en Contabilidad por {bs(d.a_mano.bs)}.</p>
            )}
            <div className="space-y-1">
              {d.lista.map((x) => (
                <div key={x.ajuste_id} className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span><EnlacePedido id={x.pedido_id} />{x.cliente ? ` · ${x.cliente}` : ''}</span>
                  <span className="tabular-nums text-muted-foreground">
                    {bs(x.bs)} {x.anotado ? <span className="text-emerald-700">· anotado</span> : null}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
