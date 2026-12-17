import { useEffect } from 'react';

// Congela la página de atrás mientras haya una ventana flotante abierta.
// Se quita el desplazamiento a <html> y <body> (overflow hidden) sin mover la página de su sitio.
// Antes se fijaba el body (position: fixed), pero en el iPhone, con la barra de abajo del navegador
// escondida (después de bajar por la página), eso hacía creer que la pantalla era más corta y las
// ventanas quedaban con una franja gris debajo (2026-12-17).
// Lleva la cuenta de ventanas abiertas para que una encima de otra no se pisen.

let abiertas = 0;
let guardado: { ruta: string; htmlOverflow: string; bodyOverflow: string; overscroll: string } | null = null;

function bloquear() {
  abiertas += 1;
  if (abiertas > 1) return;
  const h = document.documentElement.style;
  const b = document.body.style;
  guardado = { ruta: window.location.pathname, htmlOverflow: h.overflow, bodyOverflow: b.overflow, overscroll: h.overscrollBehavior };
  document.body.dataset.scrollBloqueado = 'true';
  h.overflow = 'hidden';
  b.overflow = 'hidden';
  h.overscrollBehavior = 'none';
}

function desbloquear() {
  abiertas = Math.max(0, abiertas - 1);
  if (abiertas > 0 || !guardado) return;
  const g = guardado;
  guardado = null;
  const h = document.documentElement.style;
  const b = document.body.style;
  h.overflow = g.htmlOverflow;
  b.overflow = g.bodyOverflow;
  h.overscrollBehavior = g.overscroll;
  delete document.body.dataset.scrollBloqueado;
  // Si se cerró porque el cliente fue a otra página (ej. un enlace del menú), la página nueva empieza arriba.
  // /perfume/... no cuenta como otra página: es la dirección que la tienda pone mientras la ficha está abierta
  // (se quita justo después de cerrar).
  const ruta = window.location.pathname;
  if (ruta !== g.ruta && !ruta.startsWith('/perfume/')) window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
}

/** Mientras `activo` sea true, la página de atrás no se mueve. */
export function useBloquearScroll(activo = true) {
  useEffect(() => {
    if (!activo) return;
    bloquear();
    return desbloquear;
  }, [activo]);
}

/** true si alguna ventana tiene la página congelada. */
export function scrollBloqueado() {
  return document.body.dataset.scrollBloqueado === 'true';
}
