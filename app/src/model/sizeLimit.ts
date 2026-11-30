// Предел размера элемента: защищает от опечатки (лишняя цифра — 5002000 вместо 5000 мм),
// которая иначе уходит в смету, PDF и раскрой. 20 м с запасом покрывают длинное остекление балконов и витрин.
export const MAX_SIZE_MM = 20000;

const fmt = (n: number) => n.toLocaleString('ru-RU').replace(/\s/g, ' ');

/** null — размер допустим; иначе текст для тоста. */
export function sizeLimitError(width: number, height: number): string | null {
  for(const [label, v] of [['Ширина', width], ['Высота', height]] as const){
    if(v > MAX_SIZE_MM) return `${label} ${v} мм — больше ${fmt(MAX_SIZE_MM)} мм. Размеры вводятся в миллиметрах, проверьте.`;
  }
  return null;
}
