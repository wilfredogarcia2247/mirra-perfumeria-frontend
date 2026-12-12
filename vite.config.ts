import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
    // allow render host for preview or dev
    allowedHosts: ["mirra-perfumeria.vercel.app", "localhost", "127.0.0.1"],
  },
  plugins: [react(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  // Configuración para producción
  base: '/',
  build: {
    outDir: "dist",
    assetsDir: "assets",
    rollupOptions: {
      output: {
        // React y todo lo que lo acompaña van siempre juntos en "react". Si React queda
        // en otro archivo que a su vez usa este, la página arranca en blanco
        // (pasó al actualizar rollup a 4.70, 2026-12-12).
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|@remix-run[\\/]router)[\\/]/.test(id)) return "react";
          if (/[\\/]node_modules[\\/]@radix-ui[\\/]react-(dialog|dropdown-menu|label|slot|accordion)[\\/]/.test(id)) return "vendor";
        }
      }
    }
  },
  // Configuración para el servidor de desarrollo
  preview: {
    port: 8080,
    strictPort: true,
  }
}));
