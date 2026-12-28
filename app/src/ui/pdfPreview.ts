// Чистые помощники для вёрстки таблицы характеристик элемента в PDF (перенос длинных строк
// без обрезки, 9 строк на A4) и для экрана предпросмотра PDF (масштаб, objectURL).

export type TextMeasure = (text: string, size: number, bold?: boolean) => number;

/** Разбивает строку по словам на строки не шире maxW; длинное слово без пробелов режет по символам. */
export function wrapPdfWords(text: string, maxW: number, size: number, measure: TextMeasure, bold = true): string[] {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if(!s) return [''];
  if(!(maxW > 0) || measure(s, size, bold) <= maxW) return [s];

  const breakWord = (word: string): string[] => {
    const out: string[] = [];
    let rest = word;
    while(rest.length > 0){
      if(measure(rest, size, bold) <= maxW){ out.push(rest); break; }
      let n = rest.length;
      while(n > 1 && measure(rest.slice(0, n), size, bold) > maxW) n--;
      // предпочитаем перенос после дефиса или слеша, чтобы не рвать слова посредине
      let cut = n;
      for(let i = n; i >= 2; i--){
        if(rest[i - 1] === '-' || rest[i - 1] === '/'){ cut = i; break; }
      }
      out.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    return out;
  };

  const lines: string[] = [];
  let cur = '';
  for(const word of s.split(' ')){
    const candidate = cur ? cur + ' ' + word : word;
    if(measure(candidate, size, bold) <= maxW){
      cur = candidate;
      continue;
    }
    if(cur){ lines.push(cur); cur = ''; }
    if(measure(word, size, bold) <= maxW){
      cur = word;
    }else{
      const parts = breakWord(word);
      lines.push(...parts.slice(0, -1));
      cur = parts[parts.length - 1] || '';
    }
  }
  if(cur) lines.push(cur);
  return lines;
}

export interface PdfTableLayoutRow {
  label: string;
  valLines: string[];
  y: number;
}
export interface PdfTableLayout {
  fontSize: number;
  lineH: number;
  rowGap: number;
  bottomY: number;
  rows: PdfTableLayoutRow[];
}
export interface PdfTableLayoutOpts {
  topY: number;
  maxBottomY: number;
  valueMaxW: number;
  measure: TextMeasure;
}

/**
 * Подбирает размер шрифта и вертикальные координаты строк таблицы так, чтобы все строки
 * (включая до 9 строк с перенесённым длинным цветом профиля) уместились до maxBottomY без обрезки.
 */
export function layoutPdfElementTable(rows: [string, string][], opts: PdfTableLayoutOpts): PdfTableLayout {
  const candidates = [30, 28, 26, 24, 22, 20, 18];
  const trySize = (fontSize: number): PdfTableLayout => {
    const lineH = fontSize >= 28 ? Math.round(fontSize * 1.2) : Math.round(fontSize * 1.15);
    const rowGap = Math.max(4, Math.round((fontSize >= 28 ? 18 : 10) * (rows.length >= 9 ? 0.65 : 1)));
    let y = opts.topY;
    const out: PdfTableLayoutRow[] = rows.map(([label, val], i) => {
      const valLines = wrapPdfWords(val, opts.valueMaxW, fontSize, opts.measure, true);
      const rowY = y;
      const lastLine = rowY + (valLines.length - 1) * lineH;
      if(i < rows.length - 1) y = lastLine + lineH + rowGap;
      else y = lastLine;
      return { label, valLines, y: rowY };
    });
    return { fontSize, lineH, rowGap, bottomY: y, rows: out };
  };

  for(const sz of candidates){
    const lay = trySize(sz);
    if(lay.bottomY <= opts.maxBottomY) return lay;
  }
  return trySize(candidates[candidates.length - 1]);
}

export const PDF_ZOOM_MIN = 1;
export const PDF_ZOOM_MAX = 4;

export function clampPdfZoom(z: number): number {
  if(!Number.isFinite(z)) return PDF_ZOOM_MIN;
  return Math.max(PDF_ZOOM_MIN, Math.min(PDF_ZOOM_MAX, Math.round(z * 100) / 100));
}

export interface AnchoredScrollInput {
  scrollLeft: number;
  scrollTop: number;
  anchorX: number;       // от левого края видимой области контейнера прокрутки
  anchorY: number;       // от верхнего края видимой области контейнера прокрутки
  padLeft: number;
  padTop: number;
  scaleX: number;        // newWidth / oldWidth
  scaleY: number;        // newHeight / oldHeight
  maxScrollLeft?: number;
  maxScrollTop?: number;
}

/** Пересчитывает scrollLeft/scrollTop так, чтобы точка (anchorX, anchorY) оставалась на месте при масштабировании. */
export function computeAnchoredScroll(input: AnchoredScrollInput): { scrollLeft: number; scrollTop: number } {
  const sx = Number.isFinite(input.scaleX) && input.scaleX > 0 ? input.scaleX : 1;
  const sy = Number.isFinite(input.scaleY) && input.scaleY > 0 ? input.scaleY : 1;
  const contentX = input.scrollLeft + input.anchorX - input.padLeft;
  const contentY = input.scrollTop + input.anchorY - input.padTop;
  let scrollLeft = Math.round(contentX * sx + input.padLeft - input.anchorX);
  let scrollTop = Math.round(contentY * sy + input.padTop - input.anchorY);
  scrollLeft = Math.max(0, input.maxScrollLeft !== undefined ? Math.min(input.maxScrollLeft, scrollLeft) : scrollLeft);
  scrollTop = Math.max(0, input.maxScrollTop !== undefined ? Math.min(input.maxScrollTop, scrollTop) : scrollTop);
  return { scrollLeft, scrollTop };
}

export interface UrlApi {
  createObjectURL(blob: Blob): string;
  revokeObjectURL(url: string): void;
}

/** Создаёт objectURL для предпросмотра готовых JPEG-страниц без повторной сборки canvas. */
export function createPdfPreviewUrls(jpegs: { data: Uint8Array }[], api: UrlApi = URL): string[] {
  return jpegs.map(j => {
    const bytes = new Uint8Array(j.data.byteLength);
    bytes.set(j.data);
    return api.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
  });
}

/** Освобождает все objectURL предпросмотра и очищает массив. */
export function revokePdfPreviewUrls(urls: string[], api: UrlApi = URL): void {
  for(const u of urls){
    if(u) api.revokeObjectURL(u);
  }
  urls.length = 0;
}
