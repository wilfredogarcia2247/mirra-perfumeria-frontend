# Etapa 1: Build
FROM node:20-alpine AS builder
WORKDIR /app

# Copiar dependencias primero (mejor cache)
COPY package*.json ./
RUN npm ci

# Copiar el resto del código
COPY . .

# --- Build-time args (lo que Vite necesita EN build) ---
ARG VITE_API_URL
ARG VITE_WHATSAPP_API_URL
ARG VITE_WAHA_API_KEY
ARG VITE_MINIO_ENDPOINT
ARG VITE_MINIO_BUCKET
ARG VITE_CLOUDINARY_CLOUD_NAME
ARG VITE_CLOUDINARY_UPLOAD_PRESET

# Exportarlos al entorno SOLO para el build
ENV VITE_API_URL=${VITE_API_URL}
ENV VITE_WHATSAPP_API_URL=${VITE_WHATSAPP_API_URL}
ENV VITE_WAHA_API_KEY=${VITE_WAHA_API_KEY}
ENV VITE_MINIO_ENDPOINT=${VITE_MINIO_ENDPOINT}
ENV VITE_MINIO_BUCKET=${VITE_MINIO_BUCKET}
ENV VITE_CLOUDINARY_CLOUD_NAME=${VITE_CLOUDINARY_CLOUD_NAME}
ENV VITE_CLOUDINARY_UPLOAD_PRESET=${VITE_CLOUDINARY_UPLOAD_PRESET}

# Debug de variables en build (sin exponer secretos completos)
RUN set -eu; \
  echo "--- Build args debug ---"; \
  echo "VITE_API_URL=${VITE_API_URL:-<empty>}"; \
  echo "VITE_WHATSAPP_API_URL=${VITE_WHATSAPP_API_URL:-<empty>}"; \
  if [ -n "${VITE_WAHA_API_KEY:-}" ]; then \
    echo "VITE_WAHA_API_KEY=<set> (len=${#VITE_WAHA_API_KEY})"; \
  else \
    echo "VITE_WAHA_API_KEY=<empty>"; \
  fi; \
  echo "VITE_CLOUDINARY_CLOUD_NAME=${VITE_CLOUDINARY_CLOUD_NAME:-<empty>}"; \
  echo "VITE_CLOUDINARY_UPLOAD_PRESET=${VITE_CLOUDINARY_UPLOAD_PRESET:-<empty>}"; \
  if [ -z "${VITE_WHATSAPP_API_URL:-}" ]; then \
    echo "ERROR: VITE_WHATSAPP_API_URL is empty during build"; \
    exit 1; \
  fi; \
  npm run build


# Etapa 2: Production
FROM node:20-alpine AS production
WORKDIR /app

# Copiar build final y el servidor de la tienda (sin dependencias: solo Node)
COPY --from=builder /app/dist ./dist
COPY servidor-tienda.mjs ./
COPY src/lib/paginasSeo.json src/lib/perfumesArabes.json src/lib/perfumesNicho.json ./src/lib/

# Puerto del contenedor (Dokploy apunta a 80)
EXPOSE 80

# servidor-tienda.mjs reemplaza a "sirv dist --single": además entrega cada perfume ya escrito
# para Google (/perfume/...), el mapa del sitio, 404 de verdad, sin www -> www y archivos comprimidos.
# Usa PORT (80 por defecto); opcionales: SITIO_URL y CATALOGO_URL.
CMD ["node", "servidor-tienda.mjs"]
