// Свои стеклопакеты (формула + цена за м²): цены, список, форма, документы, копии, XSS.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, installStorage, type MemoryStorage } from './helpers.ts';

let ls: MemoryStorage = installStorage();
const dom = installDom(
  { elemWidth: '1500', elemHeight: '1200', elemQty: '1', editElemWidth: '1500', editElemHeight: '1200', editElemQty: '1' },
  { elemType: 'casement', elemSill: 'no', elemNet: 'no', editElemType: 'casement', editElemSill: 'no', editElemNet: 'no' }
);
const { S } = await import('../src/state.ts');
const { calcElement, calcProject, clonePriceDefaults, elementGeometry, loadPriceSettings, PRICE_STORAGE_KEY } = await import('../src/model/pricing.ts');
const { loadCuttingSettings } = await import('../src/features/cutting.ts');
const { pdfLineName, pdfT, setPdfLang } = await import('../src/features/pdfI18n.ts');
const { projectFingerprint } = await import('../src/features/autoBackup.ts');
const { importProjectsFromFile } = await import('../src/features/backup.ts');
const { withoutHistory } = await import('../src/storage.ts');
const { copyProject } = await import('../src/features/projects.ts');
const { collectPanes } = await import('../src/features/glassList.ts');
const { addElementItem, openElementForm, startEditElement, saveEditElement, openElementSummary } = await import('../src/features/elementForm.ts');
const { undoElement, redoElement } = await import('../src/features/elementView.ts');
const priceScreens = await import('../src/features/priceScreens.ts');
import type { Project, WinElement } from '../src/types.ts';

const fileInput = (text: string) => ({ value: 'x', files: [{ size: text.length, text: async () => text }] }) as unknown as HTMLInputElement;
const backup = (projects: unknown[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({ format: 'window-projects-backup', version: 1, projects, ...extra }, withoutHistory);

const el = (o: Partial<WinElement> = {}): WinElement => ({
  id: 1, type: 'casement', width: 1500, height: 1200, qty: 1, color: null, history: [], redo: [], ...o
});
const proj = (elements: WinElement[], o: Partial<Project> = {}): Project => ({
  id: 1, number: 1, name: 'Т', date: '28.12.2026', type: 'pvc', elements, ...o
});
function basePrices() {
  const p = clonePriceDefaults();
  p.profile.pvc.frame = 1000;
  p.glass = 500;
  p.glassByType = { bronze: 900 };
  p.tax = 12;
  return p;
}

beforeEach(() => {
  ls = installStorage();
  S.prices = basePrices();
  S.cutting = loadCuttingSettings();
  S.projects = [];
  S.nextId = 1; S.nextElemId = 1; S.nextNodeId = 1;
  S.currentProjectId = null; S.currentElementIndex = 0; S.editingElementId = null;
  S.catalogOff = new Set(); S.warehouseRemnants = [];
  dom.el('toast').textContent = '';
  dom.el('glassUnitsList').innerHTML = '';
  dom.el('priceSettingBody').innerHTML = '';
  dom.el('priceEstimateBody').innerHTML = '';
  dom.el('summaryBody').innerHTML = '';
  setPdfLang('ru');
});

test('проект без стеклопакетов даёт ту же смету до копейки и ту же строку стекла', () => {
  const p = proj([el({ id: 1, glass: 'clear' }), el({ id: 2, glass: 'bronze', qty: 2 })]);
  const r = calcProject(p);
  const g = elementGeometry(el({}), 'pvc').glassArea;
  const expectedClear = Math.round(500 * Math.round(g * 10) / 10);
  const expectedBronze = Math.round(900 * Math.round(g * 2 * 10) / 10);
  assert.equal(r.lines.find(l => l.name === 'Стекло: Прозрачный')!.sum, expectedClear);
  assert.equal(r.lines.find(l => l.name === 'Стекло: Бронзовый')!.sum, expectedBronze);
  assert.ok(!r.lines.some(l => l.name.startsWith('Стеклопакет')));
  // с пустым списком glassUnits — идентично отсутствию поля
  S.prices.glassUnits = [];
  const r2 = calcProject(p);
  assert.deepEqual(r2.lines, r.lines);
  assert.deepEqual([r2.subtotal, r2.tax, r2.grand], [r.subtotal, r.tax, r.grand]);
});

test('цена стеклопакета > 0 полностью заменяет цену стекла (не складывается с ценой по цвету)', () => {
  S.prices.glassUnits = [{ name: '4И-10-4-10-4', price: 2000 }, { name: '4-16-4', price: 0 }];
  const a = el({ id: 1, glass: 'bronze', glassUnit: '4И-10-4-10-4' });
  const b = el({ id: 2, glass: 'bronze', glassUnit: '4-16-4' });
  const c = el({ id: 3, glass: 'clear' });
  const r = calcProject(proj([a, b, c]));
  const area = elementGeometry(el({}), 'pvc').glassArea;
  const guLine = r.lines.find(l => l.name === 'Стеклопакет 4И-10-4-10-4');
  assert.ok(guLine, JSON.stringify(r.lines));
  assert.equal(guLine.unit, 'м²');
  assert.equal(guLine.price, 2000);
  assert.equal(guLine.qty, Math.round(area * 10) / 10);
  // элемент с ценой стеклопакета = 0 и без стеклопакета идут обычными строками
  assert.equal(r.lines.find(l => l.name === 'Стекло: Бронзовый')!.price, 900);
  assert.equal(r.lines.find(l => l.name === 'Стекло: Бронзовый')!.qty, Math.round(area * 10) / 10);
  assert.equal(r.lines.find(l => l.name === 'Стекло: Прозрачный')!.price, 500);
  assert.ok(!r.lines.some(l => l.name === 'Стеклопакет 4-16-4'));
  assert.equal(calcElement(a, proj([])).glassRate, 2000);
  assert.equal(calcElement(b, proj([])).glassRate, 900);
});

test('перевод слова «Стеклопакет» в pdfI18n (ru/uz/ky)', () => {
  setPdfLang('ru');
  assert.equal(pdfT('glassUnit'), 'Стеклопакет');
  assert.equal(pdfLineName('Стеклопакет 4-16-4'), 'Стеклопакет 4-16-4');
  setPdfLang('uz');
  assert.notEqual(pdfT('glassUnit'), 'Стеклопакет');
  assert.equal(pdfLineName('Стеклопакет 4-16-4'), pdfT('glassUnit') + ' 4-16-4');
  setPdfLang('ky');
  assert.equal(pdfLineName('Стеклопакет 4-16-4'), pdfT('glassUnit') + ' 4-16-4');
});

test('загрузка цен: валидирует glassUnits (длина <= 40, без дублей с учётом регистра/пробелов, цена >= 0)', () => {
  const longName = 'A'.repeat(41);
  ls.setItem(PRICE_STORAGE_KEY, JSON.stringify({
    glassUnits: [
      { name: '4-16-4', price: '1200' },
      { name: '4-16-4', price: 9999 },     // дубль — игнорируется
      { name: '4 - 16 - 4', price: 1300 }, // другие пробелы — отдельная позиция
      { name: '4и-10-4', price: 1400 },
      { name: '4И-10-4', price: 1500 },    // другой регистр — отдельная позиция
      { name: longName, price: 100 },      // слишком длинное
      { name: '   ', price: 100 },         // пустое
      { name: 'zero', price: -50 },        // минус → 0
      { name: 123, price: 100 }            // не строка
    ]
  }));
  const loaded = loadPriceSettings();
  assert.deepEqual(loaded.glassUnits, [
    { name: '4-16-4', price: 1200 },
    { name: '4 - 16 - 4', price: 1300 },
    { name: '4и-10-4', price: 1400 },
    { name: '4И-10-4', price: 1500 },
    { name: 'zero', price: 0 }
  ]);
  ls.removeItem(PRICE_STORAGE_KEY);
});

test('переименование стеклопакета обновляет все проекты и defaultGlassUnit; удаление оставляет имя и возвращает цену', async () => {
  const { runConfirm } = await import('../src/ui/dialogs.ts');
  S.prices.glassUnits = [{ name: '4-16-4', price: 2000 }];
  S.projects = [
    proj([el({ id: 1, glassUnit: '4-16-4' }), el({ id: 2, glassUnit: 'Другой' })], { id: 1, defaultGlassUnit: '4-16-4' }),
    proj([el({ id: 3, glassUnit: '4-16-4' })], { id: 2, defaultGlassUnit: '4-16-4' })
  ];
  priceScreens.openPriceSetting();
  priceScreens.openGlassUnitForm(0);
  dom.el('glassUnitName').value = '4И-16-4';
  dom.el('glassUnitPrice').value = '2500';
  priceScreens.saveGlassUnitForm();
  assert.equal(S.prices.glassUnits![0].name, '4И-16-4');
  assert.equal(S.projects[0].elements[0].glassUnit, '4И-16-4');
  assert.equal(S.projects[0].elements[1].glassUnit, 'Другой');
  assert.equal(S.projects[0].defaultGlassUnit, '4И-16-4');
  assert.equal(S.projects[1].elements[0].glassUnit, '4И-16-4');
  assert.equal(S.projects[1].defaultGlassUnit, '4И-16-4');

  // удаление: название у окна остаётся, цена становится обычной (500)
  priceScreens.confirmDeleteGlassUnit(0);
  assert.ok(dom.el('confirmTitle').textContent.includes('4И-16-4'));
  runConfirm();
  assert.equal(S.prices.glassUnits, undefined);
  assert.equal(S.projects[0].elements[0].glassUnit, '4И-16-4');
  assert.equal(calcElement(S.projects[0].elements[0], S.projects[0]).glassRate, 500);
});

test('CRUD списка: подтверждение удаления, дубли (регистр/пробелы), длина 40, отрицательная цена, XSS', async () => {
  const { runConfirm } = await import('../src/ui/dialogs.ts');
  const PAYLOAD = '<img src=x onerror=alert(1)>';
  priceScreens.openPriceSetting();

  // добавить нормальный
  priceScreens.openGlassUnitForm();
  dom.el('glassUnitName').value = '4-16-4';
  dom.el('glassUnitPrice').value = '1000';
  priceScreens.saveGlassUnitForm();
  assert.deepEqual(S.prices.glassUnits, [{ name: '4-16-4', price: 1000 }]);

  // точный дубль запрещён
  priceScreens.openGlassUnitForm();
  dom.el('glassUnitName').value = '4-16-4';
  priceScreens.saveGlassUnitForm();
  assert.equal(S.prices.glassUnits!.length, 1);

  // другой регистр или пробелы разрешены
  dom.el('glassUnitName').value = '4 - 16 - 4';
  dom.el('glassUnitPrice').value = '';
  priceScreens.saveGlassUnitForm();
  assert.equal(S.prices.glassUnits!.length, 2);
  assert.equal(S.prices.glassUnits![1].price, 0);

  // отрицательная цена запрещена
  priceScreens.openGlassUnitForm();
  dom.el('glassUnitName').value = 'neg';
  dom.el('glassUnitPrice').value = '-10';
  priceScreens.saveGlassUnitForm();
  assert.equal(S.prices.glassUnits!.length, 2);

  // > 40 символов запрещено
  dom.el('glassUnitName').value = 'X'.repeat(41);
  dom.el('glassUnitPrice').value = '0';
  priceScreens.saveGlassUnitForm();
  assert.equal(S.prices.glassUnits!.length, 2);

  // XSS экранируется и в onclick передаётся только индекс, не текст
  dom.el('glassUnitName').value = PAYLOAD;
  dom.el('glassUnitPrice').value = '1500';
  priceScreens.saveGlassUnitForm();
  const listHtml = dom.el('glassUnitsList').innerHTML;
  assert.ok(!listHtml.includes('<img'), 'XSS в списке стеклопакетов: ' + listHtml);
  const onclicks = [...listHtml.matchAll(/onclick="([^"]*)"/g)].map(m => m[1]);
  assert.ok(onclicks.every(c => !/onerror|alert|<img/.test(c)), 'текст не должен попадать в onclick: ' + JSON.stringify(onclicks));
  assert.ok(listHtml.includes('openGlassUnitForm(2)'));
  assert.ok(listHtml.includes('confirmDeleteGlassUnit(2)'));
  // и в смете название стеклопакета экранируется
  const xssProj = proj([el({ glassUnit: PAYLOAD })]);
  S.projects = [xssProj]; S.currentProjectId = 1;
  priceScreens.togglePriceDetail(0);
  const estHtml = dom.el('priceEstimateBody').innerHTML;
  assert.ok(!estHtml.includes('<img'), 'XSS в смете: ' + estHtml);
  assert.ok(estHtml.includes('&lt;img src=x onerror=alert(1)&gt;'));

  // удаление с подтверждением
  const p = proj([el({ glassUnit: PAYLOAD })]);
  S.projects = [p];
  priceScreens.confirmDeleteGlassUnit(2);
  runConfirm();
  assert.equal(S.prices.glassUnits!.length, 2);
  assert.equal(p.elements[0].glassUnit, PAYLOAD, 'удаление не трогает окно');
  assert.equal(calcElement(p.elements[0], p).glassRate, 500, 'после удаления цена обычная');
});

test('форма нового окна берёт defaultGlassUnit, правка сохраняет отсутствующий в списке, у подоконника поля нет', () => {
  S.prices.glassUnits = [{ name: '4-16-4', price: 1500 }];
  const p = proj([], { id: 1, defaultGlassUnit: '4-16-4' });
  S.projects = [p]; S.currentProjectId = 1;
  openElementForm();
  assert.equal(dom.el('elemGlassUnit').value, '4-16-4');
  dom.el('elemGlassUnit').value = '4-16-4';
  addElementItem();
  assert.equal(p.elements[0].glassUnit, '4-16-4');
  assert.equal(p.defaultGlassUnit, '4-16-4');

  // если у окна название, которого нет в списке — форма правки показывает и сохраняет его
  p.elements[0].glassUnit = 'Старый пакет';
  S.currentElementIndex = 0;
  startEditElement();
  assert.ok(dom.el('editElemGlassUnit').innerHTML.includes('Старый пакет'));
  assert.equal(dom.el('editElemGlassUnit').value, 'Старый пакет');
  saveEditElement();
  assert.equal(p.elements[0].glassUnit, 'Старый пакет');

  // сводка окна содержит строку «Стеклопакет»
  openElementSummary();
  assert.ok(dom.el('summaryBody').innerHTML.includes('Стеклопакет'));
  assert.ok(dom.el('summaryBody').innerHTML.includes('Старый пакет'));

  // отдельный подоконник: строка скрыта, glassUnit не сохраняется
  p.elements.push(el({ id: 2, type: 'sill', width: 1500, height: 200 }));
  S.currentElementIndex = 1;
  startEditElement();
  assert.equal(dom.el('editElemGlassUnitRow').style.display, 'none');
  dom.el('editElemHeight').value = '200';
  dom.setRadio('editElemType', 'sill');
  saveEditElement();
  dom.setRadio('editElemType', 'casement');
  dom.el('editElemHeight').value = '1200';
  assert.equal(p.elements[1].glassUnit, undefined);
});

test('undo/redo элемента учитывает glassUnit', () => {
  S.prices.glassUnits = [{ name: '4-16-4', price: 1500 }, { name: '4И-10-4-10-4', price: 2200 }];
  const e = el({ id: 1, glassUnit: '4-16-4' });
  const p = proj([e]);
  S.projects = [p]; S.currentProjectId = 1; S.currentElementIndex = 0;
  startEditElement();
  dom.el('editElemGlassUnit').value = '4И-10-4-10-4';
  saveEditElement();
  assert.equal(e.glassUnit, '4И-10-4-10-4');
  undoElement();
  assert.equal(e.glassUnit, '4-16-4');
  redoElement();
  assert.equal(e.glassUnit, '4И-10-4-10-4');
});

test('«Стёкла и сетки»: одинаковые размеры с разными стеклопакетами не складываются и подписаны', () => {
  const p = proj([
    el({ id: 1, glass: 'clear', glassUnit: '4-16-4' }),
    el({ id: 2, glass: 'clear', glassUnit: '4И-10-4-10-4' }),
    el({ id: 3, glass: 'clear' })
  ]);
  const list = collectPanes(p);
  assert.equal(list.glass.length, 3, 'три отдельные группы');
  assert.ok(list.glass.some(g => g.name.includes('4-16-4') && g.count === 1));
  assert.ok(list.glass.some(g => g.name.includes('4И-10-4-10-4') && g.count === 1));
  assert.ok(list.glass.some(g => !g.glassUnit && g.count === 1));
});

test('«Добавить…» из формы нового окна сохраняет введённые поля и выбирает новый стеклопакет', async () => {
  const { openGlassUnitPicker, pickGlassUnit } = await import('../src/features/elementForm.ts');
  const p = proj([], { id: 1 });
  S.projects = [p]; S.currentProjectId = 1;
  openElementForm();
  dom.el('elemWidth').value = '1800';
  dom.el('elemHeight').value = '1400';
  dom.el('elemQty').value = '3';
  openGlassUnitPicker('elemGlassUnit');
  pickGlassUnit(-3); // «Добавить…»
  dom.el('glassUnitName').value = '6-12-6';
  dom.el('glassUnitPrice').value = '3000';
  priceScreens.saveGlassUnitForm();
  assert.equal(dom.el('elemWidth').value, '1800');
  assert.equal(dom.el('elemHeight').value, '1400');
  assert.equal(dom.el('elemQty').value, '3');
  assert.equal(dom.el('elemGlassUnit').value, '6-12-6');
  addElementItem();
  assert.equal(p.elements[0].width, 1800);
  assert.equal(p.elements[0].glassUnit, '6-12-6');
  assert.equal(p.defaultGlassUnit, '6-12-6');
});

test('раскрой листов считается по цвету стекла как раньше (не делится по стеклопакетам)', async () => {
  const glassList = await import('../src/features/glassList.ts');
  const p = proj([
    el({ id: 1, glass: 'clear', glassUnit: '4-16-4' }),
    el({ id: 2, glass: 'clear', glassUnit: '4И-10-4-10-4' })
  ]);
  S.projects = [p]; S.currentProjectId = 1;
  glassList.openGlassScreen();
  glassList.calcGlassCut();
  const html = dom.el('glassBody').innerHTML;
  // одна карточка раскроя на Прозрачный (2 шт стекла в одном раскрое)
  const matches = html.match(/class="cut-result-card"/g) || [];
  assert.equal(matches.length, 1, 'одна группа раскроя для одного цвета стекла: ' + matches.length);
});

test('копии и отпечаток: старый проект без glassUnit не меняет отпечаток; экспорт/импорт/копирование сохраняют поля', async () => {
  const old = { id: 1, number: 1, name: 'Старый', date: '01.01.2026', type: 'pvc', elements: [el({ id: 1 })] };
  assert.equal(
    projectFingerprint(old),
    '{"date":"01.01.2026","elements":[{"color":null,"height":1200,"qty":1,"type":"casement","width":1500}],"name":"Старый","type":"pvc"}'
  );
  const withGu = proj([el({ glassUnit: '4-16-4' })], { defaultGlassUnit: '4-16-4' });
  assert.notEqual(projectFingerprint(withGu), projectFingerprint(proj([el({})])));

  // копирование проекта сохраняет поля
  S.projects = [withGu]; S.nextId = 2; S.nextElemId = 2;
  copyProject(1);
  assert.equal(S.projects[0].defaultGlassUnit, '4-16-4');
  assert.equal(S.projects[0].elements[0].glassUnit, '4-16-4');

  // импорт проверяет типы и длину, сохраняет валидные
  S.projects = []; S.prices = clonePriceDefaults();
  await importProjectsFromFile(fileInput(backup([
    proj([
      el({ id: 1, glassUnit: '4-16-4' }),
      el({ id: 2, glassUnit: 'X'.repeat(50) }),
      el({ id: 3, glassUnit: 123 as unknown as string })
    ], { defaultGlassUnit: '4-16-4' }),
    proj([el({ id: 4, type: 'sill', width: 1000, height: 200, glassUnit: '4-16-4' })], { id: 2, number: 2, name: 'С подоконником' })
  ], {
    priceSettings: {
      glassUnits: [
        { name: '4-16-4', price: 1500 },
        { name: '4-16-4', price: 999 },
        { name: 'L'.repeat(50), price: 500 },
        { name: 42, price: 100 },
        { name: 'zero', price: -5 }
      ]
    }
  })));
  const imp = S.projects.find(x => x.name === 'Т')!;
  assert.equal(imp.defaultGlassUnit, '4-16-4');
  assert.equal(imp.elements[0].glassUnit, '4-16-4');
  assert.equal(imp.elements[1].glassUnit, 'X'.repeat(40));
  assert.equal(imp.elements[2].glassUnit, undefined);
  const sillProj = S.projects.find(x => x.name === 'С подоконником')!;
  assert.equal(sillProj.elements[0].glassUnit, undefined);
  assert.deepEqual(S.prices.glassUnits, [{ name: '4-16-4', price: 1500 }, { name: 'L'.repeat(40), price: 500 }, { name: 'zero', price: 0 }]);

  // pricesAreUntouched: если есть только glassUnits, повторный импорт не затирает цены
  const other = backup([proj([], { id: 9, number: 9, name: 'Новый' })], { priceSettings: { glass: 777 } });
  await importProjectsFromFile(fileInput(other));
  assert.equal(S.prices.glass, 0, 'glassUnits считается изменением цен');
});

test('после переименования «Отменить» возвращает окну новое название, а не старое', async () => {
  const { renameGlassUnitInProjects } = await import('../src/model/pricing.ts');
  const { snapshotElement } = await import('../src/model/history.ts');
  const a = el({ glassUnit: '4-16-4' });
  a.history = [snapshotElement(a)]; a.redo = [snapshotElement(a), snapshotElement(el())];
  S.projects = [proj([a])];
  renameGlassUnitInProjects('4-16-4', '4-16-4 Ar');
  assert.equal(JSON.parse(a.history[0]).glassUnit, '4-16-4 Ar');
  assert.equal(JSON.parse(a.redo[0]).glassUnit, '4-16-4 Ar');
  assert.equal(a.redo[1], snapshotElement(el()), 'снимок без стеклопакета не меняется');
});
