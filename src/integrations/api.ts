// --- Dashboard ---
export async function getDashboardStats() {
  return apiFetch("/dashboard/stats");
}

// Esencias por acabarse (con rotación) y perfumes agotados
export interface EsenciaBaja {
  id: number;
  nombre: string;
  disponible_g: number;        // esencia que queda, en gramos
  g_por_frasco_grande: number; // gramos de esencia por frasco del tamaño más grande
  tamano_grande: string | null; // ej. "60 ml"
  frascos_grandes: number;
  vendidos_periodo: number;
  dias_estimados: number | null;
  rotacion: 'alta' | 'baja';
  perfumes: { id: number; nombre: string }[];
  perfume_ids: number[];
}
export interface AlertaEsencias {
  criterio: { umbral_frascos: number; dias_rotacion: number; ventas_alta_rotacion: number };
  esencias: EsenciaBaja[];
  perfumes_agotados: number[];
}
// Ficha del perfume (panel)
export async function guardarFichaProducto(id: number, ficha: any) {
  return apiFetch(`/productos/${id}/ficha`, { method: 'PUT', body: JSON.stringify(ficha) });
}

export async function getAlertaEsencias(): Promise<AlertaEsencias> {
  return apiFetch("/alertas/esencias");
}

// --- Servicios para entidades ---

// Productos
export async function getProductos() {
  return apiFetch("/productos");
}
export async function getProductosPaginated(page = 1, per_page = 12) {
  // Usar el endpoint del catálogo según lo indicado por el usuario
  // El backend debería soportar parámetros de paginación `page` y `per_page`.
  try {
    return await apiFetch(`/productos/catalogo?page=${page}&per_page=${per_page}`);
  } catch (err) {
    // Si el endpoint del catálogo falla (500), intentar el endpoint genérico /productos como fallback.
    // Esto evita romper la UI mientras se corrige el backend.
    console.warn("getProductosPaginated: catalogo endpoint failed, falling back to /productos", err);
    try {
      return await apiFetch(`/productos`);
    } catch (err2) {
      // Re-throw el error original para que el frontend lo maneje
      throw err;
    }
  }
}

// Panel: lista para "Agregar producto" en un pedido (con sesión). Incluye los perfumes ocultos
// de la tienda (oculto: true) y no trae agotados ni tamaños sin esencia.
export async function getProductosParaPedido(opts: { q?: string; limit?: number } = {}) {
  const ps = new URLSearchParams({ includeOutOfStock: 'true' });
  if (opts.q) ps.set('q', String(opts.q));
  if (opts.limit !== undefined) ps.set('limit', String(opts.limit));
  const res = await apiFetch(`/productos/para-pedido?${ps.toString()}`);
  return Array.isArray(res) ? res : (res?.items || res?.data || []);
}

// Lista completa de la tienda, pedida una sola vez aunque la necesiten a la vez el encabezado (categorías)
// y la página (perfumes). Se comparte unos segundos; después se vuelve a pedir, para tener lo agotado al día.
const COMPARTIR_CATALOGO_MS = 5000;
let catalogoTienda: ReturnType<typeof getCatalogoPaginated> | null = null;
export function getCatalogoTienda() {
  if (catalogoTienda) return catalogoTienda;
  const pedido = getCatalogoPaginated({});
  catalogoTienda = pedido;
  const soltar = () => { if (catalogoTienda === pedido) catalogoTienda = null; };
  pedido.then(() => { setTimeout(soltar, COMPARTIR_CATALOGO_MS); }, soltar);
  return pedido;
}

// Endpoint público del catálogo que NO requiere token
export async function getCatalogoPaginated(opts: { q?: string; includeOutOfStock?: boolean; limit?: number; offset?: number; categoria_id?: number; marca_id?: number } = {}) {
  // El endpoint público correcto es /api/productos/catalogo
  const ps = new URLSearchParams();
  if (opts.q) ps.set('q', String(opts.q));
  if (opts.includeOutOfStock !== undefined) ps.set('includeOutOfStock', String(opts.includeOutOfStock));
  if (opts.limit !== undefined) ps.set('limit', String(opts.limit));
  if (opts.offset !== undefined) ps.set('offset', String(opts.offset));
  if (opts.categoria_id !== undefined) ps.set('categoria_id', String(opts.categoria_id));
  if (opts.marca_id !== undefined) ps.set('marca_id', String(opts.marca_id));
  const qs = ps.toString() ? `?${ps.toString()}` : '';
  const url = `${API_URL}/productos/catalogo${qs}`;
  // Intentar endpoint público de catálogo. Si falla (p. ej. backend referencia tabla `tamanos`),
  // hacemos fallback a `/productos` y combinamos con `/formulas` para reconstruir `tamanos`.
  let body: any = null;
  try {
    const res = await fetch(url, { method: 'GET', headers: { 'Content-Type': 'application/json' } });
    if (!res.ok) throw new Error(await res.text());
    body = await res.json();
  } catch (err) {
    console.warn('getCatalogoPaginated: catalogo endpoint failed, attempting fallback to /productos + /formulas', err);
    // Fallback: obtener productos genéricos y fórmulas (tamaños) y combinar
    try {
      const prodRes = await fetch(`${API_URL}/productos${qs}`, { method: 'GET', headers: { 'Content-Type': 'application/json' } });
      if (!prodRes.ok) throw new Error(await prodRes.text());
      const prodsBody = await prodRes.json();
      // Normalizar lista de productos
      const products = Array.isArray(prodsBody) ? prodsBody : (prodsBody?.data || prodsBody?.items || []);
      // Intentar obtener formulas públicas para construir tamanos
      let formulasList: any[] = [];
      try {
        const fRes = await fetch(`${API_URL}/formulas`, { method: 'GET', headers: { 'Content-Type': 'application/json' } });
        if (fRes.ok) {
          const fBody = await fRes.json();
          formulasList = Array.isArray(fBody) ? fBody : (fBody?.data || fBody?.items || []);
        }
      } catch (e) {
        // si no hay formulas públicas, continuar sin tamanos
        console.warn('getCatalogoPaginated: could not fetch /formulas for tamanos fallback', e);
      }

      // Mapear formulas por producto_terminado_id (aceptar varios nombres de campo)
      const mapFormulas = new Map<number, any[]>();
      for (const f of formulasList) {
        const pidRaw = f.producto_terminado_id ?? f.producto_id ?? f.producto?.id ?? null;
        const pid = Number(pidRaw);
        if (!Number.isFinite(pid)) continue;
        const arr = mapFormulas.get(pid) || [];
        arr.push({ id: f.id, nombre: f.nombre, cantidad: f.cantidad ?? undefined, unidad: f.unidad ?? undefined, costo: f.costo ?? undefined, precio_venta: f.precio_venta ?? undefined, raw: f });
        mapFormulas.set(pid, arr);
      }

      // Attach tamanos to cada product element — tolerante a diferentes keys en el objeto producto
      const merged = (products || []).map((p: any) => {
        const pIdRaw = p.id ?? p.producto_id ?? p.producto_terminado_id ?? p.producto?.id ?? null;
        const pid = Number(pIdRaw);
        const tamanosArr = Number.isFinite(pid) ? (mapFormulas.get(pid) || []) : [];
        return { ...p, tamanos: tamanosArr };
      });
      // Emular la estructura que getCatalogoPaginated espera (items + meta) si es posible
      if (Array.isArray(prodsBody)) body = merged;
      else {
        body = { ...(prodsBody || {}), data: merged, items: merged };
        if (!body.meta) body.meta = { total: merged.length };
      }
    } catch (e2) {
      // último recurso: rethrow el error original para que el caller lo maneje
      throw err;
    }
  }
  // Normalize: if backend returns { data: [...], total, page, per_page } or array
  try {
    if (body && typeof body === 'object') {
      if (Array.isArray(body.data)) return { items: body.data, meta: { total: body.total ?? body.meta?.total ?? null, page: body.page ?? null, per_page: body.per_page ?? null } };
      if (Array.isArray(body.items)) return { items: body.items, meta: { total: body.total ?? body.meta?.total ?? null, page: body.page ?? null, per_page: body.per_page ?? null } };
    }
  } catch (e) { /* ignore */ }
  if (Array.isArray(body)) return { items: body, meta: { total: body.length } };
  return body;
}
export async function getProducto(id: number) {
  return apiFetch(`/productos/${id}`);
}
// Pedidos de venta (protegido: requiere Authorization: Bearer <token>)
export async function getPedidos() {
  return apiFetch(`/pedidos-venta`);
}

export type ReporteResumen = 'ventas-periodo' | 'productos-favoritos' | 'pedidos-estado' | 'compras' | 'ticket-promedio';

export async function getPedidosResumenReportes(reporte: ReporteResumen, fechaInicio?: string, fechaFin?: string) {
  const params = new URLSearchParams();
  params.set('reporte', reporte);
  if (fechaInicio) params.set('fecha_inicio', fechaInicio);
  if (fechaFin) params.set('fecha_fin', fechaFin);
  const qs = params.toString() ? `?${params.toString()}` : '';
  return apiFetch(`/pedidos-venta/reportes-resumen${qs}`);
}

export async function getVentasPorPresentacion(fechaInicio?: string, fechaFin?: string) {
  const params = new URLSearchParams();
  if (fechaInicio) params.set('fecha_inicio', fechaInicio);
  if (fechaFin) params.set('fecha_fin', fechaFin);
  const qs = params.toString() ? `?${params.toString()}` : '';
  return apiFetch(`/pedidos-venta/reportes-presentaciones${qs}`);
}

export async function getCierreDiario(fecha: string) {
  const params = new URLSearchParams({ fecha });
  return apiFetch(`/pedidos-venta/cierre-diario?${params.toString()}`);
}

// Pedido entregado sin pago: "por cobrar" (lo paga después) o regalía (backend services/porCobrar.js)
export async function marcarPedidoPorCobrar(id: number | string, porCobrar: boolean) {
  return apiFetch(`/pedidos-venta/${id}/por-cobrar`, { method: 'PATCH', body: JSON.stringify({ por_cobrar: porCobrar }) });
}

// Cierre diario → comparar con los movimientos de Bancamiga (filas de la tabla del archivo; se guardan por día)
export async function compararConBancamiga(filas: string[][], fecha: string) {
  return apiFetch('/pedidos-venta/cierre-diario/banco', { method: 'POST', body: JSON.stringify({ filas, fecha }) });
}

// Cierre diario → comparación con los movimientos de Bancamiga ya guardados de ese día (null si no hay)
export async function bancamigaGuardado(fecha: string) {
  return apiFetch(`/pedidos-venta/cierre-diario/banco?fecha=${encodeURIComponent(fecha)}`);
}

// Cierre diario → cerrar el día (guarda el cierre; no bloquea nada). huella = la del cierre que se está viendo
export async function cerrarDia(fecha: string, huella: string, disponible: Record<string, number | null>) {
  return apiFetch('/pedidos-venta/cierre-diario/cerrar', { method: 'POST', body: JSON.stringify({ fecha, huella, disponible }) });
}

// Cierre diario → lo que se pagó por cada delivery (queda en Contabilidad). Solo se manda lo que cambió
export async function guardarDeliverysDelCierre(datos: {
  fecha: string;
  asignar: { gasto_id: number; a: 'pedido' | 'todos' | 'otro'; pedido_id?: number }[];
  pedidos: { pedido_id: number; monto: number | null }[];
  otros: { gasto_id?: number; descripcion: string; monto: number | null }[];
}) {
  return apiFetch('/contabilidad/cierre/deliverys', { method: 'POST', body: JSON.stringify(datos) });
}

// Cierre diario → "Hoy no hubo más gastos"
export async function marcarGastosListos(fecha: string, listos: boolean) {
  return apiFetch('/contabilidad/cierre/gastos-listos', { method: 'POST', body: JSON.stringify({ fecha, listos }) });
}

// cobro: 'por_cobrar' | 'por_producir' (partes de Pendiente: cobrar primero, producir después)
export async function getPedidosPaginated(page = 1, limit = 12, estado?: string, conCupon?: boolean, cobro?: string) {
  let url = `/pedidos-venta/paginated?page=${page}&limit=${limit}`;
  if (estado) url += `&estado=${encodeURIComponent(estado)}`;
  if (cobro) url += `&cobro=${encodeURIComponent(cobro)}`;
  if (conCupon) url += `&con_cupon=true`;
  return apiFetch(url);
}

export async function searchPedidos(term: string) {
  if (!term || term.trim() === '') {
    throw new Error('Término de búsqueda requerido');
  }
  return apiFetch(`/pedidos-venta/buscar?q=${encodeURIComponent(term)}`);
}

export async function getPedidosStats() {
  return apiFetch('/pedidos-venta/stats');
}

// Resumen de descuentos aplicados por cupón (pedidos y monto descontado)
export async function getPedidosCuponesResumen() {
  return apiFetch('/pedidos-venta/cupones-resumen');
}
export async function getPedidoVenta(id: number) {
  return apiFetch(`/pedidos-venta/${id}`);
}

export async function lookupClienteByCedula(cedula: string) {
  const cleanCedula = String(cedula || '').trim();
  if (!cleanCedula) throw new Error('cedula requerida');
  return apiFetch(`/clientes/lookup?cedula=${encodeURIComponent(cleanCedula)}`);
}

export async function lookupOrCreateCliente(data: any) {
  return apiFetch('/clientes/lookup-or-create', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function createProducto(data: any) {
  return apiFetch("/productos", { method: "POST", body: JSON.stringify(data) });
}
export async function updateProducto(id: number, data: any) {
  return apiFetch(`/productos/${id}`, { method: "PUT", body: JSON.stringify(data) });
}
export async function deleteProducto(id: number) {
  return apiFetch(`/productos/${id}`, { method: "DELETE" });
}
// Añadir almacén a un producto / asignar existencia: POST /api/productos/:id/almacen
export async function addProductoAlmacen(productoId: number, data: { almacen_id: number; cantidad: number; motivo?: string; referencia?: string }) {
  return apiFetch(`/productos/${productoId}/almacen`, { method: "POST", body: JSON.stringify(data) });
}

// Proveedores
export async function getProveedores() {
  return apiFetch("/proveedores");
}
export async function getProveedor(id: number) {
  return apiFetch(`/proveedores/${id}`);
}
export async function createProveedor(data: any) {
  return apiFetch("/proveedores", { method: "POST", body: JSON.stringify(data) });
}
export async function updateProveedor(id: number, data: any) {
  return apiFetch(`/proveedores/${id}`, { method: "PUT", body: JSON.stringify(data) });
}
export async function deleteProveedor(id: number) {
  return apiFetch(`/proveedores/${id}`, { method: "DELETE" });
}

// Almacenes
// Cache para evitar llamadas repetidas a /almacenes
let almacenesCache: any = null;
let almacenesCacheTime = 0;
const ALMACENES_CACHE_TTL = 5 * 60 * 1000; // 5 minutos

export async function getAlmacenes() {
  const now = Date.now();
  if (almacenesCache && (now - almacenesCacheTime) < ALMACENES_CACHE_TTL) {
    return almacenesCache;
  }
  const result = await apiFetch("/almacenes");
  almacenesCache = result;
  almacenesCacheTime = now;
  return result;
}
export async function getAlmacen(id: number) {
  return apiFetch(`/almacenes/${id}`);
}
export async function createAlmacen(data: any) {
  return apiFetch("/almacenes", { method: "POST", body: JSON.stringify(data) });
}
export async function updateAlmacen(id: number, data: any) {
  return apiFetch(`/almacenes/${id}`, { method: "PUT", body: JSON.stringify(data) });
}
export async function deleteAlmacen(id: number) {
  return apiFetch(`/almacenes/${id}`, { method: "DELETE" });
}
// Ajuste de inventario: POST /api/inventario/ajustar
export async function adjustInventario(data: { producto_id: number; almacen_id: number; cantidad: number; motivo?: string; referencia?: string }) {
  return apiFetch(`/inventario/ajustar`, { method: "POST", body: JSON.stringify(data) });
}

// Fórmulas
export async function getFormulas(page?: number) {
  const qs = page ? `?page=${page}` : '';
  const res: any = await apiFetch(`/formulas${qs}`);

  // If caller requested a specific page, normalize to { data, meta }
  if (page !== undefined && page !== null) {
    // Try to extract data array
    const data = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : (res?.items || res?.data || []));
    const total = res?.total ?? res?.meta?.total ?? (Array.isArray(data) ? data.length : 0);
    const per_page = res?.per_page ?? res?.meta?.per_page ?? 12;
    const pageNum = res?.page ?? page;
    const total_pages = res?.total_pages ?? res?.meta?.total_pages ?? (per_page ? Math.ceil(Number(total) / Number(per_page)) : 0);
    return { data, meta: { total: Number(total ?? 0), page: Number(pageNum ?? page), per_page: Number(per_page), total_pages: Number(total_pages) } };
  }

  // Backwards-compatible behavior: if no page requested, return array when possible
  if (res && typeof res === 'object') {
    if (Array.isArray(res.data)) return res.data;
    if (Array.isArray(res.items)) return res.items;
  }
  if (Array.isArray(res)) return res;
  return res;
}

// Buscar fórmulas por texto (endpoint: GET /api/formulas/search?q=...&page=...)
export async function searchFormulas(q: string, page: number = 1) {
  if (!q || String(q).trim() === '') throw new Error('q requerido');
  const qs = `?q=${encodeURIComponent(String(q))}&page=${encodeURIComponent(String(page))}`;
  const res: any = await apiFetch(`/formulas/search${qs}`);

  // Normalizar respuesta esperada: { data: [...], meta: { total, page, per_page, total_pages } }
  try {
    const data = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : (res?.items || []));
    const meta = res?.meta ?? {
      total: res?.total ?? (Array.isArray(data) ? data.length : 0),
      page: res?.page ?? page,
      per_page: res?.per_page ?? 12,
      total_pages: res?.total_pages ?? Math.ceil((res?.total ?? (Array.isArray(data) ? data.length : 0)) / (res?.per_page ?? 12)),
    };
    return { data, meta };
  } catch (e) {
    // Fallback liberal
    if (Array.isArray(res)) return { data: res, meta: { total: res.length, page, per_page: 12, total_pages: Math.ceil(res.length / 12) } };
    return res;
  }
}

export async function getFormula(id: number) {
  return apiFetch(`/formulas/${id}`);
}

export async function updateFormula(id: number, data: { producto_terminado_id: number; componentes: Array<{ materia_prima_id: number; cantidad: number; unidad: string }> }) {
  return apiFetch(`/formulas/${id}`, { method: 'PUT', body: JSON.stringify(data) });
}

export async function deleteFormula(id: number) {
  return apiFetch(`/formulas/${id}`, { method: 'DELETE' });
}

// Crear fórmula (POST /api/formulas)
export async function createFormula(data: { producto_terminado_id: number; componentes: Array<{ materia_prima_id: number; cantidad: number; unidad: string }> }) {
  return apiFetch(`/formulas`, { method: 'POST', body: JSON.stringify(data) });
}

// Buscar fórmulas por coincidencia parcial de nombre (GET /api/formulas/by-like?q=...)
export async function searchFormulasByLike(q: string) {
  if (!q || String(q).trim() === '') throw new Error('q requerido');
  return apiFetch(`/formulas/by-like?q=${encodeURIComponent(String(q).trim())}`);
}

// Actualizar precio_venta en masa para fórmulas que coincidan (PATCH /api/formulas/by-like)
export async function updateFormulasByLike(q: string, precio_venta: number) {
  if (!q || String(q).trim() === '') throw new Error('q requerido');
  if (precio_venta == null || isNaN(Number(precio_venta))) throw new Error('precio_venta requerido y debe ser numérico');
  return apiFetch(`/formulas/by-like`, {
    method: 'PATCH',
    body: JSON.stringify({ q: String(q).trim(), precio_venta: Number(precio_venta) }),
  });
}

// Precio por tamaño (lee el tamaño del nombre: "30ml", "30 ml"…). Sin ml: lista de tamaños con cuántas presentaciones.
export async function getFormulasPorTamano(ml?: number) {
  return apiFetch(`/formulas/por-tamano${ml != null ? `?ml=${encodeURIComponent(String(ml))}` : ''}`);
}
export async function updatePrecioPorTamano(ml: number, precio_venta: number) {
  return apiFetch(`/formulas/por-tamano`, { method: 'PATCH', body: JSON.stringify({ ml, precio_venta }) });
}

/** Activa o inactiva todas las presentaciones de un tamaño (inactivar lo quita de la tienda en todos los perfumes). */
export async function setActivoPorTamano(ml: number, activo: boolean) {
  return apiFetch(`/formulas/por-tamano/activo`, { method: 'PATCH', body: JSON.stringify({ ml, activo }) });
}

/** Crear tamaño en masa: sin ml → tamaños de Costo por frasco y cuántos perfumes no los tienen; con ml → resumen sin crear. */
export async function getCrearTamano(ml?: number, incluirOcultos = false) {
  return apiFetch(`/formulas/por-tamano/crear${ml != null ? `?ml=${encodeURIComponent(String(ml))}${incluirOcultos ? '&ocultos=1' : ''}` : ''}`);
}
/** Crea (inactivas) las fórmulas de ese tamaño en los perfumes que no lo tienen. */
export async function crearTamanoMasivo(ml: number, precio_venta: number, incluir_ocultos = false, producto_ids?: number[]) {
  return apiFetch(`/formulas/por-tamano/crear`, { method: 'POST', body: JSON.stringify({ ml, precio_venta, incluir_ocultos, producto_ids }) });
}
/** Crear todos los tamaños de un perfume: perfumes, esencias y tamaños con precio sugerido. */
export async function getCrearPerfume() {
  return apiFetch('/formulas/por-perfume/crear');
}
export async function crearTamanosPerfume(datos: { producto_id: number; esencia_id: number; tamanos: Array<{ ml: number; precio_venta: number }>; activar: boolean }) {
  return apiFetch('/formulas/por-perfume/crear', { method: 'POST', body: JSON.stringify(datos) });
}

// Activar o inactivar fórmulas en masa por coincidencia parcial de nombre (PATCH /api/formulas/by-like/set-active)
export async function setActiveFormulasByLike(q: string, activo: boolean) {
  if (!q || String(q).trim() === '') throw new Error('q requerido');
  return apiFetch(`/formulas/by-like/set-active`, {
    method: 'PATCH',
    body: JSON.stringify({ q: String(q).trim(), activo }),
  });
}

// Tamaños (formats / tamaños de venta)
// Nota: el endpoint `/api/tamanos` fue removido en el backend y los "tamaños"
// ahora se modelan como `formulas`. Para mantener compatibilidad con las
// páginas administrativas que usan `getTamanos`/`createTamano` etc, aquí
// hacemos wrappers que delegan en `/formulas` y mapean los campos necesarios.
export async function getTamanos(params: { producto_id?: number; page?: number; limit?: number } = {}) {
  const ps = new URLSearchParams();
  if (params.producto_id) ps.set('producto_terminado_id', String(params.producto_id));
  if (params.page) ps.set('page', String(params.page));
  if (params.limit) ps.set('limit', String(params.limit));
  const qs = ps.toString() ? `?${ps.toString()}` : '';
  // Llamar a /formulas; el backend incluye en la respuesta el objeto "tamano"
  const res = await apiFetch(`/formulas${qs}`);
  // Normalizar: /formulas normalmente devuelve array de fórmulas.
  return res;
}

export async function getTamano(id: number) {
  // /formulas/:id devuelve la fórmula que actúa como tamaño/presentación
  return apiFetch(`/formulas/${id}`);
}

export async function createTamano(data: { producto_id: number; nombre: string; cantidad?: number; unidad?: string; costo?: number; precio_venta?: number; componentes?: any[] }) {
  // Mapear payload de "tamaño" a la forma esperada por POST /formulas
  const payload: any = {
    producto_terminado_id: data.producto_id,
    nombre: data.nombre,
  };
  if (data.costo !== undefined) payload.costo = data.costo;
  if (data.precio_venta !== undefined) payload.precio_venta = data.precio_venta;
  // crear con componentes vacíos por defecto si no se envían
  if (data.componentes !== undefined) payload.componentes = data.componentes;
  return apiFetch(`/formulas`, { method: 'POST', body: JSON.stringify(payload) });
}

export async function updateTamano(id: number, data: { nombre?: string; cantidad?: number; unidad?: string; costo?: number; precio_venta?: number; componentes?: any[] }) {
  const payload: any = {};
  if (data.nombre !== undefined) payload.nombre = data.nombre;
  if (data.costo !== undefined) payload.costo = data.costo;
  if (data.precio_venta !== undefined) payload.precio_venta = data.precio_venta;
  if (data.componentes !== undefined) payload.componentes = data.componentes;
  // PUT /formulas/:id reemplaza componentes si se envían
  return apiFetch(`/formulas/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
}

export async function deleteTamano(id: number) {
  return apiFetch(`/formulas/${id}`, { method: 'DELETE' });
}


// Obtener una orden de producción por id (entidad simple)
export async function getOrdenProduccion(id: number) {
  return apiFetch(`/ordenes-produccion/${id}`);
}

// Resumen de producciones por producto: cuántas veces se agregó esencia a cada producto terminado.
// Responde: [{ producto_terminado_id, producto_nombre, veces_producido, cantidad_total_producida, ultima_produccion }]
export async function getOrdenesProduccionResumen(desde?: string, hasta?: string) {
  const ps = new URLSearchParams();
  if (desde) ps.set('desde', desde);
  if (hasta) ps.set('hasta', hasta);
  const qs = ps.toString() ? `?${ps.toString()}` : '';
  return apiFetch(`/ordenes-produccion/resumen-por-producto${qs}`);
}

// Resumen de producciones por materia prima (esencia): cuántos gramos se usaron.
// Responde: [{ materia_prima_id, materia_nombre, veces_producido, cantidad_total_gramos, ultima_produccion }]
export async function getOrdenesProduccionResumenPorMateria(desde?: string, hasta?: string) {
  const ps = new URLSearchParams();
  if (desde) ps.set('desde', desde);
  if (hasta) ps.set('hasta', hasta);
  const qs = ps.toString() ? `?${ps.toString()}` : '';
  return apiFetch(`/ordenes-produccion/resumen-por-materia${qs}`);
}

// Entradas de inventario de esencias (historial de producción real)
export async function getEntradasEsencias(opts: { desde?: string; hasta?: string; producto_id?: number; limit?: number } = {}) {
  const ps = new URLSearchParams();
  if (opts.desde) ps.set('desde', opts.desde);
  if (opts.hasta) ps.set('hasta', opts.hasta);
  if (opts.producto_id != null) ps.set('producto_id', String(opts.producto_id));
  if (opts.limit) ps.set('limit', String(opts.limit));
  const qs = ps.toString() ? `?${ps.toString()}` : '';
  return apiFetch(`/inventario/entradas-esencias${qs}`);
}

// Pantalla Movimientos: lista para el buscador (esencias, perfumes terminados y lo que tenga movimientos)
export async function getHistorialProductos() {
  return apiFetch('/inventario/historial/productos');
}

// Pantalla Movimientos: historial de un producto (fechas AAAA-MM-DD opcionales, hora de Venezuela)
export async function getHistorialProducto(productoId: number, desde?: string, hasta?: string) {
  const ps = new URLSearchParams();
  if (desde) ps.set('desde', desde);
  if (hasta) ps.set('hasta', hasta);
  const qs = ps.toString() ? `?${ps.toString()}` : '';
  return apiFetch(`/inventario/historial/${productoId}${qs}`);
}

// Historial de movimientos de inventario (kardex).
// Filtros: producto_id, tipo ('entrada'|'salida'), limit (default 200).
export async function getInventarioMovimientos(opts: { producto_id?: number; tipo?: 'entrada' | 'salida'; limit?: number } = {}) {
  const ps = new URLSearchParams();
  if (opts.producto_id != null) ps.set('producto_id', String(opts.producto_id));
  if (opts.tipo) ps.set('tipo', opts.tipo);
  if (opts.limit) ps.set('limit', String(opts.limit));
  const qs = ps.toString() ? `?${ps.toString()}` : '';
  return apiFetch(`/inventario/movimientos${qs}`);
}

// Obtener detalle extendido de una orden de producción (incluye componentes).
// Intenta llamar al endpoint /ordenes-produccion/detailed?id=123 que algunos backends exponen.
export async function getOrdenProduccionDetailed(id: number) {
  try {
    const res = await apiFetch(`/ordenes-produccion/detailed?id=${encodeURIComponent(String(id))}`);
    // El backend puede devolver un array de todas las órdenes en vez de filtrar por id.
    // Si es un array, buscamos la orden específica dentro del array.
    if (Array.isArray(res)) {
      const found = res.find((item: any) => {
        const orderId = Number(item?.orden?.id ?? item?.id ?? 0);
        return orderId === Number(id);
      });
      if (found) {
        // Normalizar al formato esperado { orden: {...}, componentes: [...] }
        return { orden: found?.orden ?? found, componentes: found?.componentes || [] };
      }
      // Si no encontramos la orden en el array, hacer fallback al endpoint simple
      throw new Error('Orden no encontrada en array');
    }
    return res;
  } catch (e) {
    // Fallback: intentar el endpoint simple y devolver en formato compatible
    try {
      const ord = await apiFetch(`/ordenes-produccion/${id}`);
      // Estimar formato detailed como { orden: ord, componentes: [] }
      return { orden: ord, componentes: ord?.componentes || [] };
    } catch (e2) {
      throw e;
    }
  }
}

// Completar (marcar como completada) una orden de producción.
// Intenta POST /ordenes-produccion/:id/completar y como fallback hace PUT /ordenes-produccion/:id con { estado: 'Completado' }.
export async function completarOrdenProduccion(id: number, almacen_venta_id?: number) {
  // Construir payload: preferir el almacen_venta_id pasado, si no intentar resolver uno automáticamente
  const payload: any = {};
  if (almacen_venta_id && Number.isFinite(Number(almacen_venta_id)) && Number(almacen_venta_id) > 0) {
    payload.almacen_venta_id = Number(almacen_venta_id);
  } else {
    try {
      const ares: any = await apiFetch('/almacenes');
      const list = Array.isArray(ares) ? ares : (ares?.data || []);
      // Buscar primer almacén que NO sea materia prima
      const venta = (list || []).find((a: any) => {
        if (!a) return false;
        if (a.es_materia_prima === true) return false;
        const tipo = String(a.tipo || '').toLowerCase();
        if (!tipo) return true; // si no tiene tipo, asumir válido
        return !tipo.includes('materia') && !tipo.includes('materiaprima');
      });
      if (venta && venta.id) payload.almacen_venta_id = Number(venta.id);
    } catch (e) {
      // noop: no pudimos resolver almacenes automáticamente
    }
  }

  if (!payload.almacen_venta_id || Number(payload.almacen_venta_id) <= 0) {
    // No intentar completar sin un almacén destino válido — el endpoint requiere este campo.
    throw new Error('almacen_venta_id requerido e inválido');
  }

  try {
    return await apiFetch(`/ordenes-produccion/${id}/completar`, { method: 'POST', body: JSON.stringify(payload) });
  } catch (e: any) {
    // Si el error es 400 (Bad Request, p. ej. materia prima insuficiente), no tiene sentido intentar el fallback
    if (e?.status === 400) throw e;

    // fallback: intentar actualizar el estado (no realiza movimientos de inventario en general)
    try {
      return await apiFetch(`/ordenes-produccion/${id}`, { method: 'PUT', body: JSON.stringify({ estado: 'Completado' }) });
    } catch (e2) {
      // rethrow original error para que el caller vea detalle
      throw e;
    }
  }
}

// Bancos
export async function getBancos() {
  return apiFetch("/bancos");
}
export async function getBanco(id: number) {
  return apiFetch(`/bancos/${id}`);
}
export async function createBanco(data: any) {
  return apiFetch("/bancos", { method: "POST", body: JSON.stringify(data) });
}
export async function updateBanco(id: number, data: any) {
  return apiFetch(`/bancos/${id}`, { method: 'PUT', body: JSON.stringify(data) });
}

export async function deleteBanco(id: number) {
  return apiFetch(`/bancos/${id}`, { method: 'DELETE' });
}

// Formas de pago
export async function getFormasPago() {
  return apiFetch("/formas-pago");
}
export async function createFormaPago(data: any) {
  return apiFetch("/formas-pago", { method: "POST", body: JSON.stringify(data) });
}

// Categorías (CRUD)
export async function getCategorias(opts: { include_out_of_stock?: boolean } = {}) {
  const params = new URLSearchParams();
  if (opts.include_out_of_stock) params.set('include_out_of_stock', 'true');
  const qs = params.toString() ? `?${params.toString()}` : '';
  return apiFetch(`/categorias${qs}`);
}

export async function getProductosCatalogo(params: { page?: number; per_page?: number; q?: string; categoria_id?: number; marca_id?: number; in_stock?: boolean; sort?: string } = {}) {
  const ps = new URLSearchParams();
  if (params.page) ps.set('page', String(params.page));
  if (params.per_page) ps.set('per_page', String(params.per_page));
  if (params.q) ps.set('q', String(params.q));
  if (params.categoria_id) ps.set('categoria_id', String(params.categoria_id));
  if (params.marca_id) ps.set('marca_id', String(params.marca_id));
  if (params.in_stock !== undefined) ps.set('in_stock', String(params.in_stock));
  if (params.sort) ps.set('sort', params.sort);
  const qs = ps.toString() ? `?${ps.toString()}` : '';
  const res = await apiFetch(`/productos/catalogo${qs}`);
  // Normalizar: si backend devuelve { data: [...], page, per_page, total }
  try {
    if (res && typeof res === 'object') {
      if (Array.isArray(res.data)) return { items: res.data, meta: { page: res.page ?? params.page ?? 1, per_page: res.per_page ?? params.per_page ?? 24, total: res.total ?? res.meta?.total ?? null } };
      if (Array.isArray(res.items)) return { items: res.items, meta: { page: res.page ?? params.page ?? 1, per_page: res.per_page ?? params.per_page ?? 24, total: res.total ?? res.meta?.total ?? null } };
    }
  } catch (e) { /* ignore normalization errors */ }
  // Fallbacks: si es array devuelve items directamente
  if (Array.isArray(res)) return { items: res, meta: { page: params.page ?? 1, per_page: params.per_page ?? res.length, total: res.length } };
  return res;
}

/**
 * Obtener productos filtrados por categoría con paginación: GET /api/productos?categoria_id=X&in_stock=true&page=... 
 */
export async function getProductosByCategoria(categoria_id: number, opts: { in_stock?: boolean; page?: number; per_page?: number } = {}) {
  const ps = new URLSearchParams();
  if (categoria_id) ps.set('categoria_id', String(categoria_id));
  if (opts.in_stock !== undefined) ps.set('in_stock', String(opts.in_stock));
  if (opts.page) ps.set('page', String(opts.page));
  if (opts.per_page) ps.set('per_page', String(opts.per_page));
  const qs = ps.toString() ? `?${ps.toString()}` : '';
  return apiFetch(`/productos${qs}`);
}
export async function getCategoria(id: number) {
  return apiFetch(`/categorias/${id}`);
}

export async function createCategoria(data: { nombre: string; descripcion?: string }) {
  return apiFetch('/categorias', { method: 'POST', body: JSON.stringify(data) });
}

export async function updateCategoria(id: number, data: { nombre?: string; descripcion?: string }) {
  return apiFetch(`/categorias/${id}`, { method: 'PUT', body: JSON.stringify(data) });
}

export async function deleteCategoria(id: number) {
  return apiFetch(`/categorias/${id}`, { method: 'DELETE' });
}

// Marcas (CRUD)
export async function getMarcas() {
  return apiFetch('/marcas');
}

export async function getMarca(id: number) {
  return apiFetch(`/marcas/${id}`);
}

export async function createMarca(data: { nombre: string; descripcion?: string | null }) {
  return apiFetch('/marcas', { method: 'POST', body: JSON.stringify(data) });
}

export async function updateMarca(id: number, data: { nombre: string; descripcion?: string | null }) {
  return apiFetch(`/marcas/${id}`, { method: 'PUT', body: JSON.stringify(data) });
}

export async function deleteMarca(id: number) {
  return apiFetch(`/marcas/${id}`, { method: 'DELETE' });
}


// Cliente-Bancos
export async function getClienteBancos() {
  return apiFetch("/cliente-bancos");
}
export async function createClienteBanco(data: any) {
  return apiFetch("/cliente-bancos", { method: "POST", body: JSON.stringify(data) });
}

// Pagos
// Con `pedidos`, solo los pagos de esos pedidos (la lista de Pedidos); sin él, todos.
export async function getPagos(pedidos?: number[]) {
  if (pedidos) return apiFetch(`/pagos?pedidos=${pedidos.join(',')}`);
  return apiFetch("/pagos");
}

// Finanzas → Pagos: pagos de un período (días AAAA-MM-DD en hora de Venezuela), opcionalmente de un banco
// Cashea (2026-12-12): pago con Cashea en un pedido y "Por cobrar a Cashea" en Finanzas → Pagos
// Un solo envío, como el pago normal: el servidor produce, guarda los dos pagos y completa el pedido
// (si recargan la página a mitad, él sigue hasta terminar).
export async function pagarPedidoConCashea(pedidoId: number, almacen_venta_id: number, datos: any) {
  return apiFetch(`/pedidos-venta/${pedidoId}/completar-con-cashea`, {
    method: 'POST',
    body: JSON.stringify({ almacen_venta_id, cashea: datos }),
  });
}
// Cobrar primero (2026-12-21): Registrar pago solo guarda el pago con Cashea; se produce y completa después
export async function guardarPagoCasheaPedido(pedidoId: number, datos: any) {
  return apiFetch(`/pedidos-venta/${pedidoId}/pago-cashea`, { method: 'POST', body: JSON.stringify(datos) });
}
// Pago único o varios: solo guarda el pago, sin completar el pedido
export async function guardarPagoPedido(pedidoId: number, pago: any) {
  return apiFetch(`/pedidos-venta/${pedidoId}/pagos`, { method: 'POST', body: JSON.stringify({ pago }) });
}
export async function getCasheaPorCobrar() {
  return apiFetch('/pagos/cashea');
}
export async function registrarDepositoCashea(datos: any) {
  return apiFetch('/pagos/cashea/depositos', { method: 'POST', body: JSON.stringify(datos) });
}
export async function deshacerDepositoCashea(id: number) {
  return apiFetch(`/pagos/cashea/depositos/${id}`, { method: 'DELETE' });
}
// Corregir un pago ya anotado (permiso "Corregir pagos"; se guarda el motivo y cómo estaba)
export async function corregirPago(pagoId: number, datos: { banco_id?: number; forma_pago_id?: number; monto?: number; referencia?: string; dia?: string; motivo: string }) {
  return apiFetch(`/pagos/${pagoId}/corregir`, { method: 'PUT', body: JSON.stringify(datos) });
}
export async function getCorreccionesDePedido(pedidoId: number) {
  return apiFetch(`/pagos/correcciones/pedido/${pedidoId}`);
}

export async function getCasheaDePedido(pedidoId: number) {
  return apiFetch(`/pagos/cashea/pedido/${pedidoId}`);
}

export async function getPagosLista(desde: string, hasta: string, bancoId?: number | null) {
  const ps = new URLSearchParams({ desde, hasta });
  if (bancoId) ps.set('banco_id', String(bancoId));
  return apiFetch(`/pagos/lista?${ps.toString()}`);
}

export async function getVentasPorMetodoMoneda(fechaInicio?: string, fechaFin?: string) {
  const params = new URLSearchParams();
  if (fechaInicio) params.set('fecha_inicio', fechaInicio);
  if (fechaFin) params.set('fecha_fin', fechaFin);
  const qs = params.toString() ? `?${params.toString()}` : '';
  return apiFetch(`/pagos/resumen-metodo-moneda${qs}`);
}

// Recompras: nuevos vs. recompras, por mes, y clientes agrupados por veces que compraron
export async function getClientesRecompra(fechaInicio?: string, fechaFin?: string) {
  const params = new URLSearchParams();
  if (fechaInicio) params.set('fecha_inicio', fechaInicio);
  if (fechaFin) params.set('fecha_fin', fechaFin);
  const qs = params.toString() ? `?${params.toString()}` : '';
  return apiFetch(`/pedidos-venta/clientes-recompra${qs}`);
}

// Ranking de fragancias: todas las fragancias con frascos vendidos y esencia gastada en el periodo
// (fechas AAAA-MM-DD, opcionales; sin fechas = desde siempre)
export async function getRankingFragancias(fechaInicio?: string, fechaFin?: string) {
  const params = new URLSearchParams();
  if (fechaInicio) params.set('fecha_inicio', fechaInicio);
  if (fechaFin) params.set('fecha_fin', fechaFin);
  const qs = params.toString() ? `?${params.toString()}` : '';
  return apiFetch(`/pedidos-venta/ranking-fragancias${qs}`);
}

// Rentabilidad del periodo: ventas, costos y ganancia, total y por tamaño (fechas AAAA-MM-DD)
export async function getRentabilidad(fechaInicio?: string, fechaFin?: string) {
  const params = new URLSearchParams();
  if (fechaInicio) params.set('fecha_inicio', fechaInicio);
  if (fechaFin) params.set('fecha_fin', fechaFin);
  const qs = params.toString() ? `?${params.toString()}` : '';
  return apiFetch(`/pedidos-venta/rentabilidad${qs}`);
}

// Reporte "Cómo vamos": periodo A contra periodo B y evolución mes a mes (fechas AAAA-MM-DD)
export async function getReporteComparativo(opts: { aInicio: string; aFin: string; bInicio: string; bFin: string; evInicio?: string; evFin?: string }) {
  const params = new URLSearchParams({ a_inicio: opts.aInicio, a_fin: opts.aFin, b_inicio: opts.bInicio, b_fin: opts.bFin });
  if (opts.evInicio && opts.evFin) { params.set('ev_inicio', opts.evInicio); params.set('ev_fin', opts.evFin); }
  return apiFetch(`/pedidos-venta/reporte-comparativo?${params.toString()}`);
}

export async function getClientesGrupo(opts: { grupo: string; page?: number; pageSize?: number; orden?: 'monto' | 'compras' | 'reciente'; q?: string; fechaInicio?: string; fechaFin?: string; inactividad?: 'todos' | 'hasta60' | '60-90' | '90+' }) {
  const params = new URLSearchParams({
    grupo: opts.grupo,
    page: String(opts.page || 1),
    page_size: String(opts.pageSize || 20),
    orden: opts.orden || 'monto',
  });
  if (opts.q) params.set('q', opts.q);
  if (opts.fechaInicio) params.set('fecha_inicio', opts.fechaInicio);
  if (opts.fechaFin) params.set('fecha_fin', opts.fechaFin);
  if (opts.inactividad && opts.inactividad !== 'todos') params.set('inactividad', opts.inactividad);
  return apiFetch(`/pedidos-venta/clientes-grupo?${params.toString()}`);
}

export async function getClientesTopResumen(limit = 10, pedidosLimit = 5, fechaInicio?: string, fechaFin?: string, orden: 'monto' | 'pedidos' = 'monto') {
  const params = new URLSearchParams({ limit: String(limit), pedidos_limit: String(pedidosLimit), orden });
  if (fechaInicio) params.set('fecha_inicio', fechaInicio);
  if (fechaFin) params.set('fecha_fin', fechaFin);
  return apiFetch(`/pedidos-venta/clientes-top-resumen?${params.toString()}`);
}

// Cupones y colaboradores
export async function getCupones() {
  return apiFetch('/cupones');
}

export async function createCupon(data: any) {
  return apiFetch('/cupones', { method: 'POST', body: JSON.stringify(data) });
}

export async function updateCupon(id: number, data: any) {
  return apiFetch(`/cupones/${id}`, { method: 'PUT', body: JSON.stringify(data) });
}

export async function setCuponActivo(id: number, activo: boolean) {
  return apiFetch(`/cupones/${id}/estado`, { method: 'PATCH', body: JSON.stringify({ activo }) });
}

export async function getUsosCupon(id: number) {
  return apiFetch(`/cupones/${id}/usos`);
}

export async function getColaboradores() {
  return apiFetch('/cupones/colaboradores');
}

export async function getUsuariosInfluencer() {
  return apiFetch('/cupones/usuarios-influencer');
}

export async function getInfluencerDashboard(fechaInicio?: string, fechaFin?: string) {
  const params = new URLSearchParams();
  if (fechaInicio) params.set('fecha_inicio', fechaInicio);
  if (fechaFin) params.set('fecha_fin', fechaFin);
  const query = params.toString();
  return apiFetch(`/cupones/influencer/dashboard${query ? `?${query}` : ''}`);
}

export async function createColaborador(data: any) {
  return apiFetch('/cupones/colaboradores', { method: 'POST', body: JSON.stringify(data) });
}

export async function updateColaborador(id: number, data: any) {
  return apiFetch(`/cupones/colaboradores/${id}`, { method: 'PUT', body: JSON.stringify(data) });
}

export async function setColaboradorActivo(id: number, activo: boolean) {
  return apiFetch(`/cupones/colaboradores/${id}/estado`, { method: 'PATCH', body: JSON.stringify({ activo }) });
}

// Sin fechas, el backend sugiere el período: desde el día siguiente al último pago hasta hoy.
export async function getInfluencerCommissionPayments(colaboradorId: number, periodo?: { fecha_desde: string; fecha_hasta: string }) {
  const query = periodo
    ? `?fecha_desde=${encodeURIComponent(periodo.fecha_desde)}&fecha_hasta=${encodeURIComponent(periodo.fecha_hasta)}`
    : '';
  return apiFetch(`/cupones/colaboradores/${colaboradorId}/comisiones-pagos${query}`);
}

export async function createInfluencerCommissionPayment(colaboradorId: number, data: { fecha_desde: string; fecha_hasta: string; referencia: string; comprobante_key: string; observaciones?: string }) {
  return apiFetch(`/cupones/colaboradores/${colaboradorId}/comisiones-pagos`, { method: 'POST', body: JSON.stringify(data) });
}

// Validación pública de cupón (carrito del sitio público, sin autenticación)
export async function validarCuponPublic(codigo: string) {
  const clean = String(codigo || '').trim();
  if (!clean) throw new Error('Ingresa el código del cupón');

  const res = await fetch(`${API_URL}/cupones/validar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ codigo: clean }),
  });

  let body: any = {};
  try {
    body = await res.json();
  } catch (e) {
    body = {};
  }

  if (!res.ok) {
    const err = new Error(body?.error || 'Cupón inválido');
    (err as any).status = res.status;
    throw err;
  }
  return body;
}

// Obtener pagos por pedido: GET /api/pedidos-venta/:id/pagos
export async function getPagosByPedido(id: number) {
  try {
    return await apiFetch(`/pedidos-venta/${id}/pagos`);
  } catch (e) {
    // Fallback: si no existe el endpoint dedicado, obtener /pagos y filtrar localmente
    try {
      const all = await getPagos();
      const list = Array.isArray(all) ? all : (all?.data || []);
      return list.filter((p: any) => Number(p.pedido_venta_id) === Number(id));
    } catch (err) {
      throw e; // rethrow original error if fallback también falla
    }
  }
}
export async function createPago(data: any) {
  return apiFetch("/pagos", { method: "POST", body: JSON.stringify(data) });
}
// Pedidos de venta
export async function createPedidoVenta(data: any) {
  // Preparar payload: si el frontend envía tasa_cambio_monto la validamos y normalizamos.
  // Si el campo no está presente, lo dejamos ausente para que el backend lo almacene como NULL si corresponde.
  const payload = { ...data };
  if (payload.tasa_cambio_monto === undefined || payload.tasa_cambio_monto === null || payload.tasa_cambio_monto === '') {
    // No hacer nada: permitir que el backend registre NULL o aplique su propia política.
  } else {
    // normalizar a número cuando sea posible y validar > 0
    const n = typeof payload.tasa_cambio_monto === 'number' ? payload.tasa_cambio_monto : Number(String(payload.tasa_cambio_monto).replace(',', '.'));
    if (!Number.isFinite(n) || n <= 0) {
      // Rechazar en cliente para que el formulario muestre error antes de enviar
      throw new Error('tasa_cambio_monto inválida');
    }
    payload.tasa_cambio_monto = n;
  }
  // Mapear `productos` a `lineas` para cumplir esquema backend si es necesario
  try {
    if (payload.productos && !payload.lineas) {
      payload.lineas = (payload.productos || []).map((p: any) => {
        const cantidad = Number(p.cantidad ?? p.qty ?? 0);
        const precio_unitario = p.precio_unitario ?? p.precio_venta ?? p.precio ?? p.price ?? null;
        const precio_venta = p.precio_venta ?? p.precio_unitario ?? precio_unitario ?? null;
        const nombre_producto = p.nombre_producto ?? p.producto_nombre ?? p.name ?? (p.product && p.product.name) ?? null;
        const subtotal = p.subtotal ?? (precio_venta ? Number(precio_venta) * cantidad : (precio_unitario ? Number(precio_unitario) * cantidad : null));
        const linea: any = {
          producto_id: p.producto_id ?? p.productId ?? p.id,
          cantidad,
          precio_unitario: precio_unitario !== null ? Number(precio_unitario) : undefined,
          precio_venta: precio_venta !== null ? Number(precio_venta) : undefined,
          nombre_producto: nombre_producto ?? undefined,
          subtotal: subtotal !== null ? Number(subtotal) : undefined,
        };
        if (p.costo !== undefined && p.costo !== null) linea.costo = Number(p.costo);
        // incluir referencia de fórmula/tamaño por línea si la proporcionó el frontend
        if (p.formula_id !== undefined && p.formula_id !== null) {
          const fid = Number(p.formula_id);
          if (Number.isFinite(fid)) linea.formula_id = fid;
        }
        if (p.formula_nombre !== undefined && p.formula_nombre !== null) linea.formula_nombre = String(p.formula_nombre);
        // legacy: aceptar tamano_id / tamano_nombre también
        if (p.tamano_id !== undefined && p.tamano_id !== null) {
          const tid = Number(p.tamano_id);
          if (Number.isFinite(tid)) linea.tamano_id = tid;
        }
        if (p.tamano_nombre !== undefined && p.tamano_nombre !== null) linea.tamano_nombre = String(p.tamano_nombre);
        if (p.precio_convertido !== undefined) linea.precio_convertido = Number(p.precio_convertido);
        if (p.subtotal_convertido !== undefined) linea.subtotal_convertido = Number(p.subtotal_convertido);
        return linea;
      });
      delete payload.productos;
    }
  } catch (e) {
    // ignore mapping errors
  }

  // Validación mínima: debe existir al menos una línea con producto_id y cantidad > 0
  const lines = payload.lineas || [];
  if (!Array.isArray(lines) || lines.length === 0) {
    throw new Error('productos requeridos');
  }
  for (const ln of lines) {
    const pid = ln.producto_id ?? ln.productId ?? ln.id;
    const qty = Number(ln.cantidad ?? 0);
    if (!pid || !Number.isFinite(Number(pid)) || qty <= 0) {
      throw new Error('productos inválidos');
    }
  }

  return apiFetch(`/pedidos-venta`, { method: "POST", body: JSON.stringify(payload) });
}

// Tasas de cambio
export async function getTasasCambio(query: { simbolo?: string; page?: number; limit?: number } = {}) {
  const params = new URLSearchParams();
  if (query.simbolo) params.set('simbolo', query.simbolo);
  if (query.page) params.set('page', String(query.page));
  if (query.limit) params.set('limit', String(query.limit));
  const qs = params.toString() ? `?${params.toString()}` : '';
  return apiFetch(`/tasas-cambio${qs}`);
}

// Obtener una tasa por símbolo (frontend helper). Devuelve la primera coincidencia o null.
export async function getTasaBySimbolo(simbolo: string) {
  try {
    if (!simbolo) return null;
    const res = await getTasasCambio({ simbolo });
    const list = Array.isArray(res) ? res : (res?.data || []);
    if (!list || list.length === 0) return null;
    const t = list[0];
    const monto = typeof t.monto === 'number' ? t.monto : (t.monto ? Number(String(t.monto).replace(',', '.')) : null);
    return { ...t, monto };
  } catch (e) {
    return null;
  }
}

export async function getTasaCambio(id: number) {
  return apiFetch(`/tasas-cambio/${id}`);
}

// Devuelve la tasa marcada como activa (si existe). Parsea monto a number cuando es posible.
export async function getTasaActiva() {
  // Preferir un endpoint público específico si existe (p. ej. GET /tasas-cambio/activa)
  try {
    const publicUrl = `${API_URL}/tasas-cambio/activa`;
    const resp = await fetch(publicUrl, { method: 'GET', headers: { 'Content-Type': 'application/json' } });
    if (resp.ok) {
      const body = await resp.json();
      // Si el endpoint devuelve { active: null, message: ... } no hay tasa activa.
      // Si hay, el backend devuelve la tasa directamente ({ id, monto, simbolo, ... }).
      if (!body || body.active === null) return null;
      const activa = body.active || body;
      const monto = typeof activa.monto === 'number' ? activa.monto : (activa.monto ? Number(String(activa.monto).replace(',', '.')) : null);
      return monto != null && Number.isFinite(monto) && monto > 0 ? { ...activa, monto } : null;
    }
  } catch (e) {
    // silent, fallback abajo
  }

  // Fallback: consultar listado filtrando activo si no existe el endpoint público
  try {
    const url = `${API_URL}/tasas-cambio?activo=true`;
    const res = await fetch(url, { method: 'GET', headers: { 'Content-Type': 'application/json' } });
    if (!res.ok) return null;
    const data = await res.json();
    const list = Array.isArray(data) ? data : (data?.data || []);
    const activa = list.find((t: any) => t.activo === true || String(t.activo) === 'true');
    if (!activa) return null;
    const monto = typeof activa.monto === 'number' ? activa.monto : (activa.monto ? Number(String(activa.monto).replace(',', '.')) : null);
    return { ...activa, monto: monto };
  } catch (e) {
    return null;
  }
}

// Helper público directo para obtener sólo la entidad activa desde backend si expone /tasas-cambio/activa
export async function getTasaActivaPublic() {
  try {
    const url = `${API_URL}/tasas-cambio/activa`;
    const res = await fetch(url, { method: 'GET', headers: { 'Content-Type': 'application/json' } });
    if (!res.ok) return null;
    const body = await res.json();
    if (!body) return null;
    // si devuelve { active: null, message: ... }
    if (body.active === null) return null;
    const activa = body.active || body;
    const monto = typeof activa.monto === 'number' ? activa.monto : (activa.monto ? Number(String(activa.monto).replace(',', '.')) : null);
    return { ...activa, monto };
  } catch (e) {
    return null;
  }
}

// Cached public tasa activa to avoid multiple requests from product cards
let _cachedTasaActiva: { value: any | null; expires: number } | null = null;
export async function getCachedTasaActiva(ttl = 60000) {
  const now = Date.now();
  if (_cachedTasaActiva && _cachedTasaActiva.expires > now) return _cachedTasaActiva.value;
  try {
    const val = await getTasaActivaPublic();
    _cachedTasaActiva = { value: val, expires: now + ttl };
    return val;
  } catch (e) {
    _cachedTasaActiva = { value: null, expires: now + ttl };
    return null;
  }
}

type TasaCambioSaveResponse = { pedidos_actualizados_tasa?: number };

export async function createTasaCambio(
  data: { monto: number | string; simbolo: string; descripcion?: string; activo?: boolean }
): Promise<TasaCambioSaveResponse> {
  return apiFetch(`/tasas-cambio`, { method: 'POST', body: JSON.stringify(data) });
}

export async function updateTasaCambio(
  id: number,
  data: { monto?: number | string; simbolo?: string; descripcion?: string; activo?: boolean }
): Promise<TasaCambioSaveResponse> {
  return apiFetch(`/tasas-cambio/${id}`, { method: 'PUT', body: JSON.stringify(data) });
}

export async function deleteTasaCambio(id: number) {
  return apiFetch(`/tasas-cambio/${id}`, { method: 'DELETE' });
}

// Completar (despachar) un pedido de venta: POST /api/pedidos-venta/:id/completar
// Acepta opcionalmente { pago, ajustes } en el body para registrar pago y/o ajustes en el mismo paso
export async function completarPedidoVenta(
  id: number,
  payload?: { pago?: any; ajustes?: any } | any
) {
  let body: any = undefined;
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const hasPago = Object.prototype.hasOwnProperty.call(payload, 'pago');
    const hasAjustes = Object.prototype.hasOwnProperty.call(payload, 'ajustes');
    if (hasPago || hasAjustes) {
      const data: any = {};
      if (hasPago) data.pago = payload.pago;
      if (hasAjustes) data.ajustes = payload.ajustes;
      if (Object.keys(data).length > 0) body = data;
    } else if (payload) {
      body = { pago: payload };
    }
  } else if (payload) {
    body = { pago: payload };
  }

  try {
    console.debug('api.completarPedidoVenta.request', { id, body });
  } catch (e) {
    // noop
  }

  return apiFetch(`/pedidos-venta/${id}/completar`, {
    method: 'POST',
    body: body ? JSON.stringify(body) : undefined,
  });
}

// Finalizar pedido (alias explícito): POST /api/pedidos-venta/:id/finalizar
// Funcionalmente equivalente a /completar y acepta el mismo body opcional { pago: {...} }
export async function finalizarPedidoVenta(
  id: number,
  payload?: { pago?: any; ajustes?: any } | any
) {
  let body: any = undefined;
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const hasPago = Object.prototype.hasOwnProperty.call(payload, 'pago');
    const hasAjustes = Object.prototype.hasOwnProperty.call(payload, 'ajustes');
    if (hasPago || hasAjustes) {
      const data: any = {};
      if (hasPago) data.pago = payload.pago;
      if (hasAjustes) data.ajustes = payload.ajustes;
      if (Object.keys(data).length > 0) body = data;
    } else if (payload) {
      body = { pago: payload };
    }
  } else if (payload) {
    body = { pago: payload };
  }

  return apiFetch(`/pedidos-venta/${id}/finalizar`, {
    method: 'POST',
    body: body ? JSON.stringify(body) : undefined,
  });
}

// Cambiar estado de pedido: PUT /api/pedidos-venta/:id/status
// Permite enviar { estado: "Completado", pago: { ... } } para completar y registrar pago
export async function updatePedidoStatus(id: number, data: { estado: string; pago?: any }) {
  return apiFetch(`/pedidos-venta/${id}/status`, { method: 'PUT', body: JSON.stringify(data) });
}

export async function updatePedidoAjustes(id: number, ajustes: any[]) {
  const payload = { ajustes: Array.isArray(ajustes) ? ajustes : [] };
  return apiFetch(`/pedidos-venta/${id}/ajustes`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function applyCouponToPedido(id: number, codigo: string) {
  return apiFetch(`/pedidos-venta/${id}/cupon`, {
    method: 'PUT',
    body: JSON.stringify({ codigo }),
  });
}

export async function removeCouponFromPedido(id: number) {
  return apiFetch(`/pedidos-venta/${id}/cupon`, { method: 'DELETE' });
}

/**
 * Completar pedido de forma atómica (optimizado)
 * Endpoint: POST /api/pedidos-venta/:id/completar-todo-atomico
 * 
 * Este endpoint ejecuta todas las operaciones en una sola transacción:
 * - Completa todas las órdenes de producción del pedido
 * - Registra el pago
 * - Marca el pedido como completado
 * 
 * Tiempo esperado: 500ms-2s (vs. 8-15s del proceso legacy)
 * 
 * @param id - ID del pedido
 * @param almacen_venta_id - ID del almacén de venta
 * @param pago - Datos del pago a registrar
 * @returns Respuesta del servidor con pedido, órdenes completadas y pago
 */
export async function completarPedidoAtomico(
  id: number,
  almacen_venta_id: number,
  pagoOrOptions?: {
    pago?: {
      forma_pago_id: number;
      banco_id: number;
      monto: number;
      referencia?: string;
      fecha_transaccion?: string;
      tasa?: number;
      tasa_simbolo?: string;
      tasa_monto?: number;
      moneda?: string;
      equivalencia?: number;
    };
    ajustes?: any;
  } | {
    forma_pago_id: number;
    banco_id: number;
    monto: number;
    referencia?: string;
    fecha_transaccion?: string;
    tasa?: number;
    tasa_simbolo?: string;
    tasa_monto?: number;
    moneda?: string;
    equivalencia?: number;
  }
) {
  const startTime = Date.now();

  try {
    console.log('🚀 [ATOMICO] Iniciando completar pedido atomico:', id);

    let pago: any = null;
    let ajustes: any = undefined;
    if (pagoOrOptions && typeof pagoOrOptions === 'object' && !Array.isArray(pagoOrOptions)) {
      const hasPago = Object.prototype.hasOwnProperty.call(pagoOrOptions, 'pago');
      const hasAjustes = Object.prototype.hasOwnProperty.call(pagoOrOptions, 'ajustes');
      if (hasPago || hasAjustes) {
        // Ya se revisó arriba que trae `pago` y/o `ajustes` (TypeScript no lo deduce de hasOwnProperty)
        const opciones = pagoOrOptions as { pago?: any; ajustes?: any };
        if (hasPago) pago = opciones.pago;
        if (hasAjustes) ajustes = opciones.ajustes;
      } else {
        pago = pagoOrOptions;
      }
    } else if (pagoOrOptions) {
      pago = pagoOrOptions;
    }

    const payload: any = {
      almacen_venta_id,
    };

    if (pago) {
      payload.pago = {
        ...pago,
        fecha_transaccion: pago.fecha_transaccion || new Date().toISOString(),
      };
    }
    if (ajustes !== undefined) {
      payload.ajustes = ajustes;
    }

    const result = await apiFetch(`/pedidos-venta/${id}/completar-todo-atomico`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });

    const elapsedTime = Date.now() - startTime;
    console.log(`✅ [ATOMICO] Pedido completado en ${elapsedTime}ms`);

    return result;
  } catch (error: any) {
    const elapsedTime = Date.now() - startTime;
    console.error(`❌ [ATOMICO] Error después de ${elapsedTime}ms:`, error);
    throw error;
  }
}

// Cancelar un pedido de venta: POST /api/pedidos-venta/:id/cancelar
export async function cancelarPedidoVenta(id: number) {
  return apiFetch(`/pedidos-venta/${id}/cancelar`, { method: 'POST' });
}

// Activar de nuevo un pedido cancelado (vuelve a Pendiente): POST /api/pedidos-venta/:id/reactivar
export async function reactivarPedidoVenta(id: number) {
  return apiFetch(`/pedidos-venta/${id}/reactivar`, { method: 'POST' });
}

// Envío público de pedido (sin Authorization). Útil para checkout público que no requiere token.
export async function createPedidoVentaPublic(data: any) {
  const normalizePhoneForWhatsapp = (value: string) => {
    const digits = String(value || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.startsWith('58')) return digits;
    if (digits.length === 11 && digits.startsWith('0')) return `58${digits.slice(1)}`;
    if (digits.length === 10) return `58${digits}`;
    return digits;
  };

  const url = `${API_URL}/pedidos-venta`;
  // Asegurar que la tasa se envía; por defecto 1
  const payload = { ...data };
  // No imponer un valor por defecto aquí. Si el frontend no envía el campo, el backend deberá almacenar NULL.
  if (payload.tasa_cambio_monto === undefined || payload.tasa_cambio_monto === null || payload.tasa_cambio_monto === '') {
    // dejar tal cual (no añadir)
  } else {
    const n = typeof payload.tasa_cambio_monto === 'number' ? payload.tasa_cambio_monto : Number(String(payload.tasa_cambio_monto).replace(',', '.'));
    if (!Number.isFinite(n) || n <= 0) {
      throw new Error('tasa_cambio_monto inválida');
    }

    payload.tasa_cambio_monto = n;
  }

  // Mapear `productos` a `lineas` para el backend público si es necesario
  try {
    if (payload.productos && !payload.lineas) {
      // Si los objetos en `productos` ya contienen snapshots (precio_venta, subtotal, producto_nombre)
      // preservamos `productos` tal cual (solo normalizamos números). Solo mapeamos a `lineas`
      // cuando los items son minimalistas (sin campos snapshot).
      const prods = Array.isArray(payload.productos) ? payload.productos : [];
      const hasSnapshot = prods.some((p: any) => p.precio_venta !== undefined || p.subtotal !== undefined || p.producto_nombre !== undefined || p.nombre_producto !== undefined || p.costo !== undefined);
      if (hasSnapshot) {
        // normalizar campos numéricos dentro de productos para enviar exactamente la forma esperada
        payload.productos = prods.map((p: any) => ({
          ...p,
          producto_id: p.producto_id ?? p.productId ?? p.id,
          cantidad: Number(p.cantidad ?? p.qty ?? 0),
          precio_venta: p.precio_venta !== undefined ? Number(p.precio_venta) : undefined,
          costo: p.costo !== undefined ? Number(p.costo) : undefined,
          subtotal: p.subtotal !== undefined ? Number(p.subtotal) : undefined,
          // preservar información de tamaño si existe
          tamano_id: p.tamano_id !== undefined ? (Number.isFinite(Number(p.tamano_id)) ? Number(p.tamano_id) : undefined) : undefined,
          tamano_nombre: p.tamano_nombre !== undefined ? String(p.tamano_nombre) : undefined,
        }));
        // dejar `productos` intacto para que el backend reciba los snapshots
      } else {
        // items minimalistas -> mapear a lineas como antes
        payload.lineas = prods.map((p: any) => {
          const cantidad = Number(p.cantidad ?? p.qty ?? 0);
          const precio_unitario = p.precio_unitario ?? p.precio_venta ?? p.precio ?? p.price ?? null;
          const precio_venta = p.precio_venta ?? p.precio_unitario ?? precio_unitario ?? null;
          const nombre_producto = p.nombre_producto ?? p.producto_nombre ?? p.name ?? (p.product && p.product.name) ?? null;
          const subtotal = p.subtotal ?? (precio_venta ? Number(precio_venta) * cantidad : (precio_unitario ? Number(precio_unitario) * cantidad : null));
          const linea: any = {
            producto_id: p.producto_id ?? p.productId ?? p.id,
            cantidad,
            precio_unitario: precio_unitario !== null ? Number(precio_unitario) : undefined,
            precio_venta: precio_venta !== null ? Number(precio_venta) : undefined,
            nombre_producto: nombre_producto ?? undefined,
            subtotal: subtotal !== null ? Number(subtotal) : undefined,
          };
          if (p.costo !== undefined && p.costo !== null) linea.costo = Number(p.costo);
          if (p.tamano_id !== undefined && p.tamano_id !== null) {
            const tid = Number(p.tamano_id);
            if (Number.isFinite(tid)) linea.tamano_id = tid;
          }
          if (p.tamano_nombre !== undefined && p.tamano_nombre !== null) linea.tamano_nombre = String(p.tamano_nombre);
          // soportar formula_id/formula_nombre en productos con snapshot
          if (p.formula_id !== undefined && p.formula_id !== null) {
            const fid = Number(p.formula_id);
            if (Number.isFinite(fid)) linea.formula_id = fid;
          }
          if (p.formula_nombre !== undefined && p.formula_nombre !== null) linea.formula_nombre = String(p.formula_nombre);
          if (p.precio_convertido !== undefined) linea.precio_convertido = Number(p.precio_convertido);
          if (p.subtotal_convertido !== undefined) linea.subtotal_convertido = Number(p.subtotal_convertido);
          return linea;
        });
        delete payload.productos;
      }
    }
  } catch (e) {
    // ignore
  }

  // Validación mínima para público: debe existir al menos una línea con producto_id y cantidad > 0
  const linesPub = payload.lineas || [];
  if (!Array.isArray(linesPub) || linesPub.length === 0) {
    throw new Error('productos requeridos');
  }
  for (const ln of linesPub) {
    const pid = ln.producto_id ?? ln.productId ?? ln.id;
    const qty = Number(ln.cantidad ?? 0);
    if (!pid || !Number.isFinite(Number(pid)) || qty <= 0) {
      throw new Error('productos inválidos');
    }
  }

  // Validación previa: campos básicos requeridos por el frontend
  if (!payload.nombre_cliente || String(payload.nombre_cliente).trim() === '') {
    throw new Error('nombre_cliente requerido');
  }
  if (!payload.telefono || String(payload.telefono).trim() === '') {
    throw new Error('telefono requerido');
  }
  if (!payload.cedula || String(payload.cedula).trim() === '') throw new Error('cedula requerida');
  const lines = Array.isArray(payload.lineas) ? payload.lineas : [];
  if (lines.length === 0) throw new Error('lineas requeridas');

  // Construir payload final: por defecto minimalista, pero si el caller incluye `_preserve_productos: true`
  // se enviarán `productos` (snapshots) y `total` calculado cuando sea posible.
  const finalPayload: any = {};
  if (payload.cliente_id !== undefined && payload.cliente_id !== null && payload.cliente_id !== '') {
    finalPayload.cliente_id = Number(payload.cliente_id);
  }
  if (payload.nombre_cliente) finalPayload.nombre_cliente = String(payload.nombre_cliente).trim();
  if (payload.telefono) finalPayload.telefono = normalizePhoneForWhatsapp(payload.telefono);
  if (payload.cedula !== undefined) finalPayload.cedula = payload.cedula;
  if (payload.entrega !== undefined) finalPayload.entrega = payload.entrega;
  finalPayload.lineas = lines.map((l: any) => {
    const base: any = { producto_id: l.producto_id ?? l.productId ?? l.id, cantidad: Number(l.cantidad ?? 0) };
    if (l.precio_unitario !== undefined && l.precio_unitario !== null) base.precio_unitario = Number(l.precio_unitario);
    if (l.precio_venta !== undefined && l.precio_venta !== null) base.precio_venta = Number(l.precio_venta);
    if (l.costo !== undefined && l.costo !== null) base.costo = Number(l.costo);
    if (l.subtotal !== undefined && l.subtotal !== null) base.subtotal = Number(l.subtotal);
    // Incluir referencia a fórmula (preferida) o tamaño (legacy)
    if (l.formula_id !== undefined && l.formula_id !== null) {
      const fid = Number(l.formula_id);
      if (Number.isFinite(fid)) base.formula_id = fid;
    }
    if (l.formula_nombre !== undefined && l.formula_nombre !== null) base.formula_nombre = String(l.formula_nombre);
    if (l.tamano_id !== undefined && l.tamano_id !== null) {
      const tid = Number(l.tamano_id);
      if (Number.isFinite(tid)) base.tamano_id = tid;
    }
    if (l.tamano_nombre !== undefined && l.tamano_nombre !== null) base.tamano_nombre = String(l.tamano_nombre);
    return base;
  });
  if (payload.tasa_cambio_monto !== undefined) finalPayload.tasa_cambio_monto = payload.tasa_cambio_monto;
  // Cupón aplicado en el carrito: el backend valida el código y calcula el descuento
  if (payload.cupon_codigo !== undefined && payload.cupon_codigo !== null && String(payload.cupon_codigo).trim() !== '') {
    finalPayload.cupon_codigo = String(payload.cupon_codigo).trim().toUpperCase();
  }

  // Si el frontend solicita preservar snapshots (productos) y proporciona productos con snapshot data,
  // incluirlos y calcular total si es posible.
  if (payload._preserve_productos && Array.isArray(payload.productos) && payload.productos.length > 0) {
    // normalize numeric fields in productos
    finalPayload.productos = payload.productos.map((p: any) => ({
      id: p.id ?? undefined,
      pedido_venta_id: p.pedido_venta_id ?? undefined,
      producto_id: p.producto_id ?? p.productId ?? p.id,
      cantidad: Number(p.cantidad ?? 0),
      producto_nombre: p.producto_nombre ?? p.nombre_producto ?? p.producto_nombre ?? undefined,
      precio_venta: p.precio_venta !== undefined ? Number(p.precio_venta) : undefined,
      costo: p.costo !== undefined ? Number(p.costo) : undefined,
      image_url: p.image_url ?? p.imagen ?? p.image ?? undefined,
      subtotal: p.subtotal !== undefined ? Number(p.subtotal) : undefined,
      // preservar tamano en snapshot
      // Preferir fórmula (nuevo) y mantener tamano por compatibilidad
      formula_id: p.formula_id !== undefined ? (Number.isFinite(Number(p.formula_id)) ? Number(p.formula_id) : undefined) : undefined,
      formula_nombre: p.formula_nombre !== undefined ? String(p.formula_nombre) : undefined,
      tamano_id: p.tamano_id !== undefined ? (Number.isFinite(Number(p.tamano_id)) ? Number(p.tamano_id) : undefined) : undefined,
      tamano_nombre: p.tamano_nombre !== undefined ? String(p.tamano_nombre) : undefined,
    }));
    // calcular total si no fue provisto
    if (finalPayload.total === undefined) {
      const total = finalPayload.productos.reduce((s: number, pr: any) => s + (Number(pr.subtotal ?? 0)), 0);
      if (total > 0) finalPayload.total = total;
    }
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(finalPayload),
  });
  if (!res.ok) {
    const txt = await res.text();
    const err = new Error(txt || res.statusText);
    (err as any).status = res.status;
    if (res.status === 401) {
      try { localStorage.removeItem('jwt_token'); } catch (e) { }
      // Nota: no forzamos redirect aquí porque este endpoint es público (checkout)
      // La UI local debe manejar mostrar el error o permitir fallback.
    }
    throw err;
  }
  const body = await res.json();
  // Normalizar respuesta pública: si backend devuelve `productos` (con snapshots), generar `lineas`
  try {
    if (body && Array.isArray(body.productos) && (!Array.isArray(body.lineas) || body.lineas.length === 0)) {
      body.lineas = body.productos.map((p: any) => ({
        producto_id: p.producto_id ?? p.productoId ?? p.id,
        cantidad: Number(p.cantidad ?? 0),
        precio_venta: p.precio_venta !== undefined ? Number(p.precio_venta) : undefined,
        subtotal: p.subtotal !== undefined ? Number(p.subtotal) : undefined,
      }));
    }
    // Si no existe total, intentar sumarlo desde productos o lineas
    if (body && (body.total === undefined || body.total === null)) {
      let total = null as number | null;
      if (Array.isArray(body.productos) && body.productos.length > 0) {
        total = body.productos.reduce((s: number, p: any) => s + (Number(p.subtotal ?? 0)), 0);
      } else if (Array.isArray(body.lineas) && body.lineas.length > 0) {
        total = body.lineas.reduce((s: number, l: any) => s + (Number(l.subtotal ?? 0)), 0);
      }
      if (total !== null) body.total = total;
    }
  } catch (e) {
    // ignore normalization errors
  }
  return body;
}

export interface Sucursal {
  id: number;
  nombre: string;
  direccion: string;
  activa?: boolean;
}

export async function getSucursalesActivas(): Promise<Sucursal[]> {
  const response = await fetch(`${API_URL}/sucursales/activas`, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' },
  });
  if (!response.ok) throw new Error(await response.text());
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error('La respuesta de sucursales no es válida');
  return rows;
}

export async function getSucursales(): Promise<Sucursal[]> {
  return apiFetch('/sucursales');
}

export async function createSucursal(data: Pick<Sucursal, 'nombre' | 'direccion'>): Promise<Sucursal> {
  return apiFetch('/sucursales', { method: 'POST', body: JSON.stringify(data) });
}

export async function updateSucursal(id: number, data: Pick<Sucursal, 'nombre' | 'direccion'> & { activa: boolean }): Promise<Sucursal> {
  return apiFetch(`/sucursales/${id}`, { method: 'PUT', body: JSON.stringify(data) });
}

export async function deleteSucursal(id: number): Promise<{ success: boolean }> {
  return apiFetch(`/sucursales/${id}`, { method: 'DELETE' });
}
// src/integrations/api.ts

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3000/api";

// "Avísame cuando llegue" (tienda, sin sesión)
export async function crearAvisoLlegada(productoId: number, nombre: string, telefono: string) {
  const res = await fetch(`${API_URL}/avisos-llegada`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ producto_id: productoId, nombre, telefono }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || 'No pudimos guardar tu aviso. Inténtalo de nuevo.');
  return body;
}

// Panel: clientes esperando un perfume
export interface AvisoLlegada {
  id: number;
  producto_id: number;
  producto_nombre: string;
  image_url?: string | null;
  nombre: string;
  telefono: string;
  estado: 'esperando' | 'avisado' | 'descartado';
  creado_en: string;
  avisado_en: string | null;
  disponible: boolean;
}
export interface RankingAviso { producto_id: number; producto_nombre: string; esperando: number; desde: string; disponible: boolean }
export async function getAvisosLlegada(estado: 'esperando' | 'avisado' | 'descartado' = 'esperando'): Promise<{ avisos: AvisoLlegada[]; ranking: RankingAviso[] }> {
  return apiFetch(`/avisos-llegada?estado=${estado}`);
}
export async function setEstadoAvisoLlegada(id: number, estado: 'esperando' | 'avisado' | 'descartado') {
  return apiFetch(`/avisos-llegada/${id}`, { method: 'PATCH', body: JSON.stringify({ estado }) });
}

function getToken() {
  return localStorage.getItem("jwt_token");
}

async function apiFetch(endpoint: string, options: RequestInit = {}) {
  const token = getToken();
  const headers: HeadersInit = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {})
  };
  const res = await fetch(`${API_URL}${endpoint}`, {
    ...options,
    headers,
  });
  if (!res.ok) {
    const txt = await res.text();
    const err = new Error(txt || res.statusText);
    (err as any).status = res.status;
    if (res.status === 401) {
      try { localStorage.removeItem('jwt_token'); localStorage.removeItem('user_permissions'); } catch (e) { }
      // Si la 401 ocurre en el panel, redirigimos al login para re-autenticar.
      // En la tienda pública (inicio, categorías, nosotros, rastreo) NUNCA
      // mandamos al cliente al login: antes pasaba en /categoria/... al enviar el pedido.
      try {
        if (typeof window !== 'undefined') {
          const path = window.location.pathname || '/';
          const isTiendaPublica = path === '/'
            || path.startsWith('/categoria/')
            || path.startsWith('/perfume/')
            || path === '/perfumes-arabes'
            || path === '/perfumes-nicho'
            || path === '/perfumes-al-mayor'
            || path === '/set-toda-ocasion'
            || path === '/about'
            || path === '/comunidad'
            || path === '/terminos'
            || path === '/privacidad'
            || path === '/rastreo'
            || path === '/login';
          if (!isTiendaPublica) {
            // Reemplazar la entrada de navegación para evitar volver atrás
            window.location.replace('/login');
            // no continuar, lanzamos el error para que el caller también lo maneje
          } else {
            // eslint-disable-next-line no-console
            console.warn('apiFetch: 401 Unauthorized on public page - token cleared, no redirect');
          }
        }
      } catch (e) {
        // ignore navigation errors
      }
    }
    throw err;
  }
  return res.json();
}

export interface CintilloMensaje {
  id: number;
  texto: string;
  orden: number;
  activo: boolean;
}

export async function getMensajesCintilloActivos(): Promise<CintilloMensaje[]> {
  const response = await fetch(`${API_URL}/cintillo/activos`);
  if (!response.ok) throw new Error('No se pudieron cargar los mensajes del cintillo');
  return response.json();
}

export async function getMensajesCintillo(): Promise<CintilloMensaje[]> {
  return apiFetch('/cintillo');
}

export async function createMensajeCintillo(data: Pick<CintilloMensaje, 'texto' | 'orden' | 'activo'>) {
  return apiFetch('/cintillo', { method: 'POST', body: JSON.stringify(data) });
}

export async function updateMensajeCintillo(id: number, data: Pick<CintilloMensaje, 'texto' | 'orden' | 'activo'>) {
  return apiFetch(`/cintillo/${id}`, { method: 'PUT', body: JSON.stringify(data) });
}

export async function deleteMensajeCintillo(id: number) {
  return apiFetch(`/cintillo/${id}`, { method: 'DELETE' });
}

// Descuento al mayor: reglas editables en el panel
export interface NivelDescuentoMayor {
  desde: number;
  porcentaje: number;
}

export interface ConfigDescuentoMayor {
  activo: boolean;
  niveles: NivelDescuentoMayor[];
  tamanos_ml: number[];
  actualizado_en?: string | null;
}

export async function getDescuentoMayorPublic(): Promise<ConfigDescuentoMayor> {
  const response = await fetch(`${API_URL}/descuento-mayor/activo`);
  if (!response.ok) throw new Error('No se pudo cargar el descuento al mayor');
  return response.json();
}

// Nota, total y resumen (Gemini) de las reseñas de Google Maps (página Comunidad). null = sin datos.
export type ResumenGoogle = { texto: string; aviso: string; reportar: string | null };
export type ResenaGoogle = {
  autor: string;
  perfil: string | null;
  foto: string | null;
  estrellas: number;
  texto: string;
  hace: string;
  enlace: string | null;
  reportar: string | null;
};
export type ResenasGoogle = {
  nota: number | null;
  total: number;
  enlace: string | null;
  resumen: ResumenGoogle | null;
  // Hasta 5 reseñas que elige Google; puede faltar si el servidor es viejo
  resenas?: ResenaGoogle[];
};

export async function getResenasGoogle(): Promise<ResenasGoogle | null> {
  try {
    const response = await fetch(`${API_URL}/resenas-google`);
    if (!response.ok) return null;
    const datos = await response.json();
    if (!datos || typeof datos !== 'object') return null;
    return datos;
  } catch {
    return null;
  }
}

export async function getDescuentoMayorConfig(): Promise<ConfigDescuentoMayor> {
  return apiFetch('/descuento-mayor');
}

export async function saveDescuentoMayorConfig(data: ConfigDescuentoMayor): Promise<ConfigDescuentoMayor> {
  return apiFetch('/descuento-mayor', { method: 'PUT', body: JSON.stringify(data) });
}

// Quitar (aplicar=false) o volver a aplicar el descuento al mayor de un pedido, p. ej. pago con Cashea
// Corregir el método de entrega de un pedido (tienda / envío nacional / delivery). No cambia montos.
export interface EntregaPedidoInput {
  tipo: 'tienda' | 'envio_nacional' | 'delivery';
  sucursal_id?: number;
  estado?: string;
  ciudad?: string;
  transportista?: 'MRW' | 'ZOOM' | 'OTRA';
  transportista_otro?: string;
  agencia_codigo?: string;
  agencia_direccion?: string;
  ubicacion_link?: string;
}
export async function setEntregaPedido(pedidoId: number, data: EntregaPedidoInput): Promise<{ id: number; tipo_entrega: string; datos_entrega: any }> {
  return apiFetch(`/pedidos-venta/${pedidoId}/entrega`, { method: 'PUT', body: JSON.stringify(data) });
}

export async function setDescuentoMayorPedido(pedidoId: number, aplicar: boolean) {
  return apiFetch(`/pedidos-venta/${pedidoId}/descuento-mayor`, { method: 'PUT', body: JSON.stringify({ aplicar }) });
}

// Image upload to MinIO/S3
export async function uploadImage(file: File) {
  const formData = new FormData();
  formData.append('image', file);

  const token = getToken();
  const headers: HeadersInit = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_URL}/images/upload`, {
    method: 'POST',
    headers,
    body: formData,
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(errorText || 'Error al subir la imagen');
  }

  return res.json();
}

export { apiFetch, API_URL, getToken };

// ---------------------------------------------------------------------------
// Contabilidad (gastos y resultado del mes). Ver backend routes/contabilidad.js
// ---------------------------------------------------------------------------
const jsonBody = (data: unknown) => JSON.stringify(data ?? {});

export async function getContabilidadResumen(mes: string) {
  return apiFetch(`/contabilidad/resumen?mes=${encodeURIComponent(mes)}`);
}
export async function crearGastoContable(data: Record<string, unknown>) {
  return apiFetch('/contabilidad/gastos', { method: 'POST', body: jsonBody(data) });
}
export async function editarGastoContable(id: number, data: Record<string, unknown>) {
  return apiFetch(`/contabilidad/gastos/${id}`, { method: 'PUT', body: jsonBody(data) });
}
export async function borrarGastoContable(id: number) {
  return apiFetch(`/contabilidad/gastos/${id}`, { method: 'DELETE' });
}
/** Recuperar un gasto borrado (lo borrado queda guardado; solo Admin) */
export async function recuperarGastoContable(id: number) {
  return apiFetch(`/contabilidad/gastos/${id}/recuperar`, { method: 'POST' });
}
export async function getGastosMensualesLista() {
  return apiFetch('/contabilidad/mensuales');
}
export async function crearGastoMensual(data: Record<string, unknown>) {
  return apiFetch('/contabilidad/mensuales', { method: 'POST', body: jsonBody(data) });
}
export async function editarGastoMensual(id: number, data: Record<string, unknown>) {
  return apiFetch(`/contabilidad/mensuales/${id}`, { method: 'PUT', body: jsonBody(data) });
}
export async function quitarGastoMensual(id: number, desdeMes: string) {
  return apiFetch(`/contabilidad/mensuales/${id}?mes=${encodeURIComponent(desdeMes)}`, { method: 'DELETE' });
}
export async function getEmpleadosContables() {
  return apiFetch('/contabilidad/empleados');
}
export async function crearEmpleadoContable(data: Record<string, unknown>) {
  return apiFetch('/contabilidad/empleados', { method: 'POST', body: jsonBody(data) });
}
export async function editarEmpleadoContable(id: number, data: Record<string, unknown>) {
  return apiFetch(`/contabilidad/empleados/${id}`, { method: 'PUT', body: jsonBody(data) });
}
export async function pagarSueldoContable(data: Record<string, unknown>) {
  return apiFetch('/contabilidad/sueldos', { method: 'POST', body: jsonBody(data) });
}
export async function borrarSueldoContable(id: number) {
  return apiFetch(`/contabilidad/sueldos/${id}`, { method: 'DELETE' });
}
export async function crearIngresoContable(data: Record<string, unknown>) {
  return apiFetch('/contabilidad/ingresos', { method: 'POST', body: jsonBody(data) });
}
export async function editarIngresoContable(id: number, data: Record<string, unknown>) {
  return apiFetch(`/contabilidad/ingresos/${id}`, { method: 'PUT', body: jsonBody(data) });
}
export async function borrarIngresoContable(id: number) {
  return apiFetch(`/contabilidad/ingresos/${id}`, { method: 'DELETE' });
}
export async function getConfigContable() {
  return apiFetch('/contabilidad/config');
}
export async function guardarConfigContable(data: Record<string, unknown>) {
  return apiFetch('/contabilidad/config', { method: 'PUT', body: jsonBody(data) });
}
/** Costo por frasco: datos (tasa de pesos, precios, receta) y costo de cada tamaño. Solo Admin. */
export async function getCostosFrasco() {
  return apiFetch('/contabilidad/costos');
}
/** Guarda los datos y pone el costo en todas las presentaciones de cada tamaño. */
export async function guardarCostosFrasco(data: Record<string, unknown>) {
  return apiFetch('/contabilidad/costos', { method: 'PUT', body: jsonBody(data) });
}
/** Corrige si un recargo de un pedido cuenta como delivery (no suma) o no. No cambia el pedido. */
export async function corregirRecargoContable(id: number, delivery: boolean) {
  return apiFetch(`/contabilidad/recargos/${id}`, { method: 'PUT', body: JSON.stringify({ delivery }) });
}
/** Porcentaje que cobra Bancamiga por pago móvil, desde un día (lo anterior no cambia). */
export async function guardarComisionBanco(pct: number, desde: string) {
  return apiFetch('/contabilidad/comision-banco', { method: 'PUT', body: JSON.stringify({ pct, desde }) });
}
export async function cerrarMesContable(mes: string) {
  return apiFetch(`/contabilidad/meses/${mes}/cerrar`, { method: 'POST' });
}
export async function reabrirMesContable(mes: string) {
  return apiFetch(`/contabilidad/meses/${mes}/reabrir`, { method: 'POST' });
}
/** Sube la foto de una factura; devuelve { key, url }. */
export async function subirFotoContable(file: File): Promise<{ key: string; url: string }> {
  const formData = new FormData();
  formData.append('foto', file);
  const token = getToken();
  const res = await fetch(`${API_URL}/contabilidad/fotos`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: formData,
  });
  if (!res.ok) throw new Error((await res.text()) || 'No se pudo subir la foto');
  return res.json();
}

// WhatsApp: la página ya NO habla directo con WAHA ni lleva su clave (quedaba a la vista
// de cualquiera). Todo pasa por nuestro servidor, que exige sesión y tiene el interruptor WAHA_ACTIVO.

export async function getWhatsAppSessionStatus(session?: string) {
  const query = session ? `?session=${encodeURIComponent(session)}` : '';
  const body = await apiFetch(`/whatsapp/session/status${query}`);
  return body?.data || body;
}

export async function disconnectWhatsAppSession(session?: string) {
  const body = await apiFetch('/whatsapp/session/disconnect', {
    method: 'POST',
    body: JSON.stringify(session ? { session } : {}),
  });
  return body?.data || body;
}

export async function resetWhatsAppSessionStorage(session?: string) {
  const body = await apiFetch('/whatsapp/session/reset-storage', {
    method: 'POST',
    body: JSON.stringify(session ? { session } : {}),
  });
  return body?.data || body;
}

export async function recoverWhatsAppProfileLock() {
  const body = await apiFetch('/whatsapp/session/recover-lock', { method: 'POST' });
  return body?.data || body;
}

export async function generateWhatsAppNewQr(session?: string) {
  const body = await apiFetch('/whatsapp/session/new-qr', {
    method: 'POST',
    body: JSON.stringify(session ? { session } : {}),
  });
  return body?.data || body;
}

export async function getIncomingWhatsAppMessages() {
  const body = await apiFetch('/whatsapp/messages/incoming');
  return body?.data || [];
}

export async function getOutboundOrderWhatsAppMessages() {
  const body = await apiFetch('/whatsapp/messages/outbound-orders');
  return body?.data || [];
}

// La lista de chats solo existía hablando directo con WAHA; ya no está disponible.
export async function listWahaChats(_session?: string) {
  return [];
}

export async function listWahaMessages(_session?: string, _chatId?: string) {
  return [];
}

export async function sendWahaTextMessage(session: string, to: string, text: string) {
  const body = await apiFetch('/whatsapp/send', {
    method: 'POST',
    body: JSON.stringify({ session, to, text }),
  });
  if (body?.data?.skipped) throw new Error('WhatsApp está desactivado');
  return body?.data || body;
}

export async function login(email: string, password: string) {
  const res = await fetch(`${API_URL}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password })
  });
  if (!res.ok) throw new Error(await res.text());
  const data = await res.json();
  if (data.token) {
    // Permisos guardados de la sesión anterior (quizás de otra persona en la misma tablet): fuera
    try { localStorage.removeItem("user_permissions"); } catch (e) { /* noop */ }
    localStorage.setItem("jwt_token", data.token);
  }
  return data;
}

// Reporte de métodos de entrega y de dónde nos compran (estado/ciudad de envíos nacionales)
export async function getReporteEntregas(fechaInicio?: string, fechaFin?: string) {
  const params = new URLSearchParams();
  if (fechaInicio) params.set('fecha_inicio', fechaInicio);
  if (fechaFin) params.set('fecha_fin', fechaFin);
  const qs = params.toString() ? `?${params.toString()}` : '';
  return apiFetch(`/pedidos-venta/reportes-entregas${qs}`);
}
