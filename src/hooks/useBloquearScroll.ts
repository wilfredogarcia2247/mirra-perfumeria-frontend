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

// Alto del teclado (con su barra) de la última vez, recordado en el teléfono. Si no se sabe: media pantalla
// (medido en el iPhone 16 Pro Max del dueño: tapa 418 de 862).
const CLAVE_TECLADO = 'mirra_alto_teclado';
function tecladoEsperado(base: number): number {
  let t = 0;
  try { t = Number(localStorage.getItem(CLAVE_TECLADO)) || 0; } catch { /* nada */ }
  return t > 150 && t < base * 0.75 ? t : Math.round(base * 0.5);
}
function recordarTeclado(alto: number) {
  try { localStorage.setItem(CLAVE_TECLADO, String(Math.round(alto))); } catch { /* nada */ }
}

// Al tocar un campo, la ventana se acorta YA al alto que dejará el teclado (antes de que suba). Si se esperaba a
// que el teclado avisara, el iPhone movía la pantalla por su cuenta mientras tanto y se veía "sube y baja".
// Cuando el teclado termina de subir se usa la medida real (y se recuerda para la próxima vez).
let anticipo: number | null = null;
let soltarAnticipo: number | undefined;
function esperarAnticipo(ms: number) {
  if (soltarAnticipo !== undefined) window.clearTimeout(soltarAnticipo);
  soltarAnticipo = window.setTimeout(() => {
    soltarAnticipo = undefined;
    anticipo = null;
    medirVisible();
  }, ms);
}

function medirVisible() {
  const vv = window.visualViewport;
  if (!vv) return;
  const h = document.documentElement.style;
  // Arriba se queda en 0 aunque el iPhone suba la pantalla para mostrar el campo: si la ventana lo siguiera,
  // subiría y volvería a bajar (salto feo). Solo se acorta por abajo, hasta donde empieza el teclado.
  h.setProperty('--vv-top', '0px');
  let alto = vv.offsetTop + vv.height;
  if (anticipo !== null) {
    alto = Math.min(alto, anticipo); // mientras el teclado sube, la ventana no se estira y vuelve a encoger
    esperarAnticipo(450);
  }
  h.setProperty('--vv-alto', `${Math.round(alto)}px`);
  // Cuánto tapa el teclado: contra el alto visible de antes de tocar el campo (no contra innerHeight:
  // en el iPhone de la tienda real innerHeight se achica junto con el teclado y parecía que se había cerrado,
  // y el campo se soltaba solo: el teclado subía y se volvía a cerrar).
  if (vv.height > altoSinTeclado) altoSinTeclado = vv.height;
  const tapado = altoSinTeclado - vv.height;
  if (tapado > 150) {
    tecladoAbierto = true;
    if (esperaCerrado !== undefined) { window.clearTimeout(esperaCerrado); esperaCerrado = undefined; }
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

// Lista con desplazamiento propio que contiene el campo (aunque hoy no le sobre contenido).
function listaDelCampo(el: Element): HTMLElement | null {
  let n = el.parentElement;
  while (n && n !== document.body) {
    if (/(auto|scroll)/.test(window.getComputedStyle(n).overflowY)) return n;
    n = n.parentElement;
  }
  return null;
}

// Espacio que se agrega abajo de la lista para poder subir también los últimos campos; se quita al soltar.
let relleno: { caja: HTMLElement; antes: string } | null = null;
function quitarRelleno() {
  if (!relleno) return;
  relleno.caja.style.paddingBottom = relleno.antes;
  relleno = null;
}

// Al tocar un campo, ANTES de que suba el teclado, la ventana lo sube de una vez hasta arriba (sin animación),
// donde ningún teclado llega. Antes se subía solo lo justo según la altura del teclado recordada, y como esa
// altura cambia (teclado de números, barra de autocompletar, primera vez), a veces quedaba corto: el iPhone
// corría la pantalla por su cuenta y se veía "sube y vuelve a bajar", unas veces sí y otras no.
// Si el campo ya está en la parte de arriba (donde no llega ningún teclado), no se mueve nada.
function adelantarCampo(el: HTMLElement) {
  // Solo en pantallas táctiles (teléfono, tablet): en la PC no sale teclado en pantalla y el contenido saltaría.
  if (!window.matchMedia('(pointer: coarse)').matches) return;
  const vv = window.visualViewport;
  const arribaVisible = vv ? vv.offsetTop : 0;
  const visible = vv ? vv.offsetTop + vv.height : window.innerHeight;
  const r = el.getBoundingClientRect();
  const caja = listaDelCampo(el);
  if (!caja) return; // fijo abajo (ej. el cupón): la ventana se acorta sobre el teclado (--vv-alto)
  let mover: number;
  if (tecladoAbierto) {
    // De un campo a otro con el teclado abierto: lo visible ya se sabe exacto.
    const limite = visible - 32;
    if (r.bottom <= limite && r.top >= arribaVisible) return;
    mover = r.bottom > limite ? r.bottom - limite : r.top - (caja.getBoundingClientRect().top + 40);
  } else {
    // Si queda sobre el teclado que viene, quieto. Se supone al menos media pantalla aunque el recordado sea
    // más bajo: el teclado de números y el de letras no miden lo mismo.
    const mitad = arribaVisible + (visible - arribaVisible) * 0.5;
    if (r.bottom <= Math.min(anticipo ?? mitad, mitad) - 32) return;
    // Hasta arriba de la lista, dejando ver el título del campo.
    mover = r.top - (caja.getBoundingClientRect().top + 40);
  }
  if (mover <= 0) return;
  const falta = caja.scrollTop + mover - (caja.scrollHeight - caja.clientHeight);
  if (falta > 0) {
    if (!relleno) relleno = { caja, antes: caja.style.paddingBottom };
    const actual = parseFloat(window.getComputedStyle(caja).paddingBottom) || 0;
    caja.style.paddingBottom = `${Math.ceil(actual + falta)}px`;
  }
  caja.scrollTop += mover;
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
    if (vv && altoSinTeclado - vv.height > 150) recordarTeclado(altoSinTeclado - vv.height);
    const r = (activo as HTMLElement).getBoundingClientRect();
    const abajo = vv ? vv.offsetTop + vv.height : window.innerHeight;
    // Solo si el teclado lo tapa. Si el iPhone ya lo acomodó (aunque lo haya subido mucho), no se toca:
    // moverlo otra vez era el "sube y vuelve a bajar" (visto en el iPhone del dueño, 2026-12-17).
    if (r.bottom > abajo + 1) (activo as HTMLElement).scrollIntoView({ block: 'center', behavior: 'smooth' });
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
    if (soltarAnticipo !== undefined) { window.clearTimeout(soltarAnticipo); soltarAnticipo = undefined; }
    anticipo = null;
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
  // Solo en pantallas táctiles (en la PC no sale teclado): acortar ya al alto que dejará el teclado.
  if (window.visualViewport && window.matchMedia('(pointer: coarse)').matches) {
    anticipo = Math.round(altoSinTeclado - tecladoEsperado(altoSinTeclado));
    document.documentElement.style.setProperty('--vv-alto', `${anticipo}px`);
    esperarAnticipo(1200); // si el teclado no llega a salir, la ventana vuelve a su alto
  }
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
  quitarRelleno();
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
