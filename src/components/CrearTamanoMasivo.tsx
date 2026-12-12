// Fórmulas → "Crear tamaño en masa": cuando llega un tamaño nuevo (p. ej. 10 ml) crea esa presentación en todos los
// perfumes que no la tienen, con la receta de Contabilidad → Costo por frasco. Se crean inactivas; se prenden después
// con Activar / Inactivar.
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Layers, Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getCrearTamano, crearTamanoMasivo } from '@/integrations/api';
import { parseApiError } from '@/lib/utils';
import { usePuedeVerCostos } from '@/hooks/use-ver-costos';

type Tamano = { ml: number; faltan: number };
type Vista = {
  ml: number;
  receta: { esencia_g: number; alcohol_ml: number; fijador_g: number; costo: number | null };
  alcohol: string | null;
  fijador: string | null;
  a_crear: number;
  ya_tienen: number;
  ejemplos: string[];
  saltados: Array<{ producto_id: number; perfume: string; motivo: string }>;
};

const num = (n: number) => Number(n).toLocaleString('es-VE', { maximumFractionDigits: 2 });
const leerPrecio = (t: string) => Number(String(t).trim().replace(',', '.'));

export function CrearTamanoMasivo({ open, onOpenChange, onCreado }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreado: () => void | Promise<void>;
}) {
  // El costo solo lo ve quien tiene Contabilidad (Admin); a los demás el servidor no lo manda
  const verCostos = usePuedeVerCostos();
  const [tamanos, setTamanos] = useState<Tamano[] | null>(null);
  const [ml, setMl] = useState<number | null>(null);
  const [vista, setVista] = useState<Vista | null>(null);
  const [cargando, setCargando] = useState(false);
  const [precio, setPrecio] = useState('');
  const [creando, setCreando] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTamanos(null); setMl(null); setVista(null); setPrecio('');
    getCrearTamano()
      .then((r: any) => setTamanos(Array.isArray(r?.tamanos) ? r.tamanos : []))
      .catch((e: any) => { toast.error(parseApiError(e) || 'No se pudieron cargar los tamaños'); setTamanos([]); });
  }, [open]);

  async function elegir(t: number) {
    setMl(t); setVista(null); setCargando(true);
    try {
      setVista(await getCrearTamano(t) as Vista);
    } catch (e: any) {
      toast.error(parseApiError(e) || 'No se pudo revisar ese tamaño');
    } finally {
      setCargando(false);
    }
  }

  const precioNum = leerPrecio(precio);
  const precioOk = Number.isFinite(precioNum) && precioNum > 0;

  async function crear() {
    if (!vista || !precioOk) return;
    setCreando(true);
    try {
      const r: any = await crearTamanoMasivo(vista.ml, precioNum);
      toast.success(`Se crearon ${r?.creadas ?? 0} fórmulas de ${num(vista.ml)} ml (inactivas). Para venderlas usa Activar / Inactivar → ${num(vista.ml)} ml.`);
      await onCreado();
      onOpenChange(false);
    } catch (e: any) {
      toast.error(parseApiError(e) || 'No se pudieron crear las fórmulas');
    } finally {
      setCreando(false);
    }
  }

  const r = vista?.receta;
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!creando) onOpenChange(o); }}>
      <DialogContent className="w-full h-[100dvh] content-start rounded-none sm:rounded-lg sm:h-auto sm:max-h-[90vh] overflow-y-auto sm:w-[95vw] sm:max-w-2xl">
        <DialogHeader className="pb-2">
          <DialogTitle className="text-xl font-semibold flex items-center gap-2">
            <Layers className="h-5 w-5 text-primary" />
            Crear tamaño en masa
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            Crea un tamaño en todos los perfumes que todavía no lo tienen, con la receta de Contabilidad → Costo por frasco.
            Se crean <strong>inactivas</strong>: no salen en la tienda hasta que las actives.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-2">
          <div className="space-y-2">
            <p className="text-sm font-medium">Tamaño</p>
            {tamanos === null ? (
              <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Cargando tamaños…</p>
            ) : tamanos.length === 0 ? (
              <p className="text-sm text-muted-foreground">No hay tamaños en Contabilidad → Costo por frasco. Agrégalos ahí primero.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {tamanos.map((t) => {
                  const elegido = ml === t.ml;
                  return (
                    <button key={t.ml} type="button" disabled={cargando || creando} onClick={() => elegir(t.ml)}
                      className={`rounded-full border px-4 py-2 text-sm font-medium transition-colors ${elegido ? 'bg-foreground text-white border-foreground' : 'bg-white hover:bg-muted'}`}>
                      {num(t.ml)} ml{' '}
                      <span className={elegido ? 'text-white/70' : 'text-muted-foreground'}>
                        ({t.faltan ? `faltan ${t.faltan}` : 'todos lo tienen'})
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            <p className="text-xs text-muted-foreground">¿No está el tamaño? Agrégalo primero en Contabilidad → Costo por frasco, con su receta y su frasco.</p>
          </div>

          {cargando && <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Revisando perfumes…</p>}

          {vista && r && (
            <div className="space-y-4">
              <div className="rounded-lg border bg-muted/30 p-4 text-sm space-y-1">
                <p className="font-medium">Cada fórmula de {num(vista.ml)} ml llevará:</p>
                <ul className="list-disc pl-5 text-muted-foreground">
                  <li>{num(r.esencia_g)} g de la esencia de cada perfume</li>
                  {r.alcohol_ml > 0 && <li>{num(r.alcohol_ml)} ml de {vista.alcohol}</li>}
                  {r.fijador_g > 0 && <li>{num(r.fijador_g)} g de {vista.fijador}</li>}
                  {verCostos && <li>Costo: {r.costo != null ? `${num(r.costo)} USDT` : 'sin calcular'}</li>}
                </ul>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg border p-3">
                  <div className="text-2xl font-semibold">{vista.a_crear}</div>
                  <div className="text-xs text-muted-foreground">se crearán</div>
                </div>
                <div className="rounded-lg border p-3">
                  <div className="text-2xl font-semibold">{vista.ya_tienen}</div>
                  <div className="text-xs text-muted-foreground">ya lo tienen (no cambian)</div>
                </div>
                <div className={`rounded-lg border p-3 ${vista.saltados.length ? 'border-amber-300 bg-amber-50' : ''}`}>
                  <div className="text-2xl font-semibold">{vista.saltados.length}</div>
                  <div className="text-xs text-muted-foreground">se saltan</div>
                </div>
              </div>

              {vista.ejemplos.length > 0 && (
                <p className="text-xs text-muted-foreground break-words">Ejemplo: {vista.ejemplos.join(' · ')}</p>
              )}

              {vista.saltados.length > 0 && (
                <details className="border rounded-lg border-amber-300">
                  <summary className="px-4 py-2.5 cursor-pointer text-sm font-medium text-amber-800">
                    Ver los que se saltan ({vista.saltados.length}): hay que crearlos a mano
                  </summary>
                  <ul className="max-h-[200px] overflow-y-auto border-t divide-y text-sm">
                    {vista.saltados.map((s) => (
                      <li key={s.producto_id} className="px-4 py-1.5">
                        <span className="font-medium">{s.perfume}</span>
                        <span className="text-muted-foreground"> · {s.motivo}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              {vista.a_crear > 0 ? (
                <div className="space-y-1.5">
                  <label htmlFor="precioTamano" className="text-sm font-medium">Precio de venta del {num(vista.ml)} ml ($)</label>
                  <Input id="precioTamano" inputMode="decimal" placeholder="Ej: 4,50" value={precio}
                    onChange={(e) => setPrecio(e.target.value)} className="h-11 max-w-[200px]" disabled={creando} />
                  <p className="text-xs text-muted-foreground">El mismo para todos. Luego se puede cambiar con Actualizar Precios.</p>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No hay nada que crear: todos los perfumes ya tienen el {num(vista.ml)} ml.</p>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="pt-4 border-t gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={creando}>Cancelar</Button>
          {vista && vista.a_crear > 0 && (
            <Button onClick={crear} disabled={!precioOk || creando} className="gap-2 bg-foreground text-white hover:bg-black">
              {creando ? <><Loader2 className="h-4 w-4 animate-spin" /> Creando…</> : <>Crear {vista.a_crear} fórmulas de {num(vista.ml)} ml</>}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
