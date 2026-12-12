import React, { useEffect, useState } from "react";
import { TableSkeleton } from '@/components/admin-skeletons';
import { getImageUrl } from '@/lib/utils';
import { Layout } from "@/components/Layout";
import { getProductos, deleteProducto, getProducto, adjustInventario, getAlmacenes, addProductoAlmacen, getAlertaEsencias, type AlertaEsencias, type EsenciaBaja } from "@/integrations/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Form, FormItem, FormLabel, FormControl } from "@/components/ui/form";
import { useForm } from "react-hook-form";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Search, Plus, Edit, Trash2, Warehouse, Loader2, Star, ArrowUp, ArrowDown, ArrowUpDown, Sparkles } from "lucide-react";
import FichaPerfumeDialog from "@/components/FichaPerfumeDialog";
import { fichaTieneDatos, normalizarFicha } from "@/lib/fichaPerfume";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toast } from "sonner";
import { parseApiError } from '@/lib/utils';
import { createProducto, updateProducto } from "@/integrations/api";
import ImageUpload from "@/components/ImageUpload";
// Category and brand selects (no CRUD) - cargamos listas desde API
import { getCategorias, getMarcas, getFormulas } from '@/integrations/api';
import { usePuedeVerCostos } from '@/hooks/use-ver-costos';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";

// Para buscar sin importar acentos ni mayúsculas ("Sandalo" encuentra "Sándalo")
const sinAcentos = (t: string) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// Nombre Mirra de la ficha ("Café de Medianoche"); null si no tiene
const nombreMirra = (p: any): string | null => (p?.ficha ? normalizarFicha(p.ficha).nombre_mirra : null);

// Los productos se obtienen desde la API en `useEffect` usando getProductos()

// Ids de las categorías del producto (varias) con respaldo a la categoría única antigua
function categoriaIdsDe(product: any): number[] {
  if (Array.isArray(product?.categoria_ids)) return product.categoria_ids.map(Number);
  return product?.categoria_id != null ? [Number(product.categoria_id)] : [];
}

function nombresCategorias(product: any, mapa: Record<number, string>): string {
  if (product?.categorias_nombres) return product.categorias_nombres;
  return categoriaIdsDe(product).map((id) => mapa[id]).filter(Boolean).join(', ') || product?.categoria_nombre || '';
}

// Stock disponible del producto (suma de almacenes, o el campo stock si no hay detalle)
function stockDe(product: any): number {
  const inv = product?.inventario || [];
  return Array.isArray(inv) && inv.length > 0
    ? inv.reduce((s: number, it: any) => s + Number(it.stock_disponible || 0), 0)
    : Number(product?.stock || 0);
}

// Orden de la lista de productos (flechitas de la tabla y selector en el teléfono)
type CampoOrden = 'id' | 'nombre' | 'unidad' | 'categoria' | 'marca' | 'stock' | 'costo' | 'precio';
type Orden = { campo: CampoOrden; dir: 'asc' | 'desc' } | null;
const CAMPOS_TEXTO: CampoOrden[] = ['nombre', 'unidad', 'categoria', 'marca'];
const CLAVE_ORDEN = 'productos_orden';

function leerOrdenGuardado(): Orden {
  try {
    const v = JSON.parse(localStorage.getItem(CLAVE_ORDEN) || 'null');
    return v && v.campo && (v.dir === 'asc' || v.dir === 'desc') ? v : null;
  } catch {
    return null;
  }
}

// Etiqueta de estado de la esencia: baja (alta o baja rotación) o agotado
type EstadoProducto = { tipo: 'esencia_baja'; esencia: EsenciaBaja } | { tipo: 'agotado' };
function EtiquetaEstado({ estado }: { estado?: EstadoProducto }) {
  if (!estado) return null;
  if (estado.tipo === 'agotado') {
    return <span className="shrink-0 whitespace-nowrap rounded-full bg-gray-900 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">Agotado</span>;
  }
  const e = estado.esencia;
  const detalle = `Quedan ${e.disponible_g} g de esencia: alcanza para ${e.frascos_grandes} frasco${e.frascos_grandes === 1 ? '' : 's'}${e.tamano_grande ? ` de ${e.tamano_grande}` : ''}. ${e.vendidos_periodo} vendido${e.vendidos_periodo === 1 ? '' : 's'} en 30 días.`;
  return e.rotacion === 'alta' ? (
    <span title={detalle} className="shrink-0 whitespace-nowrap rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-800">⚠️ Esencia baja · alta rotación</span>
  ) : (
    <span title={detalle} className="shrink-0 whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-900">Esencia baja · baja rotación</span>
  );
}

// Encabezado de columna tocable: 1er toque ↑ (menor a mayor / A-Z), 2do ↓, 3ro vuelve al orden normal
function EncabezadoOrden({ campo, titulo, orden, onOrden }: { campo: CampoOrden; titulo: string; orden: Orden; onOrden: (c: CampoOrden) => void }) {
  const activo = orden?.campo === campo;
  const Icono = !activo ? ArrowUpDown : orden!.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <TableHead
      className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground py-3"
      aria-sort={activo ? (orden!.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      <button
        type="button"
        onClick={() => onOrden(campo)}
        className={`relative inline-flex items-center uppercase tracking-wider hover:text-foreground transition-colors ${activo ? 'text-foreground font-semibold' : ''}`}
        title="Ordenar"
      >
        {titulo}
        {/* La flecha va en el margen derecho de la columna (12px), así no ensancha la tabla */}
        <Icono className={`absolute left-full top-1/2 ml-0.5 h-3 w-3 -translate-y-1/2 ${activo ? 'opacity-100' : 'opacity-40'}`} />
      </button>
    </TableHead>
  );
}

export default function Productos() {
  // El costo solo lo ve quien tiene Contabilidad (Admin)
  const verCostos = usePuedeVerCostos();
  const [searchTerm, setSearchTerm] = useState("");
  const [productos, setProductos] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isOpen, setIsOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<any | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [productDetalle, setProductDetalle] = useState<any | null>(null);
  const [productFormula, setProductFormula] = useState<any | null>(null);
  const [loadingDetalle, setLoadingDetalle] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [alertOpen, setAlertOpen] = useState(false);
  const [viewStockOpen, setViewStockOpen] = useState(false);
  const [viewStockProduct, setViewStockProduct] = useState<any | null>(null);
  const [viewStockDetalle, setViewStockDetalle] = useState<any | null>(null);
  const [viewStockLoading, setViewStockLoading] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState<any | null>(null);
  const [adjustCantidad, setAdjustCantidad] = useState<number>(0);
  const [adjustMotivo, setAdjustMotivo] = useState<string>("");
  const [adjustReferencia, setAdjustReferencia] = useState<string>("");
  const [adjustLoading, setAdjustLoading] = useState(false);
  // Estados para asignar/añadir un almacén con existencia al producto
  const [assignOpen, setAssignOpen] = useState(false);
  const [almacenes, setAlmacenes] = useState<any[]>([]);
  const [selectedAlmacenId, setSelectedAlmacenId] = useState<number | null>(null);
  const [assignCantidad, setAssignCantidad] = useState<number>(0);
  const [assignMotivo, setAssignMotivo] = useState<string>("");
  const [assignReferencia, setAssignReferencia] = useState<string>("");
  const [assignLoading, setAssignLoading] = useState(false);

  const form = useForm({
    defaultValues: {
      nombre: "",
      unidad: "unidad",
      stock: 0,
      costo: 0,
      precio_venta: 0,
      proveedor_id: null,
      categoria_id: null,
      marca_id: null,
      visible_en_catalogo: true,
    },
  });

  // Varias categorías por perfume: Hombre y Mujer a la vez = unisex
  const [categoriaIds, setCategoriaIds] = useState<number[]>([]);
  const [visibleEnCatalogo, setVisibleEnCatalogo] = useState(true);
  const [destacado, setDestacado] = useState(false);
  const [marcaId, setMarcaId] = useState<number | null>(null);
  const [categorias, setCategorias] = useState<any[]>([]);
  const [marcas, setMarcas] = useState<any[]>([]);
  const [categoriasMap, setCategoriasMap] = useState<Record<number, string>>({});
  const [marcasMap, setMarcasMap] = useState<Record<number, string>>({});

  useEffect(() => {
    getProductos()
      .then(setProductos)
      .catch(() => toast.error("Error al cargar productos"))
      .finally(() => setLoading(false));
  }, []);

  // Cargar categorías y marcas al montar para poder mostrar nombres en el listado
  useEffect(() => {
    (async () => {
      try {
        const c = await getCategorias();
        const list = Array.isArray(c) ? c : (c?.data || []);
        setCategorias(list);
        const cmap: Record<number, string> = {};
        list.forEach((it: any) => { if (it && it.id !== undefined) cmap[Number(it.id)] = it.nombre; });
        setCategoriasMap(cmap);
      } catch (e) {
        setCategorias([]);
      }
      try {
        const m = await getMarcas();
        const mlist = Array.isArray(m) ? m : (m?.data || []);
        setMarcas(mlist);
        const mmap: Record<number, string> = {};
        mlist.forEach((it: any) => { if (it && it.id !== undefined) mmap[Number(it.id)] = it.nombre; });
        setMarcasMap(mmap);
      } catch (e) {
        setMarcas([]);
      }
    })();
  }, []);

  // Initialize image state when dialog opens (create/edit)
  useEffect(() => {
    if (isOpen) {
      // Inicializar la URL de imagen con la existente del producto (si la tiene).
      // Soportar ambas propiedades por si la API usa `image_url` o `imagen_url`.
      setImageUrl(editingProduct?.imagen_url ?? editingProduct?.image_url ?? null);
      // inicializar categoria/marca/visibilidad
      setCategoriaIds(categoriaIdsDe(editingProduct));
      setMarcaId(editingProduct?.marca_id ?? null);
      setVisibleEnCatalogo(editingProduct?.visible_en_catalogo ?? true);
      setDestacado(editingProduct?.destacado ?? false);
      form.setValue('visible_en_catalogo', editingProduct?.visible_en_catalogo ?? true);
      // cargar categorías disponibles cuando se abre el modal
      (async () => {
        try {
          const list = await getCategorias();
          setCategorias(Array.isArray(list) ? list : (list?.data || []));
        } catch (e) {
          console.error('Error cargando categorias', e);
          setCategorias([]);
        }
        try {
          const m = await getMarcas();
          setMarcas(Array.isArray(m) ? m : (m?.data || []));
        } catch (e) {
          console.error('Error cargando marcas', e);
          setMarcas([]);
        }
        // Si estamos editando un producto, también pre-cargar almacenes para poder asignar existencia desde el modal
        if (editingProduct) {
          try {
            const a = await getAlmacenes();
            setAlmacenes(Array.isArray(a) ? a : []);
          } catch (e) {
            console.warn('No se pudieron cargar almacenes al abrir modal de producto', e);
            setAlmacenes([]);
          }
        }
      })();
    }
  }, [isOpen, editingProduct]);

  // Imagen que debe mostrarse en la UI: priorizar la que está en el estado (nueva subida)
  // y luego la que viene en el objeto del producto (normalizada con getImageUrl).
  const currentImage = imageUrl ?? (editingProduct ? getImageUrl(editingProduct) ?? null : null);

  // Alertas de esencia baja / agotados (si fallan, la lista funciona igual sin etiquetas)
  const [alertas, setAlertas] = useState<AlertaEsencias | null>(null);
  useEffect(() => {
    getAlertaEsencias().then(setAlertas).catch(() => setAlertas(null));
  }, []);
  const estadoPorProducto = React.useMemo(() => {
    const mapa = new Map<number, EstadoProducto>();
    if (!alertas) return mapa;
    for (const id of alertas.perfumes_agotados || []) mapa.set(Number(id), { tipo: 'agotado' });
    for (const e of alertas.esencias || []) {
      mapa.set(Number(e.id), { tipo: 'esencia_baja', esencia: e });
      for (const pid of e.perfume_ids || []) {
        if (!mapa.has(Number(pid))) mapa.set(Number(pid), { tipo: 'esencia_baja', esencia: e });
      }
    }
    return mapa;
  }, [alertas]);

  const [filtroEstado, setFiltroEstado] = useState<'' | 'esencia_baja' | 'agotado' | 'disponible' | 'sin_ficha' | 'ficha_por_revisar'>('');
  const [fichaProducto, setFichaProducto] = useState<any | null>(null);
  const estadoFicha = (p: any): 'revisada' | 'por_revisar' | 'sin_ficha' => {
    const f = p?.ficha ? normalizarFicha(p.ficha) : null;
    if (!fichaTieneDatos(f)) return 'sin_ficha';
    return f!.revisada ? 'revisada' : 'por_revisar';
  };
  const [filtroCategoria, setFiltroCategoria] = useState<string>('');
  const [filtroMarca, setFiltroMarca] = useState<string>('');
  const [filtroVisible, setFiltroVisible] = useState<'' | 'visibles' | 'ocultos'>('');

  const [orden, setOrden] = useState<Orden>(() => leerOrdenGuardado());
  const guardarOrden = (o: Orden) => {
    setOrden(o);
    try { localStorage.setItem(CLAVE_ORDEN, JSON.stringify(o)); } catch { /* sin guardado */ }
  };
  const alternarOrden = (campo: CampoOrden) => {
    if (orden?.campo !== campo) return guardarOrden({ campo, dir: 'asc' });
    if (orden.dir === 'asc') return guardarOrden({ campo, dir: 'desc' });
    return guardarOrden(null);
  };

  const filteredProducts = productos.filter((product: any) => {
    const term = sinAcentos(searchTerm);
    const estado = estadoPorProducto.get(Number(product.id));
    if (filtroEstado === 'esencia_baja' && estado?.tipo !== 'esencia_baja') return false;
    if (filtroEstado === 'agotado' && estado?.tipo !== 'agotado') return false;
    if (filtroEstado === 'disponible' && estado?.tipo === 'agotado') return false;
    if (filtroEstado === 'sin_ficha' && estadoFicha(product) !== 'sin_ficha') return false;
    if (filtroEstado === 'ficha_por_revisar' && estadoFicha(product) !== 'por_revisar') return false;
    if (filtroCategoria && !categoriaIdsDe(product).includes(Number(filtroCategoria))) return false;
    if (filtroMarca && String(product.marca_id ?? '') !== filtroMarca) return false;
    if (filtroVisible && (product.visible_en_catalogo === false) !== (filtroVisible === 'ocultos')) return false;
    return (
      sinAcentos(product.nombre || "").includes(term) ||
      sinAcentos(nombreMirra(product) || "").includes(term)
    );
  });

  const valorOrden = (p: any, campo: CampoOrden): string | number | null => {
    switch (campo) {
      case 'id': return Number(p.id);
      case 'nombre': return p.nombre || '';
      case 'unidad': return p.unidad || '';
      case 'categoria': return nombresCategorias(p, categoriasMap) || '';
      case 'marca': return p.marca_nombre ?? marcasMap[p.marca_id] ?? '';
      case 'stock': return stockDe(p);
      case 'costo': return p.costo == null || p.costo === '' ? null : Number(p.costo);
      case 'precio': return p.precio_venta == null || p.precio_venta === '' ? null : Number(p.precio_venta);
    }
  };
  const sortedProducts = !orden ? filteredProducts : [...filteredProducts].sort((a: any, b: any) => {
    const va = valorOrden(a, orden.campo);
    const vb = valorOrden(b, orden.campo);
    // Los vacíos siempre al final, en cualquier dirección
    const vacioA = va === null || va === '' || (typeof va === 'number' && Number.isNaN(va));
    const vacioB = vb === null || vb === '' || (typeof vb === 'number' && Number.isNaN(vb));
    if (vacioA || vacioB) return vacioA === vacioB ? 0 : vacioA ? 1 : -1;
    const cmp = CAMPOS_TEXTO.includes(orden.campo)
      ? String(va).localeCompare(String(vb), 'es', { numeric: true, sensitivity: 'base' })
      : Number(va) - Number(vb);
    return orden.dir === 'asc' ? cmp : -cmp;
  });

  async function onSubmit(values: any) {
    try {
      // Nota: el campo `tipo` fue removido del formulario.

      // El campo 'stock' no es editable desde el formulario. Para ediciones usamos el stock actual del producto
      // derivado del inventario por almacén (productDetalle) si está disponible, o del campo editingProduct.stock.
      let stock: number;
      if (editingProduct) {
        const inv = (productDetalle?.inventario) || (editingProduct as any).inventario || [];
        if (Array.isArray(inv) && inv.length > 0) {
          stock = inv.reduce((s: number, it: any) => s + (Number(it.stock_disponible || 0)), 0);
        } else {
          stock = Number(editingProduct.stock ?? 0);
        }
      } else {
        // Al crear un producto nuevo iniciamos stock en 0 (se manejará por inventarios desde backend/almacenes)
        stock = 0;
      }

      const costo = values.costo !== undefined && values.costo !== null && values.costo !== "" ? Number(values.costo) : null;
      const precio_venta = values.precio_venta !== undefined && values.precio_venta !== null && values.precio_venta !== "" ? Number(values.precio_venta) : null;
      const proveedor_id = values.proveedor_id !== undefined && values.proveedor_id !== null && values.proveedor_id !== "" ? Number(values.proveedor_id) : null;

      const payload = {
        nombre: (values.nombre || "").toString(),
        unidad: (values.unidad || "").toString(),
        stock: Number.isNaN(stock) ? 0 : stock,
        costo: Number.isNaN(costo) ? null : costo,
        precio_venta: Number.isNaN(precio_venta) ? null : precio_venta,
        proveedor_id: Number.isNaN(proveedor_id) ? null : proveedor_id,
        image_url: imageUrl || null,
        categoria_ids: categoriaIds,
        marca_id: marcaId ?? null,
        visible_en_catalogo: Boolean(visibleEnCatalogo),
        destacado,
      };
      console.log("Creando/actualizando producto, payload:", payload);
      if (editingProduct) {
        const updated = await updateProducto(editingProduct.id, payload);
        setProductos((prev) => prev.map((p) => (p.id === editingProduct.id ? updated : p)));
        toast.success("Producto actualizado");
        setEditingProduct(null);
      } else {
        const newProd = await createProducto(payload);
        setProductos((prev) => [newProd, ...prev]);
        toast.success("Producto creado");
      }
      setIsOpen(false);
      form.reset();
    } catch (err) {
      console.error(err);
      // Mostrar mensaje legible del backend cuando sea posible
      const message = parseApiError(err) || 'Error al crear producto';
      toast.error(message);
    }
  }

  // Asegurar que al abrir el modal en modo 'nuevo' el formulario esté vacío.
  useEffect(() => {
    if (isOpen && !editingProduct) {
      form.reset({ nombre: '', unidad: 'unidad', stock: 0, costo: 0, precio_venta: 0, proveedor_id: null, categoria_id: null, marca_id: null, visible_en_catalogo: true });
      setImageUrl(null);
      setCategoriaIds([]);
      setMarcaId(null);
      setVisibleEnCatalogo(true);
      setDestacado(false);
      setProductDetalle(null);
    }
  }, [isOpen, editingProduct]);

  // Handle image upload from the ImageUpload component
  const handleImageUpload = async (url: string) => {
    setImageUrl(url);

    // Si estamos en modo edición, construimos el mismo payload que onSubmit
    // para llamar al endpoint de edición exactamente igual que al pulsar "Actualizar".
    if (editingProduct && editingProduct.id) {
      try {
        const values = form.getValues();

        // Reconstruir payload siguiendo la lógica de onSubmit

        // El campo stock no es editable: usar stock derivado de productDetalle/inventario o editingProduct.stock
        let stock: number;
        const inv = (productDetalle?.inventario) || (editingProduct as any).inventario || [];
        if (Array.isArray(inv) && inv.length > 0) {
          stock = inv.reduce((s: number, it: any) => s + (Number(it.stock_disponible || 0)), 0);
        } else {
          stock = Number(editingProduct.stock ?? 0);
        }

        const costoRaw = values.costo !== undefined && values.costo !== null ? values.costo : (editingProduct?.costo ?? null);
        const costo = costoRaw !== null ? Number(costoRaw) : null;

        const precioRaw = values.precio_venta !== undefined && values.precio_venta !== null ? values.precio_venta : (editingProduct?.precio_venta ?? null);
        const precio_venta = precioRaw !== null ? Number(precioRaw) : null;

        const proveedorRaw = values.proveedor_id !== undefined && values.proveedor_id !== null ? values.proveedor_id : (editingProduct?.proveedor_id ?? null);
        const proveedor_id = proveedorRaw !== null ? Number(proveedorRaw) : null;

        const payload = {
          nombre: (values.nombre ?? editingProduct.nombre ?? '').toString(),
          unidad: (values.unidad ?? editingProduct.unidad ?? '').toString(),
          stock: Number.isNaN(stock) ? 0 : stock,
          costo: Number.isNaN(costo as number) ? null : costo,
          precio_venta: Number.isNaN(precio_venta as number) ? null : precio_venta,
          proveedor_id: Number.isNaN(proveedor_id as number) ? null : proveedor_id,
          image_url: url,
          categoria_ids: categoriaIds,
          marca_id: marcaId ?? (editingProduct?.marca_id ?? null),
          visible_en_catalogo: Boolean(visibleEnCatalogo ?? true),
          destacado,
        };

        const updated = await updateProducto(editingProduct.id, payload);
        // Actualizar la lista local y el producto en edición
        setProductos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
        setEditingProduct(updated);
        toast.success('Imagen guardada en el servidor');
        // actualizar detalle de inventario si está presente
        setProductDetalle(updated);
      } catch (err) {
        console.error('Error guardando la imagen en el backend', err);
        const message = parseApiError(err) || 'No se pudo guardar la imagen en el servidor';
        toast.error(message);
      }
    }
  };

  // Manejar ajuste de inventario (llamada al endpoint POST /api/inventario/ajustar)
  async function handleAdjustSubmit() {
    if (!adjustTarget) return;
    const productId = (viewStockDetalle?.id) || (viewStockProduct?.id) || (editingProduct?.id);
    if (!productId) {
      toast.error('Producto no disponible para ajustar');
      return;
    }

    const cantidad = Number(adjustCantidad || 0);
    if (Number.isNaN(cantidad) || cantidad === 0) {
      toast.error('Ingrese una cantidad distinta de 0');
      return;
    }

    if (cantidad < 0 && (!adjustMotivo || adjustMotivo.trim().length === 0)) {
      toast.error('Motivo requerido para ajustes negativos');
      return;
    }

    const currentFisico = Number(adjustTarget.stock_fisico || 0);
    const newStock = currentFisico + cantidad;
    if (newStock < 0) {
      toast.error('No se permite dejar stock negativo');
      return;
    }

    setAdjustLoading(true);
    try {
      await adjustInventario({ producto_id: productId, almacen_id: adjustTarget.almacen_id, cantidad, motivo: adjustMotivo || undefined, referencia: adjustReferencia || undefined });

      // Refrescar detalle de producto y vista de inventario
      const updated = await getProducto(productId);
      setViewStockDetalle(updated);
      // Actualizar lista principal si el producto está presente
      setProductos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));

      toast.success('Ajuste aplicado');
      setAdjustOpen(false);
      setAdjustTarget(null);
    } catch (err) {
      console.error('Error ajustando inventario', err);
      const msg = parseApiError(err) || 'Error ajustando inventario';
      toast.error(msg);
    } finally {
      setAdjustLoading(false);
    }
  }

  // Abrir modal de asignar almacén: cargar almacenes si es necesario
  async function openAssignModal() {
    // Reset modal state to avoid using stale seleccion/valores
    setSelectedAlmacenId(null);
    setAssignCantidad(0);
    setAssignMotivo('');
    setAssignReferencia('');
    setAssignOpen(true);
    setAlmacenes([]);
    try {
      const lista = await getAlmacenes();
      setAlmacenes(Array.isArray(lista) ? lista : []);
    } catch (err) {
      console.error('No se pudieron cargar los almacenes', err);
      const msg = parseApiError(err) || 'No se pudieron cargar los almacenes';
      toast.error(msg);
    }

    // If we have a viewStockProduct selected, refresh its detail to ensure inventory is current
    try {
      if (viewStockProduct && viewStockProduct.id) {
        const fresh = await getProducto(viewStockProduct.id);
        setViewStockDetalle(fresh);
      }
    } catch (e) {
      console.warn('No se pudo recargar detalle del producto al abrir asignar modal', e);
    }
  }

  async function handleAssignSubmit() {
    // Prefer explicit viewStockProduct (clicked product), otherwise use detail or editingProduct
    const productId = viewStockProduct?.id ?? viewStockDetalle?.id ?? editingProduct?.id;
    if (!productId) {
      toast.error('Producto no seleccionado');
      return;
    }
    if (!selectedAlmacenId) {
      toast.error('Seleccione un almacén');
      return;
    }
    const cantidad = Number(assignCantidad || 0);
    if (Number.isNaN(cantidad) || cantidad < 0) {
      toast.error('Ingrese una cantidad válida (>= 0)');
      return;
    }

    setAssignLoading(true);
    try {
      const payload: any = { almacen_id: selectedAlmacenId, cantidad };
      if (assignMotivo) payload.motivo = assignMotivo;
      if (assignReferencia) payload.referencia = assignReferencia;

      const resp = await addProductoAlmacen(productId, payload);

      // Refrescar producto y listas
      const updated = await getProducto(productId);
      setViewStockDetalle(updated);
      setProductos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));

      toast.success('Almacén asignado / existencia actualizada');
      setAssignOpen(false);
      setSelectedAlmacenId(null);
      setAssignCantidad(0);
      setAssignMotivo('');
      setAssignReferencia('');
    } catch (err) {
      console.error('Error asignando almacén', err);
      const msg = parseApiError(err) || 'Error al asignar almacén';
      toast.error(msg);
    } finally {
      setAssignLoading(false);
    }
  }



  return (
    <Layout>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight">Productos</h2>
            <p className="text-sm text-muted-foreground">Gestión completa del catálogo de productos</p>
          </div>
          <div>
            <Button
              className="gap-2 h-11 px-4"
              variant="default"
              onClick={() => {
                // Asegurar que al crear un nuevo producto el formulario esté en blanco
                setEditingProduct(null);
                form.reset();
                setImageUrl(null);
                setCategoriaIds([]);
                setMarcaId(null);
                setProductDetalle(null);
                setIsOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Nuevo Producto
            </Button>
          </div>

          <Dialog open={isOpen} onOpenChange={setIsOpen}>
            <DialogContent className="max-w-4xl w-full h-[100dvh] sm:h-auto overflow-y-auto rounded-none sm:rounded-lg sm:max-h-[90vh]">
              <DialogHeader>
                <DialogTitle>{editingProduct ? 'Editar' : 'Nuevo'} Producto</DialogTitle>
                <DialogDescription>Completa los datos del producto</DialogDescription>
              </DialogHeader>

              <div className="py-2">
                <Form {...form}>
                  <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      {/* Columna Izquierda */}
                      <div className="space-y-4">
                        <FormItem>
                          <FormLabel>Nombre del Producto</FormLabel>
                          <FormControl>
                            <Input
                              placeholder="Ej: Jabón de Lavanda"
                              {...form.register("nombre", { required: true })}
                            />
                          </FormControl>
                        </FormItem>

                        <div className="grid grid-cols-2 gap-4">
                          <FormItem>
                            <FormLabel>Unidad</FormLabel>
                            <FormControl>
                              <select
                                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                {...form.register("unidad", { required: true })}
                              >
                                <option value="unidad">unidad</option>
                                <option value="kg">kg</option>
                                <option value="g">g</option>
                                <option value="litro">litro</option>
                                <option value="ml">ml</option>
                                <option value="m">m</option>
                              </select>
                            </FormControl>
                          </FormItem>
                        </div>

                        <div className="grid grid-cols-3 gap-4">
                          <div>
                            <FormItem>
                              <FormLabel>Stock</FormLabel>
                              <FormControl>
                                <Input readOnly value={
                                  // mostrar stock total calculado desde productDetalle si existe, si no usar editingProduct.stock o 0
                                  (() => {
                                    const inv = (productDetalle?.inventario) || (editingProduct as any)?.inventario;
                                    if (Array.isArray(inv) && inv.length > 0) {
                                      return inv.reduce((s: number, it: any) => s + (Number(it.stock_disponible || 0)), 0).toLocaleString('es-AR');
                                    }
                                    return Number(editingProduct?.stock ?? 0).toLocaleString('es-AR');
                                  })()
                                } className="w-full" />
                              </FormControl>
                            </FormItem>
                          </div>

                          {verCostos && (
                          <FormItem>
                            <FormLabel>Costo</FormLabel>
                            <FormControl>
                              <Input
                                type="number"
                                step="0.01"
                                min="0"
                                placeholder="0.00"
                                {...form.register("costo", { valueAsNumber: true })}
                              />
                            </FormControl>
                          </FormItem>
                          )}

                          <FormItem>
                            <FormLabel>Precio Venta</FormLabel>
                            <FormControl>
                              <Input
                                type="number"
                                step="0.01"
                                min="0"
                                placeholder="0.00"
                                {...form.register("precio_venta", { valueAsNumber: true })}
                              />
                            </FormControl>
                          </FormItem>
                        </div>

                        {/* Proveedor se mantiene en payload pero no es visible en el formulario */}

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <div>
                            <FormLabel>Categoría</FormLabel>
                            <div className="mt-2 flex flex-wrap gap-2">
                              {categorias.length === 0 && <p className="text-sm text-muted-foreground">No hay categorías creadas.</p>}
                              {categorias.map((c) => {
                                const id = Number(c.id);
                                const marcada = categoriaIds.includes(id);
                                return (
                                  <label
                                    key={c.id}
                                    className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm transition ${marcada ? 'border-primary bg-primary/10 font-medium' : 'border-input bg-background'}`}
                                  >
                                    <input
                                      type="checkbox"
                                      className="h-4 w-4"
                                      checked={marcada}
                                      onChange={() => setCategoriaIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))}
                                    />
                                    {c.nombre}
                                  </label>
                                );
                              })}
                            </div>
                            <p className="mt-1.5 text-xs text-muted-foreground">Si es unisex, marca Hombre y Mujer.</p>
                          </div>
                          <div>
                            <FormLabel>Marca</FormLabel>
                            <FormControl>
                              <select
                                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                value={marcaId ?? ''}
                                onChange={(e) => setMarcaId(e.target.value ? Number(e.target.value) : null)}
                              >
                                <option value="">-- Sin marca --</option>
                                {marcas.map((m) => (
                                  <option key={m.id} value={m.id}>{m.nombre}</option>
                                ))}
                              </select>
                            </FormControl>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 rounded-md border border-border bg-muted/30 px-3 py-2">
                          <input
                            id="visible_en_catalogo"
                            type="checkbox"
                            checked={visibleEnCatalogo}
                            onChange={(e) => {
                              const next = e.target.checked;
                              setVisibleEnCatalogo(next);
                              form.setValue('visible_en_catalogo', next);
                            }}
                            className="h-4 w-4 accent-primary"
                          />
                          <label htmlFor="visible_en_catalogo" className="text-sm font-medium text-foreground">
                            Mostrar en catálogo público
                          </label>
                        </div>

                        <div className="flex items-center gap-3 rounded-md border border-border bg-muted/30 px-3 py-2">
                          <input
                            id="destacado"
                            type="checkbox"
                            checked={destacado}
                            onChange={(e) => setDestacado(e.target.checked)}
                            className="h-4 w-4 accent-primary"
                          />
                          <label htmlFor="destacado" className="flex items-center gap-2 text-sm font-medium text-foreground">
                            <Star className="h-4 w-4 text-amber-500" />
                            Mostrar en productos destacados
                          </label>
                        </div>
                      </div>

                      {/* Columna Derecha - Imagen */}
                      <div className="space-y-4">



                        {/* Contenedor de subida separado y más claro */}
                        <FormItem className="col-span-2">
                          <FormLabel>Subir nueva imagen (opcional)</FormLabel>
                          <div className="mt-2 p-3 border rounded-md bg-background">
                            <ImageUpload
                              onImageUpload={handleImageUpload}
                              // Pasar la imagen que viene de la base de datos o la última subida
                              // (imageUrl) para que el uploader muestre la preview anterior/alterna al editar.
                              existingImageUrl={imageUrl ?? getImageUrl(editingProduct) ?? null}
                              originalImageUrl={getImageUrl(editingProduct) ?? null}
                            />
                          </div>
                        </FormItem>
                        {/* Inventario por almacén (solo en modo edición) */}
                        {editingProduct && (<>
                          <div className="col-span-2 mt-4">
                            <h4 className="text-sm font-semibold mb-2">Inventario por almacén</h4>
                            {loadingDetalle ? (
                              <div className="text-sm text-copper-600">Cargando inventario...</div>
                            ) : (
                              (() => {
                                const inv = (productDetalle?.inventario) || (editingProduct as any).inventario || [];
                                if (!Array.isArray(inv) || inv.length === 0) {
                                  return <div className="text-sm text-copper-600">No hay información de inventario por almacén.</div>;
                                }
                                return (
                                  <div className="overflow-x-auto">
                                    <table className="w-full text-left text-sm">
                                      <thead>
                                        <tr className="text-copper-700">
                                          <th className="px-2 py-2">Almacén</th>
                                          <th className="px-2 py-2">Tipo</th>
                                          <th className="px-2 py-2">Ubicación</th>
                                          <th className="px-2 py-2">Stock físico</th>
                                          <th className="px-2 py-2">Stock comprometido</th>
                                          <th className="px-2 py-2">Disponible</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {inv.map((it: any) => (
                                          <tr key={it.id} className="border-t">
                                            <td className="px-2 py-2">{it.almacen_nombre || `#${it.almacen_id}`}</td>
                                            <td className="px-2 py-2"><span className={`px-2 py-0.5 rounded-full text-xs ${it.almacen_tipo === 'Venta' ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'}`}>{it.almacen_tipo}</span></td>
                                            <td className="px-2 py-2">{it.almacen_ubicacion || '-'}</td>
                                            <td className="px-2 py-2">{Number(it.stock_fisico || 0).toLocaleString('es-AR')}</td>
                                            <td className="px-2 py-2">{Number(it.stock_comprometido || 0).toLocaleString('es-AR')}</td>
                                            <td className="px-2 py-2 font-semibold">{Number(it.stock_disponible || 0).toLocaleString('es-AR')}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                );
                              })()
                            )}
                          </div>
                          {/* Añadir existencia: abrir modal separado */}
                          <div className="col-span-2 mt-4">
                            <div className="flex items-center justify-between">
                              <div>
                                <div className="text-sm font-medium">Agregar existencia</div>
                                <div className="text-xs text-muted-foreground">Abrir modal separado para agregar existencia al producto</div>
                              </div>
                              <div>
                                <Button type="button" size="sm" variant="outline" onClick={() => {
                                  // Preparar campos y abrir el modal de asignación existente
                                  setSelectedAlmacenId(null);
                                  setAssignCantidad(0);
                                  setAssignMotivo('');
                                  setAssignReferencia('');
                                  setViewStockProduct(editingProduct);
                                  openAssignModal();
                                }}>Agregar existencia</Button>
                              </div>
                            </div>
                          </div>
                        </>)}
                      </div>
                    </div>

                    <DialogFooter className="border-t pt-4">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setIsOpen(false);
                          setImageUrl(null);
                        }}
                      >
                        Cancelar
                      </Button>
                      <Button type="submit">
                        {editingProduct ? 'Actualizar' : 'Crear'} Producto
                      </Button>
                    </DialogFooter>
                  </form>
                </Form>
              </div>
            </DialogContent>
          </Dialog>
        </div>

        {/* Buscador */}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Buscar por nombre o nombre Mirra..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-10 h-11 text-base sm:max-w-sm sm:h-9 sm:text-sm"
          />
        </div>

        <FichaPerfumeDialog
          producto={fichaProducto}
          onCerrar={() => setFichaProducto(null)}
          onGuardado={(id, ficha) => setProductos((prev: any[]) => prev.map((p) => (Number(p.id) === id ? { ...p, ficha } : p)))}
        />

        {/* Filtros: estado de la esencia, visibles u ocultos, categoría y marca */}
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <select
            value={filtroEstado}
            onChange={(e) => setFiltroEstado(e.target.value as any)}
            aria-label="Filtrar por estado"
            className="col-span-2 h-11 rounded-md border bg-background px-3 text-base sm:col-span-1 sm:h-9 sm:w-56 sm:text-sm"
          >
            <option value="">Estado: todos</option>
            <option value="esencia_baja">⚠️ Esencia baja{Array.isArray(alertas?.esencias) ? ` (${alertas!.esencias.length})` : ''}</option>
            <option value="agotado">Agotados{Array.isArray(alertas?.perfumes_agotados) ? ` (${alertas!.perfumes_agotados.length})` : ''}</option>
            <option value="disponible">Disponibles</option>
            <option value="sin_ficha">Sin ficha del perfume</option>
            <option value="ficha_por_revisar">Ficha por revisar</option>
          </select>
          <select
            value={filtroVisible}
            onChange={(e) => setFiltroVisible(e.target.value as any)}
            aria-label="Filtrar por visibles u ocultos en la tienda"
            className="col-span-2 h-11 min-w-0 rounded-md border bg-background px-3 text-base sm:col-span-1 sm:h-9 sm:w-48 sm:text-sm"
          >
            <option value="">Visibles y ocultos</option>
            <option value="visibles">Solo visibles</option>
            <option value="ocultos">Solo ocultos ({productos.filter((p: any) => p.visible_en_catalogo === false).length})</option>
          </select>
          <select
            value={filtroCategoria}
            onChange={(e) => setFiltroCategoria(e.target.value)}
            aria-label="Filtrar por categoría"
            className="h-11 min-w-0 rounded-md border bg-background px-3 text-base sm:h-9 sm:w-44 sm:text-sm"
          >
            <option value="">Categoría</option>
            {categorias.map((c: any) => <option key={c.id} value={String(c.id)}>{c.nombre}</option>)}
          </select>
          <select
            value={filtroMarca}
            onChange={(e) => setFiltroMarca(e.target.value)}
            aria-label="Filtrar por marca"
            className="h-11 min-w-0 rounded-md border bg-background px-3 text-base sm:h-9 sm:w-44 sm:text-sm"
          >
            <option value="">Marca</option>
            {marcas.map((m: any) => <option key={m.id} value={String(m.id)}>{m.nombre}</option>)}
          </select>
          {(filtroEstado || filtroCategoria || filtroMarca || filtroVisible) && (
            <button
              type="button"
              onClick={() => { setFiltroEstado(''); setFiltroCategoria(''); setFiltroMarca(''); setFiltroVisible(''); }}
              className="col-span-2 h-9 text-sm font-medium text-muted-foreground underline underline-offset-2 sm:col-span-1 sm:px-2"
            >
              Quitar filtros
            </button>
          )}
        </div>

        {/* Ordenar (solo teléfono: en la tabla se ordena tocando los títulos) */}
        <label className="flex items-center gap-2 sm:hidden">
          <span className="shrink-0 text-sm text-muted-foreground">Ordenar:</span>
          <select
            value={orden ? `${orden.campo}:${orden.dir}` : ''}
            onChange={(e) => {
              const [campo, dir] = e.target.value.split(':');
              guardarOrden(campo ? { campo: campo as CampoOrden, dir: dir as 'asc' | 'desc' } : null);
            }}
            className="h-11 w-full rounded-md border bg-background px-3 text-base"
          >
            <option value="">Orden normal</option>
            <option value="nombre:asc">Nombre: A → Z</option>
            <option value="nombre:desc">Nombre: Z → A</option>
            <option value="stock:asc">Stock: menor a mayor ↑</option>
            <option value="stock:desc">Stock: mayor a menor ↓</option>
            <option value="precio:asc">Precio: menor a mayor ↑</option>
            <option value="precio:desc">Precio: mayor a menor ↓</option>
            {verCostos && <option value="costo:asc">Costo: menor a mayor ↑</option>}
            {verCostos && <option value="costo:desc">Costo: mayor a menor ↓</option>}
            <option value="categoria:asc">Categoría: A → Z</option>
            <option value="marca:asc">Marca: A → Z</option>
            <option value="id:desc">Más nuevos primero</option>
            <option value="id:asc">Más antiguos primero</option>
          </select>
        </label>

        {loading ? (
          <TableSkeleton columns={10} />
        ) : (
          <>
            {/* ── Móvil: tarjetas ── */}
            <div className="flex flex-col gap-3 sm:hidden">
              {sortedProducts.map((product: any) => {
                const inv = product?.inventario || [];
                const totalStock = Array.isArray(inv) && inv.length > 0
                  ? inv.reduce((s: number, it: any) => s + Number(it.stock_disponible || 0), 0)
                  : Number(product?.stock || 0);
                const stockWarn = totalStock < 20;

                const openEdit = () => {
                  setEditingProduct(product);
                  form.reset({ nombre: product.nombre, unidad: product.unidad, costo: product.costo, precio_venta: product.precio_venta, proveedor_id: product.proveedor_id, categoria_id: product.categoria_id ?? null, marca_id: product.marca_id ?? null });
                  setCategoriaIds(categoriaIdsDe(product));
                  setMarcaId(product.marca_id ?? null);
                  setVisibleEnCatalogo(product.visible_en_catalogo ?? true);
                  setDestacado(product.destacado ?? false);
                  form.setValue('visible_en_catalogo', product.visible_en_catalogo ?? true);
                  setIsOpen(true);
                  setLoadingDetalle(true);
                  setProductDetalle(null);
                  setProductFormula(null);
                  getProducto(product.id).then((d) => setProductDetalle(d)).catch((e) => { console.error(e); toast.error('No se pudo cargar inventario'); }).finally(() => setLoadingDetalle(false));
                  (async () => { try { const all = await getFormulas(); const list = Array.isArray(all) ? all : (all?.data || []); const found = list.find((f: any) => Number(f.producto_terminado_id) === Number(product.id)); if (found) setProductFormula(found); } catch (e) { console.error(e); } })();
                };

                const openStock = () => {
                  setViewStockProduct(product);
                  setViewStockOpen(true);
                  setViewStockLoading(true);
                  setViewStockDetalle(null);
                  getProducto(product.id).then((d) => setViewStockDetalle(d)).catch((e) => { console.error(e); toast.error('No se pudo cargar existencias'); }).finally(() => setViewStockLoading(false));
                };

                return (
                  <Card key={product.id} className="overflow-hidden">
                    <CardContent className="p-0">
                      <div className="flex items-center gap-3 p-3">
                        <div className="w-14 h-14 rounded-lg overflow-hidden bg-muted shrink-0">
                          <img
                            src={getImageUrl(product) ?? ''}
                            alt={product.nombre ?? ''}
                            className="w-full h-full object-cover"
                            onError={(e) => { const t = e.currentTarget as HTMLImageElement; t.onerror = null; const imgs = ['/asset/muestra1.jpeg', '/asset/muestra2.jpeg', '/asset/muestra3.jpeg', '/asset/muestra4.jpeg']; t.src = imgs[Math.floor(Math.random() * imgs.length)]; }}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="font-semibold truncate">{product.nombre}</p>
                            {nombreMirra(product) && <span className="order-last basis-full truncate text-xs font-normal text-muted-foreground">{nombreMirra(product)}</span>}
                            {product.destacado && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800">
                                <Star className="h-3 w-3 fill-current" /> Destacado
                              </span>
                            )}
                            {product.visible_en_catalogo === false && (
                              <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground shrink-0">Oculto</span>
                            )}
                            <EtiquetaEstado estado={estadoPorProducto.get(Number(product.id))} />
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {nombresCategorias(product, categoriasMap) || '—'} · {product.marca_nombre ?? marcasMap[product.marca_id] ?? '—'}
                          </p>
                          <div className="flex items-center gap-3 mt-1 text-sm">
                            <span className={stockWarn ? 'text-destructive font-semibold' : 'text-foreground font-medium'}>
                              Stock: {Number(totalStock).toLocaleString('es-AR')}
                            </span>
                            <span className="text-muted-foreground">${product.precio_venta ?? '—'}</span>
                          </div>
                        </div>
                        <span className="text-xs tabular-nums text-muted-foreground self-start shrink-0">#{product.id}</span>
                      </div>
                      <div className="flex border-t divide-x">
                        <button className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-sm text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-colors min-h-[44px]" onClick={openEdit}>
                          <Edit className="h-4 w-4" /> Editar
                        </button>
                        <button className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-sm text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-colors min-h-[44px]" onClick={openStock}>
                          <Warehouse className="h-4 w-4" /> Stock
                        </button>
                        <button className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-sm text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-colors min-h-[44px]" onClick={() => setFichaProducto(product)}>
                          <Sparkles className="h-4 w-4" /> Ficha
                        </button>
                        <button className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-sm text-destructive hover:bg-destructive/10 transition-colors min-h-[44px]" onClick={() => { setDeleteTarget(product); setAlertOpen(true); }}>
                          <Trash2 className="h-4 w-4" /> Borrar
                        </button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
              {filteredProducts.length === 0 && (
                <p className="py-8 text-center text-sm text-muted-foreground">No hay productos para mostrar.</p>
              )}
            </div>

            {/* ── Desktop: tabla ── */}
            <Card className="hidden sm:block">
              <CardContent className="p-0">
                {/* Márgenes de columna de 12px (en vez de 16px) para que la tabla quepa a 1280px con el menú abierto */}
                <Table className="[&_td]:px-3 [&_th]:px-3">
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <EncabezadoOrden campo="id" titulo="ID" orden={orden} onOrden={alternarOrden} />
                      <TableHead className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground py-3">Imagen</TableHead>
                      <EncabezadoOrden campo="nombre" titulo="Nombre" orden={orden} onOrden={alternarOrden} />
                      <EncabezadoOrden campo="unidad" titulo="Unidad" orden={orden} onOrden={alternarOrden} />
                      <EncabezadoOrden campo="categoria" titulo="Categoría" orden={orden} onOrden={alternarOrden} />
                      <EncabezadoOrden campo="marca" titulo="Marca" orden={orden} onOrden={alternarOrden} />
                      <EncabezadoOrden campo="stock" titulo="Stock" orden={orden} onOrden={alternarOrden} />
                      {verCostos && <EncabezadoOrden campo="costo" titulo="Costo" orden={orden} onOrden={alternarOrden} />}
                      <EncabezadoOrden campo="precio" titulo="Precio" orden={orden} onOrden={alternarOrden} />
                      <TableHead className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground py-3 text-right">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sortedProducts.map((product: any) => (
                      <TableRow key={product.id} className="hover:bg-muted/40 transition-colors duration-150">
                        <TableCell className="text-xs tabular-nums text-muted-foreground">#{product.id}</TableCell>
                        <TableCell>
                          <div className="w-12 h-12 rounded overflow-hidden bg-muted flex items-center justify-center">
                            <img
                              src={getImageUrl(product) ?? ''}
                              alt={product.nombre ?? 'imagen producto'}
                              className="w-full h-full object-cover"
                              onError={(e) => {
                                const t = e.currentTarget as HTMLImageElement;
                                t.onerror = null;
                                const fallbackImages = ['/asset/muestra1.jpeg', '/asset/muestra2.jpeg', '/asset/muestra3.jpeg', '/asset/muestra4.jpeg'];
                                t.src = fallbackImages[Math.floor(Math.random() * fallbackImages.length)];
                              }}
                            />
                          </div>
                        </TableCell>
                        <TableCell className="font-medium">
                          {/* Las etiquetas bajan de línea si no caben, para no montarse sobre la columna vecina */}
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span>{product.nombre}</span>
                            {nombreMirra(product) && <span className="order-last basis-full truncate text-xs font-normal text-muted-foreground">{nombreMirra(product)}</span>}
                            {product.destacado && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800">
                                <Star className="h-3 w-3 fill-current" /> Destacado
                              </span>
                            )}
                            {product.visible_en_catalogo === false ? (
                              <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Oculto</span>
                            ) : null}
                            <EtiquetaEstado estado={estadoPorProducto.get(Number(product.id))} />
                          </div>
                        </TableCell>
                        <TableCell>{product.unidad}</TableCell>
                        <TableCell>{nombresCategorias(product, categoriasMap) || '-'}</TableCell>
                        <TableCell>{product.marca_nombre ?? marcasMap[product.marca_id] ?? '-'}</TableCell>
                        <TableCell>
                          {(() => {
                            const inv = (product?.inventario) || [];
                            const totalDisponible = Array.isArray(inv) && inv.length > 0
                              ? inv.reduce((s: number, it: any) => s + (Number(it.stock_disponible || 0)), 0)
                              : Number(product?.stock || 0);
                            const warn = totalDisponible < 20;
                            return <span className={warn ? 'text-destructive font-semibold' : ''}>{Number(totalDisponible).toLocaleString('es-AR')}</span>;
                          })()}
                        </TableCell>
                        {verCostos && <TableCell>{product.costo ?? '-'}</TableCell>}
                        <TableCell>{product.precio_venta ?? '-'}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-0.5">
                            <Button variant="ghost" size="icon" onClick={() => {
                              setEditingProduct(product);
                              form.reset({ nombre: product.nombre, unidad: product.unidad, costo: product.costo, precio_venta: product.precio_venta, proveedor_id: product.proveedor_id, categoria_id: product.categoria_id ?? null, marca_id: product.marca_id ?? null });
                              setCategoriaIds(categoriaIdsDe(product));
                              setMarcaId(product.marca_id ?? null);
                              setVisibleEnCatalogo(product.visible_en_catalogo ?? true);
                              setDestacado(product.destacado ?? false);
                              form.setValue('visible_en_catalogo', product.visible_en_catalogo ?? true);
                              setIsOpen(true);
                              setLoadingDetalle(true);
                              setProductDetalle(null);
                              setProductFormula(null);
                              getProducto(product.id).then((d) => setProductDetalle(d)).catch((e) => { console.error('Error cargando detalle producto:', e); toast.error('No se pudo cargar inventario'); }).finally(() => setLoadingDetalle(false));
                              (async () => { try { const all = await getFormulas(); const list = Array.isArray(all) ? all : (all?.data || []); const found = list.find((f: any) => Number(f.producto_terminado_id) === Number(product.id)); if (found) setProductFormula(found); } catch (e) { console.error('Error cargando fórmulas', e); } })();
                            }}><Edit className="h-4 w-4" /></Button>
                            <Button variant="ghost" size="icon" title="Ver existencias por almacén" onClick={() => {
                              setViewStockProduct(product);
                              setViewStockOpen(true);
                              setViewStockLoading(true);
                              setViewStockDetalle(null);
                              getProducto(product.id).then((d) => setViewStockDetalle(d)).catch((e) => { console.error('Error cargando existencias:', e); toast.error('No se pudo cargar existencias'); }).finally(() => setViewStockLoading(false));
                            }}><Warehouse className="h-4 w-4" /></Button>
                            <Button variant="ghost" size="icon" title="Ficha del perfume y enlace" onClick={() => setFichaProducto(product)}><Sparkles className="h-4 w-4" /></Button>
                            <Button variant="ghost" size="icon" onClick={() => { setDeleteTarget(product); setAlertOpen(true); }}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </>
        )}
        {/* Confirmación de borrado */}
        <AlertDialog open={alertOpen} onOpenChange={setAlertOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Confirmar eliminación</AlertDialogTitle>
              <AlertDialogDescription>
                ¿Estás seguro que quieres eliminar el producto {deleteTarget?.nombre} ? Esta acción no se puede deshacer.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="flex justify-end gap-2">
              <AlertDialogCancel onClick={() => setAlertOpen(false)}>Cancelar</AlertDialogCancel>
              <AlertDialogAction
                onClick={async () => {
                  if (!deleteTarget) return;
                  try {
                    await deleteProducto(deleteTarget.id);
                    setProductos((prev) => prev.filter((p) => p.id !== deleteTarget.id));
                    toast.success("Producto eliminado");
                  } catch (err) {
                    console.error(err);
                    toast.error("Error al eliminar producto");
                  } finally {
                    setDeleteTarget(null);
                    setAlertOpen(false);
                  }
                }}
              >
                Eliminar
              </AlertDialogAction>
            </div>
          </AlertDialogContent>
        </AlertDialog>
        {/* Modal de existencias por almacén (solo lectura) */}
        <Dialog open={viewStockOpen} onOpenChange={setViewStockOpen}>
          <DialogContent className="max-w-4xl w-full h-[100dvh] sm:h-auto sm:max-h-[80vh] overflow-auto rounded-none sm:rounded-lg sm:w-[95vw] lg:w-3/4">
            <DialogHeader className="sticky top-0 bg-card/80 backdrop-blur-sm z-10">
              <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
                <div>
                  <DialogTitle className="text-lg">Existencias</DialogTitle>
                  <DialogDescription className="text-sm">Inventario por almacén (solo lectura)</DialogDescription>
                </div>
                <div className="text-right">
                  <div className="text-xs text-muted-foreground">Producto</div>
                  <div className="text-xl font-semibold">{viewStockProduct?.nombre ?? viewStockDetalle?.nombre ?? ''}</div>
                </div>
              </div>
            </DialogHeader>

            <div className="p-2 flex justify-end">
              <Button size="sm" variant="outline" onClick={openAssignModal}>Asignar/Agregar almacén</Button>
            </div>

            <div className="p-4">
              {viewStockLoading ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Cargando...
                </div>
              ) : (() => {
                const inv = (viewStockDetalle?.inventario) || (viewStockProduct as any)?.inventario || [];
                if (!Array.isArray(inv) || inv.length === 0) {
                  return <div className="text-sm text-muted-foreground">No hay información de inventario por almacén.</div>;
                }

                const totalDisponible = inv.reduce((s: number, it: any) => s + (Number(it.stock_disponible || 0)), 0);

                return (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-sm text-muted-foreground">Total disponible</div>
                        <div className="text-3xl font-bold text-foreground">{totalDisponible.toLocaleString('es-AR')}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-sm text-muted-foreground">Detalles</div>
                        <div className="text-sm text-muted-foreground">Última actualización: —</div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                      {inv.map((it: any) => (
                        <div key={it.id} className="p-4 bg-card rounded-lg border flex flex-col justify-between min-h-[140px]">
                          <div>
                            <div className="flex items-center justify-between">
                              <div>
                                <div className="font-semibold">{it.almacen_nombre || `#${it.almacen_id}`}</div>
                                <div className="text-xs text-muted-foreground">{it.almacen_ubicacion || 'Sin ubicación'}</div>
                              </div>
                              <Badge className="text-xs" variant={it.almacen_tipo === 'Venta' ? 'secondary' : 'outline'}>{it.almacen_tipo}</Badge>
                            </div>

                            <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
                              <div className="text-muted-foreground">Físico</div>
                              <div className="font-medium text-right">{Number(it.stock_fisico || 0).toLocaleString('es-AR')}</div>

                              <div className="text-muted-foreground">Comprometido</div>
                              <div className="font-medium text-right">{Number(it.stock_comprometido || 0).toLocaleString('es-AR')}</div>

                              <div className="text-muted-foreground">Disponible</div>
                              <div className="font-bold text-right">{Number(it.stock_disponible || 0).toLocaleString('es-AR')}</div>
                            </div>
                          </div>
                          <div className="mt-3 text-right flex gap-2 justify-end">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setAdjustTarget(it);
                                setAdjustCantidad(0);
                                setAdjustMotivo("");
                                setAdjustReferencia("");
                                setAdjustOpen(true);
                              }}
                            >
                              Ajustar
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>

            <DialogFooter>
              <Button onClick={() => setViewStockOpen(false)}>Cerrar</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        {/* Modal para asignar/crear fila de inventario en un almacén */}
        <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Asignar almacén y colocar existencia</DialogTitle>
              <DialogDescription>Crear la fila de inventario o incrementar existencia en el almacén seleccionado.</DialogDescription>
            </DialogHeader>

            <div className="p-2 space-y-4">
              <div>
                <div className="text-sm text-muted-foreground">Producto</div>
                <div className="font-semibold">{viewStockProduct?.nombre ?? viewStockDetalle?.nombre ?? editingProduct?.nombre ?? ''}</div>
              </div>

              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="text-sm">Almacén</label>
                  <select value={selectedAlmacenId ?? ''} onChange={(e) => setSelectedAlmacenId(e.target.value ? Number(e.target.value) : null)} className="mt-1 w-full rounded-md border px-2 py-2">
                    <option value="">-- Seleccione un almacén --</option>
                    {almacenes.map((a: any) => (
                      <option key={a.id} value={a.id}>{a.nombre || `#${a.id}`}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-sm">Cantidad (&gt;= 0)</label>
                  <Input type="number" min={0} value={assignCantidad} onChange={(e) => setAssignCantidad(Number(e.target.value))} />
                </div>

                <div>
                  <label className="text-sm">Motivo (opcional)</label>
                  <Input value={assignMotivo} onChange={(e) => setAssignMotivo(e.target.value)} />
                </div>

                <div>
                  <label className="text-sm">Referencia (opcional)</label>
                  <Input value={assignReferencia} onChange={(e) => setAssignReferencia(e.target.value)} />
                </div>

                <div>
                  <div className="text-sm text-muted-foreground">Stock actual</div>
                  <div className="font-medium">{(() => {
                    const inv = (viewStockDetalle?.inventario) || (viewStockProduct as any)?.inventario || (productDetalle as any)?.inventario || [];
                    if (!Array.isArray(inv) || inv.length === 0) return '0';
                    if (!selectedAlmacenId) {
                      const total = inv.reduce((s: number, x: any) => s + Number(x.stock_fisico || 0), 0);
                      return Number(total).toLocaleString('es-AR');
                    }
                    const existing = inv.find((x: any) => Number(x.almacen_id) === Number(selectedAlmacenId));
                    return Number(existing?.stock_fisico || 0).toLocaleString('es-AR');
                  })()}</div>

                  <div className="text-sm text-muted-foreground mt-2">Stock resultante (actual + cantidad)</div>
                  <div className="font-semibold">{(() => {
                    const inv = (viewStockDetalle?.inventario) || (viewStockProduct as any)?.inventario || (productDetalle as any)?.inventario || [];
                    if (!Array.isArray(inv) || inv.length === 0) return Number(assignCantidad || 0).toLocaleString('es-AR');
                    let actual = 0;
                    if (!selectedAlmacenId) {
                      actual = inv.reduce((s: number, x: any) => s + Number(x.stock_fisico || 0), 0);
                    } else {
                      const existing = inv.find((x: any) => Number(x.almacen_id) === Number(selectedAlmacenId));
                      actual = Number(existing?.stock_fisico || 0);
                    }
                    const cantidad = Number(assignCantidad || 0);
                    return (actual + cantidad).toLocaleString('es-AR');
                  })()}</div>
                </div>
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setAssignOpen(false)}>Cancelar</Button>
              <Button disabled={assignLoading} onClick={handleAssignSubmit}>{assignLoading ? 'Aplicando...' : 'Asignar'}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        {/* Modal para ajustar existencias por almacén */}
        <Dialog open={adjustOpen} onOpenChange={setAdjustOpen}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Ajustar existencia</DialogTitle>
              <DialogDescription>Modificar la cantidad física en el almacén. Use valor positivo para sumar y negativo para restar.</DialogDescription>
            </DialogHeader>

            <div className="p-2 space-y-4">
              <div>
                <div className="text-sm text-muted-foreground">Almacén</div>
                <div className="font-semibold">{adjustTarget?.almacen_nombre || `#${adjustTarget?.almacen_id || ''}`}</div>
              </div>

              <div className="grid grid-cols-1 gap-2">
                <div>
                  <div className="text-sm text-muted-foreground">Stock actual</div>
                  <div className="font-medium">{Number(adjustTarget?.stock_fisico || 0).toLocaleString('es-AR')}</div>
                </div>

                <div>
                  <label className="text-sm">Cantidad (usar negativo para restar)</label>
                  <Input type="number" value={adjustCantidad} onChange={(e) => setAdjustCantidad(Number(e.target.value))} />
                </div>

                <div>
                  <label className="text-sm">Motivo {adjustCantidad < 0 ? <span className="text-destructive">(requerido para negativos)</span> : '(opcional)'}</label>
                  <Input value={adjustMotivo} onChange={(e) => setAdjustMotivo(e.target.value)} />
                </div>

                <div>
                  <label className="text-sm">Referencia (opcional)</label>
                  <Input value={adjustReferencia} onChange={(e) => setAdjustReferencia(e.target.value)} />
                </div>

                <div>
                  <div className="text-sm text-muted-foreground">Stock resultante</div>
                  <div className="font-semibold">{Number((adjustTarget?.stock_fisico || 0) + Number(adjustCantidad || 0)).toLocaleString('es-AR')}</div>
                </div>
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => { setAdjustOpen(false); setAdjustTarget(null); }}>Cancelar</Button>
              <Button disabled={adjustLoading} onClick={handleAdjustSubmit}>{adjustLoading ? 'Aplicando...' : 'Confirmar ajuste'}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Layout>
  );
}
