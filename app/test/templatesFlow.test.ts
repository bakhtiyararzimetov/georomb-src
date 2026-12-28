// Поток готовых схем: экран выбора, добавление в один клик, память размеров, «Мои», XSS, резервная копия, «Назад».
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, installStorage, type MemoryStorage } from './helpers.ts';

let ls: MemoryStorage = installStorage();
const dom = installDom();
const { S } = await import('../src/state.ts');
const { clonePriceDefaults } = await import('../src/model/pricing.ts');
const { loadCuttingSettings } = await import('../src/features/cutting.ts');
const { PROJECTS_STORAGE_KEY } = await import('../src/storage.ts');
const { TEMPLATE_STORAGE_KEY, listMyTemplates, resetTemplateStoreCache, saveMyTemplate, getLastSchemeSize } = await import('../src/model/templateStore.ts');
const { ALL_TEMPLATES, POPULAR_TEMPLATES, SLIDING_TEMPLATE_ITEMS } = await import('../src/data/templates.ts');
const tpl = await import('../src/features/templates.ts');
const { undoElement, saveDimension } = await import('../src/features/elementView.ts');
const { openElementForm, addElementItem, toggleElementMenu } = await import('../src/features/elementForm.ts');
const { closeElementView, openElementView } = await import('../src/features/elementView.ts');
const { handleHardwareBack } = await import('../src/features/navigation.ts');
const { importProjectsFromFile, buildBackup } = await import('../src/features/backup.ts');
const { renderCanvas } = await import('../src/features/projects.ts');
import type { Project, WinElement } from '../src/types.ts';

console.error = () => {};

function makeProject(type: 'pvc' | 'alu' = 'pvc', extra: Partial<Project> = {}): Project {
  const p: Project = { id: 1, number: 1, name: 'Тест', date: '1 мая', type, elements: [], ...extra };
  S.projects = [p];
  S.currentProjectId = p.id;
  S.currentElementIndex = 0;
  return p;
}

const fileInput = (text: string) => ({ value: 'x', files: [{ size: text.length, text: async () => text }] }) as unknown as HTMLInputElement;

beforeEach(() => {
  ls = installStorage();
  resetTemplateStoreCache();
  tpl.resetTemplateCaches();
  S.projects = []; S.nextId = 1; S.nextElemId = 1; S.nextNodeId = 1;
  S.currentProjectId = null; S.currentElementIndex = 0; S.selectedNid = null; S.selectionApplied = false;
  S.dimEditing = null; S.editingElementId = null;
  S.prices = clonePriceDefaults();
  S.cutting = loadCuttingSettings();
  S.catalogOff = new Set();
  S.warehouseRemnants = [];
  dom.el('toast').textContent = '';
  dom.el('templateScreen').classList.remove('open');
  dom.el('elementScreen').classList.remove('open');
  dom.el('elementViewScreen').classList.remove('open');
  dom.el('projectScreen').classList.remove('open');
  dom.el('tplNameBackdrop').classList.remove('open');
  dom.el('tplMineMenuBackdrop').classList.remove('open');
  dom.el('elementMenuBackdrop').classList.remove('open');
  dom.el('confirmBackdrop').classList.remove('open');
});

test('«+» открывает экран схем с вкладкой «Популярные», нажатие на схему добавляет ровно один элемент без формы', () => {
  const p = makeProject('pvc', { defaultColor: 'ral7016', defaultGlass: 'bronze', defaultGlassUnit: '4-16-4' });
  tpl.openTemplateScreen();
  assert.equal(dom.el('templateScreen').classList.contains('open'), true);
  assert.match(dom.el('templateBody').innerHTML, new RegExp(`data-tpl="${POPULAR_TEMPLATES[0].id}"`));

  tpl.pickTemplate(POPULAR_TEMPLATES[1].id);
  assert.equal(p.elements.length, 1);
  assert.equal(dom.el('elementScreen').classList.contains('open'), false);
  assert.equal(dom.el('templateScreen').classList.contains('open'), false);
  assert.equal(dom.el('elementViewScreen').classList.contains('open'), true);
  const el = p.elements[0];
  assert.equal(el.qty, 1);
  assert.equal(el.color, 'ral7016');
  assert.equal(el.glass, 'bronze');
  assert.equal(el.glassUnit, '4-16-4');
  assert.ok(!el.sill && !el.net);
  assert.ok(ls.getItem(PROJECTS_STORAGE_KEY));
});

test('вкладка «Все схемы» строит 51 карточку с уникальными id градиентов и кэшируется', () => {
  makeProject('pvc');
  tpl.openTemplateScreen();
  tpl.setTemplateTab('all');
  const html1 = dom.el('templateBody').innerHTML;
  const ids = [...html1.matchAll(/data-tpl="([^"]+)"/g)].map(m => m[1]);
  assert.equal(ids.length, 51);
  assert.equal(new Set(ids).size, 51);
  const grads = [...html1.matchAll(/id="(glassGrad[^"]+)"/g)].map(m => m[1]);
  assert.equal(grads.length, 51);
  assert.equal(new Set(grads).size, 51);
  const t1 = tpl.getLastTabBuildMs();
  assert.ok(Number.isFinite(t1) && t1 >= 0);

  // Повторное открытие вкладки использует кэш (те же SVG)
  tpl.setTemplateTab('sliding');
  assert.equal([...dom.el('templateBody').innerHTML.matchAll(/data-tpl="([^"]+)"/g)].length, SLIDING_TEMPLATE_ITEMS.length);
  tpl.setTemplateTab('all');
  assert.equal(dom.el('templateBody').innerHTML, html1);
});

test('ввод размера на чертеже запоминается для схемы; после ухода с окна — нет', () => {
  const p = makeProject('pvc');
  tpl.openTemplateScreen();
  const id = POPULAR_TEMPLATES[0].id;
  tpl.pickTemplate(id);
  S.dimEditing = 'width';
  dom.el('dimInput').value = '820';
  saveDimension();
  assert.deepEqual(getLastSchemeSize(id, [0, 0]), [820, Number(p.elements[0].height)]);

  closeElementView();
  openElementView(p.elements[0].id);
  S.dimEditing = 'width';
  dom.el('dimInput').value = '900';
  saveDimension();
  assert.equal(Number(p.elements[0].width), 900);
  assert.equal(getLastSchemeSize(id, [0, 0])[0], 820);
});

test('«Мои»: сохранить из элемента, добавить в проект (цвет алюминия откатывается), переименовать, удалить, XSS', async () => {
  const p = makeProject('pvc', { defaultColor: 'oak_golden', defaultGlass: 'green', defaultGlassUnit: '4-12-4' });
  tpl.openTemplateScreen();
  tpl.pickTemplate(POPULAR_TEMPLATES[1].id);
  const el = p.elements[0];
  el.sill = true; el.sillLen = 1.4; el.sillWidth = 25; el.net = true;

  // Сохранить с XSS-названием
  tpl.openSaveAsTemplate();
  assert.equal(dom.el('tplNameBackdrop').classList.contains('open'), true);
  dom.el('tplNameInput').value = '<img src=x onerror=alert(1)>Кухня';
  tpl.saveTemplateNameDialog();
  const mine = listMyTemplates();
  assert.equal(mine.length, 1);
  assert.ok(!/[<>]/.test(mine[0].name));

  // Показ вкладки «Мои» не содержит сырой разметки
  tpl.openTemplateScreen();
  tpl.setTemplateTab('mine');
  assert.ok(!dom.el('templateBody').innerHTML.includes('<img'));

  // В проекте из алюминия недоступный цвет oak_golden заменяется на цвет по умолчанию проекта (или null)
  const alu = { id: 2, number: 2, name: 'Алю', date: '1 мая', type: 'alu' as const, defaultColor: 'ral9006', elements: [] };
  S.projects.push(alu);
  S.currentProjectId = alu.id;
  tpl.pickTemplate(mine[0].id);
  const added = alu.elements[0];
  assert.equal(added.color, 'ral9006');
  assert.equal(added.glass, 'green');
  assert.equal(added.glassUnit, '4-12-4');
  assert.equal(added.sill, true);
  assert.equal(added.sillWidth, 25);
  assert.equal(added.net, true);
  assert.equal(added.qty, 1);

  // Переименовать
  tpl.openRenameTemplate(mine[0].id);
  dom.el('tplNameInput').value = 'Балкон';
  tpl.saveTemplateNameDialog();
  assert.equal(listMyTemplates()[0].name, 'Балкон');

  // Удалить (с подтверждением, после снятия защиты от «хвоста» долгого нажатия)
  tpl.openMineMenu(mine[0].id);
  await new Promise(r => setTimeout(r, 380));
  tpl.mineMenuAction('delete');
  assert.equal(dom.el('confirmBackdrop').classList.contains('open'), true);
});

test('для подоконника пункт «Сохранить как заготовку» скрыт', () => {
  const p = makeProject('pvc');
  p.elements.push({ id: 10, type: 'sill', width: 1500, height: 200, qty: 1, color: null, history: [], redo: [] });
  S.currentElementIndex = 0;
  toggleElementMenu({ stopPropagation() {} } as Event);
  assert.equal(dom.el('saveAsTemplateMenuItem').style.display, 'none');
});

test('кнопка «Вручную» открывает форму элемента, и форма создаёт элемент общей функцией', () => {
  const p = makeProject('pvc');
  tpl.openTemplateScreen();
  tpl.openManualFromTemplates();
  assert.equal(dom.el('templateScreen').classList.contains('open'), false);
  assert.equal(dom.el('elementScreen').classList.contains('open'), true);
  dom.setRadio('elemType', 'casement');
  dom.setRadio('elemSill', 'no');
  dom.setRadio('elemNet', 'no');
  dom.el('elemWidth').value = '1200';
  dom.el('elemHeight').value = '1300';
  dom.el('elemQty').value = '2';
  addElementItem();
  assert.equal(p.elements.length, 1);
  assert.equal(p.elements[0].width, 1200);
  assert.equal(p.elements[0].qty, 2);
});

test('экспорт и импорт резервной копии с заготовками и старая копия без них', async () => {
  const sample: WinElement = { id: 1, type: 'casement', width: 1300, height: 1400, qty: 1, color: 'ral9016', glass: 'clear', history: [], redo: [] };
  const saved = saveMyTemplate('Своё окно', sample);
  assert.equal(saved.ok, true);
  const p = makeProject('pvc', { elements: [sample] });

  // Проверяем, что экспорт включает templates
  const b = buildBackup();
  assert.ok(Array.isArray(b.templates));
  assert.equal((b.templates as unknown[]).length, 1);

  // Очищаем «Мои» и импортируем копию с заготовками
  ls.removeItem(TEMPLATE_STORAGE_KEY);
  resetTemplateStoreCache();
  assert.equal(listMyTemplates().length, 0);
  S.projects = [];
  const withTpls = JSON.stringify({
    format: 'window-projects-backup', version: 1,
    projects: [p],
    templates: [{ id: 'my_1', name: 'Из копии', el: sample }, { id: 'bad', name: 'Систем', el: { type: 'sill', width: 500, height: 200, qty: 1 } }]
  });
  await importProjectsFromFile(fileInput(withTpls));
  assert.equal(listMyTemplates().length, 1);
  assert.equal(listMyTemplates()[0].name, 'Из копии');

  // Повторный импорт не дублирует
  await importProjectsFromFile(fileInput(withTpls));
  assert.equal(listMyTemplates().length, 1);

  // Старая копия без templates открывается без ошибок
  const old = JSON.stringify({ format: 'window-projects-backup', version: 1, projects: [{ ...p, name: 'Старый' }] });
  await importProjectsFromFile(fileInput(old));
  assert.ok(S.projects.some(x => x.name === 'Старый'));
  assert.equal(listMyTemplates().length, 1);
});

test('системная «Назад» закрывает диалог имени, меню «Мои» и экран схем', () => {
  makeProject('pvc');
  tpl.openTemplateScreen();
  dom.el('tplNameBackdrop').classList.add('open');
  handleHardwareBack();
  assert.equal(dom.el('tplNameBackdrop').classList.contains('open'), false);
  assert.equal(dom.el('templateScreen').classList.contains('open'), true);

  dom.el('tplMineMenuBackdrop').classList.add('open');
  handleHardwareBack();
  assert.equal(dom.el('tplMineMenuBackdrop').classList.contains('open'), false);

  const prevQsa = document.querySelectorAll;
  const prevGcs = globalThis.getComputedStyle;
  document.querySelectorAll = (() => [dom.el('templateScreen')]) as unknown as typeof document.querySelectorAll;
  globalThis.getComputedStyle = (() => ({ zIndex: '16' }) as CSSStyleDeclaration) as typeof getComputedStyle;
  try{
    handleHardwareBack();
  }finally{
    document.querySelectorAll = prevQsa;
    globalThis.getComputedStyle = prevGcs;
  }
  assert.equal(dom.el('templateScreen').classList.contains('open'), false);
});

test('удалённая схема не ломает renderCanvas и all_c1..all_1_7_1 count = 51', () => {
  makeProject('pvc');
  renderCanvas();
  assert.equal(ALL_TEMPLATES.length, 51);
});

test('под своей заготовкой тот размер, с которым она добавится', () => {
  const p = makeProject();
  tpl.pickTemplate('pop_f_po');
  const res = saveMyTemplate('Кухня', p.elements[0]);
  assert.ok(res.ok);
  tpl.pickTemplate(res.item.id);
  for(const which of ['width', 'height'] as const){
    S.dimEditing = which;
    dom.el('dimInput').value = '1500';
    saveDimension();
  }
  tpl.openTemplateScreen();
  tpl.setTemplateTab('mine');
  assert.match(dom.el('templateBody').innerHTML, /1500 × 1500/);
  assert.doesNotMatch(dom.el('templateBody').innerHTML, /1300 × 1400/);
});

test('сохранение, переименование и удаление заготовки запускают автокопию', async () => {
  const { onDataChanged } = await import('../src/storage.ts');
  const { renameMyTemplate, deleteMyTemplate } = await import('../src/model/templateStore.ts');
  const p = makeProject();
  tpl.pickTemplate('pop_f_po');
  let n = 0;
  onDataChanged(() => { n++; });
  const res = saveMyTemplate('Кухня', p.elements[0]);
  assert.ok(res.ok);
  assert.equal(n, 1);
  renameMyTemplate(res.item.id, 'Зал'); assert.equal(n, 2);
  deleteMyTemplate(res.item.id); assert.equal(n, 3);
  onDataChanged(() => {});
});
