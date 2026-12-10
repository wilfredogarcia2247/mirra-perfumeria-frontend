// "Pera, café y vainilla": une una lista con comas y "y".
// Antes de una palabra que suena "i" (incienso, iris, higo) se escribe "e": "jengibre e incienso".
// Excepto "hie-/hia-..." (hielo, hierba), que suenan "ye": "menta y hierba".
export function yOe(siguiente: string): 'y' | 'e' {
  const s = String(siguiente ?? '').trim().toLowerCase();
  return /^h?[ií]/.test(s) && !/^hi[aeouáéóú]/.test(s) ? 'e' : 'y';
}

export function unirConY(lista: string[]): string {
  if (lista.length <= 1) return lista[0] || '';
  const ultimo = lista[lista.length - 1];
  return `${lista.slice(0, -1).join(', ')} ${yOe(ultimo)} ${ultimo}`;
}
