// Импорт резервной копии: старые и битые файлы, лимиты, потеря данных.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, installStorage, type MemoryStorage } from './helpers.ts';
let ls: MemoryStorage = installStorage();
const dom = installDom();
const { S } = await import('../src/state.ts');
const { clonePriceDefaults } = await import('../src/model/pricing.ts');
const { loadCuttingSettings } = await import('../src/features/cutting.ts');
const { importProjectsFromFile } = await import('../src/features/backup.ts');
const { withoutHistory, PROJECTS_STORAGE_KEY } = await import('../src/storage.ts');
const { isElementValid } = await import('../src/model/history.ts');
const { applySlidingTemplate } = await import('../src/model/tree.ts');
import type { Project, TreeNode, WinElement } from '../src/types.ts';
console.error = () => {};                      // importProjectsFromFile пишет разбор битых файлов в консоль

beforeEach(() => {
  ls = installStorage();
  S.projects = []; S.nextId = 1; S.nextElemId = 1; S.nextNodeId = 1;
  S.prices = clonePriceDefaults(); S.cutting = loadCuttingSettings();
  S.catalogOff = new Set(); S.warehouseRemnants = [];
  dom.el('toast').textContent = '';
});
const fileInput = (text: string) => ({ value: 'x', files: [{ size: text.length, text: async () => text }] }) as unknown as HTMLInputElement;
const backup = (projects: unknown[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({ format: 'window-projects-backup', version: 1, projects, ...extra }, withoutHistory);
const el = (o: Partial<WinElement> = {}): WinElement => ({ id: 1, type: 'casement', width: 1500, height: 1200, qty: 1, color: null, history: [], redo: [], ...o });
const proj = (elements: WinElement[], o: Partial<Project> = {}): Project => ({ id: 1, number: 1, name: 'Иванов', date: '1 мая', type: 'pvc', elements, ...o });

test('не JSON / чужой формат / пустой список — сообщение, проекты не меняются', async () => {
  for(const t of ['не json', '{"format":"x","projects":[]}', backup([]), 'null', '[]']){
    await importProjectsFromFile(fileInput(t));
    assert.equal(S.projects.length, 0, t);
    assert.ok(dom.toast().length > 0, t);
  }
});

test('старый формат: размеры строками, сдвижной шаблон, подоконник — импортируется без потерь', async () => {
  const sl = el({ id: 2, type: 'sliding', width: '3000', height: '1500' }); applySlidingTemplate(sl, 'sliding_3_a');
  const p = proj([el({ width: '1600', height: '1400', qty: '2', sill: true, sillLen: 1.64, sillWidth: 30 }), sl]);
  await importProjectsFromFile(fileInput(backup([p])));
  assert.equal(S.projects.length, 1);
  const [a, b] = S.projects[0].elements;
  assert.equal(a.width, 1600); assert.equal(a.qty, 2); assert.equal(a.sillWidth, 30);
  assert.equal(b.slidingTemplate, 'sliding_3_a');
  assert.deepEqual(b.root!.dividers, ['cap', 'cap']);
  assert.equal(isElementValid(b, S.projects[0]), true);
});

test('битые элементы пропускаются, остальное импортируется', async () => {
  const bad: unknown[] = [null, 5, { type: 'casement', width: 'abc', height: 1, qty: 1 },
    { type: 'casement', width: 1500, height: 1200, qty: 1, root: { kind: 'branch', children: [{}] } },
    { type: 'casement', width: 1500, height: 1200, qty: 1, root: { kind: 'branch', children: 'x' } }];
  await importProjectsFromFile(fileInput(backup([{ name: 'X', elements: [...bad, el()] }])));
  assert.equal(S.projects[0].elements.length, 1);
  assert.match(dom.toast(), /пропущено элементов: 5/);
});

test('окно с 9 вертикальными полями, созданное в приложении, переживает экспорт → импорт', async () => {
  const kids: TreeNode[] = Array.from({ length: 9 }, (_, i) => ({ nid: i + 2, kind: 'leaf', fill: 'glass', opening: null }));
  const wide = el({ width: 5400, height: 2400, root: { nid: 1, kind: 'branch', dir: 'v', sizes: null, children: kids } });
  assert.equal(isElementValid(wide, proj([])), true, 'контроль: в приложении элемент допустим');
  await importProjectsFromFile(fileInput(backup([proj([wide])])));
  assert.equal(S.projects[0].elements.length, 1, dom.toast());
});

test('больше 500 проектов: ни один не теряется молча', async () => {
  const many = Array.from({ length: 520 }, (_, i) => proj([], { id: i + 1, number: i + 1, name: 'П' + i }));
  await importProjectsFromFile(fileInput(backup(many)));
  assert.ok(S.projects.length === 520 || /520|пропущ/.test(dom.toast()), 'импортировано ' + S.projects.length + ', тост: ' + dom.toast());
});

test('кавычки и & в имени клиента сохраняются', async () => {
  await importProjectsFromFile(fileInput(backup([proj([], { name: 'ООО "Окна & Двери"', address: "ул. Абая 1'А" })])));
  assert.equal(S.projects[0].name, 'ООО "Окна & Двери"');
});

test('импорт при переполненном хранилище не сообщает об успехе', async () => {
  ls.quotaBytes = 50;
  await importProjectsFromFile(fileInput(backup([proj([el()])])));
  assert.ok(ls.getItem(PROJECTS_STORAGE_KEY) !== null || !/Импортировано/.test(dom.toast()), 'тост: ' + dom.toast());
});

test('XSS: имя/адрес/цвет из чужого файла не несут разметку', async () => {
  await importProjectsFromFile(fileInput(backup([proj([el({ color: '"><img src=x onerror=alert(1)>' })],
    { name: '<img src=x onerror=alert(1)>', date: '<script>1</script>' })],
    { warehouse: { remnants: [{ color: '<b>x</b>', lengthMm: 1000, qty: 1, role: '<i>' }] } })));
  const p = S.projects[0];
  assert.ok(!/[<>"]/.test(p.name + p.date + p.elements[0].color));
  assert.ok(!/[<>]/.test(S.warehouseRemnants[0].color + S.warehouseRemnants[0].role));
});

test('переносы строк в описании и адресе переживают экспорт → импорт', async () => {
  await importProjectsFromFile(fileInput(backup([proj([], { description: '1 этаж: 3 окна\n2 этаж: дверь', address: 'ул. Абая 1\r\nкв. 5' })])));
  assert.equal(S.projects[0].description, '1 этаж: 3 окна\n2 этаж: дверь');
  assert.equal(S.projects[0].address, 'ул. Абая 1\r\nкв. 5');
});

test('импорт упёрся в память — в приложении остаются прежние проекты (как будет после перезапуска)', async () => {
  S.projects = [proj([], { id: 7, number: 7, name: 'Свой' })];
  ls.setItem(PROJECTS_STORAGE_KEY, JSON.stringify({ projects: S.projects }));
  ls.quotaBytes = ls.getItem(PROJECTS_STORAGE_KEY)!.length + 40;
  await importProjectsFromFile(fileInput(backup([proj([el()], { name: 'Чужой' })])));
  assert.deepEqual(S.projects.map(p => p.name), ['Свой']);
});

test('откат неудачного импорта возвращает и счётчики id', async () => {
  S.projects = [proj([], { id: 7, number: 7, name: 'Свой' })];
  S.nextId = 8; S.nextElemId = 3;
  ls.setItem(PROJECTS_STORAGE_KEY, JSON.stringify({ projects: S.projects }));
  ls.quotaBytes = ls.getItem(PROJECTS_STORAGE_KEY)!.length + 40;
  await importProjectsFromFile(fileInput(backup([proj([el()], { name: 'Чужой' })])));
  assert.deepEqual([S.nextId, S.nextElemId], [8, 3]);
});

test('импорт: у отдельного подоконника нет флага «с подоконником»', async () => {
  await importProjectsFromFile(fileInput(backup([proj([el({ type: 'sill', width: 1500, height: 200, sill: true, sillLen: 1.6, sillWidth: 20 })])])));
  assert.ok(!S.projects[0].elements[0].sill);
});

test('импорт: скидка, аванс и работы проекта сохраняются, мусор отбрасывается', async () => {
  await importProjectsFromFile(fileInput(backup([
    proj([], { name: 'А', discount: { mode: 'pct', value: 10 }, advance: 5000, works: { install: true, slopes: true, delivery: false } } as never),
    proj([], { name: 'Б', number: 2, discount: { mode: 'x', value: -5 }, advance: 'abc', works: { install: 'yes', hack: true } } as never)
  ])));
  const a = S.projects.find(p => p.name === 'А')!, b = S.projects.find(p => p.name === 'Б')!;
  assert.deepEqual(a.discount, { mode: 'pct', value: 10 });
  assert.equal(a.advance, 5000);
  assert.deepEqual(a.works, { install: true, slopes: true });
  assert.equal(b.discount, undefined);
  assert.equal(b.advance, undefined);
  assert.equal(b.works, undefined);
});

test('импорт цен: стекло по видам, штапик, уплотнитель, доплата за цвет и работы', async () => {
  S.prices = clonePriceDefaults();
  await importProjectsFromFile(fileInput(backup([proj([])], { priceSettings: {
    glass: 500, glassByType: { bronze: 900, hack: 1, grey: -3 }, bead: 120, seal: 'x',
    colorPct: { colored: 15, laminated: 500 }, works: { install: 2000, delivery: 7000, other: 1 } } })));
  assert.deepEqual(S.prices.glassByType, { bronze: 900 });
  assert.deepEqual([S.prices.bead, S.prices.seal], [120, 0]);
  assert.deepEqual(S.prices.colorPct, { colored: 15, laminated: 100 });
  assert.deepEqual(S.prices.works, { install: 2000, dismantle: 0, slopes: 0, delivery: 7000 });
});

test('файл от API (?format=georomb) импортируется: окна, створки и деления — как прислал бот', async () => {
  const { parseProject } = await import('../../server/src/project.ts');
  const { projectImportFile } = await import('../../server/src/importFile.ts');
  const { readFileSync } = await import('node:fs');
  const body = JSON.parse(readFileSync(new URL('../../server/examples/project.json', import.meta.url), 'utf8'));
  await importProjectsFromFile(fileInput(JSON.stringify(projectImportFile(parseProject(body)))));
  assert.equal(S.projects.length, 1);
  const p = S.projects[0];
  assert.equal(p.name, 'Иванов, ул. Навои 12');
  assert.equal(p.phone, '+998 90 123 45 67');
  assert.deepEqual(p.elements.map(e => [e.type, Number(e.width), Number(e.height), Number(e.qty), !!e.net]),
    [['casement', 1500, 1200, 2, true], ['casement', 800, 2000, 1, false]]);
  assert.deepEqual(p.elements[0].root!.children!.map(c => c.opening), [{ type: 'TiltTurn', hinge: 'left' }, null]);
  assert.deepEqual(p.elements[1].root!.inner!.children!.map(c => c.fill), ['glass', 'panelH']);
  assert.ok(p.elements.every(e => isElementValid(e)), 'элементы рисуются и считаются');
});

test('импорт старой копии: «Сегодня» сохраняется, пустая или отсутствующая дата не заменяется на «Сегодня»', async () => {
  await importProjectsFromFile(fileInput(backup([
    proj([], { name: 'С датой', number: 1, date: 'Сегодня' }),
    proj([], { name: 'Пустая', number: 2, date: '' }),
    { id: 3, number: 3, name: 'Без даты', type: 'pvc', elements: [] }
  ])));
  assert.equal(S.projects.find(p => p.name === 'С датой')!.date, 'Сегодня');
  assert.equal(S.projects.find(p => p.name === 'Пустая')!.date, '');
  assert.equal(S.projects.find(p => p.name === 'Без даты')!.date, '');
});

test('повторный импорт старой копии («Сегодня» или без даты) к проекту с датой «Сегодня» — без дублей', async () => {
  // порядок полей как у проектов, сохранённых старым backup.ts
  S.projects = [{ id: 1, number: 1, name: 'Старый', date: 'Сегодня', type: 'pvc', phone: '', address: '', description: '', elements: [] }];
  await importProjectsFromFile(fileInput(backup([
    proj([], { id: 10, number: 5, name: 'Старый', date: 'Сегодня', phone: '', address: '', description: '' })
  ])));
  assert.equal(S.projects.length, 1);
  assert.equal(S.projects[0].date, 'Сегодня');
  assert.match(dom.toast(), /Импортировано проектов: 0/);
  assert.match(dom.toast(), /уже были: 1/);

  await importProjectsFromFile(fileInput(backup([
    { id: 11, number: 6, name: 'Старый', type: 'pvc', phone: '', address: '', description: '', elements: [] }
  ])));
  assert.equal(S.projects.length, 1);
  assert.equal(S.projects[0].date, 'Сегодня');
  assert.match(dom.toast(), /Импортировано проектов: 0/);
  assert.match(dom.toast(), /уже были: 1/);
});
