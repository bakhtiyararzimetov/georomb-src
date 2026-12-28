// Тест вёрстки таблицы элемента в PDF (до 9 строк, перенос длинного цвета без обрезки)
// и состояния предпросмотра PDF (масштаб, освобождение objectURL).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clampPdfZoom, computeAnchoredScroll, createPdfPreviewUrls, layoutPdfElementTable, revokePdfPreviewUrls, wrapPdfWords
} from '../src/ui/pdfPreview.ts';

const approxMeasure = (t: string, size: number) => t.length * size * 0.56;

test('wrapPdfWords переносит длинный цвет профиля без обрезки и без потери RAL', () => {
  const label = 'Жемчужно-светло-серый (RAL 9022), порошок, металлик/перламутр';
  const lines = wrapPdfWords(label, 240, 24, approxMeasure);
  assert.ok(lines.length >= 2, 'должно перенестись на несколько строк');
  const joined = lines.map((l, i) => (i > 0 && (lines[i - 1].endsWith('-') || lines[i - 1].endsWith('/'))) ? l : (i > 0 ? ' ' + l : l)).join('').replace(/\s+/g, ' ');
  assert.equal(joined, label, 'текст не должен обрезаться');
  assert.ok(lines.every(l => !l.includes('…')));
  assert.ok(joined.includes('RAL 9022'));
});

test('wrapPdfWords корректно разбивает одно слишком длинное слово без пробелов', () => {
  const word = 'S30.30.11.0031-LONG-CODE-123456';
  const lines = wrapPdfWords(word, 160, 24, approxMeasure);
  assert.ok(lines.length >= 2);
  assert.equal(lines.join(''), word);
});

test('layoutPdfElementTable: 9 строк с длинным цветом, подоконником, сеткой и ценой помещаются в лист A4', () => {
  const rows: [string, string][] = [
    ['Размер', '1500 × 1200 мм'],
    ['Количество', '2 шт'],
    ['Конструкция', 'Створная'],
    ['Площадь', '3,60 м²'],
    ['Цвет окна', 'Тёмно-серый'],
    ['Цвет профиля', 'Золотой дуб — Renolit S30.30.11.0031 (≈RAL 8011)'],
    ['Подоконник', '3,08 м × 20 см'],
    ['Москитная сетка', '2 шт'],
    ['Цена', '12 500 000 сум']
  ];
  const lay = layoutPdfElementTable(rows, {
    topY: 1270,
    maxBottomY: 1690,
    valueMaxW: 255,
    measure: approxMeasure
  });
  assert.equal(lay.rows.length, 9);
  assert.ok(lay.fontSize >= 20 && lay.fontSize <= 30, 'читаемый шрифт: ' + lay.fontSize);
  assert.ok(lay.bottomY <= 1690, `таблица вышла за низ листа: ${lay.bottomY}`);
  // каждое значение сохранено целиком (без многоточия)
  rows.forEach(([, val], i) => {
    const ls = lay.rows[i].valLines;
    const joined = ls.map((l, j) => (j > 0 && (ls[j - 1].endsWith('-') || ls[j - 1].endsWith('/'))) ? l : (j > 0 ? ' ' + l : l)).join('').replace(/\s+/g, ' ');
    assert.equal(joined, val, `значение строки ${i} не должно обрезаться`);
    assert.ok(!joined.includes('…'));
  });
  // строки не накладываются друг на друга
  for(let i = 1; i < lay.rows.length; i++){
    assert.ok(lay.rows[i].y > lay.rows[i - 1].y + (lay.rows[i - 1].valLines.length - 1) * lay.lineH);
  }
});

test('layoutPdfElementTable: 10 строк (со стеклопакетом до 40 символов) помещаются на лист A4', () => {
  const rows: [string, string][] = [
    ['Размер', '1500 × 1200 мм'],
    ['Количество', '2 шт'],
    ['Конструкция', 'Створная'],
    ['Площадь', '3,60 м²'],
    ['Цвет окна', 'Тёмно-серый'],
    ['Стеклопакет', '4И-10-Ar-4-10-Ar-4-триплекс-энерго-2026!'],
    ['Цвет профиля', 'Золотой дуб — Renolit S30.30.11.0031 (≈RAL 8011)'],
    ['Подоконник', '3,08 м × 20 см'],
    ['Москитная сетка', '2 шт'],
    ['Цена', '12 500 000 сум']
  ];
  const lay = layoutPdfElementTable(rows, {
    topY: 1298,
    maxBottomY: 1664,
    valueMaxW: 250,
    measure: approxMeasure
  });
  assert.equal(lay.rows.length, 10);
  assert.ok(lay.bottomY <= 1664, `10 строк вышли за низ листа: ${lay.bottomY}`);
  for(let i = 1; i < lay.rows.length; i++){
    assert.ok(lay.rows[i].y > lay.rows[i - 1].y + (lay.rows[i - 1].valLines.length - 1) * lay.lineH);
  }
});

test('clampPdfZoom ограничивает масштаб разумным диапазоном', () => {
  assert.equal(clampPdfZoom(0.2), 1);
  assert.equal(clampPdfZoom(1), 1);
  assert.equal(clampPdfZoom(2.5), 2.5);
  assert.equal(clampPdfZoom(10), 4);
  assert.equal(clampPdfZoom(NaN), 1);
});

test('createPdfPreviewUrls / revokePdfPreviewUrls создают URL из JPEG и освобождают их при закрытии', () => {
  const created: string[] = [];
  const revoked: string[] = [];
  const api = {
    createObjectURL: (b: Blob) => { const u = `blob:p${created.length + 1}:${b.type}:${b.size}`; created.push(u); return u; },
    revokeObjectURL: (u: string) => { revoked.push(u); }
  };
  const pages = [
    { data: new Uint8Array([1, 2, 3]), w: 100, h: 140 },
    { data: new Uint8Array([4, 5]), w: 100, h: 140 }
  ];
  const urls = createPdfPreviewUrls(pages, api);
  const expected = ['blob:p1:image/jpeg:3', 'blob:p2:image/jpeg:2'];
  assert.deepEqual(urls, expected);
  revokePdfPreviewUrls(urls, api);
  assert.deepEqual(revoked, expected);
  assert.deepEqual(urls, [], 'список очищается после освобождения');
});

test('computeAnchoredScroll удерживает точку под пальцами / в центре экрана при масштабировании', () => {
  // zoom 1 -> 2 вокруг точки (200, 300) с padding 12
  const a = computeAnchoredScroll({
    scrollLeft: 0, scrollTop: 0,
    anchorX: 200, anchorY: 300,
    padLeft: 12, padTop: 12,
    scaleX: 2, scaleY: 2
  });
  assert.deepEqual(a, { scrollLeft: 188, scrollTop: 288 });

  // обратный zoom 2 -> 1 с той же точки возвращает скролл в 0
  const b = computeAnchoredScroll({
    scrollLeft: a.scrollLeft, scrollTop: a.scrollTop,
    anchorX: 200, anchorY: 300,
    padLeft: 12, padTop: 12,
    scaleX: 0.5, scaleY: 0.5
  });
  assert.deepEqual(b, { scrollLeft: 0, scrollTop: 0 });

  // ограничение границами контейнера
  const c = computeAnchoredScroll({
    scrollLeft: 50, scrollTop: 100,
    anchorX: 300, anchorY: 400,
    padLeft: 12, padTop: 12,
    scaleX: 3, scaleY: 3,
    maxScrollLeft: 400, maxScrollTop: 500
  });
  assert.deepEqual(c, { scrollLeft: 400, scrollTop: 500 });
});
