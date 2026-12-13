import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import Hero from "./pages/Hero";
import AboutUs from "./pages/AboutUs";
import Comunidad from "./pages/Comunidad";
import SetTodaOcasion from "./pages/SetTodaOcasion";
import { Terminos, Privacidad } from "./pages/Legal";
import AbrirPerfume from "./pages/AbrirPerfume";
import PerfumesAlMayor from "./pages/PerfumesAlMayor";
import Rastreo from "./pages/Rastreo";
import NotFound from "./pages/NotFound";
import ProtectedRoute from "./components/ProtectedRoute";
import ModuleProtectedRoute from "./components/ModuleProtectedRoute";
import PublicSite from "./components/PublicSite";
import ScrollToTop from "./components/ScrollToTop";
import { TituloPagina } from "./lib/paginasSeo";
import { Suspense } from "react";
import { cargarAparte, CargandoPantalla } from "./lib/cargarAparte";

// Login y panel se bajan aparte, solo cuando alguien entra (la tienda no los descarga)
const Login = cargarAparte(() => import("./pages/Login"));
const Dashboard = cargarAparte(() => import("./pages/Dashboard"));
const Productos = cargarAparte(() => import("./pages/Productos"));
const Proveedores = cargarAparte(() => import("./pages/Proveedores"));
const Formulas = cargarAparte(() => import("./pages/Formulas"));
const Pedidos = cargarAparte(() => import("./pages/Pedidos"));
const Tamanos = cargarAparte(() => import("./pages/Tamanos"));
const TasasCambio = cargarAparte(() => import("./pages/TasasCambio"));
const Usuarios = cargarAparte(() => import("./pages/Usuarios"));
const Movimientos = cargarAparte(() => import("./pages/Movimientos"));
const Contactos = cargarAparte(() => import("./pages/Contactos"));
const Bancos = cargarAparte(() => import("./pages/Bancos"));
const Contabilidad = cargarAparte(() => import("./pages/Contabilidad"));
const Marcas = cargarAparte(() => import("./pages/Marcas"));
const Pagos = cargarAparte(() => import("./pages/Pagos"));
const Almacenes = cargarAparte(() => import("./pages/Almacenes"));
const Categorias = cargarAparte(() => import("./pages/Categorias"));
const CintilloMensajes = cargarAparte(() => import("./pages/CintilloMensajes"));
const DescuentoMayor = cargarAparte(() => import("./pages/DescuentoMayor"));
const AvisosLlegada = cargarAparte(() => import("./pages/AvisosLlegada"));
const Sucursales = cargarAparte(() => import("./pages/Sucursales"));
const MarketingSection = cargarAparte(() => import("./pages/MarketingSection"));
const Cupones = cargarAparte(() => import("./pages/Cupones"));
const InfluencerDashboard = cargarAparte(() => import("./pages/InfluencerDashboard"));
const InfluencerAdminPreview = cargarAparte(() => import("./pages/InfluencerAdminPreview"));
const OrderCopyAdminPreview = cargarAparte(() => import("./pages/OrderCopyAdminPreview"));
const DailySalesClosePreview = cargarAparte(() => import("./pages/DailySalesClosePreview"));
const MarketingInfluencersPreview = cargarAparte(() => import("./pages/MarketingInfluencersPreview"));
const Reportes = cargarAparte(() => import("./pages/Reportes"));

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <ScrollToTop />
        <TituloPagina />
        <Suspense fallback={<CargandoPantalla />}>
        <Routes>
          {/* Web pública. El panel y el login no cargan Google Ads. */}
          <Route element={<PublicSite />}>
            <Route path="/" element={<Hero />} />
            <Route path="/categoria/:categorySlug" element={<Hero />} />
            {/* Página de cada perfume para Google: la tienda con ese perfume abierto (servidor-tienda.mjs la entrega ya escrita) */}
            <Route path="/perfume/:perfumeSlug" element={<Hero />} />
            {/* Solo los inspirados en casas árabes o nicho (src/lib/colecciones.ts) */}
            <Route path="/perfumes-arabes" element={<Hero coleccion="arabes" />} />
            <Route path="/perfumes-nicho" element={<Hero coleccion="nicho" />} />
            <Route path="/perfumes-al-mayor" element={<PerfumesAlMayor />} />
            <Route path="/about" element={<AboutUs />} />
            <Route path="/comunidad" element={<Comunidad />} />
            <Route path="/set-toda-ocasion" element={<SetTodaOcasion />} />
            <Route path="/rastreo" element={<Rastreo />} />
            <Route path="/terminos" element={<Terminos />} />
            <Route path="/privacidad" element={<Privacidad />} />
          </Route>
          <Route path="/login" element={<Login />} />
          <Route path="/p/:slug" element={<AbrirPerfume />} />

          {import.meta.env.DEV && <Route path="/influencer-preview" element={<InfluencerDashboard preview />} />}
          {import.meta.env.DEV && <Route path="/influencer-admin-preview" element={<InfluencerAdminPreview />} />}
          {import.meta.env.DEV && <Route path="/marketing-influencers-preview" element={<MarketingInfluencersPreview />} />}
          {import.meta.env.DEV && <Route path="/order-copy-preview" element={<OrderCopyAdminPreview />} />}
          {import.meta.env.DEV && <Route path="/daily-close-preview" element={<DailySalesClosePreview />} />}

          {/* Rutas protegidas */}
          <Route element={<ProtectedRoute />}>
            <Route path="/influencer" element={<InfluencerDashboard />} />

            <Route element={<ModuleProtectedRoute moduleKey="dashboard" />}>
              <Route path="/dashboard" element={<Dashboard />} />
            </Route>

            <Route element={<ModuleProtectedRoute moduleKey="productos" />}>
              <Route path="/productos" element={<Productos />} />
            </Route>

            <Route path="/proveedores" element={<Proveedores />} />

            <Route element={<ModuleProtectedRoute moduleKey="almacenes" />}>
              <Route path="/almacenes" element={<Almacenes />} />
            </Route>

            <Route element={<ModuleProtectedRoute moduleKey="formulas" />}>
              <Route path="/formulas" element={<Formulas />} />
            </Route>


            <Route element={<ModuleProtectedRoute moduleKey="formulas" />}>
              <Route path="/tamanos" element={<Tamanos />} />
            </Route>

            <Route element={<ModuleProtectedRoute moduleKey="pedidos" />}>
              <Route path="/pedidos" element={<Pedidos />} />
            </Route>

            <Route element={<ModuleProtectedRoute moduleKey="reportes" />}>
              <Route path="/reportes" element={<Reportes />} />
              <Route path="/reportes/:tipo" element={<Reportes />} />
            </Route>

            <Route element={<ModuleProtectedRoute moduleKey="tasas_cambio" />}>
              <Route path="/tasas-cambio" element={<TasasCambio />} />
            </Route>

            <Route element={<ModuleProtectedRoute moduleKey="usuarios" />}>
              <Route path="/usuarios" element={<Usuarios />} />
            </Route>

            {/* /admin/whatsapp quitado: WhatsApp (WAHA) desactivado */}
            <Route element={<ModuleProtectedRoute moduleKey="cintillo" />}>
              <Route path="/admin/cintillo" element={<CintilloMensajes />} />
            </Route>
            <Route element={<ModuleProtectedRoute moduleKey="sucursales" />}>
              <Route path="/admin/sucursales" element={<Sucursales />} />
            </Route>
            <Route element={<ModuleProtectedRoute moduleKey="destacados" />}>
              <Route path="/admin/marketing/destacados" element={<MarketingSection title="Destacados" />} />
            </Route>
            <Route element={<ModuleProtectedRoute moduleKey="cupones" />}>
              <Route path="/admin/marketing/cupones" element={<Cupones />} />
            </Route>
            <Route element={<ModuleProtectedRoute moduleKey="descuento_mayor" />}>
              <Route path="/admin/marketing/descuento-mayor" element={<DescuentoMayor />} />
            </Route>
            <Route element={<ModuleProtectedRoute moduleKey="avisos" />}>
              <Route path="/admin/marketing/avisos" element={<AvisosLlegada />} />
            </Route>

            <Route element={<ModuleProtectedRoute moduleKey="marcas" />}>
              <Route path="/marcas" element={<Marcas />} />
            </Route>

            <Route path="/contactos" element={<Contactos />} />

            <Route element={<ModuleProtectedRoute moduleKey="bancos" />}>
              <Route path="/bancos" element={<Bancos />} />
            </Route>

            {/* Contabilidad: entra el Admin (ver todo) y la tienda (solo registra gastos) */}
            <Route element={<ModuleProtectedRoute moduleKey="contabilidad" otrasClaves={['gastos_registrar']} />}>
              <Route path="/contabilidad" element={<Contabilidad />} />
            </Route>

            {/* Movimientos de inventario: solo Admin al principio (permiso "movimientos") */}
            <Route element={<ModuleProtectedRoute moduleKey="movimientos" />}>
              <Route path="/movimientos" element={<Movimientos />} />
            </Route>

            <Route element={<ModuleProtectedRoute moduleKey="categorias" />}>
              <Route path="/categorias" element={<Categorias />} />
            </Route>

            <Route element={<ModuleProtectedRoute moduleKey="pagos" />}>
              <Route path="/pagos" element={<Pagos />} />
            </Route>
          </Route>

          {/* Ruta 404 leo se perdio*/}
          <Route path="*" element={<NotFound />} />
        </Routes>
        </Suspense>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
