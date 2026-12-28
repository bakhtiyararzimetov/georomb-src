// Хранилище готовых схем: память размеров, заготовки «Мои», санитайз XSS, лимиты и битый localStorage.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installStorage, type MemoryStorage } from './helpers.ts';
import type { WinElement } from '../src/types.ts';

let ls: MemoryStorage = installStorage();
const {
  TEMPLATE_STORAGE_KEY,
  MAX_MY_TEMPLATES,
  MAX_SIZES_PER_SCHEME,
  MAX_TEMPLATE_NAME_LEN,
  loadTemplateStore,
  saveTemplateStore,
  getSchemeSizes,
  getLastSchemeSize,
  rememberSchemeSize,
  listMyTemplates,
  sanitizeTemplateName,
  templateFingerprint,
  saveMyTemplate,
  renameMyTemplate,
  deleteMyTemplate,
  getMyTemplate,
  importMyTemplates,
  resetTemplateStoreCache
} = await import('../src/model/templateStore.ts');
import type { SavedTemplate, TemplateStoreData } from '../src/model/templateStore.ts';

beforeEach(() => {
  ls = installStorage();
  resetTemplateStoreCache();
});

const makeEl = (o: Partial<WinElement> = {}): WinElement => ({
  id: 1,
  type: 'casement',
  width: 1500,
  height: 1200,
  qty: 1,
  color: null,
  history: [],
  redo: [],
  ...o
});

const cleanEl = (raw: unknown): WinElement | null => {
  if(!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Partial<WinElement>;
  if(r.type !== 'casement' && r.type !== 'sliding' && r.type !== 'sill') return null;
  const w = Number(r.width), h = Number(r.height);
  if(!Number.isFinite(w) || w <= 0 || !Number.isFinite(h) || h <= 0) return null;
  return {
    id: Number.isFinite(Number(r.id)) ? Number(r.id) : 1,
    type: r.type,
    width: w,
    height: h,
    qty: Number.isFinite(Number(r.qty)) && Number(r.qty) > 0 ? Number(r.qty) : 1,
    color: typeof r.color === 'string' ? r.color : null,
    root: r.root ?? null,
    history: [],
    redo: []
  };
};

test('константы хранилища совпадают с контрактом', () => {
  assert.equal(TEMPLATE_STORAGE_KEY, 'iwd.templates.v1');
  assert.equal(MAX_MY_TEMPLATES, 100);
  assert.equal(MAX_SIZES_PER_SCHEME, 4);
  assert.equal(MAX_TEMPLATE_NAME_LEN, 40);
});

test('память размеров: пустое хранилище возвращает [] и запасной размер', () => {
  assert.deepEqual(getSchemeSizes('win_2'), []);
  assert.deepEqual(getLastSchemeSize('win_2', [1300, 1400]), [1300, 1400]);
});

test('память размеров: последний сверху, перенос дубля наверх, не больше 4 и сохранение в localStorage', () => {
  assert.deepEqual(rememberSchemeSize('win_2', 1200, 1400), [[1200, 1400]]);
  rememberSchemeSize('win_2', 1300, 1400);
  rememberSchemeSize('win_2', 1400, 1500);
  rememberSchemeSize('win_2', 1500, 1600);
  // повтор ранее добавленного размера поднимает его на первое место без дубля
  assert.deepEqual(rememberSchemeSize('win_2', 1300, 1400), [
    [1300, 1400],
    [1500, 1600],
    [1400, 1500],
    [1200, 1400]
  ]);
  // пятый уникальный вытесняет самый старый
  assert.deepEqual(rememberSchemeSize('win_2', 1600, 1700), [
    [1600, 1700],
    [1300, 1400],
    [1500, 1600],
    [1400, 1500]
  ]);
  assert.equal(getSchemeSizes('win_2').length, MAX_SIZES_PER_SCHEME);
  assert.deepEqual(getLastSchemeSize('win_2', [900, 900]), [1600, 1700]);

  const raw = ls.getItem(TEMPLATE_STORAGE_KEY);
  assert.ok(raw, 'данные должны сохраняться в localStorage');
  resetTemplateStoreCache();
  assert.deepEqual(getSchemeSizes('win_2'), [
    [1600, 1700],
    [1300, 1400],
    [1500, 1600],
    [1400, 1500]
  ]);
});

test('память размеров: 0, отрицательные, NaN и Infinity игнорируются', () => {
  rememberSchemeSize('win_1', 1000, 1200);
  const bad: [number, number][] = [
    [0, 1200],
    [1000, 0],
    [-100, 1200],
    [1000, -50],
    [NaN, 1200],
    [1000, NaN],
    [Infinity, 1200],
    [1000, -Infinity]
  ];
  for(const [w, h] of bad){
    assert.deepEqual(rememberSchemeSize('win_1', w, h), [[1000, 1200]], `w=${w}, h=${h}`);
  }
  assert.deepEqual(getSchemeSizes('win_bad'), []);
});

test('«Мои» CRUD: сохранение даёт уникальный id, чистит history/redo и делает глубокую копию', () => {
  const src = makeEl({
    id: 7,
    history: ['hist-secret'],
    redo: ['redo-secret'],
    root: {
      nid: 1,
      kind: 'branch',
      dir: 'v',
      sizes: null,
      children: [
        { nid: 2, kind: 'leaf', fill: 'glass', opening: { type: 'TiltTurn', hinge: 'left' } },
        { nid: 3, kind: 'leaf', fill: 'glass', opening: null }
      ]
    }
  });
  const r1 = saveMyTemplate('Кухня', src);
  const r2 = saveMyTemplate('Зал', makeEl({ id: 8, width: 1800 }));
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.notEqual(r1.item.id, r2.item.id);
  assert.equal(r1.item.el.history?.length ?? 0, 0);
  assert.equal(r1.item.el.redo?.length ?? 0, 0);

  // изменение исходного объекта (включая вложенное дерево) не влияет на сохранённую заготовку
  src.width = 9999;
  src.root!.children![0].fill = 'panelV';
  const stored = getMyTemplate(r1.item.id);
  assert.ok(stored);
  assert.equal(stored.el.width, 1500);
  assert.equal(stored.el.root!.children![0].fill, 'glass');
  assert.equal(getMyTemplate('missing_id'), undefined);
  assert.equal(listMyTemplates().length, 2);

  // в localStorage нет history/redo
  const raw = ls.getItem(TEMPLATE_STORAGE_KEY)!;
  assert.ok(!raw.includes('hist-secret') && !raw.includes('redo-secret'));
  const parsed = JSON.parse(raw) as TemplateStoreData;
  for(const item of parsed.mine){
    assert.equal((item.el as { history?: unknown }).history, undefined);
    assert.equal((item.el as { redo?: unknown }).redo, undefined);
  }

  resetTemplateStoreCache();
  assert.deepEqual(listMyTemplates().map(t => t.name).sort(), ['Зал', 'Кухня']);
});

test('«Мои» CRUD: переименование с обрезкой до 40 символов и удаление', () => {
  const saved = saveMyTemplate('Окно', makeEl());
  assert.equal(saved.ok, true);
  const id = saved.item.id;

  assert.equal(renameMyTemplate(id, 'Балконная дверь'), true);
  resetTemplateStoreCache();
  assert.equal(getMyTemplate(id)?.name, 'Балконная дверь');

  const longName = 'О'.repeat(MAX_TEMPLATE_NAME_LEN + 20);
  assert.equal(renameMyTemplate(id, longName), true);
  assert.equal(getMyTemplate(id)?.name.length, MAX_TEMPLATE_NAME_LEN);
  assert.equal(renameMyTemplate('no_such_id', 'Новое'), false);

  assert.equal(deleteMyTemplate(id), true);
  assert.equal(getMyTemplate(id), undefined);
  assert.equal(listMyTemplates().length, 0);
  assert.equal(deleteMyTemplate('no_such_id'), false);
});

test('«Мои» CRUD: отдельный подоконник (type: sill) отклоняется', () => {
  const res = saveMyTemplate('Подоконник', makeEl({ type: 'sill', width: 1500, height: 200 }));
  assert.equal(res.ok, false);
  assert.ok(res.error.length > 0);
  assert.equal(listMyTemplates().length, 0);
});

test('XSS и санитайз имени: спецсимволы, управляющие коды, пробелы, длина 40 и запасное имя', () => {
  const xss = '<img src=x onerror=alert(1)>';
  const cleaned = sanitizeTemplateName(xss, 'Заготовка');
  assert.ok(!/[<>`\x00-\x1f\x7f]/.test(cleaned));
  assert.ok(cleaned.length > 0);

  const messy = '  `Кухня`\x00\x07\n\r\t\x1f\x7f1  ';
  const cleanedMessy = sanitizeTemplateName(messy, 'Заготовка');
  assert.ok(!/[<>`\x00-\x1f\x7f]/.test(cleanedMessy));
  assert.equal(cleanedMessy, cleanedMessy.trim());
  assert.equal(cleanedMessy, 'Кухня1');

  assert.equal(sanitizeTemplateName('<>``\x00\x0a   ', 'Без имени'), 'Без имени');
  assert.equal(sanitizeTemplateName('А'.repeat(55), 'Заготовка').length, MAX_TEMPLATE_NAME_LEN);

  const saved = saveMyTemplate(xss, makeEl());
  assert.equal(saved.ok, true);
  assert.ok(!/[<>]/.test(saved.item.name));

  assert.equal(renameMyTemplate(saved.item.id, xss), true);
  resetTemplateStoreCache();
  assert.ok(!/[<>]/.test(getMyTemplate(saved.item.id)!.name));
});

test('битый localStorage: невалидный JSON, null, массив и примитивы не роняют загрузку', () => {
  for(const raw of ['{broken', 'null', '[]', '123', '"text"']){
    ls.setItem(TEMPLATE_STORAGE_KEY, raw);
    resetTemplateStoreCache();
    let data: TemplateStoreData | undefined;
    assert.doesNotThrow(() => { data = loadTemplateStore(); }, raw);
    assert.deepEqual(data, { sizes: {}, mine: [] }, raw);
    assert.deepEqual(getSchemeSizes('any'), [], raw);
    assert.deepEqual(listMyTemplates(), [], raw);
  }
});

test('битый localStorage: плохие записи sizes и mine отбрасываются, исправные остаются', () => {
  const validMine: SavedTemplate = { id: 'my_ok', name: 'Годное', el: makeEl({ width: 1400, height: 1300 }) };
  ls.setItem(TEMPLATE_STORAGE_KEY, JSON.stringify({
    sizes: {
      win_1: [
        [1200, 1400],
        '1500x1600',
        [1200],
        [1200, 1400, 50],
        [-500, 1000],
        [0, 1000],
        ['1200', 1000],
        null,
        [1500, 1300]
      ],
      bad_key: 'not-an-array'
    },
    mine: [
      null,
      42,
      'str',
      { id: 'no_el', name: 'Без el' },
      { id: 'sill_id', name: 'Подоконник', el: makeEl({ type: 'sill', width: 1500, height: 200 }) },
      { id: 123, name: 'Числовой id', el: makeEl() },
      validMine
    ]
  }));
  resetTemplateStoreCache();
  let data: TemplateStoreData | undefined;
  assert.doesNotThrow(() => { data = loadTemplateStore(); });
  assert.deepEqual(data!.sizes.win_1, [[1200, 1400], [1500, 1300]]);
  assert.equal(data!.sizes.bad_key, undefined);
  assert.deepEqual(data!.mine.map(t => t.id), ['my_ok']);
});

test('лимит 100 заготовок: 101-я отклоняется, после удаления одной снова сохраняется', () => {
  const ids: string[] = [];
  for(let i = 0; i < MAX_MY_TEMPLATES; i++){
    const res = saveMyTemplate(`Шаблон ${i + 1}`, makeEl({ width: 1000 + i }));
    assert.equal(res.ok, true, `i=${i}`);
    ids.push(res.item.id);
  }
  assert.equal(listMyTemplates().length, MAX_MY_TEMPLATES);

  const over = saveMyTemplate('Лишний', makeEl({ width: 2000 }));
  assert.equal(over.ok, false);
  assert.ok(over.error.length > 0);
  assert.equal(listMyTemplates().length, MAX_MY_TEMPLATES);

  assert.equal(deleteMyTemplate(ids[0]), true);
  assert.equal(listMyTemplates().length, MAX_MY_TEMPLATES - 1);

  const again = saveMyTemplate('После удаления', makeEl({ width: 2100 }));
  assert.equal(again.ok, true);
  assert.equal(listMyTemplates().length, MAX_MY_TEMPLATES);
});

test('templateFingerprint: одинаковые заготовки совпадают (без учёта history/redo), разные отличаются', () => {
  const a = templateFingerprint({ name: 'Кухня', el: makeEl({ history: ['x'], redo: ['y'] }) });
  const b = templateFingerprint({ name: 'Кухня', el: makeEl({ history: [], redo: [] }) });
  const diffName = templateFingerprint({ name: 'Зал', el: makeEl() });
  const diffWidth = templateFingerprint({ name: 'Кухня', el: makeEl({ width: 1600 }) });
  assert.equal(a, b);
  assert.notEqual(a, diffName);
  assert.notEqual(a, diffWidth);
});

test('importMyTemplates: не-массив даёт { added: 0, skipped: 0 }', () => {
  for(const input of [null, undefined, 'str', 42, { mine: [] }]){
    assert.deepEqual(importMyTemplates(input, cleanEl), { added: 0, skipped: 0 });
  }
});

test('importMyTemplates: импортирует валидные, пропускает битые, sill и дубли по отпечатку', () => {
  const existing = saveMyTemplate('Уже есть', makeEl({ id: 1, width: 1500, height: 1200 }));
  assert.equal(existing.ok, true);

  const incoming: unknown[] = [
    { id: 'dup_existing', name: 'Уже есть', el: makeEl({ id: 1, width: 1500, height: 1200 }) },
    { id: 'fresh_1', name: 'Новое', el: makeEl({ id: 2, width: 1800, height: 1400 }) },
    { id: 'dup_batch', name: 'Новое', el: makeEl({ id: 2, width: 1800, height: 1400 }) },
    { id: 'sill_item', name: 'Подоконник', el: makeEl({ type: 'sill', width: 1500, height: 200 }) },
    null,
    42,
    { id: 'no_el', name: 'Без el' },
    { id: 'bad_el', name: 'Битый', el: { type: 'casement', width: 'abc', height: 1200 } }
  ];

  const res = importMyTemplates(incoming, cleanEl);
  assert.deepEqual(res, { added: 1, skipped: 7 });
  assert.deepEqual(listMyTemplates().map(t => t.name).sort(), ['Новое', 'Уже есть']);
});

test('importMyTemplates: соблюдает лимит 100 заготовок', () => {
  for(let i = 0; i < MAX_MY_TEMPLATES - 1; i++){
    assert.equal(saveMyTemplate(`Своё ${i}`, makeEl({ width: 1000 + i })).ok, true);
  }
  const res = importMyTemplates([
    { id: 'i1', name: 'Импорт 1', el: makeEl({ width: 2001 }) },
    { id: 'i2', name: 'Импорт 2', el: makeEl({ width: 2002 }) },
    { id: 'i3', name: 'Импорт 3', el: makeEl({ width: 2003 }) }
  ], cleanEl);
  assert.deepEqual(res, { added: 1, skipped: 2 });
  assert.equal(listMyTemplates().length, MAX_MY_TEMPLATES);
});

test('переполнение localStorage (quotaBytes = 10): saveTemplateStore возвращает false без исключения', () => {
  const data: TemplateStoreData = {
    sizes: { win_1: [[1500, 1200]] },
    mine: [{ id: 'my_1', name: 'Тест', el: makeEl() }]
  };
  assert.equal(saveTemplateStore(data), true);

  ls.quotaBytes = 10;
  let ok = true;
  assert.doesNotThrow(() => { ok = saveTemplateStore(data); });
  assert.equal(ok, false);
});
