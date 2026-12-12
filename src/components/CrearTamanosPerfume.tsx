// Fórmulas → "Crear todos los tamaños": para UN perfume (también uno nuevo sin ninguna fórmula). Se elige el perfume,
// su esencia y el precio de cada tamaño; la receta y el costo salen de Contabilidad → Costo por frasco.
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Plus } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Combobox } from '@/components/ui/combobox';
import { getCrearPerfume, crearTamanosPerfume } from '@/integrations/api';
import { parseApiError } from '@/lib/utils';

type Perfume = { id: number; nombre: string; oculto: boolean; formulas: number; mls: number[]; esencia_id: number | null };
type Tamano = { ml: number; esencia_g: number; alcohol_ml: number; fijador_g: number; precio_sugerido: number | null };
type Datos = { perfumes: Perfume[]; esencias: Array<{ id: number; nombre: string }>; tamanos: Tamano[] };

const num = (n: number) => Number(n).toLocaleString('es-VE', { maximumFractionDigits: 2 });
const leerPrecio = (t?: string) => Number(String(t ?? '').trim().replace(',', '.'));
const tiene = (p: Perfume, ml: number) => p.mls.some((x) => Math.abs(x - ml) < 0.001);
const selector = 'h-auto min-h-11 whitespace-normal text-left [overflow-wrap:anywhere]';

export function CrearTamanosPerfume({ open, onOpenChange, onCreado }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreado: () => void | Promise<void>;
}) {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [perfumeId, setPerfumeId] = useState<number | null>(null);
  const [esenciaId, setEsenciaId] = useState<number | null>(null);
  const [marcados, setMarcados] = useState<Set<number>>(new Set());
  const [precios, setPrecios] = useState<Record<number, string>>({});
  const [activar, setActivar] = useState(false);
  const [creando, setCreando] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDatos(null); setPerfumeId(null); setEsenciaId(null); setMarcados(new Set()); setPrecios({}); setActivar(false);
    getCrearPerfume()
      .then((r: any) => setDatos(r as Datos))
      .catch((e: any) => { toast.error(parseApiError(e) || 'No se pudieron cargar los perfumes'); onOpenChange(false); });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const perfume = datos?.perfumes.find((p) => p.id === perfumeId) || null;
  const sinFormulas = datos?.perfumes.filter((p) => p.formulas === 0).length || 0;

  const opcionesPerfume = useMemo(() => (datos?.perfumes || []).map((p) => ({
    value: String(p.id),
    label: `${p.nombre}${p.formulas === 0 ? ' · Sin fórmulas' : ''}${p.oculto ? ' · Oculto' : ''}`,
  })), [datos]);
  const opcionesEsencia = useMemo(() => (datos?.esencias || []).map((e) => ({ value: String(e.id), label: e.nombre })), [datos]);

  function elegirPerfume(v: string) {
    const p = datos?.perfumes.find((x) => String(x.id) === v) || null;
    setPerfumeId(p?.id ?? null);
    setEsenciaId(p?.esencia_id ?? null);
    const faltan = p ? (datos?.tamanos || []).filter((t) => !tiene(p, t.ml)) : [];
    setMarcados(new Set(faltan.map((t) => t.ml)));
    setPrecios(Object.fromEntries(faltan.map((t) => [t.ml, t.precio_sugerido != null ? String(t.precio_sugerido).replace('.', ',') : ''])));
  }

  const elegidos = [...marcados];
  const sinPrecio = elegidos.filter((ml) => !(leerPrecio(precios[ml]) > 0)).sort((a, b) => a - b);
  // Lo que falta para poder crear (se muestra encima de los botones)
  const falta = !esenciaId ? 'Elige la esencia.' : !elegidos.length ? 'Marca al menos un tamaño.'
    : sinPrecio.length ? `Escribe el precio de ${sinPrecio.map(num).join(', ')} ml.` : null;
  const listo = !!perfume && !falta;

  async function crear() {
    if (!perfume || !esenciaId || !listo) return;
    setCreando(true);
    try {
      const r: any = await crearTamanosPerfume({
        producto_id: perfume.id,
        esencia_id: esenciaId,
        tamanos: elegidos.map((ml) => ({ ml, precio_venta: leerPrecio(precios[ml]) })),
        activar,
      });
      const n = r?.creadas?.length ?? 0;
      toast.success(`${perfume.nombre}: ${n === 1 ? 'se creó 1 fórmula' : `se crearon ${n} fórmulas`} (${activar ? 'activas' : 'inactivas'}).${activar && perfume.oculto ? ' El perfume sigue oculto en la tienda.' : ''}`);
      await onCreado();
      onOpenChange(false);
    } catch (e: any) {
      toast.error(parseApiError(e) || 'No se pudieron crear las fórmulas');
    } finally {
      setCreando(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!creando) onOpenChange(o); }}>
      <DialogContent className="w-full h-[100dvh] content-start rounded-none sm:rounded-lg sm:h-auto sm:max-h-[90vh] overflow-y-auto sm:w-[95vw] sm:max-w-2xl">
        <DialogHeader className="pb-2">
          <DialogTitle className="text-xl font-semibold flex items-center gap-2">
            <Plus className="h-5 w-5 text-primary" />
            Crear todos los tamaños
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            Para un solo perfume. La receta de cada tamaño sale de Contabilidad → Costo por frasco.
          </DialogDescription>
        </DialogHeader>

        {!datos ? (
          <p className="py-4 text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Cargando perfumes…</p>
        ) : (
          <div className="min-w-0 space-y-5 py-2">
            <div className="space-y-2">
              <p className="text-sm font-medium">Perfume</p>
              <Combobox options={opcionesPerfume} value={perfumeId ? String(perfumeId) : ''} onChange={elegirPerfume}
                placeholder="Elige el perfume" emptyText="No se encontró ese perfume" className={selector} disabled={creando} />
              <p className="text-xs text-muted-foreground">
                {sinFormulas > 0 ? `${sinFormulas} ${sinFormulas === 1 ? 'perfume no tiene ninguna fórmula: sale de primero.' : 'perfumes no tienen ninguna fórmula: salen de primeros.'}` : 'Todos los perfumes tienen al menos una fórmula.'}
                {' '}¿No aparece? Agrégale el almacén de venta en Productos.
              </p>
            </div>

            {perfume && (
              <>
                <div className="space-y-2">
                  <p className="text-sm font-medium">Esencia</p>
                  <Combobox options={opcionesEsencia} value={esenciaId ? String(esenciaId) : ''} onChange={(v) => setEsenciaId(v ? Number(v) : null)}
                    placeholder="Elige la esencia" emptyText="No se encontró esa esencia" className={selector} disabled={creando} />
                  {perfume.esencia_id != null && esenciaId === perfume.esencia_id && <p className="text-xs text-muted-foreground">La misma que usan sus otras fórmulas.</p>}
                </div>

                <div className="space-y-2">
                  <p className="text-sm font-medium">Tamaños y precio de venta ($)</p>
                  {datos.tamanos.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No hay tamaños en Contabilidad → Costo por frasco. Agrégalos ahí primero.</p>
                  ) : (
                    <ul className="divide-y rounded-lg border">
                      {datos.tamanos.map((t) => {
                        const ya = tiene(perfume, t.ml);
                        const si = marcados.has(t.ml);
                        return (
                          <li key={t.ml} className="flex items-center gap-3 px-4 py-2.5">
                            <label className={`flex min-w-0 flex-1 items-start gap-3 ${ya ? 'text-muted-foreground' : 'cursor-pointer'}`}>
                              <input type="checkbox" className="mt-0.5 h-4 w-4 flex-none" checked={si} disabled={ya || creando}
                                onChange={(e) => setMarcados((m) => { const n = new Set(m); if (e.target.checked) n.add(t.ml); else n.delete(t.ml); return n; })} />
                              <span className="min-w-0 text-sm">
                                <b className="font-medium">{num(t.ml)} ml</b>
                                <small className="block text-xs text-muted-foreground">
                                  {num(t.esencia_g)} g esencia{t.alcohol_ml > 0 ? ` · ${num(t.alcohol_ml)} ml alcohol` : ''}{t.fijador_g > 0 ? ` · ${num(t.fijador_g)} g fijador` : ''}
                                </small>
                              </span>
                            </label>
                            {ya ? <span className="whitespace-nowrap text-xs text-muted-foreground">Ya lo tiene</span> : (
                              <Input aria-label={`Precio del ${num(t.ml)} ml`} inputMode="decimal" placeholder="0,00" value={precios[t.ml] ?? ''} disabled={!si || creando}
                                onChange={(e) => setPrecios((p) => ({ ...p, [t.ml]: e.target.value }))} className="h-10 w-24 flex-none text-right" />
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <p className="text-xs text-muted-foreground">El precio sugerido es el más usado en cada tamaño.</p>
                </div>

                <label className="flex cursor-pointer items-start gap-3 text-sm">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 flex-none" checked={activar} disabled={creando} onChange={(e) => setActivar(e.target.checked)} />
                  <span>
                    Activarlas de una vez
                    <span className="block text-xs text-muted-foreground">Sin marcar quedan inactivas: no salen en la tienda hasta que las actives.</span>
                  </span>
                </label>
                {falta && <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">{falta}</p>}
              </>
            )}
          </div>
        )}

        <DialogFooter className="pt-4 border-t gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={creando}>Cancelar</Button>
          {perfume && (
            <Button onClick={crear} disabled={!listo || creando} className="gap-2 bg-foreground text-white hover:bg-black">
              {creando ? <><Loader2 className="h-4 w-4 animate-spin" /> Creando…</> : <>Crear {elegidos.length} {elegidos.length === 1 ? 'fórmula' : 'fórmulas'}</>}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
