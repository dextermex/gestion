/** Lower case without accents, for matching typed words: "Résidence" is found by "residence". */
export function fold(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
