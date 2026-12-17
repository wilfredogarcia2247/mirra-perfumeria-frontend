import { useEffect } from 'react';

// Congela la página de atrás mientras haya una ventana flotante abierta.
//
// Dos maneras, según si el teclado está abierto (2026-12-17):
// - Normal: se quita el desplazamiento a <html> y <body> (overflow hidden) sin mover la página.
//   Antes se fijaba siempre el body (position: fixed), pero en el iPhone, con la barra de abajo del
//   navegador escondida (después de bajar por la página), las ventanas quedaban con una franja gris debajo.
// - Escribiendo (un campo de texto tiene el foco: cupón, datos del pedido...): se fija el body en su sitio,
//   como antes. Si no, al abrir el teclado el iPhone mueve la página entera para mostrar el campo y el carrito
//   salta y deja ver la tienda por debajo. La franja gris, si aparece, queda tapada por el teclado.
//   Al soltar el campo se vuelve a la manera normal en el mismo punto.
//   Mientras tanto se publica en <html> hasta dónde llega lo visible sobre el teclado (--vv-alto, en px):
//   el carrito los usa para encogerse, y el campo se lleva a la vista encima del teclado.
//   Y se ignora el deslizar del dedo fuera de lo que tiene su propio desplazamiento (lista del carrito):
//   si no, tocando la barra gris del teclado del iPhone (ubicación, tarjetas) se movía la página de atrás.
// Lleva la cuenta de ventanas abiertas para que una encima de otra no se pisen.

type Guardado = {
  y: number;
  ruta: string;
  htmlOverflow: string;
  bodyOverflow: string;
  overscroll: string;
  position: string; top: string; left: string; right: string; width: string;
};

let abiertas = 0;
let guardado: Guardado | null = null;
let pegada = false;
let espera: number | undefined;

function esCampoDeTexto(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  if (el instanceof HTMLInputElement) {
    return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image', 'hidden'].includes(el.type);
  }
  return el instanceof HTMLElement && el.isContentEditable;
}

// Espacio visible de la pantalla (sin el teclado), para las ventanas con campos de texto.
// Si el cliente baja el teclado con el botón del iPhone, el campo sigue con el foco: se suelta solo
// para volver a la manera normal (si no, queda un espacio en blanco abajo hasta tocar la X).
let tecladoAbierto = false;
let altoSinTeclado = 0;
let esperaCerrado: number | undefined;
// Abierto si tapa más de 150 px (el teclado más bajo mide ~250). Cerrado si tapa menos de 130: al bajarlo,
// la barra del navegador puede volver a salir y dejar lo visible ~90 px más bajo que antes de tocar el campo.
const TECLADO_CERRADO = 130;

function medirVisible() {
  const vv = window.visualViewport;
  if (!vv) return;
  const h = document.documentElement.style;
  // Arriba se queda en 0 aunque el iPhone suba la pantalla para mostrar el campo: si la ventana lo siguiera,
  // subiría y volvería a bajar (salto feo). Solo se acorta por abajo, hasta donde empieza el teclado.
  h.setProperty('--vv-top', '0px');
  h.setProperty('--vv-alto', `${Math.round(vv.offsetTop + vv.height)}px`);
  // Cuánto tapa el teclado: contra el alto visible de antes de tocar el campo (no contra innerHeight:
  // en el iPhone de la tienda real innerHeight se achica junto con el teclado y parecía que se había cerrado,
  // y el campo se soltaba solo: el teclado subía y se volvía a cerrar).
  if (vv.height > altoSinTeclado) altoSinTeclado = vv.height;
  const tapado = altoSinTeclado - vv.height;
  if (tapado > 150) {
    tecladoAbierto = true;
    if (esperaCerrado !== undefined) { window.clearTimeout(esperaCerrado); esperaCerrado = undefined; }
    recordarTeclado(tapado);
    mostrarCampo(); // en cada aviso del teclado; se mueve una sola vez, cuando termina de subir
  } else if (tecladoAbierto && tapado < TECLADO_CERRADO && esperaCerrado === undefined) {
    // Se cerró: soltar el campo solo si sigue cerrado un momento (no por un aviso suelto mientras se anima).
    esperaCerrado = window.setTimeout(() => {
      esperaCerrado = undefined;
      const v = window.visualViewport;
      if (!v || altoSinTeclado - v.height >= TECLADO_CERRADO) return;
      tecladoAbierto = false;
      const activo = document.activeElement;
      if (esCampoDeTexto(activo)) (activo as HTMLElement).blur();
    }, 350);
  }
}

// Altura del teclado de la última vez (incluye la barra de autocompletar del iPhone). Se recuerda en el
// teléfono para acertar desde el primer toque; si no se sabe, se calcula media pantalla.
const CLAVE_TECLADO = 'mirra_alto_teclado';
let altoTeclado = 0;
function recordarTeclado(alto: number) {
  if (Math.abs(alto - altoTeclado) < 4) return;
  altoTeclado = alto;
  try { localStorage.setItem(CLAVE_TECLADO, String(Math.round(alto))); } catch { /* sin espacio: no importa */ }
}
function tecladoEsperado(): number {
  if (!altoTeclado) {
    try { altoTeclado = Number(localStorage.getItem(CLAVE_TECLADO)) || 0; } catch { /* nada */ }
  }
  return altoTeclado > 150 ? altoTeclado : Math.round(window.innerHeight * 0.5);
}

function contenedorDesplazable(el: Element): HTMLElement | null {
  let n = el.parentElement;
  while (n && n !== document.body) {
    if (/(auto|scroll)/.test(window.getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 1) return n;
    n = n.parentElement;
  }
  return null;
}

// Al tocar un campo, ANTES de que suba el teclado: si va a quedar tapado, la ventana lo sube ya (sin animación)
// a donde el teclado no llega. Así el iPhone no necesita correr la pantalla para mostrarlo (eso era el
// "sube y vuelve a bajar" al tocar la cédula en la tienda real, con la barra de autocompletar).
function adelantarCampo(el: HTMLElement) {
  // Solo en pantallas táctiles (teléfono, tablet): en la PC no sale teclado en pantalla y el contenido saltaría.
  if (!window.matchMedia('(pointer: coarse)').matches) return;
  const vv = window.visualViewport;
  const visible = vv ? vv.offsetTop + vv.height : window.innerHeight;
  // Con el teclado ya abierto (pasando de un campo a otro) lo visible ya lo descuenta.
  const limite = (tecladoAbierto ? visible : visible - tecladoEsperado()) - 32;
  const r = el.getBoundingClientRect();
  if (r.bottom <= limite) return;
  const caja = contenedorDesplazable(el);
  if (!caja) return; // fijo abajo (ej. el cupón): ahí el iPhone corre la pantalla una sola vez
  caja.scrollTop += r.bottom - limite;
}

// Lleva el campo que tiene el foco a la vista, en el medio del espacio que deja el teclado
// (la ventana se encoge con --vv-alto, pero no baja sola hasta el campo).
// Espera a que el teclado termine de subir (el iPhone avisa varias veces mientras se anima) y entonces mueve.
let esperaCampo: number | undefined;
function mostrarCampo() {
  if (esperaCampo !== undefined) window.clearTimeout(esperaCampo);
  esperaCampo = window.setTimeout(() => {
    esperaCampo = undefined;
    const activo = document.activeElement;
    if (!pegada || !esCampoDeTexto(activo)) return;
    const vv = window.visualViewport;
    const r = (activo as HTMLElement).getBoundingClientRect();
    const arriba = vv ? vv.offsetTop : 0;
    const abajo = vv ? vv.offsetTop + vv.height : window.innerHeight;
    // Solo si de verdad quedó tapado. Si se ve (casi siempre el iPhone ya corrió la pantalla para mostrarlo),
    // no se mueve nada: centrarlo otra vez después de eso era un segundo movimiento ("sube y vuelve a bajar").
    if (r.top < arriba - 1 || r.bottom > abajo + 1) (activo as HTMLElement).scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, 220);
}

function seguirVisible(activo: boolean) {
  const vv = window.visualViewport;
  if (!vv) return;
  if (activo) {
    vv.addEventListener('resize', medirVisible);
    vv.addEventListener('scroll', medirVisible);
    medirVisible();
  } else {
    vv.removeEventListener('resize', medirVisible);
    vv.removeEventListener('scroll', medirVisible);
    if (esperaCerrado !== undefined) { window.clearTimeout(esperaCerrado); esperaCerrado = undefined; }
    document.documentElement.style.removeProperty('--vv-top');
    document.documentElement.style.removeProperty('--vv-alto');
  }
}

// true si el dedo está sobre algo que se puede desplazar por dentro (ej. la lista del carrito).
function dentroDeAlgoDesplazable(el: EventTarget | null): boolean {
  let n = el instanceof Element ? el : null;
  while (n && n !== document.body && n !== document.documentElement) {
    const s = window.getComputedStyle(n);
    const vertical = /(auto|scroll)/.test(s.overflowY) && n.scrollHeight > n.clientHeight + 1;
    const horizontal = /(auto|scroll)/.test(s.overflowX) && n.scrollWidth > n.clientWidth + 1;
    if (vertical || horizontal) return true;
    n = n.parentElement;
  }
  return false;
}

function frenarDeslizar(e: TouchEvent) {
  if (e.touches.length > 1) return; // pellizcar para agrandar: no se toca
  if (!dentroDeAlgoDesplazable(e.target)) e.preventDefault();
}

function pegar() {
  if (pegada || !guardado) return;
  pegada = true;
  tecladoAbierto = false;
  altoSinTeclado = window.visualViewport?.height ?? window.innerHeight;
  seguirVisible(true);
  document.addEventListener('touchmove', frenarDeslizar, { passive: false });
  const b = document.body.style;
  b.position = 'fixed';
  b.top = `-${guardado.y}px`;
  b.left = '0';
  b.right = '0';
  b.width = '100%';
}

function despegar(volver = true) {
  if (!pegada || !guardado) return;
  pegada = false;
  seguirVisible(false);
  document.removeEventListener('touchmove', frenarDeslizar);
  const g = guardado;
  const b = document.body.style;
  b.position = g.position;
  b.top = g.top;
  b.left = g.left;
  b.right = g.right;
  b.width = g.width;
  if (volver) window.scrollTo({ top: g.y, left: 0, behavior: 'instant' as ScrollBehavior });
}

function alEnfocar(e: FocusEvent) {
  if (espera !== undefined) { window.clearTimeout(espera); espera = undefined; }
  if (esCampoDeTexto(e.target as Element)) {
    pegar();
    adelantarCampo(e.target as HTMLElement);
    if (tecladoAbierto) mostrarCampo(); // de un campo a otro con el teclado ya abierto
  }
}

function alSoltar() {
  if (espera !== undefined) window.clearTimeout(espera);
  // Esperar un momento: al pasar de un campo a otro, el foco sale de uno y entra al siguiente.
  espera = window.setTimeout(() => {
    espera = undefined;
    if (!esCampoDeTexto(document.activeElement)) despegar();
  }, 120);
}

function bloquear() {
  abiertas += 1;
  if (abiertas > 1) return;
  const h = document.documentElement.style;
  const b = document.body.style;
  guardado = {
    y: window.scrollY,
    ruta: window.location.pathname,
    htmlOverflow: h.overflow,
    bodyOverflow: b.overflow,
    overscroll: h.overscrollBehavior,
    position: b.position, top: b.top, left: b.left, right: b.right, width: b.width,
  };
  document.body.dataset.scrollBloqueado = 'true';
  h.overflow = 'hidden';
  b.overflow = 'hidden';
  h.overscrollBehavior = 'none';
  document.addEventListener('focusin', alEnfocar);
  document.addEventListener('focusout', alSoltar);
  if (esCampoDeTexto(document.activeElement)) pegar();
}

function desbloquear() {
  abiertas = Math.max(0, abiertas - 1);
  if (abiertas > 0 || !guardado) return;
  document.removeEventListener('focusin', alEnfocar);
  document.removeEventListener('focusout', alSoltar);
  if (espera !== undefined) { window.clearTimeout(espera); espera = undefined; }
  const g = guardado;
  const estabaPegada = pegada;
  despegar(false);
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
  if (ruta !== g.ruta && !ruta.startsWith('/perfume/')) {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  } else if (estabaPegada) {
    window.scrollTo({ top: g.y, left: 0, behavior: 'instant' as ScrollBehavior });
  }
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
