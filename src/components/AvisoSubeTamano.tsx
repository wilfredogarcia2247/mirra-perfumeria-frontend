import FotoProducto from '@/components/FotoProducto';
import { formatPrecio, type Tasa } from '@/lib/catalog';
import type { Product } from '@/lib/types';
import type { AvisoTamano } from '@/lib/subeTamano';

// Aviso de la campaña "Sube de tamaño", encima del botón Agregar de la ficha
// (maqueta maquetas/estilo-nuevo/sube-tamano.html, la primera). "Cambiar" solo elige el tamaño más grande.
export default function AvisoSubeTamano({ aviso, product, tasa, onCambiar }: {
  aviso: AvisoTamano; product: Product; tasa: Tasa; onCambiar: (indice: number) => void;
}) {
  const sube = aviso.tipo === 'subir' ? aviso : null;
  const mas = sube ? formatPrecio(sube.diferencia, tasa) : null;
  return (
    <div data-aviso-tamano className="mb-3 flex items-center gap-2.5 rounded-xl border border-mirra-linea bg-mirra-fondo px-2.5 py-2 text-[12.8px] leading-snug text-mirra-tinta">
      <span className="h-[38px] w-8 shrink-0 overflow-hidden rounded-md bg-white">
        <FotoProducto product={product} ml={sube && !sube.regalo ? sube.ml : 7} alt="" className="h-full w-full object-cover" />
      </span>
      <span className="min-w-0 flex-1" aria-live="polite">
        {!sube ? <><b>Incluye de regalo</b> un roll-on de 7 ml</>
          : sube.regalo ? <>Con el de <b>{sube.ml} ml</b> te regalamos un roll-on de 7 ml</>
            : <>Por <b className="whitespace-nowrap">{mas}</b> más, llévate <b className="whitespace-nowrap">{sube.ml} ml</b></>}
        <small className="block text-[11.5px] text-mirra-suave">
          {!sube ? 'La misma fragancia, para la cartera' : sube.regalo ? `Por ${mas} más, ${sube.masMl === 50 ? 'el doble de perfume' : `${sube.masMl} ml más de tu perfume`}` : `${sube.masMl} ml más de tu perfume`}
        </small>
      </span>
      {sube && (
        <button type="button" onClick={() => onCambiar(sube.indice)} aria-label={`Cambiar a ${sube.ml} ml`} className="-my-2 flex shrink-0 items-center self-stretch px-1 font-semibold">
          <span className="border-b border-mirra-oro pb-0.5">Cambiar</span>
        </button>
      )}
    </div>
  );
}
